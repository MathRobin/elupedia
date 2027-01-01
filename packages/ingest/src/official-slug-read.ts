/**
 * Lectures partagées des corrections de slugs élus (#504 lot 2, #553) : toutes
 * les fiches (pagination par `selectAllById`, #575), les anciens slugs
 * redirigés (#608), et le type de mandat principal des fiches à corriger.
 *
 * Le type de mandat ne sert qu'à la liste relue par Mathieu : il n'entre ni dans
 * la décision d'écriture ni dans l'empreinte du plan.
 *
 * Appelants : run-official-slug-repair.ts, run-official-slug-suffix.ts.
 */
import { mandates, officials, officialSlugRedirects } from '@elupedia/shared';
import { gt, inArray } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import type { OfficialSlugRow } from './official-slug-repair.js';
import { pickPrincipalType } from './official-slug-suffix.js';
import { selectAllById } from './utils/paged-select.js';

/** Taille des lots pour `inArray` (évite une liste d'ids trop longue). */
const IN_CHUNK = 500;

export async function readOfficialSlugRows(
  db: NeonHttpDatabase,
): Promise<OfficialSlugRow[]> {
  return selectAllById((afterId, limit) =>
    db
      .select({
        id: officials.id,
        firstName: officials.firstName,
        lastName: officials.lastName,
        slug: officials.slug,
      })
      .from(officials)
      .where(afterId === null ? undefined : gt(officials.id, afterId))
      .orderBy(officials.id)
      .limit(limit),
  );
}

/** Tous les anciens slugs redirigés : ce sont des cibles prises (#608). */
export async function readRedirectOldSlugs(
  db: NeonHttpDatabase,
): Promise<Set<string>> {
  const rows = await db
    .select({ oldSlug: officialSlugRedirects.oldSlug })
    .from(officialSlugRedirects);
  return new Set(rows.map((r) => r.oldSlug));
}

/** Type de mandat principal par fiche, lu par lots d'ids (null si aucun mandat). */
export async function loadPrincipalTypes(
  db: NeonHttpDatabase,
  officialIds: readonly string[],
): Promise<Map<string, string | null>> {
  const byOfficial = new Map<
    string,
    { type: string; startDate: string; endDate: string | null }[]
  >();
  for (let i = 0; i < officialIds.length; i += IN_CHUNK) {
    const chunk = officialIds.slice(i, i + IN_CHUNK);
    const rows = await db
      .select({
        officialId: mandates.officialId,
        type: mandates.type,
        startDate: mandates.startDate,
        endDate: mandates.endDate,
      })
      .from(mandates)
      .where(inArray(mandates.officialId, chunk));
    for (const row of rows) {
      const list = byOfficial.get(row.officialId) ?? [];
      list.push(row);
      byOfficial.set(row.officialId, list);
    }
  }
  const result = new Map<string, string | null>();
  for (const id of officialIds) {
    result.set(id, pickPrincipalType(byOfficial.get(id) ?? []));
  }
  return result;
}
