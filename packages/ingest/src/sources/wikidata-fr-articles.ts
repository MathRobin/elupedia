/**
 * Index des Français ayant exercé une fonction et disposant d'un article sur
 * la Wikipédia francophone, lu en quelques requêtes SPARQL sur
 * query.wikidata.org (même endpoint que wikidata-mayor-photos.ts).
 *
 * Pourquoi en vrac et non élu par élu : l'ancien client (sources/wikipedia.ts,
 * retiré le 03/12/2026) interrogeait l'API action une personne à la fois, soit
 * ~160 000 requêtes et ~24 h par run pour 79 289 élus sans lien. Le même
 * périmètre tient ici en ~18 000 lignes (naissances 1900-2009 ; 45 000 toutes
 * années confondues, mais nos élus ne sont pas nés au XIXe), récupérées en
 * cinq à dix minutes selon la forme de WDQS, puis rapprochées en mémoire par
 * wikipedia-match.ts.
 *
 * Requête : personnes de nationalité française (P27 = Q142) ayant au moins une
 * fonction exercée (P39, quelle qu'elle soit) et une date de naissance (P569),
 * avec leur article frwiki. P31 = Q5 (être humain) est volontairement absent,
 * redondant avec P27 + P569 et coûteux en temps de requête. Lever le filtre
 * P39 ne ramène aucune correspondance de plus (mesuré le 03/12/2026 sur la
 * tranche 1950-1969 : 3 correspondances dans les deux cas).
 *
 * Tenue de la source — ce que WDQS fait vraiment, constaté le 03/12/2026 :
 * - Il coupe le flux en laissant un HTTP 200 au corps tronqué. Parfois au
 *   milieu d'une chaîne, parfois en y collant une trace Java de Jetty : c'est
 *   donc le serveur qui lâche, pas le réseau local. Aucun code HTTP ne
 *   distingue ces réponses d'une réponse complète, d'où parseSparqlArticles,
 *   qui refuse un corps illisible au lieu de rendre un index partiel — lequel
 *   ferait passer des liens manquants pour des pages inexistantes.
 * - En une seule requête (45 022 personnes, 18,6 Mo), il répond en ~50 s une
 *   fois sur deux et coupe l'autre. D'où le découpage par décennie de
 *   naissance, 15 à 35 s la tranche.
 * - Une tranche peut échouer de façon *déterministe* : la tranche 1930 a été
 *   coupée au même octet (767 133) sur trois tentatives d'affilée. Rejouer ne
 *   sert alors à rien, réduire le volume si : une tranche qui échoue est
 *   coupée en deux, jusqu'à l'année (fetchSlice). Sans cela, une seule
 *   décennie fait échouer tout le run.
 * - Demander le titre de l'article (schema:name) ou le libellé Wikidata
 *   (rdfs:label) triple le temps de requête : 88 s pour une seule décennie,
 *   contre 13 à 35 s sans. Le nom est donc tiré du dernier segment de l'URL
 *   de l'article, qui est ce titre à l'encodage près.
 *
 * Appelée par run-wikipedia.ts.
 */
import { logger } from '../logger.js';
import {
  withRetry,
  describeError,
  RateLimitedError,
  parseRetryAfterMs,
} from '../utils/retry.js';

const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';
/** Politique Wikimedia : un User-Agent qui identifie le projet. */
const USER_AGENT = 'Elupedia/1.0 (https://www.elupedia.fr)';
/** Largeur d'une tranche de dates de naissance, en années. */
export const DECADE_YEARS = 10;
/**
 * Largeur en dessous de laquelle on ne découpe plus : une tranche d'un an qui
 * échoue encore est une vraie panne, pas un problème de volume.
 */
export const MIN_SLICE_YEARS = 1;
/**
 * Tentatives par tranche. Deux, pas trois : une coupure transitoire passe au
 * second essai, et une coupure déterministe ne passera jamais — c'est le
 * découpage qui la règle, pas l'acharnement.
 */
const ATTEMPTS_PER_SLICE = 2;
/**
 * Plancher des années de naissance interrogées. Le RNE contient quelques
 * dates aberrantes (une fiche née en 1691) : sans plancher, chacune coûterait
 * une requête WDQS entière pour un élu.
 */
export const MIN_BIRTH_YEAR = 1900;
/** Attente retenue sur un 429 sans en-tête Retry-After exploitable. */
export const DEFAULT_RETRY_AFTER_MS = 60_000;
/** Pause entre deux tranches, pour ne pas enchaîner les requêtes lourdes. */
const DELAY_BETWEEN_QUERIES_MS = 1000;
/** Délai avant la seconde tentative d'une tranche. */
const SLICE_RETRY_DELAY_MS = 5000;
/** Longueur du corps de réponse reproduite dans les messages d'erreur. */
const BODY_EXCERPT = 200;

export interface WikidataArticle {
  /** Identifiant Wikidata, « Q7747 ». */
  qid: string;
  /** Nom tiré du titre de l'article, sans parenthèse d'homonymie. */
  name: string;
  /** « AAAA-MM-JJ », tronqué depuis le dateTime SPARQL. */
  birthDate: string;
  /** URL de l'article fr.wikipedia.org. */
  articleUrl: string;
}

/**
 * Délais, paramétrables pour que les tests n'attendent pas réellement les
 * secondes de rejeu et de pause (convention du package, cf. retry.test.ts).
 */
export interface SliceTimings {
  retryDelayMs?: number;
  pauseMs?: number;
}

interface SparqlBinding {
  person?: { value?: unknown };
  birth?: { value?: unknown };
  article?: { value?: unknown };
}

/** « http://www.wikidata.org/entity/Q42 » → « Q42 ». */
function extractQid(uri: string): string {
  return uri.slice(uri.lastIndexOf('/') + 1);
}

/** « 1950 », 10 → « 1950-1959 », pour les logs et les messages d'erreur. */
function sliceLabel(fromYear: number, years: number): string {
  return years === 1 ? `${fromYear}` : `${fromYear}-${fromYear + years - 1}`;
}

/**
 * Nom de la personne d'après l'URL de son article : dernier segment
 * désencodé, tirets bas en espaces, parenthèse d'homonymie finale retirée
 * (« Christian_Simon_(homme_politique) » → « Christian Simon »).
 */
export function articleName(articleUrl: string): string {
  const slug = articleUrl.slice(articleUrl.lastIndexOf('/') + 1);
  let title: string;
  try {
    title = decodeURIComponent(slug);
  } catch {
    // Encodage pourcent invalide : le brut vaut mieux qu'une exception.
    title = slug;
  }
  return title
    .replace(/_/g, ' ')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .trim();
}

/**
 * Décennies de naissance à interroger, déduites des dates des élus ciblés :
 * inutile de balayer un siècle entier quand aucun élu n'y est né. Les dates
 * hors [MIN_BIRTH_YEAR, maxYear] sont ignorées.
 */
export function birthDecades(
  birthDates: Iterable<string | null>,
  maxYear = new Date().getFullYear(),
): number[] {
  const decades = new Set<number>();
  for (const date of birthDates) {
    if (!date) continue;
    const year = Number(date.slice(0, 4));
    if (!Number.isInteger(year)) continue;
    if (year < MIN_BIRTH_YEAR || year > maxYear) continue;
    decades.add(Math.floor(year / DECADE_YEARS) * DECADE_YEARS);
  }
  return [...decades].sort((a, b) => a - b);
}

/** Requête SPARQL d'une tranche de `years` années à partir de `fromYear`. */
export function buildArticlesQuery(fromYear: number, years: number): string {
  if (!Number.isInteger(fromYear) || fromYear < MIN_BIRTH_YEAR) {
    throw new Error(`Invalid slice start: ${fromYear}`);
  }
  if (!Number.isInteger(years) || years < 1) {
    throw new Error(`Invalid slice width: ${years}`);
  }
  return `
SELECT DISTINCT ?person ?birth ?article WHERE {
  ?person wdt:P27 wd:Q142 ; wdt:P39 ?pos ; wdt:P569 ?birth .
  ?article schema:about ?person ; schema:isPartOf <https://fr.wikipedia.org/> .
  FILTER(?birth >= "${fromYear}-01-01T00:00:00Z"^^xsd:dateTime
      && ?birth < "${fromYear + years}-01-01T00:00:00Z"^^xsd:dateTime)
}`;
}

/**
 * Lit une réponse SPARQL JSON. Lève une erreur qui dit ce qui est arrivé sur
 * corps tronqué, sur charge inattendue et sur ligne incomplète — jamais de
 * liste partielle rendue comme si elle était complète.
 */
export function parseSparqlArticles(
  body: string,
  what: string,
): WikidataArticle[] {
  let data: unknown;
  try {
    data = JSON.parse(body) as unknown;
  } catch (error) {
    throw new Error(
      `Wikidata SPARQL ${what} returned an unreadable body (truncated?): ` +
        `${body.length} bytes, ending with "${body.slice(-BODY_EXCERPT)}"`,
      { cause: error },
    );
  }

  const bindings = (data as { results?: { bindings?: unknown } }).results
    ?.bindings;
  if (!Array.isArray(bindings)) {
    throw new Error(
      `Wikidata SPARQL ${what} returned an unexpected payload: ` +
        `${JSON.stringify(data).slice(0, BODY_EXCERPT)}`,
    );
  }

  return (bindings as SparqlBinding[]).map((binding) => {
    const person = binding.person?.value;
    const birth = binding.birth?.value;
    const article = binding.article?.value;
    if (
      typeof person !== 'string' ||
      typeof birth !== 'string' ||
      typeof article !== 'string'
    ) {
      throw new Error(
        `Wikidata SPARQL ${what} returned an incomplete row: ` +
          `${JSON.stringify(binding).slice(0, BODY_EXCERPT)}`,
      );
    }
    return {
      qid: extractQid(person),
      name: articleName(article),
      birthDate: birth.slice(0, 10),
      articleUrl: article,
    };
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Une tranche : un GET, un 429 traduit en RateLimitedError porteuse du délai
 * réclamé. Exportée pour être testée seule, sans rejeu ni découpage.
 */
export async function fetchArticlesForRange(
  fromYear: number,
  years: number,
  fetchFn: typeof fetch = fetch,
): Promise<WikidataArticle[]> {
  const what = sliceLabel(fromYear, years);
  const url = `${WIKIDATA_SPARQL}?query=${encodeURIComponent(buildArticlesQuery(fromYear, years))}`;

  const response = await fetchFn(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': USER_AGENT,
    },
  });

  if (response.status === 429) {
    throw new RateLimitedError(
      'Wikidata SPARQL',
      response.status,
      parseRetryAfterMs(
        response.headers.get('retry-after'),
        DEFAULT_RETRY_AFTER_MS,
      ),
    );
  }
  if (!response.ok) {
    throw new Error(
      `Wikidata SPARQL ${what} failed: ${response.status} ${response.statusText}`,
    );
  }

  return parseSparqlArticles(await response.text(), what);
}

/**
 * Une tranche, rejouée puis coupée en deux si elle échoue encore. Une tranche
 * d'un an qui échoue relance l'erreur : à ce stade ce n'est plus un problème
 * de volume.
 */
export async function fetchSlice(
  fromYear: number,
  years: number,
  fetchFn: typeof fetch = fetch,
  timings: SliceTimings = {},
): Promise<WikidataArticle[]> {
  const {
    retryDelayMs = SLICE_RETRY_DELAY_MS,
    pauseMs = DELAY_BETWEEN_QUERIES_MS,
  } = timings;

  try {
    return await withRetry(
      () => fetchArticlesForRange(fromYear, years, fetchFn),
      {
        source: 'wikidata-sparql',
        maxAttempts: ATTEMPTS_PER_SLICE,
        baseDelayMs: retryDelayMs,
        rateLimitBaseDelayMs: DEFAULT_RETRY_AFTER_MS,
      },
    );
  } catch (error) {
    if (years <= MIN_SLICE_YEARS) throw error;

    const left = Math.ceil(years / 2);
    logger.warn(
      `  ${sliceLabel(fromYear, years)} keeps failing, splitting it in two — ${describeError(error)}`,
    );

    const first = await fetchSlice(fromYear, left, fetchFn, timings);
    await sleep(pauseMs);
    const second = await fetchSlice(
      fromYear + left,
      years - left,
      fetchFn,
      timings,
    );
    return [...first, ...second];
  }
}

/**
 * Index complet pour les décennies demandées. Les lignes sont dédoublonnées
 * sur (personne, date de naissance) : Wikidata porte parfois deux dates pour
 * la même personne, et chacune est un rapprochement possible.
 */
export async function fetchFrenchOfficeholderArticles(
  decades: number[],
  fetchFn: typeof fetch = fetch,
  timings: SliceTimings = {},
): Promise<WikidataArticle[]> {
  const seen = new Map<string, WikidataArticle>();
  const { pauseMs = DELAY_BETWEEN_QUERIES_MS } = timings;

  for (const [index, decadeStart] of decades.entries()) {
    if (index > 0) await sleep(pauseMs);

    const articles = await fetchSlice(
      decadeStart,
      DECADE_YEARS,
      fetchFn,
      timings,
    );
    for (const article of articles) {
      seen.set(`${article.qid}|${article.birthDate}`, article);
    }
    logger.info(
      `  ${decadeStart}s: ${articles.length} rows, ${seen.size} cumulated`,
    );
  }

  return [...seen.values()];
}
