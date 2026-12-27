/**
 * Point d'entrée CLI de l'audit des homonymes sur les mandats sénateur (#609).
 * Lecture seule : aucune écriture en base.
 *
 * Commandes :
 *   DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes
 *   DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes --list > <fichier hors dépôt>
 *
 * DATABASE_URL doit être passée explicitement : le .env de la racine pointe
 * vers la prod, cette commande ne le charge pas. La liste (--list) contient
 * des noms : elle ne va jamais dans le dépôt ni dans un ticket.
 *
 * Convention du package : ce fichier ne fait que lire les arguments et lancer
 * runSenatAuditHomonyms (run-senat-audit-homonymes.ts).
 */
import { logger } from './logger.js';
import { runSenatAuditHomonyms } from './run-senat-audit-homonymes.js';

const list = process.argv.includes('--list');

if (!process.env.DATABASE_URL) {
  logger.error(
    "DATABASE_URL absente de l'environnement : commande non lancée.",
  );
  process.exit(1);
}

runSenatAuditHomonyms({ list }).catch((error) => {
  logger.error(
    `Fatal error: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
});
