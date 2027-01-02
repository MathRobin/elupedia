/**
 * Pages département (#645) : référentiel des départements adressables, forme
 * du slug `{code}-{nom}`, lecture d'un segment d'URL, lien vers la page.
 * Fonctions pures, sans accès base : le site s'en sert pour les pages
 * `/departement/...` et pour les liens depuis /deputes et /senateurs.
 *
 * Forme retenue (décision de Mathieu, 2027-01-01) : `/departement/{code}-{nom}`,
 * comme les pages commune : `/departement/33-gironde`, `/departement/2A-corse-du-sud`.
 * Le code est écrit en majuscules (2A, 2B) ; le nom suit `slugifyText`.
 *
 * Référentiel : `DEPARTMENT_CODES` (libellés des mandats) sans le pseudo-code
 * `ZZ` (Français établis hors de France), plus Saint-Pierre-et-Miquelon (975),
 * absent des libellés de mandat mais présent dans la table `communes`.
 *
 * Pièges :
 * - Un code valide au nom faux (`/departement/33-paris`) ou en minuscules
 *   (`/departement/2a-corse-du-sud`) : la page répond 301 vers
 *   `buildDepartementSlug(code)`. Le nom n'est jamais une clé.
 * - Toute modification de `buildDepartementSlug` change les URLs publiques.
 * - Les codes 97x et 98x sont des départements ou des collectivités selon le
 *   cas : le référentiel ne dit pas s'il existe un conseil départemental (la
 *   page le lit dans les mandats).
 *
 * Appelants : pages/departement/[slug].astro, pages/departements.astro,
 * components/ParlementairesPage.astro (liens par département), lib/departement-*.ts,
 * et les tests e2e sur la page d'un département.
 */
import { DEPARTMENT_CODES, DEPARTMENT_NAMES } from './department-codes.js';
import { slugifyText } from './slugify.js';

/** Collectivités présentes dans la table `communes` mais absentes des libellés de mandat. */
const COLLECTIVITES_PAGES: Record<string, string> = {
  '975': 'Saint-Pierre-et-Miquelon',
};

/** Nom officiel par code de page (métropole, outre-mer, Corse en 2A et 2B). */
export const DEPARTEMENT_PAGE_NAMES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(DEPARTMENT_NAMES).filter(([code]) => code !== 'ZZ'),
  ),
  ...COLLECTIVITES_PAGES,
};

/** Rang d'affichage : métropole (01 à 19, 2A, 2B, 21 à 95), puis outre-mer par code. */
function rangDepartement(code: string): number {
  if (code === '2A') return 20.1;
  if (code === '2B') return 20.2;
  const n = Number(code);
  return /^\d{2}$/.test(code) ? n : 1000 + n;
}

/** Codes des pages département, dans l'ordre d'affichage. */
export const DEPARTEMENT_PAGE_CODES: readonly string[] = Object.keys(
  DEPARTEMENT_PAGE_NAMES,
).sort((a, b) => rangDepartement(a) - rangDepartement(b));

/** Vrai si le code désigne une page département (codes en majuscules). */
export function isDepartementPageCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(DEPARTEMENT_PAGE_NAMES, code);
}

/**
 * Slug canonique d'un département : `{code}-{nom normalisé}`. Lève une erreur
 * si le code n'a pas de page.
 */
export function buildDepartementSlug(code: string): string {
  if (!isDepartementPageCode(code)) {
    throw new Error(`Code département sans page : ${code}`);
  }
  const nameSlug = slugifyText(DEPARTEMENT_PAGE_NAMES[code]!);
  return `${code}-${nameSlug}`;
}

/** Chemin de la page département pour un slug donné. */
export function departementHref(slug: string): string {
  return `/departement/${slug}`;
}

/**
 * Lit le segment d'URL d'une page département : le code (insensible à la
 * casse) et le nom qui suit, sans contrôle du nom. `null` si le code n'est
 * pas un code de page ou si la forme est incorrecte.
 */
export function parseDepartementSlug(
  segment: string,
): { code: string; nom: string } | null {
  const match = /^([0-9A-Za-z]{2,3})(?:-([a-z0-9-]*))?$/i.exec(segment);
  if (!match) return null;
  const code = match[1]!.toUpperCase();
  if (!isDepartementPageCode(code)) return null;
  return { code, nom: match[2] ?? '' };
}

/**
 * Slug canonique d'un libellé de département tel qu'écrit dans `mandates.department`
 * (« Gironde », « Corse-du-Sud »). Sans correspondance, `null` : pas de lien.
 * La comparaison est exacte ; la casse des libellés de mandat varie (« Pas-De-Calais »),
 * elle est donc ignorée.
 */
export function departementSlugFromLabel(label: string): string | null {
  const wanted = label.trim().toLowerCase();
  for (const [name, code] of Object.entries(DEPARTMENT_CODES)) {
    if (name.toLowerCase() !== wanted || code === 'ZZ') continue;
    return isDepartementPageCode(code) ? buildDepartementSlug(code) : null;
  }
  return null;
}
