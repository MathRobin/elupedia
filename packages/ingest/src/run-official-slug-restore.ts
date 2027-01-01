/**
 * Restauration des corrections de slugs élus à partir d'un journal (#504 lot 2,
 * #553). Vaut pour le journal des deux périmètres (`lot2` et `suffix`).
 *
 * Pour chaque entrée, lit l'état courant de la fiche et décide :
 * - `restore` : la fiche porte le nouveau slug. Remet l'ancien slug et retire
 *   l'alias créé par l'application ;
 * - `alias` : la fiche porte déjà l'ancien slug (restaurée auparavant, ou
 *   correction jamais écrite). Retire seulement l'alias, s'il existe ;
 * - « signalée, non touchée » : la fiche a été modifiée entre-temps (ni l'ancien
 *   ni le nouveau slug ne la désignent), ou l'ancien slug a été repris par une
 *   autre fiche. Elle n'est ni restaurée ni modifiée, et le résultat la liste.
 *
 * Toutes les décisions sont prises avant la première écriture. Chaque fiche
 * restaurée est écrite dans un lot (mise à jour puis suppression de l'alias).
 * Le retrait d'alias ne vise que le couple (ancien slug, fiche) du journal, et
 * seulement si la fiche porte l'ancien slug au moment de la suppression (même
 * lot) : il ne touche aucun autre alias. Une relance est sans effet.
 *
 * Une erreur d'écriture lève `RestoreError`, qui donne le nombre de fiches
 * restaurées et celui qui reste à traiter (le CLI l'affiche, code 1).
 *
 * Appelants : main-official-slug-repair.ts (option `--restore`).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { officials, officialSlugRedirects } from '@elupedia/shared';
import type { JournalEntry } from './official-slug-suffix-files.js';

/** Taille des lots pour `inArray` (évite une liste d'ids trop longue). */
const IN_CHUNK = 500;

export interface RestoreItem {
  id: string;
  oldSlug: string;
  newSlug: string;
  /** `restore` : remettre l'ancien slug et retirer l'alias. `alias` : déjà remis, retirer l'alias seulement. */
  action: 'restore' | 'alias';
}

export interface RestoreSkipped {
  id: string;
  reason: string;
}

export interface RestoreResult {
  plan: RestoreItem[];
  /** Fiches non touchées, avec le motif. */
  skipped: RestoreSkipped[];
  restored: number;
}

/**
 * Libellé du plan de restauration. Une fiche « alias » porte déjà l'ancien slug :
 * elle n'est pas restaurée, seul un alias résiduel est retiré (souvent rien).
 * Le libellé le dit, au lieu d'annoncer un alias à retirer qui n'existe plus.
 */
export function restorePlanSummary(plan: readonly RestoreItem[]): string {
  const toRestore = plan.filter((i) => i.action === 'restore').length;
  const alreadyRestored = plan.length - toRestore;
  return `À restaurer : ${toRestore} ; déjà restaurées (alias résiduel retiré s'il existe) : ${alreadyRestored}`;
}

/**
 * Restauration interrompue par une erreur d'écriture. `restored` fiches sont
 * remises ; `remaining` fiches restent à traiter (non écrites, y compris celle
 * en cours : son lot est atomique). Une relance termine le travail.
 */
export class RestoreError extends Error {
  constructor(
    message: string,
    readonly restored: number,
    readonly remaining: number,
  ) {
    super(message);
    this.name = 'RestoreError';
  }
}

export async function runOfficialSlugRestore(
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
  const skipped: RestoreSkipped[] = [];
  for (const entry of options.entries) {
    const holderOld = holderBySlug.get(entry.oldSlug);
    const holderNew = holderBySlug.get(entry.newSlug);
    if (holderOld && holderOld !== entry.id) {
      skipped.push({
        id: entry.id,
        reason: `l'ancien slug est repris par la fiche ${holderOld}`,
      });
    } else if (holderNew === entry.id) {
      plan.push({ ...entry, action: 'restore' });
    } else if (holderOld === entry.id) {
      plan.push({ ...entry, action: 'alias' });
    } else {
      skipped.push({
        id: entry.id,
        reason:
          "ni le nouveau ni l'ancien slug ne la désignent : fiche modifiée depuis l'application",
      });
    }
  }

  let restored = 0;
  if (options.apply) {
    for (const [index, item] of plan.entries()) {
      // L'alias ne part que si la fiche porte l'ancien slug au moment de la
      // suppression (lue après la mise à jour, dans le même lot). Si une
      // modification est intervenue entre la lecture et l'écriture, la fiche
      // n'a pas été remise : son alias reste, comme pour une fiche signalée.
      const aliasDelete = db
        .delete(officialSlugRedirects)
        .where(
          and(
            eq(officialSlugRedirects.oldSlug, item.oldSlug),
            eq(officialSlugRedirects.officialId, item.id),
            sql`exists (select 1 from ${officials} where ${officials.id} = ${item.id} and ${officials.slug} = ${item.oldSlug})`,
          ),
        );
      try {
        if (item.action === 'restore') {
          await db.batch([
            db
              .update(officials)
              .set({ slug: item.oldSlug, updatedAt: new Date() })
              .where(
                and(
                  eq(officials.id, item.id),
                  eq(officials.slug, item.newSlug),
                ),
              ),
            aliasDelete,
          ]);
          restored++;
        } else {
          await db.batch([aliasDelete]);
        }
      } catch (error) {
        throw new RestoreError(
          `restauration interrompue sur la fiche ${item.id} : ${error instanceof Error ? error.message : String(error)}`,
          restored,
          plan.length - index + skipped.length,
        );
      }
    }
  }
  return { plan, skipped, restored };
}
