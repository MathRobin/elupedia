/**
 * `GET /sitemap-elus-N.xml` : partie N (à partir de 1) du sitemap des élus
 * (#570), au plus 50 000 URLs. N hors de la liste, ou non entier positif : 404.
 * Découpage, lecture par pages keyset et garde : `lib/sitemap-elus.ts`.
 * Référencé par `sitemap-index.xml.ts` et par `sitemap-elus.xml.ts`.
 * Cache CDN 24 h.
 */
import type { APIRoute } from 'astro';
import { getDb } from '../lib/db.js';
import {
  buildElusPartXml,
  createDrizzleElusSource,
  elusSitemapPartCount,
} from '../lib/sitemap-elus.js';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const raw = params.part ?? '';
  if (!/^[1-9]\d*$/.test(raw)) {
    return new Response('Not found', { status: 404 });
  }
  const part = Number(raw) - 1;
  const source = createDrizzleElusSource(getDb());
  const total = await source.count();
  if (part >= elusSitemapPartCount(total)) {
    return new Response('Not found', { status: 404 });
  }

  const body = await buildElusPartXml(source, part);
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
