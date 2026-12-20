/**
 * Libellé de l'année de naissance affiché sur la fiche élu (#563).
 *
 * Seule l'année est publiée : la date complète de naissance reste en base
 * (clé de rapprochement entre sources) et n'est jamais affichée (#436). La
 * page lit l'année en SQL (`extract(year from …)`) et passe ici ce seul
 * nombre.
 *
 * Accord : « Né en » / « Née en » selon le genre (`Male` / `Female`, déduit
 * de la civilité par la page). Genre inconnu : formule neutre « Année de
 * naissance : … ». Année absente ou hors bornes : aucun libellé (null).
 *
 * Bornes de plausibilité (lecture seule de la base de dev, 20/12/2026 :
 * 159 826 dates connues, 3 avant 1850 dont une en 1072, aucune après 2008) :
 * plancher 1850, plafond année courante - 18. Hors bornes, la date vient
 * probablement d'une erreur de source : rien n'est affiché.
 *
 * Appelant : pages/elus/[slug]/index.astro. Pas d'autre source d'accord ici.
 */

export type BirthYearGender = 'Male' | 'Female' | undefined;

export const MIN_BIRTH_YEAR = 1850;
/** Âge minimal d'un élu : 18 ans à l'année courante. */
export const MIN_AGE_YEARS = 18;

export function maxBirthYear(
  currentYear: number = new Date().getFullYear(),
): number {
  return currentYear - MIN_AGE_YEARS;
}

export function birthYearLabel(
  year: number | null | undefined,
  gender: BirthYearGender,
  currentYear: number = new Date().getFullYear(),
): string | null {
  if (year == null || !Number.isInteger(year)) return null;
  if (year < MIN_BIRTH_YEAR || year > maxBirthYear(currentYear)) return null;
  if (gender === 'Female') return `Née en ${year}`;
  if (gender === 'Male') return `Né en ${year}`;
  return `Année de naissance : ${year}`;
}

/**
 * Année de décès émise dans le JSON-LD de la fiche (#563, décision de Mathieu
 * du 20/12/2026 : année seule, jamais la date complète). Plancher
 * MIN_BIRTH_YEAR ; plafond l'année courante, un décès n'est pas soumis à la
 * règle des 18 ans. Hors bornes : null, rien n'est émis.
 */
export function deathYearForJsonLd(
  year: number | null | undefined,
  currentYear: number = new Date().getFullYear(),
): string | null {
  if (year == null || !Number.isInteger(year)) return null;
  if (year < MIN_BIRTH_YEAR || year > currentYear) return null;
  return String(year);
}
