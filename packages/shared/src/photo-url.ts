/**
 * URLs de photos d'élus (`officials.photo_url`) : liste blanche d'hôtes et
 * téléchargement garanti contre les requêtes serveur forgées (SSRF, F5).
 *
 * Sources : les hôtes que l'ingestion écrit elle-même (AN, Sénat, Parlement
 * européen, Wikimedia Commons pour les maires). L'admin peut aussi corriger
 * `photo_url` à la main : sans cette liste, une URL interne ou une
 * redirection y suffirait à faire télécharger n'importe quoi par le serveur
 * (copie S3 de l'ingestion, rendu des shorts, image Open Graph du site).
 * Types acceptés : jpeg, png, webp, gif (jamais SVG) ; délai de 15 s par requête.
 *
 * Appelants : `packages/admin/src/app/elus/actions.ts` (écriture),
 * `packages/ingest/src/upsert/upload-photos.ts` et
 * `packages/shorts/src/render.ts` (`fetchAllowedPhoto`), image Open Graph du
 * site et `scripts/generate-social-image.ts` (`safePhotoUrl`).
 *
 * Pièges : une redirection n'est jamais suivie automatiquement, chaque saut
 * est revalidé ; les hôtes de la liste sont publics et fixes, donc aucune
 * résolution DNS n'est faite ici (une IP littérale n'est jamais dans la
 * liste). L'image Open Graph du site ne passe aucune URL source à satori : la
 * photo de repli est téléchargée par `fetchAllowedPhoto` puis transmise en
 * data URI. `scripts/generate-social-image.ts` (outil local) ne fait que
 * filtrer par `safePhotoUrl` ; satori y suit lui-même les redirections d'un
 * hôte autorisé.
 */

/** Hôtes autorisés pour une photo source. */
export const PHOTO_HOSTS: readonly string[] = [
  'www.assemblee-nationale.fr',
  'www.senat.fr',
  'www.europarl.europa.eu',
  'commons.wikimedia.org',
  'upload.wikimedia.org',
];

/** Taille maximale d'une photo téléchargée, en octets. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Types acceptés : jamais `image/svg+xml` (script possible, servi tel quel depuis S3). */
const PHOTO_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

/** Délai maximal par requête, pour qu'un hôte lent ne bloque ni l'ingestion ni le rendu. */
const REQUEST_TIMEOUT_MS = 15_000;

/** Nombre maximal de redirections suivies (chacune revalidée). */
const MAX_REDIRECTS = 3;

/** Vrai si l'URL est en https, sans identifiants ni port, sur un hôte autorisé. */
export function isAllowedPhotoUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.port === '' &&
    PHOTO_HOSTS.includes(url.hostname)
  );
}

/** L'URL telle quelle si elle est autorisée, sinon `null` (photo ignorée). */
export function safePhotoUrl(raw: string | null | undefined): string | null {
  return raw && isAllowedPhotoUrl(raw) ? raw : null;
}

export interface AllowedPhoto {
  bytes: Uint8Array;
  contentType: string;
}

export interface FetchAllowedPhotoOptions {
  fetchFn?: typeof fetch;
  userAgent: string;
  maxBytes?: number;
}

/**
 * Télécharge une photo : URL et chaque redirection revalidées (liste
 * blanche), `Content-Type` en `image/*`, taille plafonnée. Lève une erreur
 * au premier refus, que l'appelant consigne et traite comme une photo absente.
 */
export async function fetchAllowedPhoto(
  rawUrl: string,
  options: FetchAllowedPhotoOptions,
): Promise<AllowedPhoto> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxBytes = options.maxBytes ?? PHOTO_MAX_BYTES;

  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedPhotoUrl(current)) {
      throw new Error(`URL de photo non autorisée : ${current}`);
    }
    const res = await fetchFn(current, {
      headers: { 'User-Agent': options.userAgent },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`HTTP ${res.status} sans Location`);
      current = new URL(location, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const contentType = (res.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!PHOTO_CONTENT_TYPES.includes(contentType)) {
      throw new Error(`type de contenu refusé : ${contentType || 'absent'}`);
    }
    const declared = Number(res.headers.get('content-length') ?? '0');
    if (declared > maxBytes) throw new Error(`photo trop lourde : ${declared}`);

    return { bytes: await readCapped(res, maxBytes), contentType };
  }
  throw new Error('trop de redirections');
}

/** Lit le corps en s'arrêtant dès que `maxBytes` est dépassé. */
async function readCapped(
  res: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!res.body) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.length > maxBytes) throw new Error('photo trop lourde');
    return all;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('photo trop lourde');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
