/**
 * Orchestration de la correction des suffixes orphelins (#553) : lit les fiches
 * et les anciens slugs redirigés, calcule le plan (official-slug-suffix.ts),
 * ajoute le type de mandat principal de chaque fiche à corriger, puis, avec
 * `apply`, écrit le journal puis une correction par fiche (official-slug-apply.ts).
 *
 * Garde-fous, journal et écriture sont partagés avec le lot 2 (run-official-slug-repair.ts).
 * La restauration est dans run-official-slug-restore.ts.
 *
 * Appelants : main-official-slug-repair.ts (option `--suffixes`).
 * Lecture de `officials` paginée par `selectAllById` (#575), via official-slug-read.ts.
 */
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  applyFixes,
  checkApplyGuards,
  planHash,
  type ApplyRunOptions,
} from './official-slug-apply.js';
import {
  planSuffixRepairs,
  type SuffixRepairPlan,
} from './official-slug-suffix.js';
import {
  loadPrincipalTypes,
  readOfficialSlugRows,
  readRedirectOldSlugs,
} from './official-slug-read.js';

export interface SuffixRepairResult extends SuffixRepairPlan {
  applied: number;
  hash: string;
}

export async function runOfficialSuffixRepair(
  db: NeonHttpDatabase,
  options: ApplyRunOptions,
): Promise<SuffixRepairResult> {
  const rows = await readOfficialSlugRows(db);
  const redirectOldSlugs = await readRedirectOldSlugs(db);
  const plan = planSuffixRepairs(rows, redirectOldSlugs);

  const principal = await loadPrincipalTypes(
    db,
    plan.fixes.map((f) => f.id),
  );
  const fixes = plan.fixes.map((f) => ({
    ...f,
    principalType: principal.get(f.id) ?? null,
  }));
  plan.fixes = fixes;
  const hash = planHash(fixes);

  let applied = 0;
  if (options.apply) {
    if (!options.guards) {
      throw new Error('--apply exige --expect et --expect-hash');
    }
    checkApplyGuards(fixes, options.guards);
    await options.beforeApply?.({ ...plan, fixes, hash });
    applied = await applyFixes(db, fixes, options.onFix);
  }
  return { ...plan, applied, hash };
}
