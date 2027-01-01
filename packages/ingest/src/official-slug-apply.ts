/**
 * Écriture commune des corrections de slugs élus (#504 lot 2, #553) : empreinte
 * du plan, garde-fous `--expect` / `--expect-hash`, contenu du journal, boucle
 * d'écriture.
 *
 * Ordre d'écriture, identique pour les deux périmètres (`lot2` et `suffix`) :
 * 1. garde-fous : nombre de corrections et empreinte doivent égaler ceux relus
 *    dans le dry-run, sinon refus avant toute écriture ;
 * 2. `beforeApply` écrit le journal (et la liste) avant la première correction ;
 * 3. une correction par fiche (`applySlugFix`, un lot par fiche).
 * Un arrêt en cours de boucle reste réparable : le journal contient le plan
 * complet, et `--restore` traite chaque fiche selon son état réel
 * (run-official-slug-restore.ts).
 *
 * Empreinte : sha256 de la liste triée « ancien TAB nouveau » (`planHash`).
 * Elle ne dépend que des corrections, pas du type de mandat affiché dans la liste.
 *
 * Appelants : run-official-slug-repair.ts, run-official-slug-suffix.ts.
 */
import { createHash } from 'node:crypto';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { applySlugFix, type SlugFix } from './official-slug-repair.js';

/** Correction planifiée, avec le type de mandat principal (liste relue, non décisif). */
export interface PlannedFix extends SlugFix {
  principalType?: string | null;
}

/** Plan tel que le journal le reçoit avant la première écriture. */
export interface ApplyPlan {
  fixes: readonly PlannedFix[];
  hash: string;
}

export interface SlugApplyGuards {
  expect: number;
  expectHash: string;
}

export interface ApplyRunOptions {
  apply: boolean;
  guards?: SlugApplyGuards;
  /** Appelé après les garde-fous et avant la première écriture. Doit écrire le journal. */
  beforeApply?: (plan: ApplyPlan) => Promise<void> | void;
  onFix?: (fixId: string) => void;
}

/** Erreur d'écriture : `applied` corrections ont été validées avant l'échec. */
export class SlugApplyError extends Error {
  constructor(
    message: string,
    readonly applied: number,
  ) {
    super(message);
    this.name = 'SlugApplyError';
  }
}

/** Tri par points de code (indépendant de la locale et de l'environnement). */
function byCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Empreinte d'un plan : sha256 de la liste triée « ancien TAB nouveau ». */
export function planHash(
  fixes: readonly { oldSlug: string; newSlug: string }[],
): string {
  const lines = fixes
    .map((f) => `${f.oldSlug}\t${f.newSlug}`)
    .sort(byCodePoint);
  return createHash('sha256')
    .update(lines.join('\n') + '\n')
    .digest('hex');
}

/** Refuse si le nombre ou l'empreinte du plan recalculé ne sont pas ceux relus. */
export function checkApplyGuards(
  fixes: readonly SlugFix[],
  guards: SlugApplyGuards,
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

/**
 * Contrôle de cible avant une restauration. Renvoie le message à afficher, ou
 * `null` si l'hôte du journal est celui de DATABASE_URL. Un journal sans hôte
 * est signalé : sans lui, la cible ne peut pas être vérifiée. Les hôtes sont
 * des noms de domaine, sans identifiants.
 */
export function journalHostMismatch(
  journalHost: string | null,
  currentHost: string,
): string | null {
  if (journalHost === null) {
    return `journal sans hôte : impossible de vérifier la cible (DATABASE_URL pointe vers ${currentHost})`;
  }
  if (journalHost !== currentHost) {
    return `hôte du journal (${journalHost}) différent de l'hôte de DATABASE_URL (${currentHost})`;
  }
  return null;
}

/**
 * Contenu du journal : le plan complet (corrections, cas à trancher, empreinte)
 * avec l'hôte de la base, le périmètre et la date. Lu ensuite par `--restore`.
 */
export function buildJournalContent(
  host: string,
  scope: 'lot2' | 'suffix',
  plan: ApplyPlan,
): string {
  return `${JSON.stringify({ host, scope, createdAt: new Date().toISOString(), ...plan }, null, 2)}\n`;
}

/**
 * Écrit les corrections une à une. Une erreur arrête la boucle ; les
 * corrections déjà validées restent, et `SlugApplyError` en donne le compte.
 */
export async function applyFixes(
  db: NeonHttpDatabase,
  fixes: readonly SlugFix[],
  onFix?: (fixId: string) => void,
): Promise<number> {
  let applied = 0;
  for (const fix of fixes) {
    try {
      await applySlugFix(db, fix);
    } catch (error) {
      throw new SlugApplyError(
        `écriture interrompue sur la fiche ${fix.id} : ${error instanceof Error ? error.message : String(error)}`,
        applied,
      );
    }
    applied++;
    onFix?.(fix.id);
  }
  return applied;
}
