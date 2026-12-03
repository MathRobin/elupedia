/**
 * Orchestration de la recherche de pages Wikipédia (fr) : récupère en
 * quelques requêtes SPARQL l'index des Français ayant exercé une fonction et
 * ayant un article frwiki (sources/wikidata-fr-articles.ts), le rapproche en
 * mémoire des élus sans lien `wikipedia_fr` (wikipedia-match.ts), puis insère
 * les liens trouvés. Seul run-*.ts qui écrit directement en base, sans module
 * upsert/.
 *
 * Réécrit le 03/12/2026. Avant, chaque élu déclenchait deux appels à l'API
 * action de Wikidata : 79 289 élus sans lien, ~160 000 requêtes, ~24 h par
 * run, un rapprochement sur le nom seul (donc faux quatre fois sur cinq quand
 * il trouvait) et des 429 à répétition. Les deux sources citées expliquent le
 * détail de chaque choix.
 *
 * Convention du package : les `run-*.ts` portent la logique testable — pas
 * de parsing d'arguments, pas de process.exit() — et sont lancés par le
 * `main-*.ts` du même nom (`yarn --cwd packages/ingest ingest:wikipedia`).
 * Ouvre sa propre connexion DB via createDb(). Chaque étape passe par
 * runStep() : fetch + upsert rejoués en cas d'échec, erreur consignée dans
 * le StepResult sans interrompre les étapes suivantes.
 *
 * Périmètre : députés, sénateurs et maires (mandats clos compris) plus tout
 * élu ayant un mandat en cours. Les liens déjà présents ne sont jamais
 * modifiés : un élu avec un lien est simplement sauté. Le `source` des liens
 * créés reste `wikipedia_api` (valeur du linkSourceEnum en base, inchangée
 * malgré le passage à SPARQL).
 *
 * `dryRun` interroge Wikidata et rapproche comme un run normal, mais n'écrit
 * rien : de quoi vérifier les correspondances avant de les poser en base.
 */
import {
  createDb,
  officials,
  externalLinks,
  mandates,
  normalizeExternalLinkUrl,
} from '@elupedia/shared';
import { eq, and, or, isNull } from 'drizzle-orm';

import { logger } from './logger.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  birthDecades,
  fetchFrenchOfficeholderArticles,
} from './sources/wikidata-fr-articles.js';
import { buildArticleIndex, matchOfficials } from './wikipedia-match.js';

/**
 * Lance la recherche Wikipédia (une seule étape). Écrit en base, sauf en
 * `dryRun` où les liens à créer sont seulement journalisés.
 */
export async function runWikipedia({
  dryRun = false,
}: { dryRun?: boolean } = {}): Promise<StepResult[]> {
  const db = createDb();
  const results: StepResult[] = [];

  logger.info(
    `=== Wikipedia ingestion started${dryRun ? ' (dry run)' : ''} ===\n`,
  );

  results.push(
    await runStep(
      'wikipedia',
      async () => {
        const existingWiki = await db
          .select({ officialId: externalLinks.officialId })
          .from(externalLinks)
          .where(eq(externalLinks.platform, 'wikipedia_fr'));
        const alreadyHasWiki = new Set(
          existingWiki.map((link) => link.officialId),
        );

        // groupBy = un élu une seule fois, même avec plusieurs mandats
        // qualifiants.
        const targets = await db
          .select({
            id: officials.id,
            firstName: officials.firstName,
            lastName: officials.lastName,
            birthDate: officials.birthDate,
          })
          .from(officials)
          .innerJoin(mandates, eq(mandates.officialId, officials.id))
          .where(
            or(
              eq(mandates.type, 'depute'),
              eq(mandates.type, 'senateur'),
              eq(mandates.type, 'maire'),
              isNull(mandates.endDate),
            ),
          )
          .groupBy(
            officials.id,
            officials.firstName,
            officials.lastName,
            officials.birthDate,
          );

        const candidates = targets.filter(
          (official) => !alreadyHasWiki.has(official.id),
        );
        logger.info(
          `  ${targets.length} officials total, ${candidates.length} without Wikipedia link`,
        );

        const decades = birthDecades(
          candidates.map((candidate) => candidate.birthDate),
        );
        logger.info(
          `  Querying Wikidata for ${decades.length} birth decades: ${decades.join(', ')}`,
        );

        const articles = await fetchFrenchOfficeholderArticles(decades);
        const index = buildArticleIndex(articles);
        logger.info(
          `  ${articles.length} articles indexed (${index.size} name+birthdate keys)`,
        );

        const report = matchOfficials(candidates, index);
        logger.info(
          `  ${report.matches.length} matches, ${report.ambiguous} ambiguous, ` +
            `${report.withoutBirthDate} without birth date`,
        );

        let created = 0;
        let errors = 0;

        for (const match of report.matches) {
          if (dryRun) {
            logger.info(`  = ${match.officialName}: ${match.articleUrl}`);
            continue;
          }

          try {
            // Re-vérifié juste avant l'insert (pas de contrainte unique sur
            // official_id + platform) : un run concurrent ou un retry de
            // runStep ne doit pas créer de doublon.
            const existing = await db
              .select({ id: externalLinks.id })
              .from(externalLinks)
              .where(
                and(
                  eq(externalLinks.officialId, match.officialId),
                  eq(externalLinks.platform, 'wikipedia_fr'),
                ),
              )
              .limit(1);

            if (existing.length > 0) continue;

            await db.insert(externalLinks).values({
              officialId: match.officialId,
              platform: 'wikipedia_fr',
              url: normalizeExternalLinkUrl(match.articleUrl),
              status: 'published',
              source: 'wikipedia_api',
              capturedAt: new Date().toISOString().slice(0, 10),
            });
            created++;
            logger.info(`  + ${match.officialName}: ${match.articleUrl}`);
          } catch (error) {
            errors++;
            logger.warn(`  Error for ${match.officialName}: ${error}`);
          }
        }

        if (errors > 0) logger.warn(`  ${errors} errors`);
        return {
          source: 'wikipedia',
          created,
          updated: 0,
          durationMs: 0,
        };
      },
      // Pas de rejeu de l'étape entière : la récupération de l'index rejoue
      // et redécoupe déjà ses tranches (sources/wikidata-fr-articles.ts).
      // La relancer, c'est réinterroger Wikidata de bout en bout — une
      // dizaine de minutes — pour buter sur la même tranche.
      { maxAttempts: 1 },
    ),
  );

  printSummary('Wikipedia ingestion', results, logger);
  return results;
}
