/**
 * `GET /sitemap-elus.xml` : une entrée par fiche élu ayant un slug (les
 * fiches sans slug, accessibles par UUID, ne sont pas référencées). Lit la
 * table `officials` en entier à chaque génération ; cache CDN 24 h.
 * Référencé par `sitemap-index.xml.ts`.
 *
 * Garde #573 (temporaire) : les élus dont tous les mandats sont masqués
 * (conseiller municipal) ne sont pas listés (`publicOfficialCondition`).
 */
import type { APIRoute } from 'astro';
import { getDb } from '../lib/db.js';
import { officials, publicOfficialCondition } from '@elupedia/shared';
import { and, isNotNull } from 'drizzle-orm';

const SITE = 'https://www.elupedia.fr';

export const prerender = false;

export const GET: APIRoute = async () => {
  const db = getDb();

  const rows = await db
    .select({ slug: officials.slug })
    .from(officials)
    .where(and(isNotNull(officials.slug), publicOfficialCondition()));

  const urls = rows
    .map(
      (official) =>
        `  <url>
    <loc>${SITE}/elus/${official.slug}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`,
    )
    .join('\n');

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`;

  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
