/**
 * Point d'entrée CLI de la réparation de `officials.full` écrasé par le JSON
 * Sénat (#486). Logique dans `run-an-full-restore.ts`.
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:senat:restore-an-full --dry-run` : liste
 *   les fiches AN+Sénat concernées, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:senat:restore-an-full` : écrit `full`
 *   = JSON AN depuis `data_provenance`.
 *
 * DATABASE_URL doit pointer sur la branche visée (dev, jamais la prod sans
 * validation de Mathieu). Le `.env` de la racine pointe vers la prod : voir
 * docs/INGEST.md.
 */
import { logger } from './logger.js';
import { runAnFullRestore } from './run-an-full-restore.js';

const dryRun = process.argv.slice(2).includes('--dry-run');

runAnFullRestore({ dryRun })
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    logger.error(`Restauration AN de officials.full failed: ${error}`);
    process.exit(1);
  });
