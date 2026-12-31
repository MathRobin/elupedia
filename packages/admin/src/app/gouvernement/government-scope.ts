/**
 * Portée de l'onglet « Mandats gouvernementaux » de /gouvernement (#538, lot 3) :
 * mandats en cours, terminés ou tous. Fonctions pures, sans React ni base : la
 * liste complète est chargée une fois (`listGovernmentMandates`), la portée,
 * le filtre « Sans décret » et la pagination se calculent ici.
 * Appelant : page.tsx (CurrentMandatesTab). Testé par government-scope.test.ts.
 */

export type GovernmentScope = 'en_cours' | 'termines' | 'tous';

export const GOVERNMENT_SCOPE_LABELS: Record<GovernmentScope, string> = {
  en_cours: 'En cours',
  termines: 'Terminés',
  tous: 'Tous',
};

/** Lignes par page dans l'onglet (pagination côté client). */
export const GOVERNMENT_PAGE_SIZE = 50;

/** Ne garde que les mandats de la portée. Un mandat en cours a une fin nulle. */
export function filterGovernmentScope<T extends { endDate: string | null }>(
  rows: T[],
  scope: GovernmentScope,
): T[] {
  if (scope === 'tous') return rows;
  return rows.filter((r) =>
    scope === 'en_cours' ? r.endDate === null : r.endDate !== null,
  );
}

/**
 * Message affiché quand la portée et le filtre « Sans décret » ne donnent
 * aucune ligne (#538, lot 3). Null s'il reste des lignes.
 */
export function emptyScopeMessage(
  count: number,
  scope: GovernmentScope,
  withoutDecree: boolean,
): string | null {
  if (count > 0) return null;
  const parts = [`portée « ${GOVERNMENT_SCOPE_LABELS[scope]} »`];
  if (withoutDecree) parts.push('sans décret');
  return `Aucun mandat pour ce filtre (${parts.join(', ')}).`;
}

/** Nombre de pages, au moins une même vide. */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** Tranche de la page demandée, bornée à la dernière page existante. */
export function pageSlice<T>(rows: T[], page: number, pageSize: number): T[] {
  const last = pageCount(rows.length, pageSize);
  const current = Math.min(Math.max(1, page), last);
  return rows.slice((current - 1) * pageSize, current * pageSize);
}
