/**
 * Point d'entrée CLI de l'ingestion des parrainages (présentations) aux
 * élections présidentielles, publiés par le Conseil constitutionnel.
 *
 * Commandes :
 *   yarn --cwd packages/ingest ingest:parrainages [année]
 *     (sans argument : toutes les élections de PARRAINAGES_ELECTIONS)
 *   … [année] --dry-run            lit la base, compte, n'écrit rien
 *   … [année] --report <fichier>   rapport JSON (compteurs, taux de rattachement)
 *   … [année] --list <fichier>     liste des lignes non rattachées (CSV, nominatif)
 *
 * `--list` contient des noms : il doit être un chemin absolu hors du dépôt.
 * `--report` et `--list` exigent une année.
 *
 * Une élection sans adresse de fichier (2027 avant publication) est signalée
 * en avertissement : rien n'est lu ni écrit, le run sort avec le code 0 et le
 * rapport éventuel porte `notPublished: true` (pas de rebuild du site).
 *
 * Exception à la convention main/run du package : la logique est ici, sans
 * `run-parrainages.ts`. Une élection en erreur est loguée et n'empêche pas
 * les suivantes ; le code de sortie reste 0 dans ce cas.
 *
 * Appelé par dagu-dags/ingest-parrainages-2027.yaml (DAG sans planification).
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  fetchParrainages,
  ParrainageNotPublishedError,
  PARRAINAGES_ELECTIONS,
  type ParrainageRow,
} from './sources/parrainages.js';
import { upsertSponsorships } from './upsert/sponsorships.js';
import { reportFromCounts } from './utils/change-detector.js';

/** Racine du dépôt : ce fichier est dans packages/ingest/src. */
const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

const USAGE =
  'Usage : ingest:parrainages [année] [--dry-run] [--report <fichier>] [--list <fichier absolu hors dépôt>]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'dry-run': { type: 'boolean', default: false },
    report: { type: 'string' },
    list: { type: 'string' },
  },
});

const yearArg = positionals[0] ? parseInt(positionals[0], 10) : null;
const dryRun = values['dry-run'] === true;

/** Refuse un chemin relatif ou situé dans le dépôt (la liste contient des noms). */
function checkOutsideRepo(file: string, flag: string): string {
  const resolved = path.resolve(file);
  if (!path.isAbsolute(file)) {
    throw new Error(`${flag} : chemin absolu requis (${USAGE})`);
  }
  if (resolved === REPO_ROOT || resolved.startsWith(REPO_ROOT + path.sep)) {
    throw new Error(`${flag} : fichier hors du dépôt requis`);
  }
  return resolved;
}

/** Écrit les lignes non rattachées en CSV (séparateur « ; »). Données nominatives : hors dépôt. */
function writeUnmatchedList(file: string, rows: ParrainageRow[]): void {
  const header = 'nom;prenom;mandat;circonscription;departement;candidat;date';
  const lines = rows.map((row) =>
    [
      row.nom,
      row.prenom,
      row.mandat,
      row.circonscription,
      row.departement,
      row.candidat,
      row.datePublication,
    ]
      .map((value) => `"${value.replace(/"/g, '""')}"`)
      .join(';'),
  );
  writeFileSync(file, [header, ...lines].join('\n') + '\n');
}

async function main() {
  if (yearArg !== null && Number.isNaN(yearArg)) {
    logger.error(USAGE);
    process.exit(1);
  }
  if ((values.report || values.list) && yearArg === null) {
    logger.error(`--report et --list exigent une année. ${USAGE}`);
    process.exit(1);
  }
  const reportPath = values.report ? path.resolve(values.report) : null;
  const listPath = values.list ? checkOutsideRepo(values.list, '--list') : null;

  const db = createDb();
  const elections = yearArg
    ? PARRAINAGES_ELECTIONS.filter((election) => election.year === yearArg)
    : PARRAINAGES_ELECTIONS;

  if (elections.length === 0) {
    logger.error(
      `No election found for year ${yearArg}. Available: ${PARRAINAGES_ELECTIONS.map((election) => election.year).join(', ')}`,
    );
    process.exit(1);
  }

  let created = 0;
  let skipped = 0;
  let errors = 0;
  let notPublished = false;
  let summary: {
    year: number;
    rows: number;
    matched: number;
    matchRate: number | null;
    unmatched: number;
  } | null = null;

  for (const election of elections) {
    logger.info(
      `=== Parrainages ${election.year}${dryRun ? ' (dry-run)' : ''} ===`,
    );
    try {
      const rows = await fetchParrainages(election);
      const res = await upsertSponsorships(
        db,
        rows,
        election.year,
        'parrainage_presidentiel',
        { dryRun },
      );
      created += res.created;
      skipped += res.updated;
      const matchRate = rows.length > 0 ? res.matched / rows.length : null;
      logger.info(
        `[Parrainages] ${election.year} : taux de rattachement ${matchRate === null ? 'n/a' : (matchRate * 100).toFixed(1) + ' %'}, ${res.unmatched.length} non rattachées`,
      );
      summary = {
        year: election.year,
        rows: rows.length,
        matched: res.matched,
        matchRate,
        unmatched: res.unmatched.length,
      };
      if (listPath) writeUnmatchedList(listPath, res.unmatched);
    } catch (error) {
      if (error instanceof ParrainageNotPublishedError) {
        notPublished = true;
        logger.warn(error.message);
        continue;
      }
      errors++;
      logger.error(
        `Parrainages ${election.year} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (reportPath) {
    // Les lignes déjà présentes ne sont pas des mises à jour (insert-only) :
    // `updated` reste à 0 pour que hasChanges ne déclenche pas de rebuild à vide.
    const base = reportFromCounts(`parrainages-${yearArg}`, {
      created,
      updated: 0,
      errors,
    });
    writeFileSync(
      reportPath,
      JSON.stringify(
        {
          ...base,
          // Pas de nom ici : le rapport peut être lu par l'admin et publié dans les journaux.
          year: yearArg,
          dryRun,
          skippedExisting: skipped,
          notPublished,
          summary,
        },
        null,
        2,
      ) + '\n',
    );
  }

  logger.info('Done.');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Parrainages ingestion failed: ${error}`);
    process.exit(1);
  });
