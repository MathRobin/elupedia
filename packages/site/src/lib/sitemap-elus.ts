/**
 * Sitemaps des fiches élus (#570, puis #552) : un sitemap par famille, découpé
 * en parties de 25 000 URLs au plus (protocole sitemaps.org : 50 000 ; 25 000 depuis
 * #640, pour que chaque partie reste loin de la limite de 10 Mo du CDN Vercel), toutes
 * référencées par un index.
 *
 * Familles (fonction `elusFamilyOf`, déterministe) : chaque fiche n'appartient
 * qu'à UNE famille, celle de son mandat principal affiché sur la fiche
 * (`pickPrimaryMandate` de @elupedia/shared, même ordre `MANDATE_TYPE_PRIORITY`) :
 * - `parlementaires` : mandat principal `depute`, `senateur` ou `eurodepute` ;
 * - `maires` : mandat principal `maire` ;
 * - `autres` : tous les autres mandats principaux (adjoints, conseillers,
 *   ministres, etc.), et les fiches dont tous les mandats sont erronés (la fiche
 *   est publique mais n'affiche aucun mandat, #488).
 * Seuls les mandats publics (`erroneous = false`) classent la fiche. Un mandat
 * en cours passe avant un mandat échu (comme sur la fiche). Un ancien député sans
 * mandat en cours reste `parlementaires` si son dernier mandat terminé est un
 * mandat parlementaire ; sinon il suit ce dernier mandat.
 *
 * Fiches listées (#637, élargies en #728) : seulement les fiches indexables, règle
 * `isIndexableOfficial` de @elupedia/shared (#636, énoncé en tête de
 * `mandate-labels.ts`). Une fiche qui a des mandats publics, tous d'un type de
 * `NON_INDEXABLE_ONLY_TYPES` (conseiller municipal, adjoint, conseiller
 * communautaire ou d'arrondissement), et sans exception (HATVP, parrainage ou
 * presse), n'est dans aucun sitemap ; sa page reste publique.
 * `elusSitemapFamilyOf` est la référence, `primaryFromSql` sa traduction : la
 * latérale calcule `indexable_type` (`bool_or` en fenêtre sur tous les mandats
 * de la fiche, avant le `limit 1`), et la condition ajoute les exceptions
 * (`indexabilityExceptionSql`, lib/indexability.ts) sans requête de plus par
 * fiche. Pour la presse, forme `set` dans les bornes (une lecture de la liste
 * par saut d'index), forme `probe` dans les pages (sonde par fiche : mesurée
 * plus rapide par page, la liste étant relue à chaque page, #728). Le mandat
 * principal ne suffit pas : un conseiller municipal en cours, ancien maire,
 * reste listé (famille `autres`).
 *
 * Source : table `officials` (fiche avec un slug) jointe, par `inner join
 * lateral`, à son mandat principal. La jointure latérale ne garde que les fiches
 * ayant au moins un mandat (erroneur compris) : c'est la règle d'exposition,
 * alignée sur `elus/[slug]/index.astro` qui répond 404 sans aucun mandat (#551).
 * Pas de `exists (select 1 from mandates …)` corrélé par fiche : la garde #573
 * de ce type coûtait environ 1 s par partie de 50 000 fiches sur dev (#570).
 * La latérale passe par l'index `mandates_official_type_start_idx` (official_id
 * en tête), sans nouvel index ni migration.
 *
 * Bornes : une requête fenêtrée (`row_number` et `count` par famille) donne le
 * total de chaque famille et les ids de rang multiple de 25 000. Sans OFFSET.
 * Cache mémoire 5 min. Chaque partie se lit ensuite par pages keyset de
 * `ELUS_SITEMAP_BATCH_SIZE` lignes, filtrées sur la famille et sur l'intervalle
 * d'ids. Une partie est entièrement construite avant envoi : une erreur de base
 * donne une 500, pas un XML tronqué mis en cache CDN.
 *
 * Mesures sur la branche Neon de dev (lecture seule) : avant et après #637 dans
 * `docs/DOMAINS.md`, « Sitemap des élus ».
 *
 * Stabilité : ordre déterministe par famille, donc pas de trou ni de doublon tant
 * que l'ensemble ne change pas. Un ajout, un masquage ou un changement de mandat
 * principal entre deux générations (cache CDN 24 h) peut décaler quelques URLs
 * d'une partie à l'autre, ou d'une famille à l'autre, jusqu'à la génération suivante.
 *
 * Lastmod : `officials.updated_at`. Cette colonne change quand la ligne de la fiche
 * est mise à jour (upsert ingest/upsert/officials.ts). Elle ne change PAS quand un
 * mandat est ajouté ou modifié seul : les insertions de mandats font
 * `onConflictDoNothing` sans toucher à la fiche (ex. conseillers-municipaux.ts).
 * `mandates.updated_at` n'est pas lu ici (lecture et bornes plus lourdes).
 *
 * Adresses : `/sitemap-elus-<famille>-<N>.xml` (N à partir de 1), par famille
 * (`lib/sitemap-elus.ts` pour le contenu, un fichier de route par famille).
 * L'ancienne adresse `/sitemap-elus.xml` répond par un index des parties.
 * Les anciennes `sitemap-elus-N.xml` (sans famille) ne répondent plus.
 *
 * Appelants : pages/sitemap-index.xml.ts (index principal),
 * pages/sitemap-elus.xml.ts (ancienne adresse, index des parties),
 * pages/sitemap-elus-parlementaires-[part].xml.ts, sitemap-elus-maires-[part].xml.ts,
 * sitemap-elus-autres-[part].xml.ts (une partie, via `elusPartResponse`).
 * Tests : lib/sitemap-elus.test.ts (source en mémoire ; SQL rendu sans connexion).
 */
import { sql, type SQL } from 'drizzle-orm';
import {
  isIndexableOfficial,
  MANDATE_TYPE_PRIORITY,
  NO_INDEXABILITY_EXCEPTIONS,
  pickPrimaryMandate,
  type IndexabilityExceptions,
} from '@elupedia/shared';
import { getDb } from './db.js';
import {
  indexabilityExceptionSql,
  type PressProbe,
  nonIndexableTypesSql,
} from './indexability.js';

export const SITE = 'https://www.elupedia.fr';

/**
 * URLs maximum par partie. Protocole sitemaps.org : 50 000 ; 25 000 ici (#640) :
 * à 50 000, les parties `autres` et `maires` pesaient 8,7 à 9,5 Mo, au-delà de la
 * marge sous la limite de 10 Mo d'une réponse mise en cache par le CDN Vercel.
 */
export const ELUS_SITEMAP_PART_SIZE = 25_000;

/** Lignes lues par requête keyset : quelques Mo au plus par page. */
export const ELUS_SITEMAP_BATCH_SIZE = 5_000;

/** Durée de vie des bornes en mémoire (le cache CDN dure 24 h). */
export const ELUS_BOUNDARIES_TTL_MS = 5 * 60 * 1000;

/** Familles de sitemaps, dans l'ordre de l'index. */
export const ELUS_FAMILIES = ['parlementaires', 'maires', 'autres'] as const;
export type ElusFamily = (typeof ELUS_FAMILIES)[number];

/** Types dont le mandat principal range la fiche en `parlementaires`. */
export const ELUS_PARLIAMENTARY_TYPES: readonly string[] = [
  'depute',
  'senateur',
  'eurodepute',
];

/** Mandat vu par la règle de famille (champs de `mandates`). */
export interface MandateForFamily {
  mandateType: string;
  startDate: string | null;
  endDate: string | null;
  erroneous: boolean;
}

/** Famille d'un type de mandat principal. */
export function familyOfType(type: string): ElusFamily {
  if (ELUS_PARLIAMENTARY_TYPES.includes(type)) return 'parlementaires';
  if (type === 'maire') return 'maires';
  return 'autres';
}

/**
 * Famille d'une fiche d'après ses mandats. Référence de la règle : la requête
 * SQL (`primaryFromSql`) doit donner le même résultat, ce que les tests vérifient
 * sur des cas nommés (voir aussi `elusSitemapFamilyOf`).
 */
export function elusFamilyOf(
  mandates: readonly MandateForFamily[],
): ElusFamily {
  const primary = pickPrimaryMandate(
    mandates.filter((mandate) => !mandate.erroneous),
  );
  if (!primary) return 'autres';
  return familyOfType(primary.mandateType);
}

/**
 * Famille sous laquelle une fiche est listée, ou `null` si elle n'est dans aucun
 * sitemap : sans aucun mandat (404, #551) ou non indexable (#636, #728 avec les
 * exceptions HATVP, parrainage, presse). Référence de `primaryFromSql`.
 */
export function elusSitemapFamilyOf(
  mandates: readonly MandateForFamily[],
  exceptions: IndexabilityExceptions = NO_INDEXABILITY_EXCEPTIONS,
): ElusFamily | null {
  if (mandates.length === 0 || !isIndexableOfficial(mandates, exceptions)) {
    return null;
  }
  return elusFamilyOf(mandates);
}

/** Fiche telle que lue par le sitemap. */
export interface ElusSitemapRow {
  id: string;
  slug: string;
  updatedAt: Date;
  family: ElusFamily;
}

/** Ligne de la requête de bornes : rang 1-based dans sa famille, total de la famille. */
export interface RankedElusRow {
  id: string;
  family: ElusFamily;
  rn: number;
  total: number;
}

/**
 * Bornes des parties : total par famille, et ids de rang multiple de 25 000 dans
 * chaque famille, le dernier rang (total) en fin de liste. `ids[f][k]` est la
 * borne haute (incluse) de la partie k, et la borne basse (exclue) de la partie k+1.
 */
export interface ElusBoundaries {
  totals: Record<ElusFamily, number>;
  ids: Record<ElusFamily, string[]>;
}

/** Accès aux fiches publiques, par famille, ordonnées par id. Interface testable. */
export interface ElusSitemapSource {
  /** Totaux et bornes des parties, en une requête. */
  boundaries(): Promise<ElusBoundaries>;
  /**
   * Jusqu'à `limit` fiches de la famille, d'id strictement supérieur à `after`
   * (si fourni) et inférieur ou égal à `upTo` (si fourni), triées par id.
   */
  page(
    family: ElusFamily,
    after: string | null,
    upTo: string | null,
    limit: number,
  ): Promise<ElusSitemapRow[]>;
}

/** Nombre de parties d'une famille : au moins une, même vide (index valide). */
export function elusSitemapPartCount(total: number): number {
  return Math.max(1, Math.ceil(total / ELUS_SITEMAP_PART_SIZE));
}

/**
 * Bornes à partir des lignes de la requête fenêtrée : ne garde que les rangs
 * multiples de 25 000 et le dernier rang de chaque famille (pour lire le total).
 * Une famille sans ligne a un total de 0.
 */
export function boundariesFromRows(rows: RankedElusRow[]): ElusBoundaries {
  const totals = {} as Record<ElusFamily, number>;
  const ids = {} as Record<ElusFamily, string[]>;
  for (const family of ELUS_FAMILIES) {
    const own = rows
      .filter((row) => row.family === family)
      .sort((a, b) => a.rn - b.rn);
    totals[family] = own.length > 0 ? own[own.length - 1]!.total : 0;
    ids[family] = own.map((row) => row.id);
  }
  return { totals, ids };
}

/**
 * Jointure latérale : une ligne par fiche listée (slug, au moins un mandat,
 * indexable), avec sa famille. Indexable : aucun mandat public (le premier trié
 * est alors erroné) ou `indexable_type`, vrai si un mandat public a un type hors
 * de `NON_INDEXABLE_ONLY_TYPES`. Ordre du mandat principal : publics d'abord, en cours avant échus
 * (`end_date is null`), échus du plus récent au plus ancien, puis priorité de
 * type (MANDATE_TYPE_PRIORITY), puis début le plus récent. Même ordre que
 * `pickPrimaryMandate`. Les types inconnus passent en dernier. Les rangs sont
 * castés en entier : sans cast, le pilote envoie des paramètres non typés et
 * Postgres trie « 10 » avant « 2 » (mesuré sur dev : maires classés autres).
 */
export function primaryFromSql(press: PressProbe = 'set'): SQL {
  const priorityCase = sql`(case m.type ${sql.join(
    MANDATE_TYPE_PRIORITY.map(
      (type, index) => sql`when ${type} then ${index}::int`,
    ),
    sql` `,
  )} else ${MANDATE_TYPE_PRIORITY.length}::int end)`;
  const parliamentary = sql.join(
    ELUS_PARLIAMENTARY_TYPES.map((type) => sql`${type}`),
    sql`, `,
  );
  const nonIndexable = nonIndexableTypesSql();
  return sql`(select o.id as id, o.slug as slug, o.updated_at as updated_at, (case when p.erroneous then ${'autres'} when p.type in (${parliamentary}) then ${'parlementaires'} when p.type = ${'maire'} then ${'maires'} else ${'autres'} end) as family from officials o inner join lateral (select m.type as type, m.erroneous as erroneous, bool_or(m.erroneous = false and m.type not in (${nonIndexable})) over () as indexable_type from mandates m where m.official_id = o.id order by m.erroneous asc, (m.end_date is null) desc, m.end_date desc nulls last, ${priorityCase} asc, m.start_date desc nulls last limit 1) p on true where o.slug is not null and (p.erroneous or p.indexable_type or ${indexabilityExceptionSql(sql`o.id`, press)})) primary_m`;
}

/** Requête de bornes : rang et total par famille, filtrés sur les rangs multiples de 25 000 et le dernier rang. */
export function elusBoundariesSql(): SQL {
  return sql`select id, family, rn, total from (select id, family, row_number() over (partition by family order by id)::int as rn, count(*) over (partition by family)::int as total from ${primaryFromSql('set')}) ranked where rn % ${ELUS_SITEMAP_PART_SIZE} = 0 or rn = total`;
}

/** Requête d'une page keyset : fiches d'une famille dans (after, upTo], par id. */
export function elusPageSql(
  family: ElusFamily,
  after: string | null,
  upTo: string | null,
  limit: number,
): SQL {
  const afterClause = after !== null ? sql`and id > ${after}` : sql``;
  const upToClause = upTo !== null ? sql`and id <= ${upTo}` : sql``;
  return sql`select id, slug, updated_at, family from ${primaryFromSql('probe')} where family = ${family} ${afterClause} ${upToClause} order by id asc limit ${limit}`;
}

/** Forme d'une ligne brute (pilote Neon HTTP : dates et entiers peuvent arriver en texte). */
interface RawRankedRow {
  id: string;
  family: string;
  rn: number | string;
  total: number | string;
}

interface RawPageRow {
  id: string;
  slug: string | null;
  updated_at: Date | string;
  family: string;
}

/** Lignes d'un résultat `db.execute` (tableau, ou objet avec `rows`). */
function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return (result as { rows: T[] }).rows;
}

/** Source Drizzle branchée sur la base du site (lecture seule). */
export function createDrizzleElusSource(
  db: ReturnType<typeof getDb>,
): ElusSitemapSource {
  return {
    async boundaries() {
      const rows = rowsOf<RawRankedRow>(
        await db.execute(elusBoundariesSql()),
      ).map((row): RankedElusRow => ({
        id: String(row.id),
        family: row.family as ElusFamily,
        rn: Number(row.rn),
        total: Number(row.total),
      }));
      return boundariesFromRows(rows);
    },
    async page(family, after, upTo, limit) {
      const rows = rowsOf<RawPageRow>(
        await db.execute(elusPageSql(family, after, upTo, limit)),
      );
      return rows.map((row) => {
        if (row.slug === null) {
          throw new Error('sitemap élus : fiche sans slug malgré le filtre');
        }
        return {
          id: String(row.id),
          slug: row.slug,
          updatedAt: new Date(row.updated_at),
          family: row.family as ElusFamily,
        };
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

/**
 * Oublie les bornes en cache de cette source : la prochaine lecture repart de
 * la base. Utilisé quand une partie lue dépasse 25 000 fiches (bornes périmées).
 */
export function forgetElusBoundaries(source: ElusSitemapSource): void {
  boundsCache.delete(source);
}

/** Bornes (exclue, incluse) d'une partie d'une famille, d'après des bornes déjà lues. */
export function elusPartBoundsFrom(
  bounds: ElusBoundaries,
  family: ElusFamily,
  part: number,
): { after: string | null; upTo: string | null; total: number } {
  const { totals, ids } = bounds;
  const total = totals[family];
  if (part < 0 || part >= elusSitemapPartCount(total)) {
    throw new Error(`sitemap élus (${family}) : partie ${part + 1} hors liste`);
  }
  let after: string | null = null;
  if (part > 0) {
    after = ids[family][part - 1] ?? null;
    if (after === null) {
      throw new Error('sitemap élus : borne manquante pour la partie demandée');
    }
  }
  return { after, upTo: ids[family][part] ?? null, total };
}

/**
 * Partie qui dépasse 25 000 URLs : les bornes lues sont périmées (des fiches
 * sont entrées dans l'intervalle depuis le calcul des bornes).
 */
export class ElusPartOverflowError extends Error {
  constructor() {
    super('sitemap élus : partie au-delà de 25 000 URLs');
    this.name = 'ElusPartOverflowError';
  }
}

/**
 * Lignes d'une partie (0-based) d'une famille, lues par pages keyset dans les
 * bornes `bounds` (une seule lecture des bornes par requête). Dès que la partie
 * dépasse 25 000 fiches, lève `ElusPartOverflowError` sans lire la suite.
 */
export async function readElusPart(
  source: ElusSitemapSource,
  family: ElusFamily,
  part: number,
  bounds: ElusBoundaries,
  batchSize: number = ELUS_SITEMAP_BATCH_SIZE,
): Promise<ElusSitemapRow[]> {
  const { after, upTo } = elusPartBoundsFrom(bounds, family, part);
  const rows: ElusSitemapRow[] = [];
  let cursor = after;
  for (;;) {
    const page = await source.page(family, cursor, upTo, batchSize);
    rows.push(...page);
    if (rows.length > ELUS_SITEMAP_PART_SIZE) throw new ElusPartOverflowError();
    if (page.length < batchSize) break;
    cursor = page[page.length - 1]!.id;
  }
  return rows;
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const URLSET_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/**
 * Échappe les cinq caractères spéciaux XML d'une valeur de texte (`&`, `<`, `>`,
 * `"`, `'`). Une valeur sans ces caractères reste identique.
 */
export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Entrée `<url>` d'une fiche élu, avec `lastmod` (W3C Datetime, UTC). Le slug
 * est encodé en segment d'URL (un slug normal, en minuscules, chiffres et tirets,
 * reste identique), puis échappé pour le XML.
 */
export function elusUrlEntry(slug: string, updatedAt: Date): string {
  const loc = xmlEscape(`${SITE}/elus/${encodeURIComponent(slug)}`);
  return `  <url>
    <loc>${loc}</loc>
    <lastmod>${updatedAt.toISOString()}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`;
}

/**
 * XML d'une partie d'une famille. Construit entièrement avant retour. Si la
 * partie dépasse 25 000 fiches (bornes périmées), le cache des bornes est
 * oublié et la partie relue une fois ; un second dépassement lève l'erreur
 * (réponse 500, jamais de XML trop long, jamais mis en cache CDN).
 */
export async function buildElusPartXml(
  source: ElusSitemapSource,
  family: ElusFamily,
  part: number,
  bounds?: ElusBoundaries,
): Promise<string> {
  let rows: ElusSitemapRow[];
  try {
    rows = await readElusPart(
      source,
      family,
      part,
      bounds ?? (await elusBoundaries(source)),
    );
  } catch (error) {
    if (!(error instanceof ElusPartOverflowError)) throw error;
    forgetElusBoundaries(source);
    rows = await readElusPart(
      source,
      family,
      part,
      await elusBoundaries(source),
    );
  }
  const urls = rows
    .map((row) => elusUrlEntry(row.slug, row.updatedAt))
    .join('\n');
  return `${XML_HEADER}
<urlset xmlns="${URLSET_NS}">
${urls}
</urlset>`;
}

/** Adresse publique de la partie `part` (0-based) d'une famille. */
export function elusPartLoc(family: ElusFamily, part: number): string {
  return `${SITE}/sitemap-elus-${family}-${part + 1}.xml`;
}

/** XML d'un index de sitemaps à partir d'une liste d'adresses. */
export function sitemapIndexXml(locs: string[]): string {
  const entries = locs.map((loc) => `  <sitemap><loc>${loc}</loc></sitemap>`);
  return `${XML_HEADER}
<sitemapindex xmlns="${URLSET_NS}">
${entries.join('\n')}
</sitemapindex>`;
}

/** Adresses des parties d'une famille, pour un total donné. */
export function elusFamilyPartLocs(
  family: ElusFamily,
  total: number,
): string[] {
  const count = elusSitemapPartCount(total);
  return Array.from({ length: count }, (_, part) => elusPartLoc(family, part));
}

/** Adresses de toutes les parties, familles dans l'ordre de l'index. */
export function elusPartLocs(totals: Record<ElusFamily, number>): string[] {
  return ELUS_FAMILIES.flatMap((family) =>
    elusFamilyPartLocs(family, totals[family]),
  );
}

/** Réponse d'une partie : 404 si N n'est pas un entier positif ni dans la liste. */
export async function elusPartResponse(
  family: ElusFamily,
  raw: string,
): Promise<Response> {
  if (!/^[1-9]\d*$/.test(raw)) {
    return new Response('Not found', { status: 404 });
  }
  const part = Number(raw) - 1;
  const source = elusSource();
  const bounds = await elusBoundaries(source);
  if (part >= elusSitemapPartCount(bounds.totals[family])) {
    return new Response('Not found', { status: 404 });
  }
  const body = await buildElusPartXml(source, family, part, bounds);
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=86400',
    },
  });
}
