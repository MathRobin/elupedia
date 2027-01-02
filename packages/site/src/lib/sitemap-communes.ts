/**
 * Sitemaps des pages commune et département (#647) : `sitemap-communes-N.xml`
 * (parties de 25 000 URL au plus : limite sitemaps.org de 50 000 et taille de 10 Mo
 * visée par partie, voir `COMMUNES_SITEMAP_PART_SIZE`) et `sitemap-departements.xml`,
 * listés par `sitemap-index.xml.ts`.
 *
 * Contenu d'un sitemap commune : une URL par commune ACTIVE de type `commune`
 * (`communes.type = 'commune'`, `is_active = true`), au slug canonique stocké
 * (`communes.slug`). Ni les communes déléguées ou associées, ni les
 * arrondissements (pas de page propre : 404), ni les anciens slugs
 * (`commune_slug_redirects` : 301, jamais listés), ni les communes absentes du
 * dernier millésime.
 *
 * `lastmod` : `communes.updated_at`, seul champ fiable. `planCommuneChanges`
 * (ingest/upsert/communes.ts) n'écrit une ligne que si son contenu change, donc
 * la date bouge au changement réel. Les dates des mandats ne sont PAS utilisées :
 * `ingest:maires` réécrit `mandates.updated_at` à chaque passage (tous les maires,
 * tous les 5 jours, docs/KNOWN-ISSUES.md), ce qui ferait bouger `lastmod` partout.
 * Omis si la date est absente (aucune date inventée).
 *
 * Table `communes` absente (production avant l'ingestion, erreur 42P01) ou
 * vide : 0 URL, sans erreur. L'index ne liste alors aucune partie commune, et
 * les réponses portent un cache court (`COURT_CACHE`) pour qu'une ingestion
 * soit visible vite.
 *
 * Une requête par partie : `order by slug limit 25 000 offset (N-1) * 25 000`.
 * Une partie hors des bornes donne une liste vide (404 côté route).
 *
 * Départements : une URL par code de `DEPARTEMENT_PAGE_CODES`, à l'adresse
 * canonique `departementHref(buildDepartementSlug(code))`. Sans lastmod (aucune
 * date de mise à jour propre au département).
 *
 * Appelants : pages/sitemap-index.xml.ts, pages/sitemap-communes-[part].xml.ts,
 * pages/sitemap-departements.xml.ts. Tests : lib/sitemap-communes.test.ts.
 */
import { and, eq, sql } from 'drizzle-orm';
import {
  DEPARTEMENT_PAGE_CODES,
  buildDepartementSlug,
  communes,
  departementHref,
} from '@elupedia/shared';
import { getDb } from './db.js';
import { isUndefinedTable } from './departement-data.js';
import { SITE, xmlEscape } from './sitemap-elus.js';

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const URLSET_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/** Filtre des communes listées : type `commune`, active. */
const LISTED = and(eq(communes.type, 'commune'), eq(communes.isActive, true));

/** Taille maximale d'une partie (limite du protocole sitemaps.org). */
/**
 * URL par partie. 25 000 et non 50 000 : une partie de 50 000 adresses pèse environ
 * 10 Mo en XML (mesure sur des slugs fictifs de 45 caractères), au-delà de ce que
 * Vercel met en cache. À 25 000, une partie reste sous 5 Mo.
 */
export const COMMUNES_SITEMAP_PART_SIZE = 25_000;

/** Cache d'une réponse qui dépend d'une table vide ou absente : court. */
export const COURT_CACHE = 'public, s-maxage=300, stale-while-revalidate=300';
/** Cache d'une réponse pleine : 24 h, comme les autres sitemaps. */
export const LONG_CACHE =
  'public, s-maxage=86400, stale-while-revalidate=86400';

export interface CommuneSitemapRow {
  slug: string;
  /** Date de dernière mise à jour connue, ou null si aucune. */
  lastmod: Date | null;
}

/** Nombre de parties pour un total de communes (0 si aucune). */
export function communesPartCount(total: number): number {
  return Math.ceil(total / COMMUNES_SITEMAP_PART_SIZE);
}

/** Adresse publique de la partie `part` (à partir de 1). */
export function communesPartLoc(part: number): string {
  return `${SITE}/sitemap-communes-${part}.xml`;
}

/** Adresses de toutes les parties communes, pour un total donné. */
export function communesPartLocs(total: number): string[] {
  return Array.from({ length: communesPartCount(total) }, (_, index) =>
    communesPartLoc(index + 1),
  );
}

/** Entrée `<url>` d'une page commune. Le slug est déjà un segment d'URL sûr. */
export function communeUrlEntry(slug: string, lastmod: Date | null): string {
  const loc = xmlEscape(`${SITE}/commune/${slug}`);
  const lastmodLine = lastmod
    ? `\n    <lastmod>${lastmod.toISOString()}</lastmod>`
    : '';
  return `  <url>
    <loc>${loc}</loc>${lastmodLine}
    <changefreq>monthly</changefreq>
    <priority>0.5</priority>
  </url>`;
}

/** Entrée `<url>` d'une page département (sans lastmod). */
export function departementUrlEntry(code: string): string {
  const loc = xmlEscape(
    `${SITE}${departementHref(buildDepartementSlug(code))}`,
  );
  return `  <url>
    <loc>${loc}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.4</priority>
  </url>`;
}

function urlset(entries: string[]): string {
  return `${XML_HEADER}
<urlset xmlns="${URLSET_NS}">
${entries.join('\n')}
</urlset>`;
}

/** XML d'une partie : les lignes déjà lues pour cette partie (au plus COMMUNES_SITEMAP_PART_SIZE). */
export function communesPartXml(rows: readonly CommuneSitemapRow[]): string {
  return urlset(rows.map((row) => communeUrlEntry(row.slug, row.lastmod)));
}

/** XML du sitemap des départements. */
export function departementsSitemapXml(): string {
  return urlset(
    DEPARTEMENT_PAGE_CODES.map((code) => departementUrlEntry(code)),
  );
}

/** Nombre de communes actives de type `commune`. 0 si la table est absente. */
export async function countCommunesForSitemap(): Promise<number> {
  try {
    const [row] = await getDb()
      .select({ total: sql<number>`count(*)::int` })
      .from(communes)
      .where(LISTED);
    return row?.total ?? 0;
  } catch (error) {
    if (isUndefinedTable(error)) return 0;
    throw error;
  }
}

/**
 * Lignes d'une partie (à partir de 1), triées par slug : une requête bornée à
 * COMMUNES_SITEMAP_PART_SIZE lignes. Vide si la partie dépasse le total, ou si la table est absente
 * (erreur 42P01 : liste vide). Une autre erreur remonte (500).
 */
export async function loadCommuneSitemapRows(
  part: number,
): Promise<CommuneSitemapRow[]> {
  try {
    const rows = await getDb()
      .select({ slug: communes.slug, updatedAt: communes.updatedAt })
      .from(communes)
      .where(LISTED)
      .orderBy(communes.slug)
      .limit(COMMUNES_SITEMAP_PART_SIZE)
      .offset((part - 1) * COMMUNES_SITEMAP_PART_SIZE);
    return rows.map((row) => ({
      slug: row.slug,
      lastmod: row.updatedAt,
    }));
  } catch (error) {
    if (isUndefinedTable(error)) return [];
    throw error;
  }
}
