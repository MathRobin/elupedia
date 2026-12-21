/**
 * Recherche d'élus à la demande (#571), utilisée par l'endpoint
 * `pages/api/recherche-elus.ts` et par le champ de l'accueil (HeroSearch).
 *
 * Fonctionnement :
 * - la saisie est normalisée comme l'index (`packages/shared/src/search-name.ts` :
 *   casse, accents, œ, tirets et apostrophes) ;
 * - préfixe sur « nom prénom » et « prénom nom » : deux index d'expression
 *   (`officials_search_*_idx`). L'expression SQL est la même que celle de
 *   l'index, sinon PostgreSQL ne l'utilise pas ;
 * - les fiches passent par la garde d'exposition (`publicOfficialCondition`,
 *   vide depuis #562) et seuls les mandats actifs et visibles comptent ;
 * - classement : meilleur mandat (parlementaire, maire ou ministre avant les
 *   autres), puis nombre de mandats actifs visibles, puis nom ;
 * - une seule réponse par fiche, limitée à `SEARCH_RESULT_LIMIT` ;
 * - homonymes : mandat principal, département, année de naissance seule
 *   (jamais la date complète).
 *
 * Deux requêtes : (1) candidates classées, limite 8 ; (2) mandats actifs
 * visibles de ces 8 fiches, pour le libellé du mandat principal.
 *
 * Mesures : voir le journal du ticket #571 et docs/ARCHITECTURE.md.
 *
 * Appelants : pages/api/recherche-elus.ts. Tests : lib/search-elus.test.ts.
 * Constantes (longueurs, limites) : lib/search-constants.ts.
 */
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import {
  mandates,
  officials,
  officialSearchKeySql,
  normalizeSearchText,
  publicMandateCondition,
  publicOfficialCondition,
  pickPrimaryMandate,
  mandateTypeLabel,
} from '@elupedia/shared';
import { getDb } from './db.js';
import { birthYearLabel } from './birth-year.js';
import {
  SEARCH_MAX_CANDIDATES,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  SEARCH_RESULT_LIMIT,
} from './search-constants.js';

export {
  SEARCH_MIN_LENGTH,
  SEARCH_MAX_LENGTH,
  SEARCH_RESULT_LIMIT,
  SEARCH_MAX_CANDIDATES,
};

/** Issue d'une recherche : trop courte, trop large, ou résultats classés. */
export type SearchOutcome =
  | { status: 'too_short' }
  | { status: 'too_broad' }
  | { status: 'ok'; results: SearchHit[] };

/**
 * Mandats « de rang élevé » pour le classement : parlementaires, maires et
 * membres du gouvernement. Les autres mandats comptent pour le rang 1.
 */
export const HIGH_RANK_MANDATE_TYPES: readonly string[] = [
  'depute',
  'senateur',
  'eurodepute',
  'maire',
  'ministre',
  'premier_ministre',
  'secretaire_etat',
];

/** Une fiche de résultat, telle que renvoyée par l'endpoint. */
export interface SearchHit {
  slug: string;
  firstName: string;
  lastName: string;
  /** Libellé du mandat principal (type traduit). */
  mandateLabel: string;
  politicalGroup: string | null;
  department: string | null;
  /** Libellé « Année de naissance : … » ou null (année seule, jamais la date). */
  birthYearLabel: string | null;
  /** Nombre de mandats actifs visibles. */
  mandateCount: number;
}

/** Normalise la saisie : mêmes règles que l'index, espaces réduits. */
export function normalizeSearchQuery(raw: string): string {
  return normalizeSearchText(raw.slice(0, SEARCH_MAX_LENGTH))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Vrai si la saisie normalisée est assez longue pour une recherche. */
export function isSearchableQuery(normalized: string): boolean {
  return normalized.length >= SEARCH_MIN_LENGTH;
}

/** Échappe les caractères joker de LIKE pour un préfixe littéral. */
export function escapeLikePrefix(prefix: string): string {
  return prefix.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Motif LIKE « préfixe% » pour une saisie normalisée. */
export function prefixPattern(normalized: string): string {
  return `${escapeLikePrefix(normalized)}%`;
}

function textArray(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

/** Compte les fiches publiques qui matchent le préfixe, plafonné à `SEARCH_MAX_CANDIDATES + 1`. */
export function probeSql(normalized: string): SQL {
  const pattern = prefixPattern(normalized);
  const lastFirst = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    true,
  );
  const firstLast = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    false,
  );
  return sql`
    select count(*)::int as n from (
      select 1 from ${officials}
      where ${officials.slug} is not null
        and (${lastFirst} like ${pattern} or ${firstLast} like ${pattern})
        and ${publicOfficialCondition()}
      limit ${SEARCH_MAX_CANDIDATES + 1}
    ) matched
  `;
}

/**
 * Requête 1 : fiches candidates classées. Les expressions de recherche sont
 * celles des index `officials_search_*_idx` (schema/officials.ts).
 * Renvoie id, slug, nom, prénom, année de naissance, nombre de mandats et
 * rang du meilleur mandat.
 */
export function candidatesSql(normalized: string): SQL {
  const pattern = prefixPattern(normalized);
  const lastFirst = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    true,
  );
  const firstLast = officialSearchKeySql(
    officials.firstName,
    officials.lastName,
    false,
  );
  return sql`
    with cand as (
      select ${officials.id} as id,
             ${officials.slug} as slug,
             ${officials.firstName} as first_name,
             ${officials.lastName} as last_name,
             extract(year from ${officials.birthDate})::int as birth_year
      from ${officials}
      where ${officials.slug} is not null
        and (${lastFirst} like ${pattern} or ${firstLast} like ${pattern})
        and ${publicOfficialCondition()}
    )
    select cand.id, cand.slug, cand.first_name, cand.last_name, cand.birth_year,
           agg.n as mandate_count, agg.tier
    from cand
    cross join lateral (
      select count(*)::int as n,
             coalesce(max(case when ${mandates.type} in (${textArray(HIGH_RANK_MANDATE_TYPES)}) then 2 else 1 end), 0)::int as tier
      from ${mandates}
      where ${mandates.officialId} = cand.id
        and ${mandates.endDate} is null
        and ${mandates.erroneous} = false
        and ${publicMandateCondition()}
    ) agg
    where agg.n > 0
    order by agg.tier desc, agg.n desc, cand.last_name, cand.first_name, cand.id
    limit ${SEARCH_RESULT_LIMIT}
  `;
}

/** Ligne renvoyée par `candidatesSql`. */
export interface CandidateRow {
  id: string;
  slug: string;
  first_name: string;
  last_name: string;
  birth_year: number | null;
  mandate_count: number;
  tier: number;
}

/** Une ligne de mandat actif visible, pour choisir le mandat principal. */
export interface ActiveMandateRow {
  officialId: string;
  mandateType: string;
  startDate: string;
  endDate: string | null;
  politicalGroup: string | null;
  department: string | null;
}

/**
 * Transforme les lignes candidates et leurs mandats en résultats. Fonction
 * pure : le mandat principal suit `pickPrimaryMandate` (priorité de type, puis
 * mandat le plus récent) ; une fiche sans mandat actif visible est écartée.
 */
export function buildHits(
  candidates: readonly CandidateRow[],
  mandateRows: readonly ActiveMandateRow[],
): SearchHit[] {
  const byOfficial = new Map<string, ActiveMandateRow[]>();
  for (const row of mandateRows) {
    const list = byOfficial.get(row.officialId) ?? [];
    list.push(row);
    byOfficial.set(row.officialId, list);
  }
  const hits: SearchHit[] = [];
  for (const candidate of candidates) {
    const rows = byOfficial.get(candidate.id) ?? [];
    const main = pickPrimaryMandate(rows);
    if (!main) continue;
    hits.push({
      slug: candidate.slug,
      firstName: candidate.first_name,
      lastName: candidate.last_name,
      mandateLabel: mandateTypeLabel(main.mandateType),
      politicalGroup: main.politicalGroup,
      department: main.department,
      birthYearLabel: birthYearLabel(candidate.birth_year, undefined),
      mandateCount: candidate.mandate_count,
    });
  }
  return hits;
}

/** Lignes d'un résultat `db.execute` (driver HTTP : objet `rows`, ou tableau). */
function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return (result as { rows: T[] }).rows;
}

/** Recherche : issue et fiches classées. */
export async function searchOfficials(raw: string): Promise<SearchOutcome> {
  const normalized = normalizeSearchQuery(raw);
  if (!isSearchableQuery(normalized)) return { status: 'too_short' };

  const db = getDb();
  const probe = rowsOf<{ n: number }>(await db.execute(probeSql(normalized)));
  if ((probe[0]?.n ?? 0) > SEARCH_MAX_CANDIDATES)
    return { status: 'too_broad' };

  const candidates = rowsOf<CandidateRow>(
    await db.execute(candidatesSql(normalized)),
  );
  if (candidates.length === 0) return { status: 'ok', results: [] };

  const ids = candidates.map((row) => row.id);
  const mandateRows = await db
    .select({
      officialId: mandates.officialId,
      mandateType: mandates.type,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      politicalGroup: mandates.politicalGroup,
      department: mandates.department,
    })
    .from(mandates)
    .where(
      and(
        inArray(mandates.officialId, ids),
        isNull(mandates.endDate),
        eq(mandates.erroneous, false),
        publicMandateCondition(),
      ),
    );

  return { status: 'ok', results: buildHits(candidates, mandateRows) };
}
