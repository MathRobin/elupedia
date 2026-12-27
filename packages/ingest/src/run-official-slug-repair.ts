/**
 * Orchestration de la correction des slugs (#504, lot 2) : lit toutes les
 * fiches, calcule le plan (official-slug-repair.ts), puis, avec `apply`, écrit
 * une correction par fiche. Sans `apply`, n'écrit rien. Le client DB est
 * injecté pour rester testable.
 *
 * Appelants : main-official-slug-repair.ts.
 *
 * Lit aussi `official_slug_redirects` (une requête par run) : un ancien slug
 * redirigé est une cible prise (#608), listée « à trancher », jamais corrigée.
 *
 * Lecture de `officials` (ou `mandates`) paginée par `selectAllById` (#575) :
 * une requête sans limite dépasse la limite Neon HTTP à ~500 000 lignes.
 * Voir docs/INGEST.md, « Lectures en une requête ».
 */
import { officials, officialSlugRedirects } from '@elupedia/shared';
import { gt } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  applySlugFix,
  planSlugRepairs,
  type SlugRepairPlan,
} from './official-slug-repair.js';
import { selectAllById } from './utils/paged-select.js';

export interface SlugRepairResult extends SlugRepairPlan {
  applied: number;
}

export async function runOfficialSlugRepair(
  db: NeonHttpDatabase,
  options: { apply: boolean; onFix?: (fixId: string) => void },
): Promise<SlugRepairResult> {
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

  // #608 : les anciens slugs redirigés sont des cibles prises. Une lecture.
  const redirects = await db
    .select({ oldSlug: officialSlugRedirects.oldSlug })
    .from(officialSlugRedirects);
  const plan = planSlugRepairs(rows, new Set(redirects.map((r) => r.oldSlug)));
  let applied = 0;
  if (options.apply) {
    for (const fix of plan.fixes) {
      await applySlugFix(db, fix);
      applied++;
      options.onFix?.(fix.id);
    }
  }
  return { ...plan, applied };
}
