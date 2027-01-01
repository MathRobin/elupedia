/**
 * Rebuild du site après une ingestion : les pages statiques (accueil,
 * annuaire, votes…) sont figées au build Vercel, et sans ce déclencheur elles
 * ne se rafraîchissaient qu'au merge suivant. Chaque DAG d'ingestion termine
 * par `yarn --cwd packages/ingest rebuild:site --report <fichier>…` : si l'un
 * des rapports de run cités dit `hasChanges`, on lance le workflow GitHub
 * `rebuild-site.yml` (workflow_dispatch sur `main`) via l'API de dispatch,
 * avec le jeton `GITHUB_REBUILD_TOKEN` lu dans le `.env` de la machine Dagu.
 * Le workflow déploie la production ; le projet Vercel n'est pas connecté à Git.
 *
 * Rapport absent ou d'un autre run (#763) : seul un rapport écrit par le run
 * courant (même DAG_RUN_ID) compte. Un main qui plante avant d'écrire son
 * rapport laisse sinon celui de la passe précédente sur le disque, et un
 * rapport « avec changements » périmé déclencherait un rebuild à tort.
 *
 * Garde-fous : plusieurs DAGs peuvent finir à quelques minutes d'écart, et un
 * build Vercel dure plusieurs minutes ; un fichier d'état mémorise le dernier
 * déclenchement et on n'en refait pas un avant MIN_INTERVAL_MINUTES. Un jeton
 * absent, un rapport illisible ou un échec réseau sont logués, jamais levés :
 * l'ingestion a réussi, ce n'est pas à elle d'échouer pour un rebuild. Le
 * jeton n'est jamais écrit dans un log ni dans le fichier d'état.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { logger } from '../logger.js';
import type { ChangeReport } from './change-detector.js';
import { currentDagRunId } from './dagu-steps.js';

/** Délai minimal entre deux déclenchements (un build Vercel dure ~5 min). */
export const MIN_INTERVAL_MINUTES = 20;

/** Fichier d'état, relatif au cwd du script (packages/ingest), ignoré par git. */
export const STATE_FILE = '.rebuild-site-state.json';

/** Dépôt et workflow de reconstruction (.github/workflows/rebuild-site.yml). */
export const GITHUB_REPO = 'MathRobin/elupedia';
export const REBUILD_WORKFLOW = 'rebuild-site.yml';
/** Branche du dispatch : le workflow refuse de déployer autre chose que main. */
export const REBUILD_REF = 'main';

interface RebuildState {
  lastTriggeredAt: string;
}

export type RebuildOutcome =
  'triggered' | 'no_changes' | 'throttled' | 'no_token' | 'failed';

/** Lit un rapport de run ; null s'il manque ou n'est pas du JSON. */
export function readChangeReport(path: string): ChangeReport | null {
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as ChangeReport;
  } catch {
    return null;
  }
}

/**
 * Décide s'il faut déclencher : au moins un rapport avec des changements, et
 * pas de déclenchement depuis moins de `minIntervalMinutes`. Fonction pure.
 */
export function shouldTriggerRebuild(
  reports: (ChangeReport | null)[],
  lastTriggeredAt: Date | null,
  now: Date,
  minIntervalMinutes = MIN_INTERVAL_MINUTES,
): 'triggered' | 'no_changes' | 'throttled' {
  if (!reports.some((report) => report?.hasChanges)) return 'no_changes';
  if (
    lastTriggeredAt &&
    now.getTime() - lastTriggeredAt.getTime() < minIntervalMinutes * 60_000
  ) {
    return 'throttled';
  }
  return 'triggered';
}

function readState(stateFile: string): Date | null {
  if (!existsSync(stateFile)) return null;
  try {
    const state = JSON.parse(readFileSync(stateFile, 'utf-8')) as RebuildState;
    const date = new Date(state.lastTriggeredAt);
    return Number.isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

/**
 * Point d'entrée : lit les rapports, décide, lance le workflow de rebuild,
 * mémorise la date. Retourne l'issue pour le log et les tests.
 */
export async function triggerSiteRebuild(options: {
  reportFiles: string[];
  token: string | undefined;
  fetchFn?: typeof fetch;
  stateFile?: string;
  now?: Date;
  /** Identifiant du run attendu dans les rapports ; par défaut DAG_RUN_ID. */
  runId?: string | null;
}): Promise<RebuildOutcome> {
  const {
    reportFiles,
    token,
    fetchFn = fetch,
    stateFile = STATE_FILE,
    now = new Date(),
  } = options;
  const expectedRunId =
    options.runId !== undefined ? options.runId : currentDagRunId();

  const reports = reportFiles.map((file) => {
    const report = readChangeReport(file);
    if (!report) {
      logger.warn(`  Rapport illisible ou absent : ${file}`);
      return null;
    }
    if (expectedRunId !== null && report.runId !== expectedRunId) {
      logger.warn(
        `  Rapport d'un autre run (${report.runId ?? 'sans identifiant'}), ignoré : ${file}`,
      );
      return null;
    }
    return report;
  });
  const decision = shouldTriggerRebuild(reports, readState(stateFile), now);
  if (decision === 'no_changes') {
    logger.info(
      'Rebuild du site : aucun changement dans les rapports, rien à faire',
    );
    return decision;
  }
  if (decision === 'throttled') {
    logger.info(
      `Rebuild du site : un déclenchement date de moins de ${MIN_INTERVAL_MINUTES} min, on laisse le build en cours`,
    );
    return decision;
  }
  if (!token) {
    logger.warn(
      'Rebuild du site : GITHUB_REBUILD_TOKEN absent, pas de déclenchement (voir .env.example)',
    );
    return 'no_token';
  }

  const url = `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${REBUILD_WORKFLOW}/dispatches`;
  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ ref: REBUILD_REF }),
    });
    if (!response.ok) {
      logger.error(
        `Rebuild du site : le dispatch GitHub répond ${response.status} (jeton, droits Actions ou workflow absent sur ${REBUILD_REF})`,
      );
      return 'failed';
    }
  } catch (error) {
    logger.error(
      `Rebuild du site : appel de l'API GitHub impossible (${error})`,
    );
    return 'failed';
  }
  writeFileSync(
    stateFile,
    JSON.stringify({
      lastTriggeredAt: now.toISOString(),
    } satisfies RebuildState),
  );
  logger.info('Rebuild du site : workflow rebuild-site lancé sur GitHub');
  return 'triggered';
}
