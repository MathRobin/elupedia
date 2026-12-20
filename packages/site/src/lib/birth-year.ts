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
 * naissance : … ». Année absente ou invalide : aucun libellé (null).
 *
 * Appelant : pages/elus/[slug]/index.astro. Pas d'autre source d'accord ici.
 */

export type BirthYearGender = 'Male' | 'Female' | undefined;

export function birthYearLabel(
  year: number | null | undefined,
  gender: BirthYearGender,
): string | null {
  if (year == null || !Number.isInteger(year) || year < 1 || year > 9999)
    return null;
  if (gender === 'Female') return `Née en ${year}`;
  if (gender === 'Male') return `Né en ${year}`;
  return `Année de naissance : ${year}`;
}
