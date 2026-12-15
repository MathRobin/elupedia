/**
 * Point d'entrée CLI des propositions gouvernementales (#475) : dry-run seulement.
 * La production des propositions se fait dans l'étape `deputes` de `ingest:an`
 * (table `mandate_proposals`, aucune écriture dans `mandates`).
 *
 * Commande : `yarn --cwd packages/ingest ingest:an:gov-proposals --dry-run`
 *
 * Sans `--dry-run`, la commande sort en erreur sans rien faire. Lecture seule
 * de la base (DATABASE_URL), téléchargement du jeu AN. Logique dans
 * `run-an-gov-proposals.ts`.
 */
import { logger } from './logger.js';
import { runAnGovernmentProposalsDryRun } from './run-an-gov-proposals.js';

const argv = process.argv.slice(2);

if (!argv.includes('--dry-run')) {
  logger.error(
    'ingest:an:gov-proposals ne fait que le dry-run : ajouter --dry-run. Les propositions sont écrites par ingest:an --only deputes.',
  );
  process.exit(1);
}

runAnGovernmentProposalsDryRun()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    logger.error(`Dry-run propositions gouvernementales failed: ${error}`);
    process.exit(1);
  });
