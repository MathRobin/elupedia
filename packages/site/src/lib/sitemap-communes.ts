/**
 * Sitemaps des pages commune et département (#647) : `sitemap-communes-N.xml`
 * (parties de 50 000 URL au plus, limite sitemaps.org) et `sitemap-departements.xml`,
 * listés par `sitemap-index.xml.ts`.
 *
 * Contenu d'un sitemap commune : une URL par commune ACTIVE de type `commune`
 * (`communes.type = 'commune'`, `is_active = true`), au slug canonique stocké
 * (`communes.slug`). Ni les communes déléguées ou associées, ni les
 * arrondissements (pas de page propre : 404), ni les anciens slugs
 * (`commune_slug_redirects` : 301, jamais listés), ni les communes absentes du
 * dernier millésime. Toutes les pages listées répondent 200 sans `noindex`.
 *
 * `lastmod` : la date de la dernière mise à jour connue de la commune, soit le
 * plus récent de `communes.updated_at` et de `mandates.updated_at` des mandats
 * en cours et non erronés de la commune (ce qui alimente la page). Omis si les
 * deux sont absents. Pas de date inventée.
 *
 * Table `communes` absente (production avant l'ingestion, erreur 42P01) ou
 * vide : 0 URL, sans erreur. L'index ne liste alors aucune partie commune, et
 * les réponses portent un cache court (`COURT_CACHE`) pour qu'une ingestion
 * soit visible vite.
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
export const COMMUNES_SITEMAP_PART_SIZE = 50_000;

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

/** `lastmod` W3C (UTC), le plus récent des dates connues, ou null. */
export function communeLastmod(
  communeUpdatedAt: Date | null,
  mandatesUpdatedAt: Date | null,
): Date | null {
  const dates = [communeUpdatedAt, mandatesUpdatedAt].filter(
    (d): d is Date => d instanceof Date && !Number.isNaN(d.getTime()),
  );
  if (dates.length === 0) return null;
  return dates.reduce((latest, d) => (d > latest ? d : latest));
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

/** XML d'une partie `part` (à partir de 1) : tranche de 50 000 communes. */
export function communesPartXml(
  rows: readonly CommuneSitemapRow[],
  part: number,
): string {
  const start = (part - 1) * COMMUNES_SITEMAP_PART_SIZE;
  const slice = rows.slice(start, start + COMMUNES_SITEMAP_PART_SIZE);
  return urlset(slice.map((row) => communeUrlEntry(row.slug, row.lastmod)));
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
 * Lignes du sitemap commune, triées par slug (ordre stable d'une génération à
 * l'autre). Table absente : liste vide. Une autre erreur remonte (500).
 */
export async function loadCommuneSitemapRows(): Promise<CommuneSitemapRow[]> {
  try {
    const rows = await getDb()
      .select({
        slug: communes.slug,
        communeUpdatedAt: communes.updatedAt,
        mandatesUpdatedAt: sql<Date | null>`(select max(m.updated_at) from mandates m where m.commune_code = ${communes.codeInsee} and m.end_date is null and m.erroneous = false)`,
      })
      .from(communes)
      .where(LISTED)
      .orderBy(communes.slug);
    return rows.map((row) => ({
      slug: row.slug,
      lastmod: communeLastmod(row.communeUpdatedAt, row.mandatesUpdatedAt),
    }));
  } catch (error) {
    if (isUndefinedTable(error)) return [];
    throw error;
  }
}
