/**
 * Orchestration de la requalification one-shot des 10 corrections « information
 * fausse » en « mission validée » (#535).
 *
 * Modes (`DecreeRunOptions.mode`) :
 * - `dry-run` (défaut) : lit l'état, classe chaque entrée, n'écrit rien ;
 * - `apply` : refuse si une entrée est `unexpected` (rien n'est écrit), sinon
 *   sauvegarde l'état des entrées `pending` dans un JSON (avant la première
 *   écriture), puis écrit chacune via `applyMissionValideeDecree`. Un échec
 *   arrête le run : les entrées déjà écrites sont `done` au run suivant ;
 * - `restore` : rétablit l'état d'une sauvegarde pour les entrées `done`. Une
 *   entrée qui n'est pas `done` est refusée.
 *
 * Idempotence : un second `apply` sur 10 entrées `done` ne fait rien et sort en
 * succès. Un état mixte (ni `pending` ni `done`) bloque l'écriture.
 *
 * Tables lues : `mandate_corrections`, `mandates`, `officials`. Tables écrites
 * (apply et restore seulement) : `mandate_corrections` et `mandates`, batch par
 * entrée. `mandates.start_date` n'est jamais écrite.
 *
 * Appelé par main-mission-validee-decrees.ts. La base est passée en paramètre ;
 * les écritures de sauvegarde et de rétablissement sont injectables (`deps`)
 * pour les tests.
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';

import { logger } from './logger.js';
import {
  applyMissionValideeDecree,
  classifyDecree,
  loadDecreeStates,
  MISSION_VALIDEE_DECREES,
  restoreMissionValideeDecree,
  type DecreeClassification,
  type DecreeEntry,
  type DecreeState,
} from './upsert/mission-validee-decrees.js';

export type DecreeRunMode = 'dry-run' | 'apply' | 'restore';

export interface DecreeRunOptions {
  mode: DecreeRunMode;
  /** Fichier de sauvegarde écrit avant `apply`. */
  backupPath?: string;
  /** Fichier de sauvegarde lu avec `restore`. */
  restorePath?: string;
  now?: Date;
}

export interface DecreePlanLine {
  entry: DecreeEntry;
  classification: DecreeClassification;
}

export interface DecreeRunReport {
  plan: DecreePlanLine[];
  applied: number;
  restored: number;
}

/** Points d'entrée remplaçables (tests). */
export interface DecreeRunDeps {
  writeBackup?: (path: string, states: DecreeState[]) => Promise<void>;
  readBackup?: (path: string) => Promise<DecreeState[]>;
}

const defaultWriteBackup = (path: string, states: DecreeState[]) =>
  writeFile(path, JSON.stringify(states, null, 2), 'utf-8');

const defaultReadBackup = async (path: string): Promise<DecreeState[]> =>
  JSON.parse(await readFile(path, 'utf-8')) as DecreeState[];

/** Classe les 10 entrées au regard de l'état lu. */
export async function planDecrees(
  db: NeonHttpDatabase,
  entries: readonly DecreeEntry[] = MISSION_VALIDEE_DECREES,
): Promise<{ plan: DecreePlanLine[]; states: Map<string, DecreeState> }> {
  const states = await loadDecreeStates(
    db,
    entries.map((e) => e.correctionId),
  );
  const byId = new Map(states.map((s) => [s.correctionId, s]));
  const plan = entries.map((entry) => ({
    entry,
    classification: classifyDecree(entry, byId.get(entry.correctionId)),
  }));
  return { plan, states: byId };
}

function logPlan(plan: DecreePlanLine[], apply: boolean): void {
  for (const { entry, classification } of plan) {
    const label = {
      pending: apply ? 'requalifie' : '[dry-run] requalifierait',
      done: 'déjà fait',
      unexpected: 'REFUS',
    }[classification.verdict];
    const extra =
      classification.reasons.length > 0
        ? ` : ${classification.reasons.join(' ; ')}`
        : '';
    logger.info(
      `  ${label} ${entry.name} (${entry.anId}, début ${entry.startDate}) → ${entry.jorfId}${extra}`,
    );
  }
}

/**
 * Exécute le mode demandé. Lève une erreur (rien d'écrit) si une entrée est
 * dans un état inattendu, si la sauvegarde ne peut pas être écrite, ou si un
 * `restore` vise une entrée qui n'est pas requalifiée.
 */
export async function runMissionValideeDecrees(
  db: NeonHttpDatabase,
  options: DecreeRunOptions,
  deps: DecreeRunDeps = {},
): Promise<DecreeRunReport> {
  const now = options.now ?? new Date();
  const writeBackup = deps.writeBackup ?? defaultWriteBackup;
  const readBackup = deps.readBackup ?? defaultReadBackup;

  if (options.mode === 'restore') {
    if (!options.restorePath) throw new Error('--restore exige un fichier');
    const saved = await readBackup(options.restorePath);
    const entries = new Map(
      MISSION_VALIDEE_DECREES.map((e) => [e.correctionId, e]),
    );
    const { plan } = await planDecrees(db);
    const current = new Map(plan.map((p) => [p.entry.correctionId, p]));
    const refused: string[] = [];
    for (const before of saved) {
      const entry = entries.get(before.correctionId);
      const line = current.get(before.correctionId);
      if (!entry || !line || line.classification.verdict !== 'done') {
        refused.push(before.correctionId);
      }
    }
    if (refused.length > 0) {
      throw new Error(
        `restauration refusée : ${refused.length} entrée(s) non requalifiée(s) ou inconnue(s) (${refused.join(', ')})`,
      );
    }
    for (const before of saved) {
      await restoreMissionValideeDecree(
        db,
        entries.get(before.correctionId)!,
        before,
        now,
      );
      logger.info(
        `  rétabli ${before.correctionId} (${before.mandateType}, décision ${before.decision})`,
      );
    }
    logger.info(`Restauration : ${saved.length} entrée(s) rétablie(s)`);
    return { plan: [], applied: 0, restored: saved.length };
  }

  const { plan, states } = await planDecrees(db);
  const unexpected = plan.filter(
    (p) => p.classification.verdict === 'unexpected',
  );
  logPlan(plan, options.mode === 'apply');

  if (unexpected.length > 0) {
    throw new Error(
      `${unexpected.length} entrée(s) dans un état inattendu, rien n'est écrit : ${unexpected
        .map((p) => `${p.entry.name} (${p.classification.reasons.join(' ; ')})`)
        .join(' | ')}`,
    );
  }

  const pending = plan.filter((p) => p.classification.verdict === 'pending');
  const done = plan.length - pending.length;

  if (options.mode === 'dry-run') {
    logger.info(
      `Dry-run : ${pending.length} à requalifier, ${done} déjà faites ; aucune écriture.`,
    );
    return { plan, applied: 0, restored: 0 };
  }

  if (pending.length === 0) {
    logger.info(
      `Rien à écrire : ${done}/${plan.length} entrées déjà requalifiées.`,
    );
    return { plan, applied: 0, restored: 0 };
  }

  if (!options.backupPath)
    throw new Error('--apply exige un fichier de sauvegarde');
  // Sauvegarde écrite avant la première modification.
  await writeBackup(
    options.backupPath,
    pending.map((p) => states.get(p.entry.correctionId)!),
  );
  logger.info(
    `Sauvegarde : ${options.backupPath} (${pending.length} entrée(s))`,
  );

  let applied = 0;
  for (const { entry } of pending) {
    const state = states.get(entry.correctionId)!;
    await applyMissionValideeDecree(db, entry, state, now);
    applied++;
    logger.info(`  requalifié ${entry.name} (${entry.jorfId})`);
  }
  logger.info(`Décisions écrites : ${applied} ; déjà faites : ${done}`);
  return { plan, applied, restored: 0 };
}
