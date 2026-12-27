/**
 * Logique pure des cartes « Liens extérieurs » de la fiche élu (#505, #534).
 *
 * Appelant : `pages/elus/[slug]/index.astro`, qui garde les icônes et les
 * couleurs (`linkCardConfigs`) et délègue ici le contrôle d'URL, l'URL
 * affichée, le tri et la règle `official_page` (#534). Séparé de la page pour
 * être testable sans base de données.
 *
 * Piège : une URL vide ou non http(s) ne doit pas produire de carte (ni de
 * lien cassé), pour toutes les plateformes ; la page filtre avec `isHttpUrl`.
 *
 * `official_page` (#534) : hors maires, c'est le site web de la commune ou
 * de la structure, affiché en carte « Site web ». Pour un maire, c'est la
 * carte « Mairie » (`mairieLink`) : une seule carte pour ce lien.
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

/**
 * Lien `official_page` d'un maire, rendu en carte « Mairie » : le premier dont
 * l'URL est http(s). Renvoie null hors maire ou sans URL exploitable.
 */
export function mairieLink<L extends { platform: string; url: string }>(
  links: readonly L[],
  isMaire: boolean,
): L | null {
  if (!isMaire) return null;
  return (
    links.find((l) => l.platform === 'official_page' && isHttpUrl(l.url)) ??
    null
  );
}

/**
 * Liens à afficher en carte plateforme : plateformes de `cardPlatforms` (le
 * jeu de la page) dont l'URL est http(s). Pour un maire, `official_page` est
 * exclu : il est porté par la carte « Mairie » (`mairieLink`), sans doublon.
 * Hors maire, `official_page` devient la carte « Site web » (#534).
 */
export function selectCardLinks<L extends { platform: string; url: string }>(
  links: readonly L[],
  cardPlatforms: ReadonlySet<string>,
  isMaire: boolean,
): L[] {
  return links.filter(
    (l) =>
      cardPlatforms.has(l.platform) &&
      isHttpUrl(l.url) &&
      !(isMaire && l.platform === 'official_page'),
  );
}
