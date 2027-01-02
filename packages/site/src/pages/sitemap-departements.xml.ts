/**
 * `GET /sitemap-departements.xml` : une URL par page département (#647), codes
 * de `DEPARTEMENT_PAGE_CODES`, à l'adresse canonique. Aucune lecture base.
 * Cache CDN 24 h. Référencé par `sitemap-index.xml.ts`. Contenu : lib/sitemap-communes.ts.
 */
import type { APIRoute } from 'astro';
import { LONG_CACHE, departementsSitemapXml } from '../lib/sitemap-communes.js';

export const prerender = false;

export const GET: APIRoute = () =>
  new Response(departementsSitemapXml(), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': LONG_CACHE,
    },
  });
