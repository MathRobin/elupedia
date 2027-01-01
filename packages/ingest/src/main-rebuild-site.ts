/**
 * Point d'entrée CLI du rebuild conditionnel du site (utils/deploy-hook.ts).
 *
 * Commande : `yarn --cwd packages/ingest rebuild:site --report ingest-report-an.json [--report …]`
 *
 * Étape finale des DAGs d'ingestion (dagu-dags/ingest-*.yaml) : lance le
 * workflow GitHub `rebuild-site.yml` (dispatch sur main) si l'un des rapports
 * cités a des changements. Ne lit pas la base. `GITHUB_REBUILD_TOKEN` est lu
 * via `envValue` : un DAG qui la déclare sans qu'elle soit au `.env` exporte le
 * gabarit `${GITHUB_REBUILD_TOKEN}`, à traiter comme une variable absente
 * (avertissement, pas d'échec).
 * Code de sortie 0 dans tous les cas sauf échec (appel à l'API GitHub, ou état
 * du rebuild inaccessible : verrou non obtenu, fichier non écrit) :
 * un rebuild manqué doit se voir dans Dagu, sans invalider l'ingestion déjà
 * faite (étape séparée).
 */
import { parseArgs } from 'node:util';
import { logger } from './logger.js';
import { triggerSiteRebuild } from './utils/deploy-hook.js';
import { envValue } from '@elupedia/shared';

const { values } = parseArgs({
  options: { report: { type: 'string', multiple: true } },
});
const reportFiles = values.report ?? [];
if (reportFiles.length === 0) {
  logger.error(
    'Usage : rebuild:site --report <ingest-report-*.json> [--report …]',
  );
  process.exit(1);
}

triggerSiteRebuild({
  reportFiles,
  token: envValue('GITHUB_REBUILD_TOKEN'),
})
  .then((outcome) => process.exit(outcome === 'failed' ? 1 : 0))
  .catch((error) => {
    logger.error(`Rebuild du site failed: ${error}`);
    process.exit(1);
  });
