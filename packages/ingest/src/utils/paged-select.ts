/**
 * Lecture paginée d'une table entière, par clé croissante `id` (keyset), pour
 * les upserts dont la lecture préalable (fiches, mandats d'un type) dépasse la
 * limite de réponse du driver HTTP Neon (64 MiB, erreur 507 « response is too
 * large »). Une requête sans limite, à 500 000 lignes, casse ; une page de
 * `DEFAULT_PAGE_SIZE` lignes reste loin de la limite.
 *
 * Appelants : upsert/conseillers-municipaux.ts (fiches et mandats du type),
 * reconcile-elections.ts, les upserts RNE maires, conseillers (dép., rég.,
 * arr., EPCI, fde), membres-assemblee, membres-afe, et les scripts
 * main-decorations, main-reconcile-decorations, run-official-slug-repair,
 * backfill-mayor-history (#575). Les lectures restantes sont listées dans
 * docs/KNOWN-ISSUES.md (voir docs/INGEST.md, « Lectures en une requête »).
 *
 * Pièges :
 * - La fonction `fetchPage` reçoit l'id après lequel reprendre (`null` pour la
 *   première page) et la taille de page. Elle DOIT trier par `id` croissant
 *   et filtrer `id > afterId`. Chaque page est contrôlée (ids strictement
 *   croissants, première ligne après le curseur) : un oubli fait échouer le run
 *   au lieu de sauter ou de dupliquer des lignes en silence.
 * - La boucle s'arrête sur une page plus courte que `pageSize` : une table
 *   dont le nombre de lignes est un multiple exact de `pageSize` fait un appel
 *   de plus, qui renvoie une page vide.
 * - Les ids doivent être des chaînes (uuid en minuscules, ordre texte = ordre
 *   SQL pour un uuid). Une ligne sans `id` lève une erreur.
 */

/** Lignes par page : ~20 000 fiches ou mandats font quelques Mo, très en dessous de 64 MiB. */
export const DEFAULT_PAGE_SIZE = 20000;

/**
 * Vérifie qu'une page est triée par id strictement croissant et qu'elle
 * commence après le curseur. Un ORDER BY oublié ou un filtre `id > afterId`
 * absent fait échouer le run tout de suite, au lieu de sauter ou dupliquer des
 * lignes en silence.
 */
function assertOrderedPage<T extends { id: string }>(
  page: T[],
  afterId: string | null,
): void {
  let previous = afterId;
  for (const row of page) {
    if (typeof row.id !== 'string' || row.id === '') {
      throw new Error('selectAllById : ligne sans id, pagination impossible');
    }
    if (previous !== null && row.id <= previous) {
      throw new Error(
        'selectAllById : ordre des ids non strictement croissant, pagination interrompue',
      );
    }
    previous = row.id;
  }
}

export async function selectAllById<T extends { id: string }>(
  fetchPage: (afterId: string | null, limit: number) => Promise<T[]>,
  pageSize: number = DEFAULT_PAGE_SIZE,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error(`pageSize invalide : ${pageSize}`);
  }
  const all: T[] = [];
  let afterId: string | null = null;
  for (;;) {
    const page: T[] = await fetchPage(afterId, pageSize);
    assertOrderedPage(page, afterId);
    all.push(...page);
    if (page.length < pageSize) break;
    afterId = page[page.length - 1]!.id;
  }
  return all;
}

/**
 * Index clé → fiche pour les lectures paginées de `officials` (#575). Règle
 * unique : en cas de clé en double (même nom, prénom, naissance), c'est la
 * fiche dont l'id est le plus petit qui gagne. Les lectures arrivent en ordre
 * d'id croissant, donc le premier écrit gagne ; sans ce garde-fou, le dernier
 * écrit gagnait, et l'ordre physique de la table décidait. Règle documentée
 * dans docs/INGEST.md, « Lectures en une requête ».
 */
export function putIfAbsent<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (!map.has(key)) map.set(key, value);
}
