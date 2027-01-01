/**
 * Orchestration de la correction des slugs mal translittérés (#504, lot 2) :
 * lit toutes les fiches et les anciens slugs redirigés, calcule le plan
 * (official-slug-repair.ts), ajoute le type de mandat principal, puis, avec
 * `apply`, écrit le journal puis une correction par fiche. Sans `apply`, n'écrit rien.
 *
 * Garde-fous, journal et écriture sont partagés avec le périmètre des suffixes
 * (run-official-slug-suffix.ts, official-slug-apply.ts) : même ordre d'écriture,
 * même refus sur `--expect` / `--expect-hash`. Le client DB est injecté pour
 * rester testable.
 *
 * Un ancien slug redirigé est une cible prise (#608) : listée « à trancher »,
 * jamais corrigée.
 *
 * Appelants : main-official-slug-repair.ts (CLI `ingest:official-slugs`, sans `--suffixes`).
 * Lecture de `officials` paginée par `selectAllById` (#575), via official-slug-read.ts.
 */
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  applyFixes,
  checkApplyGuards,
  planHash,
  type ApplyRunOptions,
  type PlannedFix,
} from './official-slug-apply.js';
import {
  loadPrincipalTypes,
  readOfficialSlugRows,
  readRedirectOldSlugs,
} from './official-slug-read.js';
import {
  planSlugRepairs,
  type SlugRepairPlan,
} from './official-slug-repair.js';

export interface SlugRepairResult extends SlugRepairPlan {
  fixes: PlannedFix[];
  hash: string;
  applied: number;
}

export async function runOfficialSlugRepair(
  db: NeonHttpDatabase,
  options: ApplyRunOptions,
): Promise<SlugRepairResult> {
  const rows = await readOfficialSlugRows(db);
  const redirectOldSlugs = await readRedirectOldSlugs(db);
  const plan = planSlugRepairs(rows, redirectOldSlugs);

  const principal = await loadPrincipalTypes(
    db,
    plan.fixes.map((f) => f.id),
  );
  const fixes: PlannedFix[] = plan.fixes.map((f) => ({
    ...f,
    principalType: principal.get(f.id) ?? null,
  }));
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
  return { ...plan, fixes, hash, applied };
}
