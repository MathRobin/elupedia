/**
 * Ordre de la queue de modération : prénom de l'élu, puis nom, en collation
 * française (casse et accents ignorés : « Émile » se range avec « Emile »,
 * avant « Frédéric »). Le prénom est l'ordre affiché dans la colonne Élu
 * (« Prénom NOM »). Puis identifiant du lien, pour un ordre déterministe quand
 * deux liens concernent le même élu.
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
    collator.compare(a.officialFirstName, b.officialFirstName) ||
    collator.compare(a.officialLastName, b.officialLastName) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
