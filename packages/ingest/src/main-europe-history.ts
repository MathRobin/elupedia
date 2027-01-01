/**
 * Point d'entrée CLI de l'ingestion one-shot des votes des législatures
 * européennes passées (8 : fichiers RCV ; 9 : API des décisions).
 *
 * Commande : `yarn --cwd packages/ingest ingest:europe:history [8 9] [--dry-run]`
 *   (sans législature : toutes celles prises en charge ; `--dry-run` n'écrit
 *   rien et n'ouvre pas la base ; pour la 8, il lit tous les fichiers RCV et
 *   journalise le rapport de correspondance des MepId)
 *
 * Convention du package : parse les arguments, lance run-europe-history.ts et
 * fixe le code de sortie (1 si une étape a échoué). Pas de rapport de
 * changements : ce n'est pas une passe planifiée.
 */
import { logger } from './logger.js';
import { exitCodeFor } from './run-helpers.js';
import { runEuropeHistory } from './run-europe-history.js';
import { HISTORICAL_EUROPARL_LEGISLATURES } from './sources/parlement-europeen.js';

const args = process.argv.slice(2);

if (args.includes('--help')) {
  logger.info(
    `Usage : ingest:europe:history [${HISTORICAL_EUROPARL_LEGISLATURES.join(' ')}] [--dry-run]`,
  );
  process.exit(0);
}

const dryRun = args.includes('--dry-run');
const positional = args.filter((arg) => !arg.startsWith('--'));
const legislatures = positional.map((arg) => parseInt(arg, 10));
if (legislatures.some((legislature) => Number.isNaN(legislature))) {
  logger.error(`Législature invalide : ${positional.join(' ')}`);
  process.exit(1);
}

runEuropeHistory({
  legislatures: legislatures.length > 0 ? legislatures : undefined,
  dryRun,
})
  .then((results) => {
    process.exit(exitCodeFor(results));
  })
  .catch((error) => {
    logger.error(`Ingestion des votes PE historiques échouée : ${error}`);
    process.exit(1);
  });
