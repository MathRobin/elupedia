/**
 * Adresses et types des communes (#642) : construction du slug, lien vers la
 * page commune, lecture du code INSEE depuis un slug. Fonctions pures, sans
 * accès base : le site et l'ingest les partagent.
 *
 * Forme retenue (décision de Mathieu, 2027-01-01) : `/commune/{code-insee}-{nom}`,
 * où `{nom}` est le nom COG sans article, normalisé par `slugifyText`
 * (« Ambérieu-en-Bugey » donne `01004-amberieu-en-bugey`).
 * Le code rend le slug unique ; le nom seul ne suffit pas (1 434 libellés
 * portés par plusieurs communes).
 *
 * Pièges :
 * - Toute modification de `buildCommuneSlug` change les URLs publiques et le
 *   contenu de `communes.slug` : il faut alors une redirection (ingest).
 * - Le nom passé est NCCENR du COG (sans article), pas LIBELLE.
 * - « œ » et « æ » deviennent « oe » et « ae ». Les slugs écrits avant ce
 *   correctif (dev seulement : rien n'est en production) gardent l'ancienne
 *   forme et seront renommés au prochain passage.
 *
 * Tri (#645) : `compareCommunesFr` ordonne les communes d'une page département
 * en collation française, l'article initial (« L'», « Le », « La », « Les »)
 * ne comptant pas : « Le Cannet » se classe au « C ».
 *
 * Appelants : packages/shared/src/schema/communes.ts (doc), packages/ingest/src/upsert/communes.ts,
 * pages commune et département du site, packages/shared/src/communes-queries.ts.
 */
import { slugifyText } from './slugify.js';

/** Types de la colonne `communes.type`, dans l'ordre du COG (TYPECOM). */
export const COMMUNE_TYPES = [
  'commune',
  'commune_deleguee',
  'commune_associee',
  'arrondissement_municipal',
] as const;

export type CommuneType = (typeof COMMUNE_TYPES)[number];

/** Correspondance TYPECOM du COG vers `communes.type`. */
export const COG_TYPECOM_TO_COMMUNE_TYPE: Record<string, CommuneType> = {
  COM: 'commune',
  COMD: 'commune_deleguee',
  COMA: 'commune_associee',
  ARM: 'arrondissement_municipal',
};

/** Code INSEE : deux chiffres ou 2A/2B, puis trois chiffres. */
const COMMUNE_CODE_RE = /^(?:\d{2}|2[AB])\d{3}$/;

/** Slug : code INSEE, tiret, nom normalisé (minuscules, sans accent). */
const COMMUNE_SLUG_RE = /^((?:\d{2}|2[AB])\d{3})-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isCommuneCode(code: string): boolean {
  return COMMUNE_CODE_RE.test(code);
}

/**
 * Construit le slug `{code-insee}-{nom}`. Lève une erreur si le code est
 * invalide ou si le nom ne contient aucun caractère utilisable.
 */
export function buildCommuneSlug(code: string, nom: string): string {
  if (!isCommuneCode(code)) {
    throw new Error(`Code commune invalide : ${code}`);
  }
  // Ligatures avant slugifyText : « œ » et « æ » ne se décomposent pas en NFD
  // et seraient perdus (« Cœuvres » donnerait « c-uvres »).
  const nameSlug = slugifyText(
    nom
      .replace(/œ/g, 'oe')
      .replace(/Œ/g, 'Oe')
      .replace(/æ/g, 'ae')
      .replace(/Æ/g, 'Ae'),
  );
  if (!nameSlug) {
    throw new Error(`Nom de commune sans caractère utilisable (code ${code})`);
  }
  return `${code}-${nameSlug}`;
}

/** Chemin de la page commune pour un slug donné. */
export function communeHref(slug: string): string {
  return `/commune/${slug}`;
}

/** Code INSEE lu dans un slug, ou null si le slug n'a pas la forme attendue. */
export function parseCommuneSlug(slug: string): string | null {
  const match = COMMUNE_SLUG_RE.exec(slug);
  return match ? match[1]! : null;
}

/** Article initial retiré pour le tri (« L'Abergement », « Le Cannet »). */
const ARTICLE_INITIAL_RE = /^(?:l['’]|(?:le|la|les)\s+)/i;

const collatorFr = new Intl.Collator('fr', {
  sensitivity: 'base',
  ignorePunctuation: true,
  numeric: true,
});

/** Clé de tri d'un nom de commune : nom sans article initial. */
export function communeSortName(name: string): string {
  return name.trim().replace(ARTICLE_INITIAL_RE, '');
}

/**
 * Ordre alphabétique français de deux noms de commune : accents, casse et
 * ponctuation ignorés, article initial ignoré ; à égalité, l'ordre d'écriture
 * (décide toujours, pour un tri stable).
 */
export function compareCommunesFr(a: string, b: string): number {
  return (
    collatorFr.compare(communeSortName(a), communeSortName(b)) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}
