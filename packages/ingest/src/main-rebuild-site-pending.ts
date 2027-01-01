/**
 * Point d'entrée CLI de la reprise du rebuild du site (#764) :
 * `yarn --cwd packages/ingest rebuild:site:pending`.
 *
 * Lancé toutes les 20 min par dagu-dags/rebuild-site-pending.yaml. Exécute la
 * demande de reconstruction mise en attente par `rebuild:site` quand le délai
 * minimal est passé (utils/deploy-hook.ts, flushPendingRebuild). Sans demande
 * en attente, ou pas encore échue : code 0, aucun appel réseau. Une demande
 * échue qui ne peut pas partir (jeton absent, dispatch refusé) : code 1, la
 * demande reste en attente (pendingExitCode). `GITHUB_REBUILD_TOKEN` est lu via
 * `envValue`, comme pour `rebuild:site`.
 */
import { logger } from './logger.js';
import { flushPendingRebuild, pendingExitCode } from './utils/deploy-hook.js';
import { envValue } from '@elupedia/shared';

flushPendingRebuild({ token: envValue('GITHUB_REBUILD_TOKEN') })
  .then((outcome) => process.exit(pendingExitCode(outcome)))
  .catch((error) => {
    logger.error(`Reprise du rebuild du site failed: ${error}`);
    process.exit(1);
  });
