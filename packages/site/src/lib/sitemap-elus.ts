/**
 * Découpage du sitemap des fiches élus (#570) en parties de 50 000 URLs au
 * plus (limite du protocole sitemaps.org), référencées par un index.
 *
 * Source : table `officials`, fiches publiques ayant un slug. La garde
 * d'exposition (`publicOfficialCondition`, packages/shared/src/public-visibility.ts)
 * filtre chaque requête : un élu dont tous les mandats sont masqués n'est listé
 * dans aucune partie.
 *
 * Découpage : rangs 1-based dans l'ordre croissant de `id` parmi les fiches
 * publiques. La partie p (0-based) couvre les rangs [p × 50 000 + 1,
 * (p + 1) × 50 000]. Ses bornes sont les ids de rang p × 50 000 (exclu) et
 * (p + 1) × 50 000 (inclus). Ces bornes viennent d'une seule requête fenêtrée
 * (`row_number`), sans OFFSET, mise en cache 5 min en mémoire. Chaque partie se
 * lit ensuite par pages keyset de `ELUS_SITEMAP_BATCH_SIZE` lignes : jamais la
 * table en mémoire. Une partie est entièrement construite avant envoi : une
 * erreur de base donne une 500, pas un XML tronqué mis en cache CDN.
 *
 * Stabilité : ordre déterministe, donc pas de trou ni de doublon tant que
 * l'ensemble des fiches publiques ne change pas. Un ajout ou un masquage entre
 * deux générations (cache CDN 24 h) peut décaler quelques URLs d'une partie à
 * l'autre jusqu'à la génération suivante.
 *
 * Appelants : pages/sitemap-index.xml.ts (index principal),
 * pages/sitemap-elus.xml.ts (ancienne URL, index des parties),
 * pages/sitemap-elus-[part].xml.ts (une partie).
 * Tests : lib/sitemap-elus.test.ts (source en mémoire ; requête rendue en SQL).
 */
import { and, asc, gt, isNotNull, lte, sql } from 'drizzle-orm';
import { officials, publicOfficialCondition } from '@elupedia/shared';
import { getDb } from './db.js';

export const SITE = 'https://www.elupedia.fr';

/** URLs maximum par partie (protocole sitemaps.org : 50 000). */
export const ELUS_SITEMAP_PART_SIZE = 50_000;

/** Lignes lues par requête keyset : quelques Mo au plus par page. */
export const ELUS_SITEMAP_BATCH_SIZE = 5_000;

/** Durée de vie des bornes en mémoire (le cache CDN dure 24 h). */
export const ELUS_BOUNDARIES_TTL_MS = 5 * 60 * 1000;

export interface OfficialSlugRow {
  id: string;
  slug: string;
}

/** Ligne de la requête de bornes : id, rang 1-based, nombre total. */
export interface RankedOfficialRow {
  id: string;
  rn: number;
  total: number;
}

/** Bornes du sitemap : total des fiches publiques, et ids de rang k × 50 000. */
export interface ElusBoundaries {
  total: number;
  /** `ids[k]` = id de la fiche de rang (k + 1) × ELUS_SITEMAP_PART_SIZE. */
  ids: string[];
}

/** Accès aux fiches publiques avec slug, ordonnées par id. Interface testable. */
export interface ElusSitemapSource {
  /** Total et bornes des parties, en une requête. */
  boundaries(): Promise<ElusBoundaries>;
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

/**
 * Bornes à partir des lignes de la requête fenêtrée : ne garde que les rangs
 * multiples de 50 000 et le dernier rang (pour lire le total). Sans ligne, la
 * liste est vide : aucune fiche publique.
 */
export function boundariesFromRows(rows: RankedOfficialRow[]): ElusBoundaries {
  if (rows.length === 0) return { total: 0, ids: [] };
  const total = rows[0]!.total;
  const ids = rows
    .filter((row) => row.rn % ELUS_SITEMAP_PART_SIZE === 0)
    .sort((a, b) => a.rn - b.rn)
    .map((row) => row.id);
  return { total, ids };
}

/**
 * Requête de bornes : rang de chaque fiche publique (`row_number`), total
 * (`count` fenêtré), puis filtre sur les rangs multiples de 50 000 et sur le
 * dernier rang. Une seule lecture de la table, sans OFFSET.
 */
export function elusBoundariesQuery(db: ReturnType<typeof getDb>) {
  const ranked = db
    .select({
      id: officials.id,
      rn: sql<number>`row_number() over (order by ${officials.id})::int`.as(
        'rn',
      ),
      total: sql<number>`count(*) over ()::int`.as('total'),
    })
    .from(officials)
    .where(and(isNotNull(officials.slug), publicOfficialCondition()))
    .as('ranked');
  return db
    .select({ id: ranked.id, rn: ranked.rn, total: ranked.total })
    .from(ranked)
    .where(
      sql`${ranked.rn} % ${ELUS_SITEMAP_PART_SIZE} = 0 or ${ranked.rn} = ${ranked.total}`,
    );
}

/** Requête d'une page keyset : fiches publiques dans (after, upTo], par id. */
export function elusPageQuery(
  db: ReturnType<typeof getDb>,
  after: string | null,
  upTo: string | null,
  limit: number,
) {
  return db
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
}

/** Source Drizzle branchée sur la base du site (lecture seule). */
export function createDrizzleElusSource(
  db: ReturnType<typeof getDb>,
): ElusSitemapSource {
  return {
    async boundaries() {
      return boundariesFromRows(await elusBoundariesQuery(db));
    },
    async page(after, upTo, limit) {
      const rows = await elusPageQuery(db, after, upTo, limit);
      return rows.map((row) => {
        if (row.slug === null) {
          throw new Error('sitemap élus : fiche sans slug malgré le filtre');
        }
        return { id: row.id, slug: row.slug };
      });
    },
  };
}

let drizzleSource: ElusSitemapSource | undefined;

/** Source du site, unique par instance serveur : les bornes sont partagées entre requêtes. */
export function elusSource(): ElusSitemapSource {
  drizzleSource ??= createDrizzleElusSource(getDb());
  return drizzleSource;
}

const boundsCache = new WeakMap<
  ElusSitemapSource,
  { at: number; value: Promise<ElusBoundaries> }
>();

/**
 * Bornes de la source, en cache mémoire pendant `ELUS_BOUNDARIES_TTL_MS`. Une
 * erreur n'est pas mise en cache.
 */
export function elusBoundaries(
  source: ElusSitemapSource,
  now: number = Date.now(),
): Promise<ElusBoundaries> {
  const hit = boundsCache.get(source);
  if (hit && now - hit.at < ELUS_BOUNDARIES_TTL_MS) return hit.value;
  const value = source.boundaries();
  boundsCache.set(source, { at: now, value });
  value.catch(() => {
    if (boundsCache.get(source)?.value === value) boundsCache.delete(source);
  });
  return value;
}

/** Bornes (exclue, incluse) d'une partie, et total des fiches publiques. */
export async function elusPartBounds(
  source: ElusSitemapSource,
  part: number,
): Promise<{ after: string | null; upTo: string | null; total: number }> {
  const { total, ids } = await elusBoundaries(source);
  if (part < 0 || part >= elusSitemapPartCount(total)) {
    throw new Error(`sitemap élus : partie ${part + 1} hors liste`);
  }
  let after: string | null = null;
  if (part > 0) {
    after = ids[part - 1] ?? null;
    if (after === null) {
      throw new Error('sitemap élus : borne manquante pour la partie demandée');
    }
  }
  return { after, upTo: ids[part] ?? null, total };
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
