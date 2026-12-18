/**
 * Point d'entrée CLI des places des sénateurs dans l'hémicycle (#511, PR 2).
 *
 * Commandes :
 *   yarn --cwd packages/ingest ingest:senat:seats --dry-run   # lit, compte, n'écrit rien
 *   yarn --cwd packages/ingest ingest:senat:seats             # écrit dans senate_seats
 *   yarn --cwd packages/ingest ingest:senat:seats --accept-large-change   # renouvellement : plus de 20 et 10 % de suppressions
 *
 * Convention du package : ce fichier ne fait que lire les arguments et lancer
 * runSenatSeats (run-senat-seats.ts). Appelée par le DAG ingest-senat (mardi), sans
 * --accept-large-change.
 */
import { logger } from './logger.js';
import { runSenatSeats } from './run-senat-seats.js';

const dryRun = process.argv.includes('--dry-run');
const acceptLargeChange = process.argv.includes('--accept-large-change');

runSenatSeats({ dryRun, acceptLargeChange }).catch((error) => {
  logger.error(
    `Fatal error: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
});
