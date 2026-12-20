/**
 * Faux de chaîne de requête pour les tests des lectures paginées (#575) :
 * `select().from(t).where(curseur).orderBy(id).limit(n)`. Utilisé avec le
 * mock de `gt` (`{ cursor: valeur }`) et `selectAllById` à petite page.
 *
 * Appelants : tests `*.test.ts` des upserts et des scripts qui lisent
 * `officials` ou `mandates` par page. Pas de code de production.
 *
 * Pièges :
 * - `where` n'applique le curseur que si la condition porte `cursor` (mock de
 *   `gt`). Les autres conditions (SQL réel, undefined) renvoient les lignes
 *   telles quelles, comme avant la pagination.
 * - La chaîne reste awaitable : une lecture non paginée (`await db.select()...`)
 *   reçoit toutes les lignes.
 * - Le curseur compare les `id` en chaîne (même règle que `selectAllById`).
 */

function idOf(row: unknown): string {
  return String((row as { id?: unknown }).id);
}

function filterByCursor<T>(rows: T[], cond: unknown): T[] {
  if (cond && typeof cond === 'object' && 'cursor' in cond) {
    const cursor = String((cond as { cursor: unknown }).cursor);
    return rows.filter((row) => idOf(row) > cursor);
  }
  return rows;
}

export function pagedChain<T>(rows: T[]) {
  return Object.assign(Promise.resolve(rows), {
    where: (cond?: unknown) => pagedChain(filterByCursor(rows, cond)),
    orderBy: () =>
      pagedChain([...rows].sort((a, b) => (idOf(a) < idOf(b) ? -1 : 1))),
    limit: (n: number) => Promise.resolve(rows.slice(0, n)),
  });
}
