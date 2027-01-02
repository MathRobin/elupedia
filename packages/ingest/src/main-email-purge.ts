/**
 * Point d'entrée CLI de `ingest:email:purge` : purge des inscriptions e-mail
 * (alerte parrainages, liste d'attente) selon les durées de conservation
 * décidées par Mathieu (M32T4, #658). Lancée à la main, pas de DAG pour l'instant.
 * Sans `--alerte-last-send`, aucune alerte n'est purgée.
 *
 * Commande : `yarn --cwd packages/ingest ingest:email:purge [--dry-run] [--alerte-last-send AAAA-MM-JJ] [--announced AAAA-MM-JJ] [--abandoned]`
 *
 * Ne charge pas le `.env` racine (il pointe vers la production) : DATABASE_URL
 * doit venir de l'environnement. Code de sortie 1 sur erreur de base ou d'option.
 */
import { logger } from './logger.js';
import {
  EMAIL_PURGE_USAGE,
  parseEmailPurgeArgs,
  runEmailPurge,
} from './run-email-purge.js';

if (!process.env.DATABASE_URL) {
  logger.error("DATABASE_URL absente de l'environnement");
  process.exit(1);
}

let args;
try {
  args = parseEmailPurgeArgs(process.argv.slice(2));
} catch (error) {
  logger.error(String(error));
  logger.info(EMAIL_PURGE_USAGE);
  process.exit(1);
}

runEmailPurge(args)
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Purge des inscriptions e-mail failed: ${error}`);
    process.exit(1);
  });
