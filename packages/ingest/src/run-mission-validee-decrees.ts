/**
 * Orchestration de la requalification one-shot des 10 corrections « information
 * fausse » en « mission validée » (#535).
 *
 * Modes (`DecreeRunOptions.mode`, choisi par `parseDecreeMode`) :
 * - `dry-run` (défaut) : lit l'état, classe chaque entrée, n'écrit rien ;
 * - `apply` : refuse si une entrée est `unexpected` (rien n'est écrit, pas de
 *   sauvegarde), sinon écrit la sauvegarde des pré-états des entrées `pending`
 *   (`writeBackupNew` : refuse d'écraser un fichier existant), puis écrit chacune
 *   via `applyMissionValideeDecree`. Un échec arrête le run : la sauvegarde
 *   reste, les entrées déjà écrites sont `done` au run suivant ;
 * - `restore` : rétablit l'état d'une sauvegarde. Refusé si une entrée de la
 *   sauvegarde n'est pas `done` (rien n'est écrit).
 *
 * Après chaque mode, le compte des lignes `information_fausse` sans `source_url`
 * sur toute la table est lu et journalisé (attendu : 0 après apply).
 *
 * Idempotence : un second `apply` sur 10 entrées `done` ne fait rien et sort en
 * succès. Un état mixte (ni `pending` ni `done`) bloque l'écriture.
 *
 * Tables lues : `mandate_corrections`, `mandates`, `officials`. Tables écrites
 * (apply et restore seulement) : `mandate_corrections` et `mandates`, une
 * instruction SQL par entrée. `mandates.start_date` n'est jamais écrite.
 *
 * Appelé par main-mission-validee-decrees.ts. La base est passée en paramètre ;
 * la lecture d'état, les écritures, la sauvegarde et le contrôle sont
 * injectables (`deps`) pour les tests.
 *
 * Pièges :
 * - Ne jamais écraser une sauvegarde : une reprise le même jour, avec le
 *   fichier par défaut, doit passer `--backup <autre fichier>`.
 * - Les sauvegardes contiennent des ids de mandats et d'élus : elles sont
 *   gitignorées (`mission-validee-decrees-backup*.json`).
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';

import { logger } from './logger.js';
import {
  applyMissionValideeDecree,
  classifyDecree,
  countUnsourcedInformationFausse,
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
  /** Fichier de sauvegarde écrit avant `apply`. Ne doit pas exister. */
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
  /** Lignes `information_fausse` sans source_url sur toute la table, après le run. */
  unsourcedInformationFausse?: number;
}

/** Points d'entrée remplaçables (tests). Par défaut : base et fichiers réels. */
export interface DecreeRunDeps {
  loadStates?: (correctionIds: string[]) => Promise<DecreeState[]>;
  applyDecree?: (
    entry: DecreeEntry,
    state: DecreeState,
    now: Date,
  ) => Promise<void>;
  restoreDecree?: (
    entry: DecreeEntry,
    before: DecreeState,
    now: Date,
  ) => Promise<void>;
  writeBackup?: (path: string, states: DecreeState[]) => Promise<void>;
  readBackup?: (path: string) => Promise<DecreeState[]>;
  countUnsourced?: () => Promise<number>;
}

/** Indicateurs CLI bruts, tels que lus par `parseArgs`. */
export interface DecreeFlags {
  apply?: boolean;
  'dry-run'?: boolean;
  restore?: string;
}

/**
 * Choisit le mode à partir des indicateurs. Refuse les combinaisons
 * incompatibles : `--restore` est une écriture et ne doit jamais partir avec
 * `--dry-run` (ni `--apply`).
 */
export function parseDecreeMode(flags: DecreeFlags): DecreeRunMode {
  const dryRun = flags['dry-run'] === true;
  const apply = flags.apply === true;
  const restore = flags.restore !== undefined;
  if (apply && dryRun) {
    throw new Error(
      '--apply et --dry-run sont incompatibles ; sans flag, le script fait un dry-run.',
    );
  }
  if (restore && dryRun) {
    throw new Error(
      '--restore et --dry-run sont incompatibles : --restore écrit en base.',
    );
  }
  if (restore && apply) {
    throw new Error('--apply et --restore sont incompatibles.');
  }
  if (apply) return 'apply';
  if (restore) return 'restore';
  return 'dry-run';
}

/**
 * Écrit la sauvegarde des pré-états sans jamais écraser un fichier existant
 * (flag `wx`). Une reprise qui réutilise le même chemin échoue avant toute
 * écriture : la sauvegarde du premier run, qui contient les pré-états de toutes
 * les entrées, reste intacte.
 */
export async function writeBackupNew(
  path: string,
  states: DecreeState[],
): Promise<void> {
  try {
    await writeFile(path, JSON.stringify(states, null, 2), {
      encoding: 'utf-8',
      flag: 'wx',
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        `sauvegarde déjà présente : ${path}. Elle n'est pas écrasée (elle contient les pré-états d'un run précédent). Relancer avec --backup <autre fichier>, ou restaurer d'abord avec --restore.`,
        { cause: error },
      );
    }
    throw error;
  }
}

const defaultReadBackup = async (path: string): Promise<DecreeState[]> =>
  JSON.parse(await readFile(path, 'utf-8')) as DecreeState[];

/** Classe les entrées au regard de l'état lu. */
export async function planDecrees(
  db: NeonHttpDatabase | null,
  deps: DecreeRunDeps = {},
  entries: readonly DecreeEntry[] = MISSION_VALIDEE_DECREES,
): Promise<{ plan: DecreePlanLine[]; states: Map<string, DecreeState> }> {
  const ids = entries.map((e) => e.correctionId);
  const states = deps.loadStates
    ? await deps.loadStates(ids)
    : await loadDecreeStates(db!, ids);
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
 * Exécute le mode demandé, puis lit le contrôle global
 * (`information_fausse` sans `source_url`). Lève une erreur si une entrée est
 * dans un état inattendu, si la sauvegarde existe déjà ou ne peut pas être
 * écrite, si un `restore` vise une entrée non requalifiée, ou si une écriture
 * échoue (la sauvegarde reste en place).
 */
export async function runMissionValideeDecrees(
  db: NeonHttpDatabase | null,
  options: DecreeRunOptions,
  deps: DecreeRunDeps = {},
): Promise<DecreeRunReport> {
  const report = await executeMode(db, options, deps);
  const unsourced = deps.countUnsourced
    ? await deps.countUnsourced()
    : await countUnsourcedInformationFausse(db!);
  logger.info(
    `Contrôle : ${unsourced} ligne(s) information_fausse sans source_url sur la table (attendu : 0 après apply)`,
  );
  return { ...report, unsourcedInformationFausse: unsourced };
}

async function executeMode(
  db: NeonHttpDatabase | null,
  options: DecreeRunOptions,
  deps: DecreeRunDeps,
): Promise<DecreeRunReport> {
  const now = options.now ?? new Date();
  const writeBackup = deps.writeBackup ?? writeBackupNew;
  const readBackup = deps.readBackup ?? defaultReadBackup;
  const applyDecree =
    deps.applyDecree ??
    ((entry: DecreeEntry, state: DecreeState, when: Date) =>
      applyMissionValideeDecree(db!, entry, state, when));
  const restoreDecree =
    deps.restoreDecree ??
    ((entry: DecreeEntry, before: DecreeState, when: Date) =>
      restoreMissionValideeDecree(db!, entry, before, when));

  if (options.mode === 'restore') {
    if (!options.restorePath) throw new Error('--restore exige un fichier');
    const saved = await readBackup(options.restorePath);
    const entries = new Map(
      MISSION_VALIDEE_DECREES.map((e) => [e.correctionId, e]),
    );
    const { plan } = await planDecrees(db, deps);
    const current = new Map(plan.map((p) => [p.entry.correctionId, p]));
    const refused: string[] = [];
    for (const before of saved) {
      const line = current.get(before.correctionId);
      if (
        !entries.has(before.correctionId) ||
        !line ||
        line.classification.verdict !== 'done'
      ) {
        refused.push(before.correctionId);
      }
    }
    if (refused.length > 0) {
      throw new Error(
        `restauration refusée : ${refused.length} entrée(s) non requalifiée(s) ou inconnue(s) (${refused.join(', ')}) ; rien n'est écrit`,
      );
    }
    for (const before of saved) {
      await restoreDecree(entries.get(before.correctionId)!, before, now);
      logger.info(
        `  rétabli ${before.correctionId} (${before.mandateType}, décision ${before.decision})`,
      );
    }
    logger.info(`Restauration : ${saved.length} entrée(s) rétablie(s)`);
    return { plan: [], applied: 0, restored: saved.length };
  }

  const { plan, states } = await planDecrees(db, deps);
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
  // Sauvegarde écrite avant la première modification. Échoue si le fichier existe.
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
    await applyDecree(entry, state, now);
    applied++;
    logger.info(`  requalifié ${entry.name} (${entry.jorfId})`);
  }
  logger.info(`Décisions écrites : ${applied} ; déjà faites : ${done}`);
  return { plan, applied, restored: 0 };
}
