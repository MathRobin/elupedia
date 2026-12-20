/**
 * `GET /sitemap-elus.xml` : ancienne adresse du sitemap des élus (#570). Elle
 * répond désormais par un index des parties `sitemap-elus-N.xml` (50 000 URLs
 * au plus chacune), pour que les moteurs qui la connaissent continuent d'y
 * trouver les fiches. Le contenu des parties est dans `sitemap-elus-[part].xml.ts`.
 * Référencé aussi par `sitemap-index.xml.ts`, qui liste les parties directement.
 * Compte les fiches publiques (garde `publicOfficialCondition`) : une requête
 * sur la table. Cache CDN 24 h.
 */
import type { APIRoute } from 'astro';
import { getDb } from '../lib/db.js';
import {
  createDrizzleElusSource,
  elusPartLocs,
  sitemapIndexXml,
} from '../lib/sitemap-elus.js';

export const prerender = false;

export const GET: APIRoute = async () => {
  const source = createDrizzleElusSource(getDb());
  const total = await source.count();

  return new Response(sitemapIndexXml(elusPartLocs(total)), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
};
