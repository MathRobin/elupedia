/**
 * Rejeu avec backoff exponentiel des appels fragiles (sources open data,
 * driver HTTP Neon). Utilisé par run-helpers.ts (autour de chaque étape
 * entière) et directement par les run-*.ts autour des fetchs.
 *
 * Délai = base × 2^(tentative − 1). La base vient, par ordre de priorité :
 * du `retryAfterMs` porté par l'erreur (une source qui a lu l'en-tête
 * Retry-After sait mieux que nous), puis de rateLimitBaseDelayMs si l'erreur
 * ressemble à un 429 (message contenant « 429 »), sinon de baseDelayMs. Les
 * messages de log sont testés par sous-chaîne (« retrying in Nms »,
 * « failed after N attempts »).
 *
 * Y vivent aussi RateLimitedError et parseRetryAfterMs, la lecture de
 * l'en-tête Retry-After : c'est la seule chose qu'une source ait besoin de
 * faire pour que le backoff ci-dessous cesse de deviner. Les deux étaient
 * dans sources/wikipedia.ts jusqu'au 03/12/2026, où ce fichier a été remplacé
 * par sources/wikidata-fr-articles.ts.
 */
import { logger } from '../logger.js';

export interface RetryOptions {
  /** Nombre total de tentatives, première incluse (défaut 3). */
  maxAttempts?: number;
  /** Délai avant la 2e tentative, doublé ensuite (défaut 1 s). */
  baseDelayMs?: number;
  /** Délai de base utilisé à la place de baseDelayMs quand l'erreur est un 429 (rate limit). */
  rateLimitBaseDelayMs?: number;
  /** Nom de la source, pour les logs uniquement. */
  source?: string;
}

function isRateLimitError(error: unknown): boolean {
  return error instanceof Error && /\b429\b/.test(error.message);
}

/**
 * Erreur qui porte le délai réclamé par la source (en-tête Retry-After).
 * Une source qui le lit évite à l'appelant de deviner son propre backoff.
 */
export interface RetryAfterError extends Error {
  retryAfterMs: number;
}

/** Délai demandé par l'erreur, ou null si elle n'en porte pas de valide. */
export function readRetryAfterMs(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const value = (error as Partial<RetryAfterError>).retryAfterMs;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

/**
 * Refus de débit d'une source HTTP (429), portant le délai qu'elle réclame.
 * `source` sert au message : « Wikidata », « Wikidata SPARQL »…
 */
export class RateLimitedError extends Error implements RetryAfterError {
  readonly retryAfterMs: number;

  constructor(source: string, status: number, retryAfterMs: number) {
    super(
      `${source} rate limited (HTTP ${status}), retry after ${Math.round(retryAfterMs / 1000)}s`,
    );
    this.name = 'RateLimitedError';
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Lit l'en-tête Retry-After (secondes ou date HTTP). Retombe sur `fallbackMs`
 * quand il est absent ou illisible ; jamais de valeur négative.
 */
export function parseRetryAfterMs(
  header: string | null,
  fallbackMs: number,
  now = Date.now(),
): number {
  if (!header) return fallbackMs;
  const trimmed = header.trim();

  const seconds = Number(trimmed);
  if (trimmed !== '' && Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }

  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, date - now);

  return fallbackMs;
}

/**
 * Délai avant la tentative suivante (`attempt` = celle qui vient d'échouer).
 * Pure, pour être testée sans attendre.
 */
export function nextDelayMs(
  error: unknown,
  attempt: number,
  baseDelayMs: number,
  rateLimitBaseDelayMs: number,
): number {
  const base =
    readRetryAfterMs(error) ??
    (isRateLimitError(error) ? rateLimitBaseDelayMs : baseDelayMs);
  return base * 2 ** (attempt - 1);
}

// drizzle-orm enveloppe les erreurs de requête dans un message générique
// ("Failed query: ... params: ...") et place la vraie raison (ex. le code
// d'erreur Postgres) dans `error.cause`, jamais inclus par défaut — sans ce
// repli, ces logs ne permettent pas de distinguer un blip réseau transitoire
// d'un vrai problème de données (constaté en conditions réelles le
// 01/10/2026, cf. upsert/senators.ts).
/** Message d'erreur incluant `error.cause` s'il existe, pour les logs. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause;
  if (cause instanceof Error)
    return `${error.message} (cause: ${cause.message})`;
  if (cause != null) return `${error.message} (cause: ${String(cause)})`;
  return error.message;
}

/**
 * Exécute `fn` jusqu'à `maxAttempts` fois ; relance l'erreur de la dernière
 * tentative. `fn` doit être rejouable sans effet de bord indésirable.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 1000,
    rateLimitBaseDelayMs = 10000,
    source = 'unknown',
  } = options;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const reason = describeError(error);

      if (attempt === maxAttempts) {
        logger.error(
          `${source}: failed after ${maxAttempts} attempts — ${reason}`,
        );
        throw error;
      }

      const delay = nextDelayMs(
        error,
        attempt,
        baseDelayMs,
        rateLimitBaseDelayMs,
      );
      // La raison figure aussi sur les tentatives intermédiaires : sans elle,
      // un log de run ne dit pas si on a affaire à un 429, à une panne réseau
      // ou à une réponse inattendue (constaté le 03/12/2026 sur Wikidata).
      logger.warn(
        `${source}: attempt ${attempt}/${maxAttempts} failed — retrying in ${delay}ms — ${reason}`,
      );
      await sleep(delay);
    }
  }

  // La boucle renvoie ou lève toujours avant d'arriver ici (maxAttempts ≥ 1).
  throw new Error('unreachable');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
