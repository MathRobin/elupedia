/**
 * Découpage du sitemap des fiches élus (#570) en parties de 50 000 URLs au
 * plus (limite du protocole sitemaps.org), référencées par un index.
 *
 * Source : table `officials`, fiches publiques ayant un slug. La garde
 * d'exposition (`publicOfficialCondition`, packages/shared/src/public-visibility.ts)
 * filtre chaque requête : un élu dont tous les mandats sont masqués n'est listé
 * dans aucune partie.
 *
 * Découpage : positions 0-based dans l'ordre croissant de `id`. La partie p
 * (0-based) couvre les positions [p × 50 000, (p + 1) × 50 000 − 1]. Ses bornes
 * sont les ids aux positions p × 50 000 − 1 (exclue) et (p + 1) × 50 000 − 1
 * (incluse). Lecture par pages keyset de `ELUS_SITEMAP_BATCH_SIZE` lignes :
 * jamais toute la table en mémoire. Une partie est entièrement construite
 * avant envoi : une erreur de base donne une 500 et non un XML tronqué mis en
 * cache CDN.
 *
 * Stabilité : l'ordre est déterministe, donc pas de trou ni de doublon tant que
 * l'ensemble des fiches publiques ne change pas. Un ajout ou un masquage entre
 * deux générations (cache CDN 24 h) peut décaler quelques URLs d'une partie à
 * l'autre jusqu'à la génération suivante.
 *
 * Appelants : pages/sitemap-index.xml.ts (index principal),
 * pages/sitemap-elus.xml.ts (ancienne URL, index des parties),
 * pages/sitemap-elus-[part].xml.ts (une partie).
 * Tests : lib/sitemap-elus.test.ts (source en mémoire, sans base).
 */
import { and, asc, gt, isNotNull, lte, sql } from 'drizzle-orm';
import { officials, publicOfficialCondition } from '@elupedia/shared';
import type { getDb } from './db.js';

export const SITE = 'https://www.elupedia.fr';

/** URLs maximum par partie (protocole sitemaps.org : 50 000). */
export const ELUS_SITEMAP_PART_SIZE = 50_000;

/** Lignes lues par requête keyset : quelques Mo au plus par page. */
export const ELUS_SITEMAP_BATCH_SIZE = 5_000;

export interface OfficialSlugRow {
  id: string;
  slug: string;
}

/** Accès aux fiches publiques avec slug, ordonnées par id. Interface testable. */
export interface ElusSitemapSource {
  /** Nombre de fiches publiques avec slug. */
  count(): Promise<number>;
  /** Id de la fiche publique à la position donnée (0-based), ou null hors liste. */
  idAt(position: number): Promise<string | null>;
  /**
   * Jusqu'à `limit` fiches publiques d'id strictement supérieur à `after`
   * (si fourni) et inférieur ou égal à `upTo` (si fourni), triées par id.
   */
  page(
    after: string | null,
    upTo: string | null,
    limit: number,
  ): Promise<OfficialSlugRow[]>;
}

/** Nombre de parties : au moins une, même sans fiche (index valide). */
export function elusSitemapPartCount(total: number): number {
  return Math.max(1, Math.ceil(total / ELUS_SITEMAP_PART_SIZE));
}

/** Source Drizzle branchée sur la base du site (lecture seule). */
export function createDrizzleElusSource(
  db: ReturnType<typeof getDb>,
): ElusSitemapSource {
  return {
    async count() {
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(officials)
        .where(and(isNotNull(officials.slug), publicOfficialCondition()));
      return row?.n ?? 0;
    },
    async idAt(position) {
      const [row] = await db
        .select({ id: officials.id })
        .from(officials)
        .where(and(isNotNull(officials.slug), publicOfficialCondition()))
        .orderBy(asc(officials.id))
        .offset(position)
        .limit(1);
      return row?.id ?? null;
    },
    async page(after, upTo, limit) {
      const rows = await db
        .select({ id: officials.id, slug: officials.slug })
        .from(officials)
        .where(
          and(
            isNotNull(officials.slug),
            publicOfficialCondition(),
            after !== null ? gt(officials.id, after) : undefined,
            upTo !== null ? lte(officials.id, upTo) : undefined,
          ),
        )
        .orderBy(asc(officials.id))
        .limit(limit);
      return rows.map((row) => {
        if (row.slug === null) {
          throw new Error('sitemap élus : fiche sans slug malgré le filtre');
        }
        return { id: row.id, slug: row.slug };
      });
    },
  };
}

/** Bornes (exclue, incluse) d'une partie, selon la position des fiches. */
export async function elusPartBounds(
  source: ElusSitemapSource,
  part: number,
): Promise<{ after: string | null; upTo: string | null }> {
  const after =
    part === 0 ? null : await source.idAt(part * ELUS_SITEMAP_PART_SIZE - 1);
  if (part > 0 && after === null) {
    // Partie demandée au-delà de la liste (changement entre deux requêtes) :
    // sans borne, la partie listerait toute la table.
    throw new Error(`sitemap élus : partie ${part + 1} hors liste`);
  }
  const upTo = await source.idAt((part + 1) * ELUS_SITEMAP_PART_SIZE - 1);
  return { after, upTo };
}

/** Lignes d'une partie (0-based), lues par pages keyset. */
export async function readElusPart(
  source: ElusSitemapSource,
  part: number,
  batchSize: number = ELUS_SITEMAP_BATCH_SIZE,
): Promise<OfficialSlugRow[]> {
  const { after, upTo } = await elusPartBounds(source, part);
  const rows: OfficialSlugRow[] = [];
  let cursor = after;
  for (;;) {
    const page = await source.page(cursor, upTo, batchSize);
    rows.push(...page);
    if (page.length < batchSize) break;
    cursor = page[page.length - 1]!.id;
  }
  if (rows.length > ELUS_SITEMAP_PART_SIZE) {
    throw new Error('sitemap élus : partie au-delà de 50 000 URLs');
  }
  return rows;
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const URLSET_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/** Entrée `<url>` d'une fiche élu. */
export function elusUrlEntry(slug: string): string {
  return `  <url>
    <loc>${SITE}/elus/${slug}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`;
}

/** XML d'une partie du sitemap des élus. */
export async function buildElusPartXml(
  source: ElusSitemapSource,
  part: number,
): Promise<string> {
  const rows = await readElusPart(source, part);
  const urls = rows.map((row) => elusUrlEntry(row.slug)).join('\n');
  return `${XML_HEADER}
<urlset xmlns="${URLSET_NS}">
${urls}
</urlset>`;
}

/** Adresse publique de la partie `part` (0-based). */
export function elusPartLoc(part: number): string {
  return `${SITE}/sitemap-elus-${part + 1}.xml`;
}

/** XML d'un index de sitemaps à partir d'une liste d'adresses. */
export function sitemapIndexXml(locs: string[]): string {
  const entries = locs.map((loc) => `  <sitemap><loc>${loc}</loc></sitemap>`);
  return `${XML_HEADER}
<sitemapindex xmlns="${URLSET_NS}">
${entries.join('\n')}
</sitemapindex>`;
}

/** Adresses des parties du sitemap des élus, pour un total donné. */
export function elusPartLocs(total: number): string[] {
  const count = elusSitemapPartCount(total);
  return Array.from({ length: count }, (_, part) => elusPartLoc(part));
}
