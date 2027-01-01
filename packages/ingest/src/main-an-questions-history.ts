/**
 * Point d'entrée CLI de l'ingestion one-shot des questions des législatures
 * AN passées (14 à 16, 2012-2024).
 *
 * Commande : `yarn --cwd packages/ingest ingest:an:questions-history [14 15 16] [--dry-run]`
 *   (sans législature : toutes ; `--dry-run` télécharge et parse sans écrire)
 *
 * Convention du package : parse les arguments, lance run-an-questions-history.ts
 * et fixe le code de sortie (1 si une législature a échoué). Pas de rapport de
 * changements : ce n'est pas une passe planifiée.
 */
import { logger } from './logger.js';
import { exitCodeFor } from './run-helpers.js';
import { runAnQuestionsHistory } from './run-an-questions-history.js';
import { HISTORICAL_QUESTIONS_LEGISLATURES } from './sources/an-activite.js';

const args = process.argv.slice(2);

if (args.includes('--help')) {
  logger.info(
    `Usage : ingest:an:questions-history [${HISTORICAL_QUESTIONS_LEGISLATURES.join(' ')}] [--dry-run]`,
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

runAnQuestionsHistory({
  legislatures: legislatures.length > 0 ? legislatures : undefined,
  dryRun,
})
  .then((results) => {
    process.exit(exitCodeFor(results));
  })
  .catch((error) => {
    logger.error(`Ingestion des questions AN historiques échouée : ${error}`);
    process.exit(1);
  });
