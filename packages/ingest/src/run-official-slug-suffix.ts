/**
 * Orchestration de la correction des suffixes orphelins (#553) : lit les fiches
 * et les anciens slugs redirigés, calcule le plan (official-slug-suffix.ts),
 * ajoute le type de mandat principal de chaque fiche à corriger, puis, avec
 * `apply`, écrit une correction par fiche. Sans `apply`, n'écrit rien. Avant
 * la première écriture, `beforeApply` reçoit le plan complet (journal).
 *
 * Appelants : main-official-slug-repair.ts (option `--suffixes`).
 * Lecture de `officials` paginée par `selectAllById` (#575).
 */
import { mandates, officials, officialSlugRedirects } from '@elupedia/shared';
import { gt, inArray } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { applySlugFix } from './official-slug-repair.js';
import {
  pickPrincipalType,
  planSuffixRepairs,
  type SuffixRepairPlan,
} from './official-slug-suffix.js';
import { selectAllById } from './utils/paged-select.js';

export interface SuffixRepairResult extends SuffixRepairPlan {
  applied: number;
}

/** Taille des lots pour `inArray` (évite une liste d'ids trop longue). */
const IN_CHUNK = 500;

export async function runOfficialSuffixRepair(
  db: NeonHttpDatabase,
  options: {
    apply: boolean;
    /** Appelé avant la première écriture, avec le plan complet. */
    beforeApply?: (plan: SuffixRepairPlan) => Promise<void> | void;
    onFix?: (fixId: string) => void;
  },
): Promise<SuffixRepairResult> {
  const rows = await selectAllById((afterId, limit) =>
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

  const redirects = await db
    .select({ oldSlug: officialSlugRedirects.oldSlug })
    .from(officialSlugRedirects);
  const plan = planSuffixRepairs(
    rows,
    new Set(redirects.map((r) => r.oldSlug)),
  );

  const principal = await loadPrincipalTypes(
    db,
    plan.fixes.map((f) => f.id),
  );
  plan.fixes = plan.fixes.map((f) => ({
    ...f,
    principalType: principal.get(f.id) ?? null,
  }));

  let applied = 0;
  if (options.apply) {
    await options.beforeApply?.(plan);
    for (const fix of plan.fixes) {
      await applySlugFix(db, fix);
      applied++;
      options.onFix?.(fix.id);
    }
  }
  return { ...plan, applied };
}

/** Type de mandat principal par fiche, lu par lots d'ids. */
async function loadPrincipalTypes(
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
