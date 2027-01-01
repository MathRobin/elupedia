/**
 * État du rebuild du site (#764) : fichier `.rebuild-site-state.json` (dans
 * packages/ingest, ignoré par git) lu et écrit par utils/deploy-hook.ts.
 *
 * Deux écritures concurrentes possibles : deux DAG d'ingestion finissent à
 * quelques minutes d'écart, et le DAG `rebuild-site-pending` tourne toutes les
 * 10 min. D'où deux protections :
 * - écriture atomique : JSON écrit dans un fichier temporaire, puis renommé
 *   (un rename est atomique sur le même système de fichiers) ;
 * - verrou `<fichier>.lock`, créé en O_EXCL. Un verrou plus vieux que
 *   STALE_LOCK_MS (processus tué en cours de route) est retiré. Un verrou
 *   encore tenu est attendu jusqu'à WAIT_LOCK_MS, puis on abandonne : un appel
 *   GitHub dure au plus 30 s, donc l'attente ne devrait pas expirer.
 *
 * Appelé par : deploy-hook.ts (triggerSiteRebuild, flushPendingRebuild).
 * Piège : `pendingSince` absent = aucune demande en attente. Ne jamais
 * écrire de jeton dans ce fichier.
 */
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';

/** Un verrou plus vieux que ce délai vient d'un processus mort. */
export const STALE_LOCK_MS = 10 * 60_000;
/** Attente maximale d'un verrou tenu par un autre processus. */
export const WAIT_LOCK_MS = 120_000;
const POLL_LOCK_MS = 200;

export interface RebuildState {
  /** Dernier déclenchement réussi (ISO). */
  lastTriggeredAt?: string;
  /** Première demande non exécutée (ISO) : présence = reconstruction en attente. */
  pendingSince?: string;
}

/** Lit l'état ; fichier absent, illisible ou de date invalide = état vide. */
export function readRebuildState(stateFile: string): RebuildState {
  if (!existsSync(stateFile)) return {};
  try {
    const raw = JSON.parse(readFileSync(stateFile, 'utf-8')) as RebuildState;
    const state: RebuildState = {};
    if (isValidDate(raw.lastTriggeredAt))
      state.lastTriggeredAt = raw.lastTriggeredAt;
    if (isValidDate(raw.pendingSince)) state.pendingSince = raw.pendingSince;
    return state;
  } catch {
    return {};
  }
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(new Date(value).getTime());
}

/** Écrit l'état de façon atomique : jamais de fichier à moitié écrit. */
export function writeRebuildState(
  stateFile: string,
  state: RebuildState,
): void {
  const tmp = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(state));
    renameSync(tmp, stateFile);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

/** Levée quand le verrou reste tenu au-delà de l'attente. */
export class RebuildLockTimeoutError extends Error {
  constructor(lockFile: string) {
    super(`verrou du rebuild tenu trop longtemps (${lockFile})`);
    this.name = 'RebuildLockTimeoutError';
  }
}

/**
 * Exécute `fn` sous verrou sur `stateFile`. Le verrou est libéré même si `fn`
 * échoue. `waitMs` et `staleMs` sont paramétrables pour les tests.
 */
export async function withRebuildLock<T>(
  stateFile: string,
  fn: () => Promise<T>,
  options: { waitMs?: number; staleMs?: number } = {},
): Promise<T> {
  const lockFile = `${stateFile}.lock`;
  const waitMs = options.waitMs ?? WAIT_LOCK_MS;
  const staleMs = options.staleMs ?? STALE_LOCK_MS;
  const started = Date.now();

  for (;;) {
    try {
      closeSync(openSync(lockFile, 'wx'));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now() - statSync(lockFile).mtimeMs > staleMs) {
        rmSync(lockFile, { force: true });
        continue;
      }
      if (Date.now() - started > waitMs)
        throw new RebuildLockTimeoutError(lockFile);
      await new Promise((resolve) => setTimeout(resolve, POLL_LOCK_MS));
    }
  }

  try {
    return await fn();
  } finally {
    try {
      unlinkSync(lockFile);
    } catch {
      // déjà retiré (péremption par un autre processus) : rien à faire
    }
  }
}
