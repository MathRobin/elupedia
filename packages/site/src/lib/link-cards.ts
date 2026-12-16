/**
 * Logique pure des cartes « Liens extérieurs » de la fiche élu (#505).
 *
 * Appelant : `pages/elus/[slug]/index.astro`, qui garde les icônes et les
 * couleurs (`linkCardConfigs`) et délègue ici le contrôle d'URL, l'URL
 * affichée et le tri. Séparé de la page pour être testable sans base de
 * données.
 *
 * Piège : une URL vide ou non http(s) ne doit pas produire de carte (ni de
 * lien cassé), pour toutes les plateformes ; la page filtre avec `isHttpUrl`.
 */

/** Vrai si `u` est une URL http(s) analysable. */
export function isHttpUrl(u: string | null | undefined): boolean {
  try {
    const parsed = new URL((u ?? '').trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** URL abrégée affichée sous le libellé : sans schéma, sans « www. », sans « / » final. */
export function shortUrl(u: string): string {
  return u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
}

/** Tri par libellé, ordre français. Ne modifie pas la liste reçue. */
export function sortByLabel<T extends { label: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
}
