/**
 * Liens publiés d'un élu, affichés à côté de son nom dans la queue de
 * modération (/moderation, voir page.tsx et published-link-icons.tsx).
 *
 * Module pur, sans 'use server' : `groupPublishedLinks` est appelé par
 * `listPendingLinks` (./actions.ts) côté serveur, après la lecture de
 * `external_links` où `status = 'published'` pour les élus de la file. Les
 * types, libellés et l'URL sûre servent au composant client.
 *
 * Lecture seule côté affichage : rien ici n'écrit `external_links`. Approuver
 * ou rejeter un lien en attente ne touche pas aux liens déjà publiés de l'élu.
 * Seule l'action « Remplacer » (actions.ts, `replaceLink`) les rejette, et
 * seulement ceux de même plateforme.
 *
 * Pas de couleur par plateforme : chaque lien a une icône (classe Font Awesome
 * dans published-link-icons.tsx) et un libellé texte (plateforme et URL), pour
 * un lecteur daltonien.
 */
import type { platformEnum } from '@elupedia/shared';

export interface PublishedLink {
  id: string;
  platform: string;
  url: string;
}

export interface PublishedLinkRow extends PublishedLink {
  officialId: string;
}

type Platform = (typeof platformEnum)[number];

/** Libellés des plateformes (valeurs de `platformEnum`, packages/shared). */
const platformLabels: Record<Platform, string> = {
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

function isPlatform(value: string): value is Platform {
  return Object.hasOwn(platformLabels, value);
}

export function platformLabel(platform: string): string {
  return isPlatform(platform) ? platformLabels[platform] : platform;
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
 * Liens publiés de même plateforme qu'un lien en attente : ce sont ceux que
 * « Remplacer » rejette. Vide si le bouton reste « Approuver ».
 */
export function publishedOnSamePlatform(
  platform: string,
  published: PublishedLink[],
): PublishedLink[] {
  return published.filter((link) => link.platform === platform);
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
