/**
 * Sitemap des scrutins découpé en parties (#640) : `sitemap-scrutins-N.xml`,
 * 10 000 adresses au plus par partie (≈ 1,7 Mo, soit bien sous la limite de
 * 10 Mo d'une réponse mise en cache par le CDN Vercel ; en production le
 * fichier unique faisait 10,0 Mo et n'était jamais servi depuis le cache).
 *
 * Ordre des parties : date du scrutin puis identifiant (`ballots.date`, `ballots.id`),
 * stable d'une requête à l'autre. Un scrutin récent s'ajoute en fin de liste : les
 * parties déjà lues ne bougent pas. Un scrutin daté d'avant les derniers ajoutés
 * (import historique) décale les suivants d'une partie à l'autre, jusqu'à la
 * génération suivante (cache CDN 24 h). Le total, lu pour l'index, est gardé 5 min
 * en mémoire, comme les bornes des élus (`lib/sitemap-elus.ts`).
 *
 * Appelants : pages/sitemap-scrutins.xml.ts (index des parties),
 * pages/sitemap-scrutins-[part].xml.ts (une partie), pages/sitemap-index.xml.ts
 * (adresses des parties). Tests : sitemap-scrutins.test.ts.
 *
 * Pièges : changer `SCRUTINS_SITEMAP_PART_SIZE` change les adresses lues par les
 * robots (index à jour à chaque fois, sans redirection). Le test garde une
 * marge sous la limite de taille ; ne pas la relever sans vérifier la taille
 * mesurée en production.
 */
import { sql } from 'drizzle-orm';
import { ballots } from '@elupedia/shared';
import { getDb } from './db.js';
import { SITE, sitemapIndexXml } from './sitemap-elus.js';

/** Adresses de scrutin par partie. */
export const SCRUTINS_SITEMAP_PART_SIZE = 10_000;
/** Durée de vie du total en mémoire. */
export const SCRUTINS_TOTAL_TTL_MS = 5 * 60 * 1000;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const URLSET_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/** Nombre de parties (au moins une, même sans scrutin). */
export function scrutinsPartCount(total: number): number {
  return Math.max(1, Math.ceil(total / SCRUTINS_SITEMAP_PART_SIZE));
}

/** Adresse d'une partie, N à partir de 1. */
export function scrutinsPartLoc(part: number): string {
  return `${SITE}/sitemap-scrutins-${part}.xml`;
}

/** Adresses de toutes les parties pour un total donné. */
export function scrutinsPartLocs(total: number): string[] {
  return Array.from({ length: scrutinsPartCount(total) }, (_, i) =>
    scrutinsPartLoc(i + 1),
  );
}

/** Entrée d'un scrutin dans la partie. */
export function scrutinUrlEntry(id: string): string {
  return `  <url>
    <loc>${SITE}/scrutins/${id}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`;
}

/** XML d'une partie à partir des identifiants de ses scrutins. */
export function scrutinsPartXml(ids: readonly string[]): string {
  return `${XML_HEADER}
<urlset xmlns="${URLSET_NS}">
${ids.map(scrutinUrlEntry).join('\n')}
</urlset>`;
}

let totalCache: { at: number; value: Promise<number> } | null = null;

/** Nombre de scrutins, lu une fois par 5 min. */
export function scrutinsTotal(now: number = Date.now()): Promise<number> {
  if (totalCache && now - totalCache.at < SCRUTINS_TOTAL_TTL_MS)
    return totalCache.value;
  const value = getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(ballots)
    .then((rows) => Number(rows[0]?.n ?? 0));
  totalCache = { at: now, value };
  value.catch(() => {
    if (totalCache?.value === value) totalCache = null;
  });
  return value;
}

/** Index des parties (ancienne adresse `/sitemap-scrutins.xml`). */
export function scrutinsIndexXml(total: number): string {
  return sitemapIndexXml(scrutinsPartLocs(total));
}

/** Réponse d'une partie : 404 si N n'est pas un entier positif dans la liste. */
export async function scrutinsPartResponse(raw: string): Promise<Response> {
  if (!/^[1-9]\d*$/.test(raw))
    return new Response('Not found', { status: 404 });
  const part = Number(raw);
  const total = await scrutinsTotal();
  if (part > scrutinsPartCount(total))
    return new Response('Not found', { status: 404 });

  const rows = await getDb()
    .select({ id: ballots.id })
    .from(ballots)
    .orderBy(ballots.date, ballots.id)
    .limit(SCRUTINS_SITEMAP_PART_SIZE)
    .offset((part - 1) * SCRUTINS_SITEMAP_PART_SIZE);
  return new Response(scrutinsPartXml(rows.map((r) => r.id)), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
}
