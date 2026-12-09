/**
 * Ordre de la queue de modération : nom de l'élu, puis prénom, en collation
 * française (casse et accents ignorés : « Élise » se range entre « Dupont » et
 * « Fabre »). Puis identifiant du lien, pour un ordre déterministe quand deux
 * liens concernent le même élu.
 *
 * Appelé par `listPendingLinks` (./actions.ts) après la requête, côté serveur.
 * Module à part : un fichier `'use server'` ne peut exporter que des fonctions
 * async, donc le comparateur ne peut pas vivre dans actions.ts.
 * Pas de dépendance à une collation de la base : le tri ne dépend pas de la
 * configuration ICU de Postgres sur Neon.
 */

export interface SortableLink {
  id: string;
  officialLastName: string;
  officialFirstName: string;
}

const collator = new Intl.Collator('fr', { sensitivity: 'base' });

export function compareLinks(a: SortableLink, b: SortableLink): number {
  return (
    collator.compare(a.officialLastName, b.officialLastName) ||
    collator.compare(a.officialFirstName, b.officialFirstName) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
