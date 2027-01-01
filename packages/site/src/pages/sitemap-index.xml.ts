/**
 * `GET /sitemap-index.xml` : index Sitemaps principal (#570, #552). Liste les
 * pages statiques, chaque partie des sitemaps des élus (une famille après
 * l'autre : `sitemap-elus-<famille>-N.xml`, 50 000 URLs au plus), les parties des
 * communes (`sitemap-communes-N.xml`), les départements et les scrutins (#647).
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
import {
  COURT_CACHE,
  LONG_CACHE,
  communesPartLocs,
  countCommunesForSitemap,
} from '../lib/sitemap-communes.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const { totals } = await elusBoundaries(elusSource());
  const communesTotal = await countCommunesForSitemap();
  const locs = [
    `${SITE}/sitemap-static.xml`,
    ...elusPartLocs(totals),
    ...communesPartLocs(communesTotal),
    `${SITE}/sitemap-departements.xml`,
    `${SITE}/sitemap-scrutins.xml`,
  ];
  const body = sitemapIndexXml(locs);

  // Communes absentes ou pas encore importées : index valable peu de temps.
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': communesTotal > 0 ? LONG_CACHE : COURT_CACHE,
    },
  });
};
