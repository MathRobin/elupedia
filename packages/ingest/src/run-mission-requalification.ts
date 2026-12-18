/**
 * Requalification en lot des « missions » AN en `charge_de_mission` (#522).
 *
 * Orchestration : télécharge l'AMO30 (lignes MINISTERE), lit les mandats
 * gouvernementaux et les corrections existantes, calcule le plan
 * (`upsert/mission-requalification.ts`). Avec `apply`, écrit une décision
 * `mission_validee` par mandat via `applyMandateCorrection` et consigne le
 * tout dans un journal JSON. Sans `apply`, n'écrit rien.
 *
 * Garde-fou de taille : avec `apply`, refuse un lot qui s'écarte de `expected`
 * de plus de 5 % (arrondi, au moins 1), sauf `acceptSizeDeviation`.
 * Relançable : un second passage ne retrouve plus les mandats requalifiés
 * (plus de type gouvernemental) ; une décision déjà prise est signalée.
 *
 * Appelé par main-mission-requalification.ts. Le client DB est injecté (tests).
 */
import { writeFile } from 'node:fs/promises';
import { and, eq, isNotNull, inArray } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  mandateCorrections,
  mandates,
  officials,
  GOVERNMENT_MANDATE_TYPES,
} from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { fetchMinistereLines } from './sources/assemblee-nationale.js';
import {
  planMissionRequalifications,
  type GovernmentMandateRow,
  type MissionPlan,
} from './upsert/mission-requalification.js';
import { applyMandateCorrection } from './upsert/mandate-corrections.js';
import { PROPOSAL_DATASET } from './upsert/mandate-proposals.js';

/** Écart toléré avant refus d'un lot (fraction du périmètre attendu). */
export const SIZE_TOLERANCE = 0.05;

export interface MissionRunOptions {
  apply: boolean;
  /** Taille attendue du lot (audit du 18/12/2026 : 407 sur la dev). */
  expected: number;
  /** Accepte un lot hors tolérance (drapeau explicite). */
  acceptSizeDeviation?: boolean;
  /** Auteur de la décision (`mandate_corrections.decided_by`). */
  decidedBy: string;
  /** Fichier où consigner le journal (écrit seulement avec `apply`). */
  journalPath?: string;
  now?: Date;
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

/** Écart de taille au-delà duquel `apply` refuse le lot. */
export function sizeDeviationExceeded(
  count: number,
  expected: number,
): boolean {
  return (
    Math.abs(count - expected) >
    Math.max(1, Math.round(expected * SIZE_TOLERANCE))
  );
}

/** Lit les mandats gouvernementaux rattachés à une fiche AN, et les corrections. */
async function loadState(db: NeonHttpDatabase): Promise<{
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
        inArray(mandates.type, [...GOVERNMENT_MANDATE_TYPES]),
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
 * Lève si le téléchargement AN ou la lecture échoue, ou si le garde-fou de taille refuse.
 */
export async function runMissionRequalification(
  db: NeonHttpDatabase,
  options: MissionRunOptions,
  fetchFn: typeof fetch = fetch,
): Promise<MissionRunResult> {
  const lines = await withRetry(() => fetchMinistereLines(fetchFn), {
    source: 'assemblee-nationale',
  });
  const state = await loadState(db);
  const plan = planMissionRequalifications(
    lines,
    state.mandates,
    state.corrected,
  );

  logger.info(
    `Lignes MINISTERE « en mission » : ${plan.missionLines} ; candidats après regroupement : ${plan.candidates} ; écartés (ligne gouvernementale à la même date) : ${plan.excludedByGovernmentLine}`,
  );
  logger.info(
    `Mandats à requalifier : ${plan.items.length} ; écartés sans écriture : ${plan.skipped.length}`,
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

  if (!options.apply) {
    if (sizeDeviationExceeded(plan.items.length, options.expected)) {
      logger.warn(
        `[dry-run] taille ${plan.items.length} hors tolérance par rapport à ${options.expected} : l'apply refusera sans --accepter-ecart`,
      );
    }
    logger.info('Dry-run : aucune écriture.');
    return { plan, journal: [] };
  }

  if (
    sizeDeviationExceeded(plan.items.length, options.expected) &&
    !options.acceptSizeDeviation
  ) {
    throw new Error(
      `lot de ${plan.items.length} mandats, ${options.expected} attendus : écart au-delà de ${SIZE_TOLERANCE * 100} % ; relancer avec --accepter-ecart si le périmètre est voulu`,
    );
  }

  const now = options.now ?? new Date();
  const datasetFetchedAt = now.toISOString().slice(0, 10);
  const journal: MissionJournalEntry[] = [];
  for (const item of plan.items) {
    const base = {
      mandateId: item.mandateId,
      anId: item.anId,
      startDate: item.startDate,
      previousType: item.previousType,
      libQualite: item.libQualite,
    };
    try {
      await applyMandateCorrection(db, {
        mandateId: item.mandateId,
        decision: 'mission_validee',
        datasetName: PROPOSAL_DATASET,
        datasetFetchedAt,
        note: `Qualité AN « ${item.libQualite} » (ligne MINISTERE du ${item.startDate}${item.endDate ? ` au ${item.endDate}` : ''}) : mission, pas un mandat gouvernemental. Lot #522.`,
        decidedBy: options.decidedBy,
        decidedAt: now,
      });
      journal.push({ ...base, status: 'applied' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`  échec ${item.mandateId} : ${message}`);
      journal.push({ ...base, status: 'error', error: message });
    }
  }

  const applied = journal.filter((j) => j.status === 'applied').length;
  logger.info(
    `Décisions écrites : ${applied} ; en erreur : ${journal.length - applied}`,
  );

  if (options.journalPath) {
    await writeFile(
      options.journalPath,
      JSON.stringify(
        {
          runAt: now.toISOString(),
          decidedBy: options.decidedBy,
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
    logger.info(`Journal écrit : ${options.journalPath}`);
  }
  return { plan, journal };
}
