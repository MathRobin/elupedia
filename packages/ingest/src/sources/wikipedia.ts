/**
 * Recherche de la page Wikipédia francophone d'un élu à partir de son nom.
 *
 * On ne cherche pas directement sur Wikipédia (homonymes, redirections) mais
 * via l'API Wikidata (www.wikidata.org/w/api.php), en deux appels :
 *   1. `wbsearchentities` : jusqu'à MAX_SEARCH_RESULTS entités dont le libellé
 *      correspond à « Prénom Nom » (langue fr) ;
 *   2. `wbgetentities` : pour ces entités, leurs claims et leur sitelink
 *      `frwiki`.
 * On retient la première entité (dans l'ordre de pertinence de la recherche)
 * qui a une page frwiki et qui est un être humain (P31 = Q5) de nationalité
 * française (P27 = Q142). Pas de vérification de la fonction politique :
 * un homonyme français ayant une page peut donc être retourné à tort.
 *
 * Appelé par run-wikipedia.ts, un élu à la fois, avec le `fetch` global.
 *
 * Tenue de la source (durcie le 03/12/2026) :
 * - Wikimedia limite le débit et répond 429 avec un en-tête Retry-After. Le
 *   délai demandé est relayé à withRetry via WikidataRateLimitError, au lieu
 *   d'être deviné par l'appelant.
 * - Un plancher de MIN_REQUEST_INTERVAL_MS sépare deux requêtes. Sans lui, les
 *   deux appels d'un même élu partaient en rafale : l'espacement des élus côté
 *   run-wikipedia.ts ne limitait donc pas le débit instantané.
 * - Une réponse 200 sans le tableau `search` (objet `error` de l'API, page
 *   d'erreur HTML) lève une erreur qui dit ce qui est arrivé. Avant, elle
 *   sortait en « Cannot read properties of undefined (reading 'length') ».
 */
import { logger } from '../logger.js';
import type { RetryAfterError } from '../utils/retry.js';

interface WikidataSearchResult {
  search: Array<{
    id: string;
    label: string;
    description?: string;
  }>;
}

interface WikidataEntity {
  sitelinks?: Record<string, { title: string }>;
  claims?: Record<
    string,
    Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>
  >;
}

interface WikidataEntitiesResponse {
  entities: Record<string, WikidataEntity>;
}

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = 'Elupedia/1.0 (https://www.elupedia.fr)';
/** Nombre de candidats examinés par recherche. */
const MAX_SEARCH_RESULTS = '5';
/** Plancher entre deux requêtes Wikidata, rafale des deux appels comprise. */
export const MIN_REQUEST_INTERVAL_MS = 500;
/** Attente retenue sur un 429 sans en-tête Retry-After exploitable. */
export const DEFAULT_RETRY_AFTER_MS = 10_000;
/** Longueur du corps de réponse reproduite dans les messages d'erreur. */
const ERROR_BODY_EXCERPT = 200;

/** Refus de débit par Wikimedia : porte le délai réclamé par la source. */
export class WikidataRateLimitError extends Error implements RetryAfterError {
  readonly retryAfterMs: number;

  constructor(status: number, retryAfterMs: number) {
    super(
      `Wikidata rate limited (HTTP ${status}), retry after ${Math.round(retryAfterMs / 1000)}s`,
    );
    this.name = 'WikidataRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Délai à attendre avant la prochaine requête pour tenir le plancher.
 * `lastAt` à 0 = aucune requête encore émise.
 */
export function waitBeforeRequestMs(
  lastAt: number,
  now: number,
  minIntervalMs = MIN_REQUEST_INTERVAL_MS,
): number {
  if (lastAt <= 0) return 0;
  const elapsed = now - lastAt;
  if (!Number.isFinite(elapsed) || elapsed < 0) return 0;
  return Math.max(0, minIntervalMs - elapsed);
}

/**
 * Lit l'en-tête Retry-After (secondes ou date HTTP). Retombe sur `fallbackMs`
 * quand il est absent ou illisible.
 */
export function parseRetryAfterMs(
  header: string | null,
  fallbackMs = DEFAULT_RETRY_AFTER_MS,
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
 * Message de l'objet `error` que l'API renvoie avec un HTTP 200, ou null si
 * la réponse n'en porte pas.
 */
export function apiErrorMessage(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const error = (data as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return null;

  const { code, info } = error as { code?: unknown; info?: unknown };
  const codeText = typeof code === 'string' ? code : 'unknown';
  return typeof info === 'string' && info !== ''
    ? `${codeText}: ${info}`
    : codeText;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let lastRequestAt = 0;

/**
 * Un appel à l'API Wikidata : tient le plancher de débit, traduit un 429 en
 * WikidataRateLimitError et refuse une réponse qui n'est pas du JSON.
 */
async function wikidataRequest(url: URL, what: string): Promise<unknown> {
  const wait = waitBeforeRequestMs(lastRequestAt, Date.now());
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();

  const response = await fetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT },
  });

  if (response.status === 429) {
    throw new WikidataRateLimitError(
      response.status,
      parseRetryAfterMs(response.headers.get('retry-after')),
    );
  }
  if (!response.ok) {
    throw new Error(`Wikidata ${what} failed: ${response.status}`);
  }

  const body = await response.text();
  try {
    return JSON.parse(body) as unknown;
  } catch (error) {
    throw new Error(
      `Wikidata ${what} returned a non-JSON body: ${body.slice(0, ERROR_BODY_EXCERPT)}`,
      { cause: error },
    );
  }
}

/** Lève une erreur parlante quand la réponse n'a pas la forme attendue. */
function rejectUnexpectedPayload(data: unknown, what: string): never {
  const apiError = apiErrorMessage(data);
  if (apiError) {
    throw new Error(`Wikidata ${what} refused the query — ${apiError}`);
  }
  throw new Error(
    `Wikidata ${what} returned an unexpected payload: ${JSON.stringify(data).slice(0, ERROR_BODY_EXCERPT)}`,
  );
}

/** Vrai si l'un des claims de `property` pointe vers l'entité `qid`. */
function hasClaimValue(
  entity: WikidataEntity,
  property: string,
  qid: string,
): boolean {
  const claims = entity.claims?.[property] ?? [];
  return claims.some(
    (claim) =>
      (claim.mainsnak?.datavalue?.value as Record<string, unknown>)?.id === qid,
  );
}

// P31 = "instance of", Q5 = "human"
// P27 = "country of citizenship", Q142 = "France"
function isFrenchHuman(entity: WikidataEntity): boolean {
  if (!hasClaimValue(entity, 'P31', 'Q5')) return false;
  return hasClaimValue(entity, 'P27', 'Q142');
}

/**
 * Retourne l'URL fr.wikipedia.org de l'élu, ou null si aucune entité
 * plausible n'est trouvée. Deux GET sur l'API Wikidata ; lève une erreur sur
 * réponse HTTP non 2xx, sur 429 (WikidataRateLimitError) et sur réponse 200
 * dont la forme n'est pas celle attendue.
 */
export async function findWikipediaUrl(
  firstName: string,
  lastName: string,
): Promise<string | null> {
  const query = `${firstName} ${lastName}`;

  const searchUrl = new URL(WIKIDATA_API);
  searchUrl.searchParams.set('action', 'wbsearchentities');
  searchUrl.searchParams.set('search', query);
  searchUrl.searchParams.set('language', 'fr');
  searchUrl.searchParams.set('uselang', 'fr');
  searchUrl.searchParams.set('type', 'item');
  searchUrl.searchParams.set('limit', MAX_SEARCH_RESULTS);
  searchUrl.searchParams.set('format', 'json');

  const searchData = await wikidataRequest(searchUrl, 'search');
  const results = (searchData as WikidataSearchResult).search;
  if (!Array.isArray(results)) rejectUnexpectedPayload(searchData, 'search');
  if (results.length === 0) return null;

  const ids = results.map((result) => result.id);

  const entityUrl = new URL(WIKIDATA_API);
  entityUrl.searchParams.set('action', 'wbgetentities');
  entityUrl.searchParams.set('ids', ids.join('|'));
  entityUrl.searchParams.set('props', 'sitelinks|claims');
  entityUrl.searchParams.set('sitefilter', 'frwiki');
  entityUrl.searchParams.set('format', 'json');

  const entityData = await wikidataRequest(entityUrl, 'entities');
  const entities = (entityData as WikidataEntitiesResponse).entities;
  if (typeof entities !== 'object' || entities === null) {
    rejectUnexpectedPayload(entityData, 'entities');
  }

  // Parcours dans l'ordre de pertinence de la recherche, pas celui de la réponse entities.
  for (const id of ids) {
    const entity = entities[id];
    if (!entity?.sitelinks?.frwiki) continue;

    if (!isFrenchHuman(entity)) {
      logger.debug(`  Skipping ${id} for "${query}" — not a French person`);
      continue;
    }

    const title = entity.sitelinks.frwiki.title;
    return `https://fr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  }

  return null;
}
