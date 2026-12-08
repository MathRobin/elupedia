/**
 * Ingestion one-shot des scrutins des législatures AN passées (14 à 16,
 * 2012-2024) : scrutins, votes nominatifs et positions de groupe, comme
 * l'étape `votes` de run-an.ts mais pour des archives figées.
 *
 * Pourquoi à part : les passes régulières (run-an.ts, DAG quotidien
 * `ingest-votes`) ne lisent que la législature en cours. Retélécharger chaque
 * jour ~23 Mo d'archives qui ne changent plus n'apporterait rien. À relancer
 * seulement si l'AN republie une archive.
 *
 * Étapes : libellés des groupes (organes AMO30, `fetchOrganeLabels`), puis
 * une étape `votes-l{N}` par législature, isolée par runStep (une législature
 * en échec n'empêche pas les suivantes). Idempotent : upsertAnVotes ne
 * réécrit rien qui n'a pas changé.
 *
 * Prérequis : les anciens députés doivent avoir une fiche (`officials.an_id`),
 * ce que fait déjà l'étape `deputes` de run-an.ts (AMO30 couvre tous les
 * acteurs historiques). Un votant sans fiche est ignoré par l'upsert.
 *
 * `dryRun` : télécharge et parse sans ouvrir de connexion à la base ; journalise
 * le volume par législature et les groupes sans libellé. Lancé par
 * main-an-votes-history.ts.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  fetchScrutins,
  HISTORICAL_LEGISLATURES,
  type Scrutin,
} from './sources/an-scrutins.js';
import { fetchOrganeLabels } from './sources/assemblee-nationale.js';
import { upsertAnVotes } from './upsert/an-votes.js';

export interface AnVotesHistoryOptions {
  /** Législatures à ingérer ; toutes celles de HISTORICAL_LEGISLATURES par défaut. */
  legislatures?: readonly number[];
  dryRun?: boolean;
  fetchFn?: typeof fetch;
}

/** Bilan d'une archive parsée, pour le mode dry-run et les logs. */
export function summarizeScrutins(
  scrutins: readonly Scrutin[],
  groupLabels: ReadonlyMap<string, string>,
): {
  scrutins: number;
  votes: number;
  voters: number;
  firstDate: string | null;
  lastDate: string | null;
  unlabelledGroups: string[];
} {
  const voters = new Set<string>();
  const unlabelled = new Set<string>();
  let votes = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;

  for (const scrutin of scrutins) {
    if (!firstDate || scrutin.date < firstDate) firstDate = scrutin.date;
    if (!lastDate || scrutin.date > lastDate) lastDate = scrutin.date;
    votes += scrutin.votants.length;
    for (const votant of scrutin.votants) voters.add(votant.acteurRef);
    for (const group of scrutin.groupPositions) {
      if (!groupLabels.has(group.organeRef)) unlabelled.add(group.organeRef);
    }
  }

  return {
    scrutins: scrutins.length,
    votes,
    voters: voters.size,
    firstDate,
    lastDate,
    unlabelledGroups: [...unlabelled].sort(),
  };
}

export async function runAnVotesHistory(
  options: AnVotesHistoryOptions = {},
): Promise<StepResult[]> {
  const legislatures = options.legislatures ?? HISTORICAL_LEGISLATURES;
  const fetchFn = options.fetchFn ?? fetch;
  const invalid = legislatures.filter(
    (legislature) =>
      !(HISTORICAL_LEGISLATURES as readonly number[]).includes(legislature),
  );
  if (invalid.length > 0) {
    throw new Error(
      `Législature(s) non prise(s) en charge : ${invalid.join(', ')} (disponibles : ${HISTORICAL_LEGISLATURES.join(', ')} ; la 17e passe par ingest:an)`,
    );
  }

  const db = options.dryRun ? null : createDb();
  const results: StepResult[] = [];

  logger.info('Libellés des groupes (organes AMO30)...');
  const groupLabels = await withRetry(() => fetchOrganeLabels(fetchFn), {
    source: 'an-organes',
  });

  for (const legislature of legislatures) {
    const source = `votes-l${legislature}`;
    logger.info(`=== Scrutins de la législature ${legislature} ===`);
    results.push(
      await runStep(source, async () => {
        const scrutins = await withRetry(
          () => fetchScrutins(fetchFn, legislature),
          { source: `an-scrutins-l${legislature}` },
        );
        const summary = summarizeScrutins(scrutins, groupLabels);
        logger.info(
          `  ${summary.scrutins} scrutins (${summary.firstDate} → ${summary.lastDate}), ${summary.votes} votes nominatifs, ${summary.voters} votants distincts`,
        );
        if (summary.unlabelledGroups.length > 0) {
          logger.warn(
            `  Groupes sans libellé (organeRef brut conservé) : ${summary.unlabelledGroups.join(', ')}`,
          );
        }

        if (!db) {
          return { source, created: 0, updated: 0, durationMs: 0 };
        }
        const upsert = await upsertAnVotes(db, scrutins, { groupLabels });
        return {
          source,
          created: upsert.created,
          updated: upsert.updated,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary(
    options.dryRun
      ? 'Scrutins AN historiques (dry-run, rien écrit)'
      : 'Scrutins AN historiques',
    results,
    logger,
  );
  return results;
}
