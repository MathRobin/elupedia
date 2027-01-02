/**
 * `GET /sitemap-communes-N.xml` : partie N (à partir de 1) du sitemap des pages
 * commune (#647). Au plus 25 000 URL par partie. Une partie sans ligne (N hors
 * des parties existantes, N non entier positif, table absente ou vide) : 404.
 * Une seule requête par appel, bornée à la partie. Contenu et règles :
 * lib/sitemap-communes.ts. Cache CDN 24 h (une partie vide n'est jamais mise en cache : 404). Référencé par `sitemap-index.xml.ts`.
 */
import type { APIRoute } from 'astro';
import {
  LONG_CACHE,
  communesPartXml,
  loadCommuneSitemapRows,
} from '../lib/sitemap-communes.js';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const raw = params.part ?? '';
  if (!/^[1-9]\d*$/.test(raw)) {
    return new Response('Not found', { status: 404 });
  }
  const rows = await loadCommuneSitemapRows(Number(raw));
  if (rows.length === 0) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(communesPartXml(rows), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': LONG_CACHE,
    },
  });
};
