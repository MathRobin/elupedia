/**
 * Point d'entrée CLI de l'audit des homonymes sur les mandats sénateur (#609).
 * Lecture seule sur la base : aucune écriture en base.
 *
 * Commandes :
 *   DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes
 *   DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes --list <fichier hors dépôt>
 *
 * DATABASE_URL doit être passée explicitement : le .env de la racine pointe
 * vers la prod, cette commande ne le charge pas. `--list <fichier>` écrit la
 * liste des fiches sur clé partagée dans ce fichier (neuf, hors du dépôt) ; la
 * sortie standard ne porte que les logs. La liste contient des noms : elle ne
 * va jamais dans le dépôt ni dans un ticket.
 *
 * Convention du package : ce fichier ne fait que lire les arguments et lancer
 * runSenatAuditHomonyms (run-senat-audit-homonymes.ts).
 */
import { logger } from './logger.js';
import { runSenatAuditHomonyms } from './run-senat-audit-homonymes.js';

function listFileArg(argv: string[]): string | undefined {
  const index = argv.indexOf('--list');
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error('--list demande un chemin de fichier hors du dépôt.');
  }
  return value;
}

let listFile: string | undefined;
try {
  listFile = listFileArg(process.argv);
} catch (error) {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

runSenatAuditHomonyms({ listFile }).catch((error) => {
  logger.error(
    `Fatal error: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
});
