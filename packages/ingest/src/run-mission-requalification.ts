/**
 * Requalification en lot des « missions » AN en `charge_de_mission` (#522).
 *
 * Orchestration : télécharge l'AMO30 (lignes MINISTERE), lit les mandats `ministre`
 * et les corrections existantes, calcule le plan (`upsert/mission-requalification.ts`).
 * Avec `apply`, écrit une décision `mission_validee` par mandat via
 * `applyMandateCorrection` et consigne le tout dans un journal JSON. Sans `apply`,
 * n'écrit rien et liste les acteurs mixtes (« en mission » et gouvernementaux à
 * d'autres dates) pour arbitrage.
 *
 * Garde-fous :
 * - `apply` exige un auteur (`decidedBy`, e-mail de Mathieu) : pas de valeur par défaut ;
 * - AMO30 lu sans aucun acteur : erreur explicite (jeu illisible ou format changé) ;
 * - `apply` refuse un plan non vide qui s'écarte de `expected` de plus de 5 %
 *   (arrondi, au moins 1), sauf `acceptSizeDeviation`. Un plan vide passe : c'est
 *   le second passage ;
 * - relançable : un mandat requalifié n'est plus de type `ministre`, et une
 *   décision déjà prise est exclue du plan.
 *
 * Appelé par main-mission-requalification.ts. La base et les lectures/écritures
 * sont injectables (`deps`) pour les tests.
 */
import { writeFile } from 'node:fs/promises';
import { and, eq, isNotNull, inArray } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { mandateCorrections, mandates, officials } from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import {
  fetchMinistereLines,
  type MinistereExtract,
} from './sources/assemblee-nationale.js';
import {
  mixedMissionActors,
  planMissionRequalifications,
  REQUALIFIABLE_MANDATE_TYPE,
  type GovernmentMandateRow,
  type MissionPlan,
} from './upsert/mission-requalification.js';
import {
  applyMandateCorrection,
  type MandateCorrectionInput,
} from './upsert/mandate-corrections.js';
import { PROPOSAL_DATASET } from './upsert/mandate-proposals.js';

/** Écart toléré avant refus d'un lot non vide (fraction du périmètre attendu). */
export const SIZE_TOLERANCE = 0.05;

export interface MissionRunOptions {
  apply: boolean;
  /** Taille attendue du lot (audit du 18/12/2026 : 407 sur la dev). */
  expected: number;
  /** Accepte un lot hors tolérance (drapeau explicite). */
  acceptSizeDeviation?: boolean;
  /** Auteur de la décision (`mandate_corrections.decided_by`), requis avec `apply`. */
  decidedBy?: string;
  /** Fichier où consigner le journal (écrit seulement avec `apply`). */
  journalPath?: string;
  now?: Date;
}

/** Points d'entrée remplaçables (tests). Par défaut : AN réel, base réelle. */
export interface MissionRunDeps {
  fetchLines?: () => Promise<MinistereExtract>;
  loadState?: () => Promise<{
    mandates: GovernmentMandateRow[];
    corrected: Set<string>;
  }>;
  applyDecision?: (input: MandateCorrectionInput) => Promise<void>;
}

export interface MissionJournalEntry {
  mandateId: string;
  anId: string;
  startDate: string;
  previousType: string;
  libQualite: string;
  status: 'applied' | 'error';
  error?: string;
}

export interface MissionRunResult {
  plan: MissionPlan;
  journal: MissionJournalEntry[];
}

/** Écart de taille au-delà duquel `apply` refuse un plan non vide. */
export function sizeDeviationExceeded(
  count: number,
  expected: number,
): boolean {
  return (
    Math.abs(count - expected) >
    Math.max(1, Math.round(expected * SIZE_TOLERANCE))
  );
}

/** Code de sortie d'un run : 2 si une décision a échoué, 0 sinon. */
export function missionExitCode(result: MissionRunResult): number {
  return result.journal.some((e) => e.status === 'error') ? 2 : 0;
}

/** Lit les mandats `ministre` rattachés à une fiche AN, et les corrections. */
async function loadStateFromDb(db: NeonHttpDatabase): Promise<{
  mandates: GovernmentMandateRow[];
  corrected: Set<string>;
}> {
  const rows = await db
    .select({
      mandateId: mandates.id,
      officialId: mandates.officialId,
      anId: officials.anId,
      type: mandates.type,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .where(
      and(
        isNotNull(officials.anId),
        inArray(mandates.type, [REQUALIFIABLE_MANDATE_TYPE]),
      ),
    );
  const corrections = await db
    .select({ mandateId: mandateCorrections.mandateId })
    .from(mandateCorrections);
  return {
    mandates: rows.map((r) => ({ ...r, anId: r.anId as string })),
    corrected: new Set(corrections.map((c) => c.mandateId)),
  };
}

/**
 * Calcule le plan (lecture seule), puis, avec `apply`, applique chaque décision.
 * Lève si l'auteur manque (apply), si le jeu AN est vide, si la lecture échoue,
 * ou si le garde-fou de taille refuse un plan non vide.
 */
export async function runMissionRequalification(
  db: NeonHttpDatabase,
  options: MissionRunOptions,
  deps: MissionRunDeps = {},
): Promise<MissionRunResult> {
  if (options.apply && !options.decidedBy?.trim()) {
    throw new Error(
      '--decided-by <e-mail> est requis avec --apply (pas de valeur par défaut)',
    );
  }

  const extract = await (deps.fetchLines
    ? deps.fetchLines()
    : withRetry(() => fetchMinistereLines(), {
        source: 'assemblee-nationale',
      }));
  if (extract.actorCount === 0) {
    throw new Error(
      'aucun acteur lu dans le jeu AN (AMO30) : fichiers json/acteur absents ou format changé ; arrêt sans plan',
    );
  }
  logger.info(`Acteurs lus dans l'AMO30 : ${extract.actorCount}`);

  const state = await (deps.loadState ? deps.loadState() : loadStateFromDb(db));
  const plan = planMissionRequalifications(
    extract.lines,
    state.mandates,
    state.corrected,
  );

  logger.info(
    `Lignes MINISTERE « en mission » : ${plan.missionLines} ; candidats après regroupement : ${plan.candidates} ; écartés (ligne gouvernementale à la même date) : ${plan.excludedByGovernmentLine}`,
  );
  logger.info(
    `Mandats à requalifier (type ministre) : ${plan.items.length} ; écartés sans écriture : ${plan.skipped.length}`,
  );
  for (const s of plan.skipped) {
    logger.info(
      `  écarté ${s.anId} début ${s.startDate} « ${s.libQualite} » : ${s.reason}`,
    );
  }
  for (const item of plan.items) {
    logger.info(
      `  ${options.apply ? 'requalifie' : '[dry-run] requalifierait'} ${item.mandateId} (${item.anId}, ${item.previousType} débuté le ${item.startDate})`,
    );
  }
  const mixed = mixedMissionActors(extract.lines);
  logger.info(
    `Acteurs avec une ligne « en mission » et une ligne gouvernementale à d'autres dates (non écartés, pour arbitrage) : ${mixed.length}`,
  );
  for (const m of mixed) {
    logger.info(
      `  mixte ${m.anId} : en mission ${m.missionDates.join(', ')} ; gouvernemental ${m.governmentDates.join(', ')}`,
    );
  }

  if (!options.apply) {
    if (
      plan.items.length > 0 &&
      sizeDeviationExceeded(plan.items.length, options.expected)
    ) {
      logger.warn(
        `[dry-run] taille ${plan.items.length} hors tolérance par rapport à ${options.expected} : l'apply refusera sans --accepter-ecart`,
      );
    }
    logger.info('Dry-run : aucune écriture.');
    return { plan, journal: [] };
  }

  if (
    plan.items.length > 0 &&
    sizeDeviationExceeded(plan.items.length, options.expected) &&
    !options.acceptSizeDeviation
  ) {
    throw new Error(
      `lot de ${plan.items.length} mandats, ${options.expected} attendus : écart au-delà de ${SIZE_TOLERANCE * 100} % ; relancer avec --accepter-ecart si le périmètre est voulu`,
    );
  }

  const now = options.now ?? new Date();
  const datasetFetchedAt = now.toISOString().slice(0, 10);
  const applyDecision =
    deps.applyDecision ??
    ((input: MandateCorrectionInput) => applyMandateCorrection(db, input));
  const journal: MissionJournalEntry[] = [];
  // Journal réécrit après chaque décision : s'il reste un fichier, il contient
  // tout ce qui a été écrit avant un arrêt brutal du process.
  const writeJournal = async (): Promise<void> => {
    if (!options.journalPath) return;
    await writeFile(
      options.journalPath,
      JSON.stringify(
        {
          runAt: now.toISOString(),
          decidedBy: options.decidedBy!.trim(),
          dataset: PROPOSAL_DATASET,
          datasetFetchedAt,
          expected: options.expected,
          planned: plan.items.length,
          skipped: plan.skipped,
          entries: journal,
        },
        null,
        2,
      ),
      'utf-8',
    );
  };
  await writeJournal();
  for (const item of plan.items) {
    const base = {
      mandateId: item.mandateId,
      anId: item.anId,
      startDate: item.startDate,
      previousType: item.previousType,
      libQualite: item.libQualite,
    };
    try {
      await applyDecision({
        mandateId: item.mandateId,
        decision: 'mission_validee',
        datasetName: PROPOSAL_DATASET,
        datasetFetchedAt,
        note: `Qualité AN « ${item.libQualite} » (ligne MINISTERE du ${item.startDate}${item.endDate ? ` au ${item.endDate}` : ''}) : mission, pas un mandat gouvernemental. Lot #522.`,
        decidedBy: options.decidedBy!.trim(),
        decidedAt: now,
      });
      journal.push({ ...base, status: 'applied' });
      await writeJournal();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`  échec ${item.mandateId} : ${message}`);
      journal.push({ ...base, status: 'error', error: message });
      await writeJournal();
    }
  }

  const applied = journal.filter((j) => j.status === 'applied').length;
  logger.info(
    `Décisions écrites : ${applied} ; en erreur : ${journal.length - applied}`,
  );

  if (options.journalPath) {
    logger.info(`Journal écrit : ${options.journalPath}`);
  }
  return { plan, journal };
}
