/**
 * Point d'entrée CLI du verdict d'un DAG d'ingestion (#763) : étape finale des
 * `dagu-dags/ingest-*.yaml`, après le rebuild du site.
 *
 * Commande : `yarn --cwd packages/ingest dagu:verdict <nom-etape> [<nom-etape>…]`
 *
 * Lit le suivi du run (packages/ingest/.dagu-steps/<DAG_RUN_ID>, écrit par
 * scripts/dagu-step.sh) et sort en 1 si une des étapes nommées a échoué ou
 * n'a pas été notée. Le fichier de suivi est supprimé dans tous les cas.
 * Logique dans utils/dagu-steps.ts.
 */
import { logger } from './logger.js';
import {
  currentDagRunId,
  failingSteps,
  readStepRecords,
  removeStepsFile,
  stepsFileFor,
} from './utils/dagu-steps.js';

const expected = process.argv.slice(2);
if (expected.length === 0) {
  logger.error('Usage : dagu:verdict <nom-etape> [<nom-etape>…]');
  process.exit(2);
}

const runId = currentDagRunId();
const file = stepsFileFor(runId);
const records = readStepRecords(file);
const failing = failingSteps(expected, records);
removeStepsFile(file);

if (failing.length > 0) {
  logger.error(
    `Ingestion en échec : étape(s) en erreur ou non notée(s) : ${failing.join(', ')}`,
  );
  process.exit(1);
}

logger.info(`Ingestion : ${expected.length} étape(s) réussie(s)`);
process.exit(0);
