/**
 * Point d'entrée CLI des places des sénateurs dans l'hémicycle (#511, PR 2).
 *
 * Commandes :
 *   yarn --cwd packages/ingest ingest:senat:seats --dry-run   # lit, compte, n'écrit rien
 *   yarn --cwd packages/ingest ingest:senat:seats             # écrit dans senate_seats
 *
 * Convention du package : ce fichier ne fait que lire les arguments et lancer
 * runSenatSeats (run-senat-seats.ts). Non branché dans le DAG Dagu.
 */
import { logger } from './logger.js';
import { runSenatSeats } from './run-senat-seats.js';

const dryRun = process.argv.includes('--dry-run');

runSenatSeats({ dryRun }).catch((error) => {
  logger.error(
    `Fatal error: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
});
