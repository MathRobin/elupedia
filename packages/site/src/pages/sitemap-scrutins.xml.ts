/**
 * `GET /sitemap-scrutins.xml` : ancienne adresse du sitemap des scrutins. Depuis
 * #640, elle répond par un index des parties `sitemap-scrutins-N.xml` (10 000
 * adresses au plus chacune), comme `/sitemap-elus.xml` pour les élus. Cache CDN 24 h.
 * Logique dans `lib/sitemap-scrutins.ts`.
 */
import type { APIRoute } from 'astro';
import { scrutinsIndexXml, scrutinsTotal } from '../lib/sitemap-scrutins.js';

export const prerender = false;

export const GET: APIRoute = async () =>
  new Response(scrutinsIndexXml(await scrutinsTotal()), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
