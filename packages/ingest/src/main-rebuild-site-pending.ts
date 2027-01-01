/**
 * Point d'entrée CLI de la reprise du rebuild du site (#764) :
 * `yarn --cwd packages/ingest rebuild:site:pending`.
 *
 * Lancé toutes les 10 min par dagu-dags/rebuild-site-pending.yaml. Exécute la
 * demande de reconstruction mise en attente par `rebuild:site` quand le délai
 * minimal est passé (utils/deploy-hook.ts, flushPendingRebuild). Sans demande
 * en attente, ne fait aucun appel réseau. Code 1 seulement si le dispatch GitHub
 * échoue (la demande reste en attente pour la prochaine passe) ; `GITHUB_REBUILD_TOKEN`
 * est lu via `envValue`, comme pour `rebuild:site`.
 */
import { logger } from './logger.js';
import { flushPendingRebuild } from './utils/deploy-hook.js';
import { envValue } from '@elupedia/shared';

flushPendingRebuild({ token: envValue('GITHUB_REBUILD_TOKEN') })
  .then((outcome) => process.exit(outcome === 'failed' ? 1 : 0))
  .catch((error) => {
    logger.error(`Reprise du rebuild du site failed: ${error}`);
    process.exit(1);
  });
