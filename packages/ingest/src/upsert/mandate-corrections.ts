/**
 * Décisions humaines sur les mandats dont la source publie une information
 * erronée ou incomplète (#487), et garde-fou de l'ingestion AN qui les respecte.
 *
 * Trois décisions (`MANDATE_CORRECTION_DECISIONS`, table `mandate_corrections`) :
 * - `mission_validee` : la « mission » AN est réelle. Le mandat `ministre` (ou
 *   gouvernemental) prend le type `charge_de_mission` et sort de `/gouvernement`.
 *   Refusé pour un mandat qui n'est pas gouvernemental.
 * - `fin_sourcee` : la mission a une fin. Exige une date de fin et un lien
 *   http(s) ; `end_date` du mandat est renseignée.
 * - `information_fausse` : le mandat n'a jamais existé. Exige un lien http(s)
 *   public qui permet de constater l'erreur (#513, sans exception ; la base
 *   l'impose aussi par une contrainte CHECK dès la migration 0054, #531). La ligne n'est pas supprimée :
 *   `mandates.erroneous` passe à vrai, elle est exclue des affichages publics.
 *
 * Tables écrites : `mandate_corrections` et `mandates` (type, end_date, erroneous),
 * dans un même `db.batch` (une seule transaction côté Neon HTTP).
 * Tables lues : `mandates`, `officials`, `data_provenance` (nom du jeu de données
 * et date de récupération, sinon saisis par la décision).
 *
 * Garde-fou de l'ingestion (`loadCorrectionGuards`, `guardExistingMandates`,
 * `guardSourceMandates`) : un mandat corrigé n'est ni recréé, ni rouvert, ni
 * reproposé. Un mandat corrigé est retiré de la liste en base (par id) ; une
 * ligne source est écartée quand elle correspond à un mandat corrigé, c'est-à-dire
 * même élu, même date de début et même type que le type publié avant correction
 * (`previous_type`). Le type publié reste celui de la source (`ministre`) même
 * après un `mission_validee`.
 *
 * Fonctions pures : `checkMandateCorrection`, `guardExistingMandates`,
 * `guardSourceMandates`, `correctionSourceKey`. Testées dans
 * `mandate-corrections.test.ts`.
 *
 * Pièges :
 * - Le jeu de dates est au format `AAAA-MM-JJ` ; `data_provenance.fetched_at` est
 *   un timestamp converti en date UTC.
 * - `fin_sourcee` refuse de remplacer une fin existante différente sans
 *   `overwriteEndDate` ; avec, la fin précédente est consignée dans la note.
 * - La décision n'est jamais prise par l'ingestion : `applyMandateCorrection` est
 *   appelée par la page admin /gouvernement (#484) ou à la main.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { and, eq, inArray } from 'drizzle-orm';
import {
  dataProvenance,
  mandateCorrections,
  mandates,
  officials,
  GOVERNMENT_MANDATE_TYPES,
  MANDATE_CORRECTION_DECISIONS,
  type MandateCorrectionDecision,
} from '@elupedia/shared';
import type { ExistingMandate, SourceMandate } from './mandate-match.js';

/** Message de refus d'une `information_fausse` sans lien (#513). */
export const INFORMATION_FAUSSE_SOURCE_MESSAGE =
  'information_fausse exige un lien http(s) public qui permet de constater l’erreur (par exemple la liste officielle du Gouvernement)';

/** Type Elupedia d'un chargé de mission (décision `mission_validee`). */
export const CHARGE_DE_MISSION_TYPE = 'charge_de_mission';

/** Source des données AN (`data_provenance.source_table`, `officials`). */
const PROVENANCE_TABLE = 'officials';

export interface MandateCorrectionInput {
  mandateId: string;
  decision: MandateCorrectionDecision;
  /** Date de fin (décision `fin_sourcee`), au format `AAAA-MM-JJ`. */
  endDate?: string | null;
  /** Lien http(s) vers la source de la décision. Obligatoire pour `fin_sourcee` et `information_fausse`. */
  sourceUrl?: string | null;
  /** Nom du jeu de données, si `data_provenance` ne le fournit pas. */
  datasetName?: string | null;
  /** Date de récupération du jeu de données, si `data_provenance` ne la fournit pas. */
  datasetFetchedAt?: string | null;
  note?: string | null;
  /**
   * Fin décidée : le mandat garde-t-il une fin existante différente ? Sans cet
   * accord explicite, `fin_sourcee` est refusé ; avec, la fin précédente est
   * consignée dans la note de la décision.
   */
  overwriteEndDate?: boolean;
  /** Identifiant de l'administrateur qui décide. */
  decidedBy: string;
  decidedAt?: Date;
}

/** Mandat tel que lu pour une décision. */
export interface CorrectionTarget {
  id: string;
  officialId: string;
  type: string;
  startDate: string;
  endDate: string | null;
  erroneous: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HTTP_URL = /^https?:\/\/\S+$/i;

/**
 * Contrôle pur d'une décision : renvoie la liste des erreurs (vide si valide).
 * Ne lit pas la base : la présence d'une décision antérieure et la provenance
 * sont vérifiées par `applyMandateCorrection`.
 */
export function checkMandateCorrection(
  input: MandateCorrectionInput,
  target: CorrectionTarget,
): string[] {
  const errors: string[] = [];
  if (!MANDATE_CORRECTION_DECISIONS.includes(input.decision)) {
    errors.push(`décision inconnue : ${input.decision}`);
  }
  if (!input.decidedBy || input.decidedBy.trim() === '') {
    errors.push('auteur de la décision manquant');
  }
  const sourceUrl = input.sourceUrl?.trim() || null;
  if (sourceUrl !== null && !HTTP_URL.test(sourceUrl)) {
    errors.push('lien source invalide (http ou https attendu)');
  }
  if (input.decision === 'fin_sourcee') {
    if (!input.endDate || !ISO_DATE.test(input.endDate)) {
      errors.push('fin_sourcee exige une date de fin (AAAA-MM-JJ)');
    } else if (input.endDate < target.startDate) {
      errors.push('la date de fin précède la date de début du mandat');
    }
    if (sourceUrl === null) {
      errors.push('fin_sourcee exige un lien http(s) vers la source');
    }
  }
  if (input.decision === 'information_fausse' && sourceUrl === null) {
    errors.push(INFORMATION_FAUSSE_SOURCE_MESSAGE);
  }
  if (
    input.decision === 'mission_validee' &&
    !GOVERNMENT_MANDATE_TYPES.has(target.type)
  ) {
    errors.push(
      `mission_validee ne s'applique qu'à un mandat gouvernemental (type actuel : ${target.type})`,
    );
  }
  if (input.datasetFetchedAt && !ISO_DATE.test(input.datasetFetchedAt)) {
    errors.push('date de récupération du jeu de données invalide (AAAA-MM-JJ)');
  }
  return errors;
}

/** Clé d'une ligne source : type publié et date de début. */
export function correctionSourceKey(type: string, startDate: string): string {
  return `${type}|${startDate}`;
}

/** Ce qui doit être écarté de l'ingestion pour un élu. */
export interface CorrectionGuard {
  /** Ids des mandats corrigés en base. */
  excludedMandateIds: Set<string>;
  /** Clés (type publié, date de début) des lignes source corrigées. */
  sourceKeys: Set<string>;
}

/** Retire de la liste en base les mandats corrigés (par id). */
export function guardExistingMandates(
  existing: ExistingMandate[],
  guard: CorrectionGuard | undefined,
): ExistingMandate[] {
  if (!guard) return existing;
  return existing.filter((r) => !guard.excludedMandateIds.has(r.id));
}

/** Retire de la source les lignes qui correspondent à un mandat corrigé. */
export function guardSourceMandates<
  T extends Pick<SourceMandate, 'type' | 'mandat_debut'>,
>(sourceMandates: T[], guard: CorrectionGuard | undefined): T[] {
  if (!guard) return sourceMandates;
  return sourceMandates.filter(
    (m) => !guard.sourceKeys.has(correctionSourceKey(m.type, m.mandat_debut)),
  );
}

/**
 * Lit toutes les décisions et renvoie, par élu (officials.id), le garde-fou
 * de l'ingestion. Une seule requête, appelée une fois par run.
 */
export async function loadCorrectionGuards(
  db: NeonHttpDatabase,
): Promise<Map<string, CorrectionGuard>> {
  const corrections = await db
    .select({
      mandateId: mandateCorrections.mandateId,
      previousType: mandateCorrections.previousType,
    })
    .from(mandateCorrections);
  const guards = new Map<string, CorrectionGuard>();
  if (corrections.length === 0) return guards;

  const targets = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      startDate: mandates.startDate,
    })
    .from(mandates)
    .where(
      inArray(
        mandates.id,
        corrections.map((c) => c.mandateId),
      ),
    );
  const previousTypeByMandate = new Map(
    corrections.map((c) => [c.mandateId, c.previousType]),
  );

  for (const t of targets) {
    let guard = guards.get(t.officialId);
    if (!guard) {
      guard = { excludedMandateIds: new Set(), sourceKeys: new Set() };
      guards.set(t.officialId, guard);
    }
    guard.excludedMandateIds.add(t.id);
    guard.sourceKeys.add(
      correctionSourceKey(previousTypeByMandate.get(t.id)!, t.startDate),
    );
  }
  return guards;
}

/**
 * Nom et date du jeu de données : lus dans `data_provenance` quand la fiche AN
 * de l'élu y figure, sinon ceux saisis par la décision. Renvoie null si aucun
 * des deux n'est disponible.
 */
async function resolveDataset(
  db: NeonHttpDatabase,
  officialId: string,
  input: MandateCorrectionInput,
): Promise<{ name: string; fetchedAt: string } | null> {
  const [official] = await db
    .select({ anId: officials.anId })
    .from(officials)
    .where(eq(officials.id, officialId))
    .limit(1);
  if (official?.anId) {
    const [prov] = await db
      .select({
        sourceName: dataProvenance.sourceName,
        fetchedAt: dataProvenance.fetchedAt,
      })
      .from(dataProvenance)
      .where(
        and(
          eq(dataProvenance.sourceTable, PROVENANCE_TABLE),
          eq(dataProvenance.sourceRecordId, official.anId),
        ),
      )
      .limit(1);
    if (prov) {
      return {
        name: prov.sourceName,
        fetchedAt: prov.fetchedAt.toISOString().slice(0, 10),
      };
    }
  }
  if (input.datasetName?.trim() && input.datasetFetchedAt) {
    return {
      name: input.datasetName.trim(),
      fetchedAt: input.datasetFetchedAt,
    };
  }
  return null;
}

/**
 * Enregistre une décision et l'applique au mandat, dans un même batch.
 * Lève une erreur si la décision est invalide, si le mandat a déjà une décision
 * (une seule par mandat, jamais réécrite) ou si la provenance manque.
 */
export async function applyMandateCorrection(
  db: NeonHttpDatabase,
  input: MandateCorrectionInput,
): Promise<void> {
  const [row] = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      type: mandates.type,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      erroneous: mandates.erroneous,
    })
    .from(mandates)
    .where(eq(mandates.id, input.mandateId))
    .limit(1);
  if (!row) throw new Error(`mandat introuvable : ${input.mandateId}`);

  const existing = await db
    .select({ id: mandateCorrections.id })
    .from(mandateCorrections)
    .where(eq(mandateCorrections.mandateId, row.id))
    .limit(1);
  if (existing.length > 0) {
    throw new Error(`mandat déjà corrigé : ${row.id}`);
  }

  const errors = checkMandateCorrection(input, row);
  if (
    input.decision === 'fin_sourcee' &&
    row.endDate !== null &&
    row.endDate !== input.endDate &&
    !input.overwriteEndDate
  ) {
    errors.push(
      `le mandat a déjà une fin (${row.endDate}) ; passer overwriteEndDate pour la remplacer`,
    );
  }
  if (errors.length > 0) {
    throw new Error(`décision refusée : ${errors.join(' ; ')}`);
  }

  const dataset = await resolveDataset(db, row.officialId, input);
  if (!dataset) {
    throw new Error(
      'provenance absente : renseigner datasetName et datasetFetchedAt',
    );
  }

  const decidedAt = input.decidedAt ?? new Date();
  const sourceUrl = input.sourceUrl?.trim() || null;
  const endDate = input.decision === 'fin_sourcee' ? input.endDate! : null;

  const insertCorrection = db.insert(mandateCorrections).values({
    mandateId: row.id,
    decision: input.decision,
    previousType: row.type,
    endDate,
    sourceUrl,
    datasetName: dataset.name,
    datasetFetchedAt: dataset.fetchedAt,
    note:
      [
        row.endDate !== null && row.endDate !== endDate
          ? `Fin précédente : ${row.endDate}.`
          : null,
        input.note?.trim() || null,
      ]
        .filter(Boolean)
        .join(' ') || null,
    decidedBy: input.decidedBy.trim(),
    decidedAt,
  });

  const mandateUpdate =
    input.decision === 'mission_validee'
      ? { type: CHARGE_DE_MISSION_TYPE }
      : input.decision === 'fin_sourcee'
        ? { endDate }
        : { erroneous: true };

  const updateMandate = db
    .update(mandates)
    .set({ ...mandateUpdate, updatedAt: new Date() })
    .where(eq(mandates.id, row.id));

  await db.batch([insertCorrection, updateMandate]);
}
