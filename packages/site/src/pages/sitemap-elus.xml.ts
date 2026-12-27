/**
 * `GET /sitemap-elus.xml` : ancienne adresse du sitemap des élus (#570). Elle
 * répond par un index de toutes les parties des familles (#552), pour que les
 * moteurs qui la connaissent retrouvent les fiches. Le contenu des parties est
 * dans `sitemap-elus-<famille>-[part].xml.ts`. Totaux et bornes lus une fois
 * par 5 min (`lib/sitemap-elus.ts`). Cache CDN 24 h.
 */
import type { APIRoute } from 'astro';
import {
  elusBoundaries,
  elusPartLocs,
  elusSource,
  sitemapIndexXml,
} from '../lib/sitemap-elus.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const { totals } = await elusBoundaries(elusSource());

  return new Response(sitemapIndexXml(elusPartLocs(totals)), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
