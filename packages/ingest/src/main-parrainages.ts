/**
 * Point d'entrée CLI de l'ingestion des parrainages (présentations) aux
 * élections présidentielles, publiés par le Conseil constitutionnel.
 *
 * Commandes :
 *   yarn --cwd packages/ingest ingest:parrainages [année]
 *     (sans argument : toutes les élections de PARRAINAGES_ELECTIONS)
 *   … [année] --dry-run            lit la base, compte, n'écrit rien en base
 *   … [année] --report <fichier>   rapport JSON (compteurs, taux de rattachement)
 *   … [année] --list <fichier>     liste des lignes non rattachées (CSV, nominatif)
 *
 * `--list` contient des noms : il doit être un chemin absolu hors du dépôt.
 * `--report` et `--list` exigent une année. `--dry-run` écrit tout de même le
 * rapport et la liste (contrôle à blanc), jamais la base.
 *
 * Une élection sans adresse de fichier (2027 avant publication) est signalée
 * en avertissement : rien n'est lu ni écrit, le run sort avec le code 0 et le
 * rapport éventuel porte `notPublished: true` (pas de rebuild du site).
 * Une élection en erreur est loguée et n'empêche pas les suivantes, mais le
 * code de sortie passe à 1 après écriture du rapport (#763) : le DAG signale
 * l'échec (le rapport porte `errors`).
 *
 * La logique (boucle, rapport, liste, garde hors dépôt) est dans
 * `run-parrainages.ts` ; ce fichier ne fait que l'argv, la base et les écritures.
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
  buildParrainagesReport,
  checkOutsideRepo,
  runParrainages,
  selectElections,
  unmatchedListCsv,
} from './run-parrainages.js';
import {
  fetchParrainages,
  PARRAINAGES_ELECTIONS,
} from './sources/parrainages.js';
import { upsertSponsorships } from './upsert/sponsorships.js';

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

async function main(): Promise<0 | 1> {
  if (yearArg !== null && Number.isNaN(yearArg)) {
    logger.error(USAGE);
    process.exit(1);
  }
  if ((values.report || values.list) && yearArg === null) {
    logger.error(`--report et --list exigent une année. ${USAGE}`);
    process.exit(1);
  }
  const reportPath = values.report ? path.resolve(values.report) : null;
  const listPath = values.list
    ? checkOutsideRepo(values.list, '--list', REPO_ROOT, USAGE)
    : null;

  const elections = selectElections(PARRAINAGES_ELECTIONS, yearArg);
  if (elections.length === 0) {
    logger.error(
      `No election found for year ${yearArg}. Available: ${PARRAINAGES_ELECTIONS.map((election) => election.year).join(', ')}`,
    );
    process.exit(1);
  }

  const db = createDb();
  const result = await runParrainages(elections, dryRun, {
    fetchRows: (election) => fetchParrainages(election),
    upsert: (rows, year, options) =>
      upsertSponsorships(db, rows, year, 'parrainage_presidentiel', options),
  });

  if (listPath && result.unmatched !== null) {
    writeFileSync(listPath, unmatchedListCsv(result.unmatched));
  }
  if (reportPath) {
    writeFileSync(
      reportPath,
      JSON.stringify(
        buildParrainagesReport({ year: yearArg, dryRun, result }),
        null,
        2,
      ) + '\n',
    );
  }

  logger.info('Done.');
  return result.errors > 0 ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    logger.error(`Parrainages ingestion failed: ${error}`);
    process.exit(1);
  });
