/**
 * Crédit des photos d'élus (#727) : texte affiché en bas de fiche, et règles
 * qui le calculent. Fonctions pures, sans accès réseau ni base.
 *
 * Trois cas, selon l'hôte de `officials.photo_url` :
 * - Wikimedia Commons (`commons.wikimedia.org`, `upload.wikimedia.org`) :
 *   auteur, licence et page du fichier, lus à l'ingestion (Commons) dans
 *   `photo_credit_*`. Auteur absent ou illisible : « Photo : Wikimedia
 *   Commons », sans nom. Aucun nom n'est inventé ni déduit.
 * - Assemblée nationale, Sénat, Parlement européen : crédit au nom de
 *   l'institution, lien vers `photo_url` (l'image sur le site de l'institution).
 *   Rien n'est stocké : le crédit se déduit de l'hôte.
 * - Autre hôte, ou pas de `photo_url` : aucun crédit (une photo `s3_photo_url`
 *   sans `photo_url` n'a pas d'origine connue).
 *
 * Sécurité : seul du texte est retourné. Le champ auteur de Commons peut
 * contenir du HTML : `stripHtmlToText` ne garde que le texte. Une adresse n'est
 * retenue que si elle est en https (`isHttpsUrl`) ; le rendu la met en lien
 * sinon elle n'est pas un lien.
 *
 * Appelants : `packages/ingest/src/sources/commons-credits.ts` et
 * `upsert/mayor-photos.ts` (collecte), `upsert/photo-credits.ts` (rattrapage),
 * `packages/site/src/pages/elus/[slug]/index.astro` via
 * `components/PhotoCredit.astro` (affichage).
 *
 * Pièges : `photo_url` Commons est de la forme `…/Special:FilePath/<nom>?width=400`
 * ; le nom du fichier est le dernier segment avant le `?`, décodé.
 */

/** Institutions dont les photos sont créditées au nom de l'institution. */
export const PHOTO_CREDIT_INSTITUTIONS: Readonly<Record<string, string>> = {
  'www.assemblee-nationale.fr': 'Assemblée nationale',
  'www.senat.fr': 'Sénat',
  'www.europarl.europa.eu': 'Parlement européen',
};

/** Hôtes Wikimedia Commons (fichiers et miniatures). */
export const PHOTO_CREDIT_COMMONS_HOSTS: readonly string[] = [
  'commons.wikimedia.org',
  'upload.wikimedia.org',
];

/** Valeurs de l'auteur Commons qui ne désignent personne. */
const UNKNOWN_AUTHOR_VALUES = new Set([
  'unknown',
  'unknown author',
  'inconnu',
  'auteur inconnu',
]);

/**
 * Formules de Commons qui disent « on ne sait pas » tout en nommant quelqu'un :
 * « No machine-readable author provided. X assumed (based on copyright claims) ».
 * Le nom qui suit est une supposition de Commons, pas un auteur lu : rien n'est affiché.
 */
const ASSUMED_AUTHOR_PATTERNS: readonly RegExp[] = [
  /no machine-readable author/i,
  /assumed \(based on copyright/i,
];

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, body: string) => {
      if (body[0] === '#') {
        const code =
          body[1] === 'x' || body[1] === 'X'
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
        return String.fromCodePoint(code);
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? match;
    },
  );
}

/**
 * Texte brut d'une valeur Commons (balises retirées, entités décodées,
 * espaces réduits). Null si vide ou si la valeur ne désigne personne.
 */
export function stripHtmlToText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = decodeEntities(raw.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  if (UNKNOWN_AUTHOR_VALUES.has(text.toLowerCase())) return null;
  if (ASSUMED_AUTHOR_PATTERNS.some((p) => p.test(text))) return null;
  return text;
}

/** Vrai si l'adresse est une URL https valide, sans espace ni identifiants. */
export function isHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw || /\s/.test(raw)) return false;
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' && url.username === '' && url.password === ''
    );
  } catch {
    return false;
  }
}

/** Hôte Commons de `photo_url` ? */
export function isCommonsPhotoUrl(
  photoUrl: string | null | undefined,
): boolean {
  return (
    hostOf(photoUrl) !== null &&
    PHOTO_CREDIT_COMMONS_HOSTS.includes(hostOf(photoUrl)!)
  );
}

function hostOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).hostname;
  } catch {
    return null;
  }
}

/**
 * Nom du fichier Commons à partir d'une `photo_url` Commons (décodé, sans le
 * paramètre de miniature). Null si l'URL n'est pas Commons ou n'a pas de nom.
 */
export function commonsFileNameFromUrl(
  raw: string | null | undefined,
): string | null {
  if (!isCommonsPhotoUrl(raw)) return null;
  try {
    const last = new URL(raw!).pathname.split('/').pop() ?? '';
    const name = decodeURIComponent(last).trim();
    return name || null;
  } catch {
    return null;
  }
}

/** Page du fichier Commons (« File:… »), pour le lien « source » du crédit. */
export function commonsFilePageUrl(fileName: string): string {
  const title = fileName.trim().replace(/ /g, '_');
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`;
}

/** Métadonnées `extmetadata` d'un fichier Commons (champs utilisés seulement). */
export interface CommonsExtMetadata {
  Artist?: { value?: string };
  LicenseShortName?: { value?: string };
  LicenseUrl?: { value?: string };
}

/** Crédit tel qu'il est stocké dans `officials.photo_credit_*`. */
export interface CommonsCredit {
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  sourceUrl: string;
}

/**
 * Commons donne souvent le texte de licence Creative Commons en http. Le même
 * texte est servi en https : on passe l'adresse en https, sans autre changement.
 */
export function upgradeCreativeCommonsUrl(raw: string): string {
  return raw.replace(
    /^http:\/\/creativecommons\.org\//i,
    'https://creativecommons.org/',
  );
}

/**
 * Crédit d'un fichier Commons à partir de ses métadonnées. Adresses gardées
 * seulement en https. La page du fichier est toujours celle du nom de fichier.
 */
export function commonsCreditFromMetadata(
  meta: CommonsExtMetadata,
  fileName: string,
): CommonsCredit {
  const licenseUrl = upgradeCreativeCommonsUrl(
    meta.LicenseUrl?.value?.trim() ?? '',
  );
  return {
    author: stripHtmlToText(meta.Artist?.value),
    license: stripHtmlToText(meta.LicenseShortName?.value),
    licenseUrl: isHttpsUrl(licenseUrl) ? licenseUrl : null,
    sourceUrl: commonsFilePageUrl(fileName),
  };
}

/** Colonnes de crédit lues depuis `officials`. */
export interface PhotoCreditInput {
  photoUrl: string | null;
  photoCreditAuthor: string | null;
  photoCreditLicense: string | null;
  photoCreditLicenseUrl: string | null;
  photoCreditSourceUrl: string | null;
}

/** Crédit prêt à rendre. Tous les textes sont du texte brut. */
export type PhotoCreditView =
  | {
      kind: 'commons';
      /** Null : affiché sans nom, « Photo : Wikimedia Commons ». */
      author: string | null;
      /** Null : licence inconnue (photo pas encore rattrapée). */
      license: string | null;
      licenseUrl: string | null;
      /** Page du fichier Commons, toujours en https. */
      sourceUrl: string | null;
    }
  | {
      kind: 'institution';
      institution: string;
      /** Image d'origine, en https. */
      url: string;
    };

/**
 * Vue du crédit d'une fiche, ou null (aucun crédit). Sans `photo_url`, aucun
 * crédit ; avec une `photo_url` hors des hôtes connus, aucun crédit non plus.
 */
export function photoCreditView(
  input: PhotoCreditInput,
): PhotoCreditView | null {
  const host = hostOf(input.photoUrl);
  if (!host || !input.photoUrl) return null;

  const institution = PHOTO_CREDIT_INSTITUTIONS[host];
  if (institution) {
    return isHttpsUrl(input.photoUrl)
      ? { kind: 'institution', institution, url: input.photoUrl }
      : null;
  }

  if (PHOTO_CREDIT_COMMONS_HOSTS.includes(host)) {
    const fromUrl = commonsFileNameFromUrl(input.photoUrl);
    const sourceUrl =
      input.photoCreditSourceUrl && isHttpsUrl(input.photoCreditSourceUrl)
        ? input.photoCreditSourceUrl
        : fromUrl
          ? commonsFilePageUrl(fromUrl)
          : null;
    return {
      kind: 'commons',
      author: stripHtmlToText(input.photoCreditAuthor),
      license: stripHtmlToText(input.photoCreditLicense),
      licenseUrl: isHttpsUrl(input.photoCreditLicenseUrl)
        ? input.photoCreditLicenseUrl
        : null,
      sourceUrl,
    };
  }

  return null;
}
