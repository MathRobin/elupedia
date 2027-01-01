/**
 * Point d'entrée CLI de `ingest:communes` : référentiel des communes tiré du
 * Code officiel géographique de l'Insee (#642). Commande annuelle lancée à la
 * main ; pas de DAG.
 *
 * Commande : `yarn --cwd packages/ingest ingest:communes [--millesime 2026] [--dir <dossier>] [--dry-run]`
 *
 * Ne charge pas le `.env` racine (il pointe vers la production) : DATABASE_URL
 * doit venir de l'environnement. Le fichier brut n'est pas conservé dans le
 * dépôt ; l'empreinte SHA-256 de chaque fichier est journalisée.
 *
 * Code de sortie : 0 si tout est passé, 1 sur erreur de format, de réseau ou
 * de base (aucune écriture partielle au-delà du lot en cours).
 */
import { logger } from './logger.js';
import { COMMUNES_USAGE, parseCommunesArgs } from './communes-args.js';
import { runCommunes } from './run-communes.js';

let args;
try {
  args = parseCommunesArgs(process.argv.slice(2));
} catch (error) {
  logger.error(String(error));
  logger.info(COMMUNES_USAGE);
  process.exit(1);
}

if ('help' in args && args.help) {
  logger.info(COMMUNES_USAGE);
  process.exit(0);
}

if (!process.env.DATABASE_URL) {
  logger.error("DATABASE_URL absente de l'environnement");
  process.exit(1);
}

runCommunes({
  millesime: args.millesime,
  dir: args.dir,
  dryRun: args.dryRun,
})
  .then((report) => {
    logger.info(JSON.stringify(report, null, 2));
    process.exit(0);
  })
  .catch((error) => {
    logger.error(`ingest:communes échoué : ${error}`);
    process.exit(1);
  });
