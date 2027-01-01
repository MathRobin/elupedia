/**
 * `GET /sitemap-index.xml` : index Sitemaps principal (#570, #552). Liste les
 * pages statiques, chaque partie des sitemaps des élus (une famille après
 * l'autre : `sitemap-elus-<famille>-N.xml`, 25 000 URLs au plus, #640) et chaque partie
 * des scrutins (`sitemap-scrutins-N.xml`, 10 000 URLs au plus, #640).
 * C'est l'URL déclarée dans `public/robots.txt`. Les totaux viennent des bornes
 * (une requête ; cache mémoire des bornes 5 min, `lib/sitemap-elus.ts`).
 * Cache CDN de la réponse : 24 h.
 */
import type { APIRoute } from 'astro';
import {
  elusBoundaries,
  elusPartLocs,
  elusSource,
  SITE,
  sitemapIndexXml,
} from '../lib/sitemap-elus.js';
import { scrutinsPartLocs, scrutinsTotal } from '../lib/sitemap-scrutins.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const [{ totals }, scrutins] = await Promise.all([
    elusBoundaries(elusSource()),
    scrutinsTotal(),
  ]);
  const locs = [
    `${SITE}/sitemap-static.xml`,
    ...elusPartLocs(totals),
    ...scrutinsPartLocs(scrutins),
  ];
  const body = sitemapIndexXml(locs);

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
