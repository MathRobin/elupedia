/**
 * `GET /sitemap-communes-N.xml` : partie N (à partir de 1) du sitemap des pages
 * commune (#647). Au plus 50 000 URL par partie. N hors des parties existantes,
 * ou non entier positif : 404. Contenu et règles : lib/sitemap-communes.ts.
 * Table `communes` absente ou vide : 0 partie, donc 404 pour toute adresse ;
 * l'index ne les liste pas. Cache CDN 24 h (5 min si la partie est vide).
 * Référencé par `sitemap-index.xml.ts`.
 */
import type { APIRoute } from 'astro';
import {
  COURT_CACHE,
  LONG_CACHE,
  communesPartXml,
  countCommunesForSitemap,
  communesPartCount,
  loadCommuneSitemapRows,
} from '../lib/sitemap-communes.js';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const raw = params.part ?? '';
  if (!/^[1-9]\d*$/.test(raw)) {
    return new Response('Not found', { status: 404 });
  }
  const part = Number(raw);
  const total = await countCommunesForSitemap();
  if (part > communesPartCount(total)) {
    return new Response('Not found', { status: 404 });
  }
  const rows = await loadCommuneSitemapRows();
  return new Response(communesPartXml(rows, part), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': rows.length > 0 ? LONG_CACHE : COURT_CACHE,
    },
  });
};
