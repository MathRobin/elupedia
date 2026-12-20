/**
 * `GET /sitemap-index.xml` : index Sitemaps principal (#570). Liste les pages
 * statiques, chaque partie du sitemap des élus (`sitemap-elus-N.xml`, 50 000
 * URLs au plus) et les scrutins. C'est l'URL déclarée dans `public/robots.txt`.
 * Le nombre de parties vient d'un comptage des fiches publiques (garde
 * `publicOfficialCondition`). Cache CDN 24 h.
 */
import type { APIRoute } from 'astro';
import { getDb } from '../lib/db.js';
import {
  createDrizzleElusSource,
  elusPartLocs,
  SITE,
  sitemapIndexXml,
} from '../lib/sitemap-elus.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const total = await createDrizzleElusSource(getDb()).count();
  const locs = [
    `${SITE}/sitemap-static.xml`,
    ...elusPartLocs(total),
    `${SITE}/sitemap-scrutins.xml`,
  ];
  const body = sitemapIndexXml(locs);

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
