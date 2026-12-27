/**
 * Orchestration de la correction des suffixes orphelins (#553) : lit les fiches
 * et les anciens slugs redirigés, calcule le plan (official-slug-suffix.ts),
 * ajoute le type de mandat principal de chaque fiche à corriger, puis, avec
 * `apply`, écrit une correction par fiche.
 *
 * Garde-fous de `apply` : le nombre de corrections recalculé doit être égal à
 * `--expect`, et l'empreinte du plan (`planHash`) égale à `--expect-hash`. Sinon
 * refus avant toute écriture. `beforeApply` reçoit le plan complet et doit
 * écrire le journal ; si elle lève, aucune correction n'est écrite.
 *
 * Échec en cours d'écriture : chaque correction est une transaction (batch).
 * Les corrections déjà validées restent ; l'erreur (`SuffixApplyError`) porte
 * leur nombre. Une relance demande un nouveau dry-run (nouveaux `--expect`).
 *
 * Restauration (`runOfficialSuffixRestore`) : à partir d'un journal, remet
 * l'ancien slug et supprime l'alias, fiche par fiche. Toutes les vérifications
 * sont faites avant la première écriture : si l'ancien slug `base-N` a été
 * repris par une autre fiche, arrêt sans rien écrire.
 *
 * Appelants : main-official-slug-repair.ts (options `--suffixes`, `--restore`).
 * Lecture de `officials` paginée par `selectAllById` (#575).
 */
import { mandates, officials, officialSlugRedirects } from '@elupedia/shared';
import { and, eq, gt, inArray } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { applySlugFix } from './official-slug-repair.js';
import {
  pickPrincipalType,
  planHash,
  planSuffixRepairs,
  type SuffixFix,
  type SuffixRepairPlan,
} from './official-slug-suffix.js';
import type { JournalEntry } from './official-slug-suffix-files.js';
import { selectAllById } from './utils/paged-select.js';

export interface SuffixRepairResult extends SuffixRepairPlan {
  applied: number;
  hash: string;
}

export interface SuffixApplyGuards {
  expect: number;
  expectHash: string;
}

/** Erreur d'écriture : `applied` corrections ont été validées avant l'échec. */
export class SuffixApplyError extends Error {
  constructor(
    message: string,
    readonly applied: number,
  ) {
    super(message);
    this.name = 'SuffixApplyError';
  }
}

/** Taille des lots pour `inArray` (évite une liste d'ids trop longue). */
const IN_CHUNK = 500;

export function checkApplyGuards(
  fixes: readonly SuffixFix[],
  guards: SuffixApplyGuards,
): void {
  if (fixes.length !== guards.expect) {
    throw new Error(
      `le plan compte ${fixes.length} corrections, --expect vaut ${guards.expect} : refus d'écrire. Relire le dry-run.`,
    );
  }
  const hash = planHash(fixes);
  if (hash !== guards.expectHash) {
    throw new Error(
      `empreinte du plan ${hash} différente de --expect-hash ${guards.expectHash} : le plan a changé depuis le dry-run. Refus d'écrire.`,
    );
  }
}

async function readAllOfficials(db: NeonHttpDatabase) {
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

export async function runOfficialSuffixRepair(
  db: NeonHttpDatabase,
  options: {
    apply: boolean;
    guards?: SuffixApplyGuards;
    /** Appelé après les garde-fous et avant la première écriture. */
    beforeApply?: (
      plan: SuffixRepairPlan & { hash: string },
    ) => Promise<void> | void;
    onFix?: (fixId: string) => void;
  },
): Promise<SuffixRepairResult> {
  const rows = await readAllOfficials(db);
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
  const hash = planHash(plan.fixes);

  let applied = 0;
  if (options.apply) {
    if (!options.guards) {
      throw new Error('--apply exige --expect et --expect-hash');
    }
    checkApplyGuards(plan.fixes, options.guards);
    await options.beforeApply?.({ ...plan, hash });
    for (const fix of plan.fixes) {
      try {
        await applySlugFix(db, fix);
      } catch (error) {
        throw new SuffixApplyError(
          `écriture interrompue sur la fiche ${fix.id} : ${error instanceof Error ? error.message : String(error)}`,
          applied,
        );
      }
      applied++;
      options.onFix?.(fix.id);
    }
  }
  return { ...plan, applied, hash };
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

export interface RestoreItem {
  id: string;
  oldSlug: string;
  newSlug: string;
  /** `restore` : remettre l'ancien slug et retirer l'alias. `alias` : déjà remis, retirer l'alias seulement. */
  action: 'restore' | 'alias';
}

export interface RestoreResult {
  plan: RestoreItem[];
  restored: number;
}

/**
 * Restaure les corrections d'un journal. Lit l'état courant, décide toutes les
 * actions, refuse si une fiche est dans un état inattendu, puis (si `apply`)
 * écrit une transaction par fiche. Idempotent : une fiche déjà restaurée ne
 * donne plus que la suppression de l'alias.
 */
export async function runOfficialSuffixRestore(
  db: NeonHttpDatabase,
  options: { entries: readonly JournalEntry[]; apply: boolean },
): Promise<RestoreResult> {
  const slugs = [
    ...new Set(options.entries.flatMap((e) => [e.oldSlug, e.newSlug])),
  ];
  const holderBySlug = new Map<string, string>();
  for (let i = 0; i < slugs.length; i += IN_CHUNK) {
    const rows = await db
      .select({ id: officials.id, slug: officials.slug })
      .from(officials)
      .where(inArray(officials.slug, slugs.slice(i, i + IN_CHUNK)));
    for (const row of rows) {
      if (row.slug) holderBySlug.set(row.slug, row.id);
    }
  }

  const plan: RestoreItem[] = [];
  const conflicts: string[] = [];
  for (const entry of options.entries) {
    const holderOld = holderBySlug.get(entry.oldSlug);
    const holderNew = holderBySlug.get(entry.newSlug);
    if (holderOld && holderOld !== entry.id) {
      conflicts.push(
        `fiche ${entry.id} : l'ancien slug est repris par la fiche ${holderOld}`,
      );
    } else if (holderNew === entry.id) {
      plan.push({ ...entry, action: 'restore' });
    } else if (holderOld === entry.id) {
      plan.push({ ...entry, action: 'alias' });
    } else {
      conflicts.push(
        `fiche ${entry.id} : ni le nouveau ni l'ancien slug ne la désignent`,
      );
    }
  }
  if (conflicts.length > 0) {
    throw new Error(
      `restauration refusée, aucune écriture : ${conflicts.length} conflit(s). ${conflicts.slice(0, 5).join(' ; ')}`,
    );
  }

  let restored = 0;
  if (options.apply) {
    for (const item of plan) {
      const aliasDelete = db
        .delete(officialSlugRedirects)
        .where(
          and(
            eq(officialSlugRedirects.oldSlug, item.oldSlug),
            eq(officialSlugRedirects.officialId, item.id),
          ),
        );
      if (item.action === 'restore') {
        await db.batch([
          db
            .update(officials)
            .set({ slug: item.oldSlug, updatedAt: new Date() })
            .where(
              and(eq(officials.id, item.id), eq(officials.slug, item.newSlug)),
            ),
          aliasDelete,
        ]);
        restored++;
      } else {
        await db.batch([aliasDelete]);
      }
    }
  }
  return { plan, restored };
}
