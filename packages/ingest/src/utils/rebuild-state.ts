/**
 * État du rebuild du site (#764) : fichier `.rebuild-site-state.json` (dans
 * packages/ingest, ignoré par git) lu et écrit par utils/deploy-hook.ts.
 *
 * Écritures concurrentes possibles : deux DAG d'ingestion finissent à quelques
 * minutes d'écart, et le DAG `rebuild-site-pending` tourne toutes les 20 min.
 * Protections :
 * - écriture atomique : JSON écrit dans un fichier temporaire unique, puis
 *   renommé (atomique sur le même système de fichiers) ;
 * - verrou `<fichier>.lock`, créé en O_EXCL et portant l'identifiant de son
 *   propriétaire. Seul le propriétaire le retire (releaseIfOwner) ;
 * - verrou périmé (mtime plus vieux que STALE_LOCK_MS : processus tué) : retiré
 *   sous un second verrou de péremption `<fichier>.lock.reap`, créé en O_EXCL,
 *   lui aussi périmé après REAP_STALE_MS. Sous ce verrou, le verrou est relu
 *   avant retrait : un verrou frais créé entre-temps par un successeur n'est
 *   jamais retiré. Un seul processus peut donc reprendre un verrou périmé.
 *   Limite connue : un propriétaire très lent (plus de STALE_LOCK_MS, bien
 *   au-delà des 30 s d'un appel GitHub) peut encore relâcher un verrou repris.
 * - une disparition du fichier entre deux appels (ENOENT) relance simplement
 *   la boucle, jamais une erreur.
 * Limites connues, sans conséquence réelle relevée : un arrêt entre le dispatch
 * et l'écriture de l'état laisse `pendingSince` : la passe suivante redispatche
 * (rebuild en double, sans dégât). Un verrou tenu plus de 120 s fait échouer la
 * demande (`failed`) sans la noter : le dispatch est borné à 30 s, donc seul un
 * processus suspendu y arrive.
 *
 * Appelé par : deploy-hook.ts (triggerSiteRebuild, flushPendingRebuild).
 * Piège : `pendingSince` absent = aucune demande en attente. Ne jamais écrire
 * de jeton dans ce fichier.
 */
import { randomUUID } from 'node:crypto';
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
  writeSync,
} from 'node:fs';
import { logger } from '../logger.js';

/** Un verrou plus vieux que ce délai vient d'un processus mort. */
export const STALE_LOCK_MS = 10 * 60_000;
/** Un verrou de péremption plus vieux que ce délai vient d'un reaper mort. */
const STALE_REAP_MS = 30_000;
/** Attente maximale d'un verrou tenu par un autre processus. */
export const WAIT_LOCK_MS = 120_000;
const POLL_LOCK_MS = 200;

export interface RebuildState {
  /** Dernier déclenchement réussi (ISO). */
  lastTriggeredAt?: string;
  /** Première demande non exécutée (ISO) : présence = reconstruction en attente. */
  pendingSince?: string;
}

/** Lit l'état ; absent = vide. Illisible : vide, avec un avertissement dans le journal. */
export function readRebuildState(stateFile: string): RebuildState {
  if (!existsSync(stateFile)) return {};
  try {
    const raw = JSON.parse(readFileSync(stateFile, 'utf-8')) as RebuildState;
    const state: RebuildState = {};
    if (isValidDate(raw.lastTriggeredAt))
      state.lastTriggeredAt = raw.lastTriggeredAt;
    if (isValidDate(raw.pendingSince)) state.pendingSince = raw.pendingSince;
    return state;
  } catch (error) {
    logger.warn(
      `Rebuild du site : fichier d'état illisible, traité comme vide (${stateFile} : ${error})`,
    );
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
  const tmp = `${stateFile}.${process.pid}.${randomUUID()}.tmp`;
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

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

/** Crée `file` en O_EXCL avec `owner` pour contenu. False si déjà présent. */
function tryCreate(file: string, owner: string): boolean {
  let fd: number;
  try {
    fd = openSync(file, 'wx');
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return false;
    throw error;
  }
  try {
    writeSync(fd, owner);
  } finally {
    closeSync(fd);
  }
  return true;
}

/** mtime du fichier, null s'il a disparu. */
function mtimeOf(file: string): number | null {
  try {
    return statSync(file).mtimeMs;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return null;
    throw error;
  }
}

/** Contenu du fichier (identifiant du propriétaire), null s'il a disparu. */
function ownerOf(file: string): string | null {
  try {
    return readFileSync(file, 'utf-8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return null;
    throw error;
  }
}

/** Retire `file` seulement s'il appartient à `owner`. */
function releaseIfOwner(file: string, owner: string): void {
  if (ownerOf(file) !== owner) return;
  try {
    unlinkSync(file);
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error;
  }
}

/**
 * Retire le verrou `lockFile` s'il est toujours périmé. Un seul reaper à la
 * fois (verrou `.reap`) ; les autres ne font rien et réessaieront.
 */
function reapStale(lockFile: string, staleMs: number): void {
  const reapFile = `${lockFile}.reap`;
  const reaper = `${process.pid}:${randomUUID()}`;
  if (!tryCreate(reapFile, reaper)) {
    const reapMtime = mtimeOf(reapFile);
    const reapOwner = ownerOf(reapFile);
    if (
      reapMtime !== null &&
      reapOwner !== null &&
      Date.now() - reapMtime > STALE_REAP_MS
    ) {
      releaseIfOwner(reapFile, reapOwner);
    }
    return;
  }
  try {
    const mtime = mtimeOf(lockFile);
    if (mtime !== null && Date.now() - mtime > staleMs) {
      const owner = ownerOf(lockFile);
      if (owner !== null) releaseIfOwner(lockFile, owner);
    }
  } finally {
    releaseIfOwner(reapFile, reaper);
  }
}

/**
 * Exécute `fn` sous verrou sur `stateFile`. Le verrou est libéré par son
 * propriétaire même si `fn` échoue. `waitMs` et `staleMs` sont paramétrables
 * pour les tests.
 */
export async function withRebuildLock<T>(
  stateFile: string,
  fn: () => Promise<T>,
  options: { waitMs?: number; staleMs?: number } = {},
): Promise<T> {
  const lockFile = `${stateFile}.lock`;
  const waitMs = options.waitMs ?? WAIT_LOCK_MS;
  const staleMs = options.staleMs ?? STALE_LOCK_MS;
  const owner = `${process.pid}:${randomUUID()}`;
  const started = Date.now();

  for (;;) {
    if (tryCreate(lockFile, owner)) break;
    const mtime = mtimeOf(lockFile);
    if (mtime === null) continue; // disparu entre les deux appels : on réessaie
    if (Date.now() - mtime > staleMs) reapStale(lockFile, staleMs);
    if (Date.now() - started > waitMs)
      throw new RebuildLockTimeoutError(lockFile);
    await new Promise((resolve) => setTimeout(resolve, POLL_LOCK_MS));
  }

  try {
    return await fn();
  } finally {
    releaseIfOwner(lockFile, owner);
  }
}
