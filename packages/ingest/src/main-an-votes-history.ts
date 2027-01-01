/**
 * Point d'entrée CLI de l'ingestion one-shot des scrutins des législatures
 * AN passées (14 à 16, 2012-2024).
 *
 * Commande : `yarn --cwd packages/ingest ingest:an:votes-history [14 15 16] [--dry-run]`
 *   (sans législature : toutes ; `--dry-run` télécharge et parse sans écrire)
 *
 * Convention du package : parse les arguments, lance run-an-votes-history.ts
 * et fixe le code de sortie (1 si une législature a échoué). Pas de rapport
 * de changements : ce n'est pas une passe planifiée.
 */
import { logger } from './logger.js';
import { exitCodeFor } from './run-helpers.js';
import { runAnVotesHistory } from './run-an-votes-history.js';
import { HISTORICAL_LEGISLATURES } from './sources/an-scrutins.js';

const args = process.argv.slice(2);

if (args.includes('--help')) {
  logger.info(
    `Usage : ingest:an:votes-history [${HISTORICAL_LEGISLATURES.join(' ')}] [--dry-run]`,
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

runAnVotesHistory({
  legislatures: legislatures.length > 0 ? legislatures : undefined,
  dryRun,
})
  .then((results) => {
    process.exit(exitCodeFor(results));
  })
  .catch((error) => {
    logger.error(`Ingestion des scrutins AN historiques échouée : ${error}`);
    process.exit(1);
  });
