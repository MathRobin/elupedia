/**
 * Point d'entrée CLI de la réparation de `officials.full` écrasé par le JSON
 * Sénat (#486). Logique dans `run-an-full-restore.ts`.
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:senat:restore-an-full --dry-run` : liste
 *   les fiches AN+Sénat concernées, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:senat:restore-an-full --apply` : écrit
 *   `full` = JSON AN depuis `data_provenance`.
 *
 * Sans l'un ou l'autre, la commande sort en erreur sans rien faire. L'hôte de
 * la base visée est affiché avant toute écriture. Le `.env` de la racine
 * pointe vers la prod : passer DATABASE_URL explicitement (voir docs/INGEST.md).
 */
import { logger } from './logger.js';
import { runAnFullRestore } from './run-an-full-restore.js';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const apply = argv.includes('--apply');

if (dryRun === apply) {
  logger.error(
    'ingest:senat:restore-an-full exige exactement un mode : --dry-run (liste) ou --apply (écrit).',
  );
  process.exit(1);
}

const host = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? '').hostname;
  } catch {
    return 'DATABASE_URL absente ou invalide';
  }
})();
logger.info(`Base visée : ${host}`);

runAnFullRestore({ dryRun })
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    logger.error(`Restauration AN de officials.full failed: ${error}`);
    process.exit(1);
  });
