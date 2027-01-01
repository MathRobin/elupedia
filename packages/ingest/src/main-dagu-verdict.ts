/**
 * Point d'entrée CLI du verdict d'un DAG d'ingestion (#763) : étape finale des
 * `dagu-dags/ingest-*.yaml`, après le rebuild du site.
 *
 * Commande : `yarn --cwd packages/ingest dagu:verdict <nom-etape> [<nom-etape>…]`
 *
 * Lit le suivi du run (packages/ingest/.dagu-steps/<DAG_RUN_ID>, écrit par
 * scripts/dagu-step.sh) et sort en 1 si une des étapes nommées a échoué ou
 * n'a pas été notée. Sans DAG_RUN_ID (lancement à la main), sort en 2.
 * Le fichier de suivi n'est pas supprimé : un retry Dagu garde le même
 * DAG_RUN_ID et doit retrouver les codes déjà notés. Les fichiers de plus de
 * 7 jours (runs interrompus) sont purgés au passage. Logique dans
 * utils/dagu-steps.ts.
 */
import { logger } from './logger.js';
import {
  currentDagRunId,
  failingSteps,
  purgeStaleStepsFiles,
  readStepRecords,
  stepsFileFor,
} from './utils/dagu-steps.js';

const expected = process.argv.slice(2);
if (expected.length === 0) {
  logger.error('Usage : dagu:verdict <nom-etape> [<nom-etape>…]');
  process.exit(2);
}

try {
  const purged = purgeStaleStepsFiles();
  if (purged > 0)
    logger.info(`Suivi : ${purged} fichier(s) orphelin(s) purgé(s)`);
} catch (error) {
  // La purge ne doit pas changer le verdict : un échec est seulement signalé.
  logger.warn(`Purge du suivi impossible : ${error}`);
}

// Hors Dagu, le suivi « manuel » est partagé par tous les lancements à la main :
// un verdict y serait décidé sur des codes anciens. Il n'a de sens que dans un run.
const runId = currentDagRunId();
if (runId === null) {
  logger.error(
    'dagu:verdict ne se lance que dans un DAG-run Dagu (DAG_RUN_ID absent)',
  );
  process.exit(2);
}
const records = readStepRecords(stepsFileFor(runId));
const failing = failingSteps(expected, records);

if (failing.length > 0) {
  logger.error(
    `Ingestion en échec : étape(s) en erreur ou non notée(s) : ${failing.join(', ')}`,
  );
  process.exit(1);
}

logger.info(`Ingestion : ${expected.length} étape(s) réussie(s)`);
process.exit(0);
