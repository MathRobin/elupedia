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
 * Garde-fous (#764) : plusieurs DAGs peuvent finir à quelques minutes d'écart,
 * et un build Vercel dure plusieurs minutes. Un déclenchement date de moins de
 * MIN_INTERVAL_MINUTES : la demande n'est pas perdue, elle reste en attente
 * (`pendingSince` dans le fichier d'état, utils/rebuild-state.ts). Elle est
 * exécutée par `flushPendingRebuild`, lancé par le DAG planifié
 * `rebuild-site-pending` (voir docs/INGESTION-SCHEDULE.md). Plusieurs demandes
 * donnent un seul dispatch : l'attente est un booléen. Une demande n'est posée
 * que par un rapport avec `hasChanges`. Un dispatch refusé, un réseau coupé ou
 * un jeton absent laissent la demande en attente.
 *
 * Un jeton absent, un rapport illisible ou un échec réseau sont logués, jamais
 * levés. Le code de sortie de la CLI de reprise est fixé par pendingExitCode.
 * Le jeton n'est jamais écrit dans un log ni dans le fichier d'état.
 *
 * Appelé par : main-rebuild-site.ts (triggerSiteRebuild) et
 * main-rebuild-site-pending.ts (flushPendingRebuild).
 */
import { readFileSync } from 'node:fs';
import { logger } from '../logger.js';
import type { ChangeReport } from './change-detector.js';
import { currentDagRunId } from './dagu-steps.js';
import {
  readRebuildState,
  withRebuildLock,
  writeRebuildState,
  type RebuildState,
} from './rebuild-state.js';

/** Délai minimal entre deux déclenchements (un build Vercel dure ~5 min). */
export const MIN_INTERVAL_MINUTES = 20;

/** Fichier d'état, relatif au cwd du script (packages/ingest), ignoré par git. */
export const STATE_FILE = '.rebuild-site-state.json';

/** Dépôt et workflow de reconstruction (.github/workflows/rebuild-site.yml). */
export const GITHUB_REPO = 'MathRobin/elupedia';
export const REBUILD_WORKFLOW = 'rebuild-site.yml';
/** Branche du dispatch : le workflow refuse de déployer autre chose que main. */
export const REBUILD_REF = 'main';
/** Délai maximal d'un appel à l'API GitHub. */
const DISPATCH_TIMEOUT_MS = 30_000;

/** Sous-ensemble de fetch utilisé ici (permet de passer un mock). */
type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number }>;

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
 * Décide quoi faire : rien sans demande en attente, rien avant le délai
 * minimal depuis le dernier déclenchement, sinon déclencher. Fonction pure.
 */
export function shouldTriggerRebuild(
  pending: boolean,
  lastTriggeredAt: Date | null,
  now: Date,
  minIntervalMinutes = MIN_INTERVAL_MINUTES,
): 'triggered' | 'no_changes' | 'throttled' {
  if (!pending) return 'no_changes';
  if (
    lastTriggeredAt &&
    now.getTime() - lastTriggeredAt.getTime() < minIntervalMinutes * 60_000
  ) {
    return 'throttled';
  }
  return 'triggered';
}

/** Date du dernier déclenchement lue dans l'état, null si absente. */
function lastTriggeredOf(state: RebuildState): Date | null {
  return state.lastTriggeredAt ? new Date(state.lastTriggeredAt) : null;
}

interface RequestOptions {
  /** Vrai si un rapport de ce run annonce des changements. */
  hasNewChanges: boolean;
  token: string | undefined;
  fetchFn: FetchLike;
  stateFile: string;
  now: Date;
}

/**
 * Cœur commun : sous verrou, pose la demande si elle est nouvelle, puis
 * déclenche ou laisse en attente. Ne lève pas : un échec de verrou est
 * rendu comme `failed`.
 */
async function requestRebuild(
  options: RequestOptions,
): Promise<RebuildOutcome> {
  const { hasNewChanges, token, fetchFn, stateFile, now } = options;
  try {
    return await withRebuildLock(stateFile, async () => {
      const state = readRebuildState(stateFile);
      const pending = state.pendingSince !== undefined || hasNewChanges;
      const decision = shouldTriggerRebuild(
        pending,
        lastTriggeredOf(state),
        now,
      );

      if (decision === 'no_changes') {
        logger.info(
          'Rebuild du site : aucun changement à publier, rien à faire',
        );
        return decision;
      }

      const markPending = () => {
        if (state.pendingSince === undefined) {
          writeRebuildState(stateFile, {
            ...state,
            pendingSince: now.toISOString(),
          });
        }
      };

      if (decision === 'throttled') {
        markPending();
        logger.info(
          `Rebuild du site : un déclenchement date de moins de ${MIN_INTERVAL_MINUTES} min, demande mise en attente (exécutée par rebuild-site-pending)`,
        );
        return decision;
      }

      if (!token) {
        markPending();
        logger.warn(
          'Rebuild du site : GITHUB_REBUILD_TOKEN absent, pas de déclenchement, demande en attente (voir .env.example)',
        );
        return 'no_token';
      }

      const dispatched = await dispatchRebuild(token, fetchFn);
      if (!dispatched) {
        markPending();
        return 'failed';
      }
      writeRebuildState(stateFile, { lastTriggeredAt: now.toISOString() });
      logger.info('Rebuild du site : workflow rebuild-site lancé sur GitHub');
      return 'triggered';
    });
  } catch (error) {
    logger.error(`Rebuild du site : état du rebuild inaccessible (${error})`);
    return 'failed';
  }
}

/**
 * Appel de l'API de dispatch. Retourne false (et logue le statut, jamais le
 * jeton) sur un refus ou un échec réseau.
 */
async function dispatchRebuild(
  token: string,
  fetchFn: FetchLike,
): Promise<boolean> {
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
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.error(
        `Rebuild du site : le dispatch GitHub répond ${response.status} (jeton, droits Actions ou workflow absent sur ${REBUILD_REF})`,
      );
      return false;
    }
    return true;
  } catch (error) {
    logger.error(
      `Rebuild du site : appel de l'API GitHub impossible (${error})`,
    );
    return false;
  }
}

/**
 * Point d'entrée de `rebuild:site` : lit les rapports du run courant, pose la
 * demande si l'un annonce des changements, puis déclenche ou met en attente.
 */
export async function triggerSiteRebuild(options: {
  reportFiles: string[];
  token: string | undefined;
  fetchFn?: FetchLike;
  stateFile?: string;
  now?: Date;
  /** Identifiant du run attendu dans les rapports ; par défaut DAG_RUN_ID. */
  runId?: string | null;
}): Promise<RebuildOutcome> {
  const expectedRunId =
    options.runId !== undefined ? options.runId : currentDagRunId();

  const reports = options.reportFiles.map((file) => {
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

  return requestRebuild({
    hasNewChanges: reports.some((report) => report?.hasChanges === true),
    token: options.token,
    fetchFn: options.fetchFn ?? fetch,
    stateFile: options.stateFile ?? STATE_FILE,
    now: options.now ?? new Date(),
  });
}

/**
 * Point d'entrée de `rebuild:site:pending` (DAG planifié) : exécute la demande
 * en attente si le délai est passé. Sans demande, ne fait aucun appel réseau.
 */
export async function flushPendingRebuild(options: {
  token: string | undefined;
  fetchFn?: FetchLike;
  stateFile?: string;
  now?: Date;
}): Promise<RebuildOutcome> {
  return requestRebuild({
    hasNewChanges: false,
    token: options.token,
    fetchFn: options.fetchFn ?? fetch,
    stateFile: options.stateFile ?? STATE_FILE,
    now: options.now ?? new Date(),
  });
}

/**
 * Code de sortie de `rebuild:site:pending` (#763 : un échec doit se voir dans
 * Dagu). Une demande échue qui ne peut pas partir (jeton absent, refus ou
 * réseau coupé) sort en 1 et reste en attente pour la passe suivante. Pas de
 * demande, ou demande pas encore échue : 0.
 */
export function pendingExitCode(outcome: RebuildOutcome): number {
  return outcome === 'no_token' || outcome === 'failed' ? 1 : 0;
}
