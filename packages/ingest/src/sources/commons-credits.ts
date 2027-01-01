/**
 * Crédit des photos Wikimedia Commons (#727) : auteur, licence et page du
 * fichier, lus par lots dans l'API MediaWiki (prop=imageinfo, extmetadata).
 *
 * Un appel porte jusqu'à 50 titres (`File:…`), une pause entre deux lots,
 * trois tentatives par lot (withRetry). Un lot qui échoue ne fait pas échouer
 * le reste : ses fichiers sont rendus dans `failedFiles`, et le rattrapage
 * (`ingest:photos:credits`) les reprend au run suivant, puisqu'il ne
 * sélectionne que les fiches sans licence.
 *
 * Fichier absent de Commons : rendu dans `missing`, aucun crédit inventé.
 * Auteur illisible : `author` à null (voir packages/shared/src/photo-credit.ts).
 *
 * Appelants : `upsert/mayor-photos.ts` (ingestion des maires) et
 * `upsert/photo-credits.ts` (rattrapage, via `run-photo-credits.ts`).
 *
 * Pièges : le User-Agent est générique (projet et site), sans contact
 * personnel : les requêtes ne portent aucune donnée de l'équipe. Les titres
 * sont normalisés par Commons (`query.normalized`) : la correspondance
 * repasse par ce tableau, pas par le nom demandé.
 */
import {
  commonsCreditFromMetadata,
  type CommonsCredit,
  type CommonsExtMetadata,
} from '@elupedia/shared';
import { withRetry } from '../utils/retry.js';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** Agent générique du projet : pas d'adresse personnelle dans les requêtes (#727). */
export const COMMONS_USER_AGENT = 'Elupedia/1.0 (https://www.elupedia.fr)';

/** Titres par requête (limite de l'API MediaWiki pour les clients non bots). */
export const COMMONS_BATCH_SIZE = 50;

/** Pause entre deux lots, pour ne pas dépasser un débit raisonnable. */
export const COMMONS_BATCH_DELAY_MS = 1000;

export interface CommonsCreditsResult {
  /** Crédit par nom de fichier demandé (sans `File:`). */
  credits: Map<string, CommonsCredit>;
  /** Fichiers qui n'existent pas sur Commons. */
  missing: string[];
  /** Fichiers d'un lot en échec après les tentatives : reprise au run suivant. */
  failedFiles: string[];
}

interface CommonsCreditsOptions {
  fetchFn?: typeof fetch;
  delayMs?: number;
  batchSize?: number;
  /** Délai de base du rejeu d'un lot (défaut 3 s, doublé à chaque tentative). */
  retryBaseDelayMs?: number;
}

interface ImageInfoPage {
  title: string;
  missing?: boolean;
  imageinfo?: Array<{ extmetadata?: CommonsExtMetadata }>;
}

interface ImageInfoResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    pages?: ImageInfoPage[];
  };
}

/** Découpe une liste en lots de taille fixe. */
export function chunkList<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Crédits d'une liste de fichiers Commons, par lots. Les doublons ne sont
 * demandés qu'une fois. Ne lève pas d'erreur pour un lot en échec : voir
 * `failedFiles`.
 */
export async function fetchCommonsCredits(
  fileNames: string[],
  options: CommonsCreditsOptions = {},
): Promise<CommonsCreditsResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const delayMs = options.delayMs ?? COMMONS_BATCH_DELAY_MS;
  const batchSize = options.batchSize ?? COMMONS_BATCH_SIZE;

  const unique = [...new Set(fileNames.filter((n) => n.trim() !== ''))];
  const result: CommonsCreditsResult = {
    credits: new Map(),
    missing: [],
    failedFiles: [],
  };

  const batches = chunkList(unique, batchSize);
  for (let index = 0; index < batches.length; index++) {
    const batch = batches[index];
    try {
      const response = await fetchBatch(
        batch,
        fetchFn,
        options.retryBaseDelayMs ?? 3000,
      );
      applyBatch(batch, response, result);
    } catch {
      // withRetry a déjà journalisé la cause : le lot est repris plus tard.
      result.failedFiles.push(...batch);
    }
    if (index < batches.length - 1) await sleep(delayMs);
  }

  return result;
}

async function fetchBatch(
  names: string[],
  fetchFn: typeof fetch,
  retryBaseDelayMs: number,
): Promise<ImageInfoResponse> {
  const url = new URL(COMMONS_API);
  url.searchParams.set('action', 'query');
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'extmetadata');
  url.searchParams.set(
    'iiextmetadatafilter',
    'Artist|LicenseShortName|LicenseUrl',
  );
  url.searchParams.set('titles', names.map((n) => `File:${n}`).join('|'));
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');

  const response = await withRetry(
    async () => {
      const attempt = await fetchFn(url.toString(), {
        headers: { 'User-Agent': COMMONS_USER_AGENT },
      });
      if (attempt.status === 429) {
        throw new Error('Rate limited by Commons (429)');
      }
      if (!attempt.ok) {
        throw new Error(`Commons API error: ${attempt.status}`);
      }
      return attempt;
    },
    {
      source: 'commons-credits',
      maxAttempts: 3,
      baseDelayMs: retryBaseDelayMs,
    },
  );

  return (await response.json()) as ImageInfoResponse;
}

/** Range les pages d'une réponse dans `result`, en suivant les titres normalisés. */
function applyBatch(
  names: string[],
  response: ImageInfoResponse,
  result: CommonsCreditsResult,
): void {
  const normalized = new Map(
    (response.query?.normalized ?? []).map((n) => [n.from, n.to]),
  );
  const pages = new Map((response.query?.pages ?? []).map((p) => [p.title, p]));

  for (const name of names) {
    const requested = `File:${name}`;
    const title = normalized.get(requested) ?? requested;
    const page = pages.get(title);
    const meta = page?.imageinfo?.[0]?.extmetadata;
    if (!page || page.missing || !meta) {
      result.missing.push(name);
      continue;
    }
    result.credits.set(name, commonsCreditFromMetadata(meta, name));
  }
}
