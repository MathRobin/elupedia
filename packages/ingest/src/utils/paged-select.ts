/**
 * Lecture paginée d'une table entière, par clé croissante `id` (keyset), pour
 * les upserts dont la lecture préalable (fiches, mandats d'un type) dépasse la
 * limite de réponse du driver HTTP Neon (64 MiB, erreur 507 « response is too
 * large »). Une requête sans limite, à 500 000 lignes, casse ; une page de
 * `DEFAULT_PAGE_SIZE` lignes reste loin de la limite.
 *
 * Appelants : upsert/conseillers-municipaux.ts (fiches et mandats du type).
 * Les autres upserts RNE lisent encore la table `officials` en une requête :
 * même risque dès ~500 000 fiches (voir docs/INGEST.md, « Lectures en une
 * requête »).
 *
 * Pièges :
 * - La fonction `fetchPage` reçoit l'id après lequel reprendre (`null` pour la
 *   première page) et la taille de page. Elle DOIT trier par `id` croissant
 *   et filtrer `id > afterId`, sinon la pagination boucle ou saute des lignes.
 * - La boucle s'arrête sur une page plus courte que `pageSize` : une table
 *   dont le nombre de lignes est un multiple exact de `pageSize` fait un appel
 *   de plus, qui renvoie une page vide.
 * - Les ids doivent être des chaînes (uuid en minuscules, ordre texte = ordre
 *   SQL pour un uuid). Une ligne sans `id` lève une erreur.
 */

/** Lignes par page : ~20 000 fiches ou mandats font quelques Mo, très en dessous de 64 MiB. */
export const DEFAULT_PAGE_SIZE = 20000;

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
    all.push(...page);
    if (page.length < pageSize) break;
    const last: T | undefined = page[page.length - 1];
    if (!last || typeof last.id !== 'string' || last.id === '') {
      throw new Error('selectAllById : ligne sans id, pagination impossible');
    }
    if (afterId !== null && last.id <= afterId) {
      throw new Error(
        'selectAllById : curseur non croissant, pagination interrompue',
      );
    }
    afterId = last.id;
  }
  return all;
}
