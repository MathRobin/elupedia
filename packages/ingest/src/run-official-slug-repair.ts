/**
 * Orchestration de la correction des slugs (#504, lot 2) : lit toutes les
 * fiches, calcule le plan (official-slug-repair.ts), puis, avec `apply`, écrit
 * une correction par fiche. Sans `apply`, n'écrit rien. Le client DB est
 * injecté pour rester testable.
 *
 * Appelants : main-official-slug-repair.ts.
 */
import { officials } from '@elupedia/shared';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  applySlugFix,
  planSlugRepairs,
  type SlugRepairPlan,
} from './official-slug-repair.js';

export interface SlugRepairResult extends SlugRepairPlan {
  applied: number;
}

export async function runOfficialSlugRepair(
  db: NeonHttpDatabase,
  options: { apply: boolean; onFix?: (fixId: string) => void },
): Promise<SlugRepairResult> {
  const rows = await db
    .select({
      id: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      slug: officials.slug,
    })
    .from(officials);

  const plan = planSlugRepairs(rows);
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
