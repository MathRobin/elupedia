/**
 * Liens publiés d'un élu, affichés à côté de son nom dans la queue de
 * modération (/moderation, voir page.tsx et published-link-icons.tsx).
 *
 * Module pur, sans 'use server' : `groupPublishedLinks` est appelé par
 * `listPendingLinks` (./actions.ts) côté serveur, après la lecture de
 * `external_links` où `status = 'published'` pour les élus de la file. Les
 * types, libellés et l'URL sûre servent au composant client.
 *
 * Lecture seule : rien n'écrit `external_links`. Approuver ou rejeter un lien
 * en attente ne touche pas aux liens déjà publiés de l'élu.
 *
 * Pas de couleur par plateforme : chaque lien a un monogramme en lettres et un
 * libellé texte (plateforme et URL), pour un lecteur daltonien.
 */

export interface PublishedLink {
  id: string;
  platform: string;
  url: string;
}

export interface PublishedLinkRow extends PublishedLink {
  officialId: string;
}

/** Libellés des plateformes (valeurs de `platformEnum`, packages/shared). */
export const platformLabels: Record<string, string> = {
  twitter: 'X (Twitter)',
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  wikipedia_fr: 'Wikipédia',
  official_page: 'Fiche officielle',
  personal_website: 'Site personnel',
  madada: 'MaDada.fr',
};

/** Monogramme affiché dans l'icône de chaque lien. */
const platformMonograms: Record<string, string> = {
  twitter: 'X',
  facebook: 'FB',
  instagram: 'IG',
  youtube: 'YT',
  tiktok: 'TT',
  linkedin: 'in',
  wikipedia_fr: 'W',
  official_page: 'Off',
  personal_website: 'Web',
  madada: 'MD',
};

export function platformLabel(platform: string): string {
  return platformLabels[platform] ?? platform;
}

export function platformMonogram(platform: string): string {
  return platformMonograms[platform] ?? platform.slice(0, 2).toUpperCase();
}

/** Vrai seulement pour http(s) : l'URL est rendue dans un lien cliquable. */
export function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function comparePublished(a: PublishedLink, b: PublishedLink): number {
  if (a.platform !== b.platform) return a.platform < b.platform ? -1 : 1;
  if (a.url !== b.url) return a.url < b.url ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Regroupe les liens publiés par élu. Les liens d'un même élu sont triés par
 * plateforme puis URL, pour un ordre stable d'une requête à l'autre. Un
 * officialId absent de la file est accepté : il reste dans la table et n'est
 * simplement pas lu.
 */
export function groupPublishedLinks(
  rows: PublishedLinkRow[],
): Map<string, PublishedLink[]> {
  const byOfficial = new Map<string, PublishedLink[]>();
  for (const { officialId, id, platform, url } of rows) {
    const list = byOfficial.get(officialId) ?? [];
    list.push({ id, platform, url });
    byOfficial.set(officialId, list);
  }
  for (const list of byOfficial.values()) {
    list.sort(comparePublished);
  }
  return byOfficial;
}
