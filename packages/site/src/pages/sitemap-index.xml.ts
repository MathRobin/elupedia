/**
 * `GET /sitemap-index.xml` : index Sitemaps principal (#570, #552). Liste les
 * pages statiques, chaque partie des sitemaps des élus (une famille après
 * l'autre : `sitemap-elus-<famille>-N.xml`, 25 000 URLs au plus, #640), les
 * parties des communes (`sitemap-communes-N.xml`, 25 000 URLs au plus, #647),
 * le sitemap des départements (#647) et chaque partie des scrutins
 * (`sitemap-scrutins-N.xml`, 10 000 URLs au plus, #640). Ne liste jamais
 * `/sitemap-scrutins.xml` (qui répond un index : pas d'index dans un index).
 * C'est l'URL déclarée dans `public/robots.txt`. Les totaux viennent des bornes
 * (une requête ; cache mémoire des bornes 5 min, `lib/sitemap-elus.ts`), lus en
 * parallèle avec le total des communes et des scrutins.
 * Cache CDN de la réponse : 24 h, 5 min si la table `communes` est vide ou absente.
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
import { scrutinsPartLocs, scrutinsTotal } from '../lib/sitemap-scrutins.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const [{ totals }, communesTotal, scrutins] = await Promise.all([
    elusBoundaries(elusSource()),
    countCommunesForSitemap(),
    scrutinsTotal(),
  ]);
  const locs = [
    `${SITE}/sitemap-static.xml`,
    ...elusPartLocs(totals),
    ...communesPartLocs(communesTotal),
    `${SITE}/sitemap-departements.xml`,
    ...scrutinsPartLocs(scrutins),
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
