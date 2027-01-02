/**
 * Écriture de la table `senate_seats` (#511, PR 2) à partir des places validées
 * par sources/senat-seats.ts. Rattachement : `officials.senat_id` = matricule.
 *
 * Table non lue par le site ni par les vidéos depuis #797 ; elle reste lue par
 * merge-duplicate-officials.
 *
 * Idempotent. Règles :
 * - une place présente dans le relevé et déjà en base à la même valeur : inchangée ;
 * - une place nouvelle ou changée : insérée (la ligne existante est supprimée
 *   avant, pour qu'aucun siège ne soit tenu par deux fiches à la fois) ;
 * - une fiche absente du relevé, ou dont l'entrée a été rejetée : sa ligne est
 *   supprimée (place vidée, jamais déduite) ;
 * - un matricule sans fiche dans `officials` : compté « non rattaché », rien écrit.
 *
 * Garde-fous exportés, appliqués par run-senat-seats.ts avant `applySenateSeats` :
 * - `blockingProblem` : moins de MIN_ATTACHED (300) rattachements, jamais contournable ;
 * - `largeChangeProblem` : plus de MAX_DELETE_ABSOLUTE (20) suppressions et plus de
 *   MAX_DELETE_SHARE (10 %) des lignes actuelles, contournable par --accept-large-change.
 *
 * Le dry-run appelle `planSenateSeats` seul : lecture, aucune écriture.
 * L'écriture n'est pas transactionnelle (driver Neon HTTP) : une exécution
 * interrompue se rattrape en la relançant.
 */
import { inArray, isNotNull } from 'drizzle-orm';
import { officials, senateSeats, type createDb } from '@elupedia/shared';
import type {
  ParsedSenatSeats,
  SenatSeatEntry,
} from '../sources/senat-seats.js';

type Db = ReturnType<typeof createDb>;

export interface CurrentSeat {
  officialId: string;
  seatNumber: number;
}

export interface DesiredSeat {
  officialId: string;
  seatNumber: number;
}

export interface SeatPlan {
  /** Fiches dont la ligne actuelle doit disparaître (absente ou place changée). */
  toDelete: string[];
  /** Lignes à insérer (nouvelles places ou places changées). */
  toInsert: DesiredSeat[];
  /** Lignes déjà à jour. */
  unchanged: number;
}

/**
 * Compare l'état actuel au souhaité. Pure. Une place changée (même fiche, autre
 * siège) est supprimée puis réinsérée : aucun siège n'est tenu deux fois.
 */
export function diffSeats(
  current: CurrentSeat[],
  desired: DesiredSeat[],
): SeatPlan {
  const desiredByOfficial = new Map(
    desired.map((d) => [d.officialId, d.seatNumber]),
  );
  const currentByOfficial = new Map(
    current.map((c) => [c.officialId, c.seatNumber]),
  );

  const toDelete: string[] = [];
  let unchanged = 0;
  for (const c of current) {
    const wanted = desiredByOfficial.get(c.officialId);
    if (wanted === c.seatNumber) {
      unchanged++;
    } else {
      toDelete.push(c.officialId);
    }
  }

  const toInsert = desired.filter(
    (d) => currentByOfficial.get(d.officialId) !== d.seatNumber,
  );

  return { toDelete, toInsert, unchanged };
}

/** Garde-fous (ticket #511, revue). */
/** Rattachements minimum : en dessous, le relevé ou la base sont anormaux. Bloquant, sans dérogation. */
export const MIN_ATTACHED = 300;
/** Suppressions au-delà desquelles on refuse (si elles dépassent aussi MAX_DELETE_SHARE). */
export const MAX_DELETE_ABSOLUTE = 20;
/** Part de lignes actuelles au-delà de laquelle on refuse (avec MAX_DELETE_ABSOLUTE). */
export const MAX_DELETE_SHARE = 0.1;

/**
 * Problème bloquant : moins de MIN_ATTACHED rattachements (dont 0 si
 * `officials.senat_id` est vide). Jamais contournable : rien ne doit vider la table.
 */
export function blockingProblem(report: SenatSeatsReport): string | null {
  if (report.attached < MIN_ATTACHED) {
    return `seulement ${report.attached} sénateurs rattachés (minimum ${MIN_ATTACHED}) : abandon sans écriture (vérifier officials.senat_id)`;
  }
  return null;
}

/**
 * Changement massif : plus de MAX_DELETE_ABSOLUTE suppressions ET plus de
 * MAX_DELETE_SHARE des lignes actuelles. Un renouvellement sénatorial peut
 * légitimement dépasser ce seuil : l'exécution demande alors --accept-large-change.
 */
export function largeChangeProblem(report: SenatSeatsReport): string | null {
  if (
    report.deleted > MAX_DELETE_ABSOLUTE &&
    report.deleted > report.current * MAX_DELETE_SHARE
  ) {
    return `${report.deleted} suppressions sur ${report.current} places actuelles (seuil : plus de ${MAX_DELETE_ABSOLUTE} et plus de ${MAX_DELETE_SHARE * 100} %) : abandon sans écriture, sauf --accept-large-change`;
  }
  return null;
}

export interface SenatSeatsReport {
  /** Lignes actuelles de senate_seats avant l'exécution. */
  current: number;
  /** Entrées valides du relevé. */
  valid: number;
  /** Entrées rejetées par la validation (hors 1..348, en double, sans matricule). */
  rejected: number;
  /** Entrées valides dont le matricule correspond à une fiche (`senat_id`). */
  attached: number;
  /** Entrées valides sans fiche correspondante : rien n'est écrit. */
  unattached: number;
  /** Lignes supprimées : fiche absente du relevé, rejetée, ou place changée (réinsérée ensuite). */
  deleted: number;
  inserted: number;
  unchanged: number;
}

export interface SenatSeatsPlan {
  plan: SeatPlan;
  report: SenatSeatsReport;
}

/** Calcule le plan et le décompte sans écrire. */
export async function planSenateSeats(
  db: Db,
  parsed: ParsedSenatSeats,
): Promise<SenatSeatsPlan> {
  const linked = await db
    .select({ id: officials.id, senatId: officials.senatId })
    .from(officials)
    .where(isNotNull(officials.senatId));
  const officialByMatricule = new Map(
    linked
      .filter((o) => o.senatId !== null && o.senatId.trim() !== '')
      .map((o) => [(o.senatId as string).trim(), o.id]),
  );

  const current = await db
    .select({
      officialId: senateSeats.officialId,
      seatNumber: senateSeats.seatNumber,
    })
    .from(senateSeats);

  const desired: DesiredSeat[] = [];
  let unattached = 0;
  for (const entry of parsed.entries as SenatSeatEntry[]) {
    const officialId = officialByMatricule.get(entry.matricule.trim());
    if (!officialId) {
      unattached++;
      continue;
    }
    desired.push({ officialId, seatNumber: entry.seat });
  }

  const plan = diffSeats(current, desired);
  const report: SenatSeatsReport = {
    current: current.length,
    valid: parsed.entries.length,
    rejected: parsed.rejected.length,
    attached: desired.length,
    unattached,
    deleted: plan.toDelete.length,
    inserted: plan.toInsert.length,
    unchanged: plan.unchanged,
  };
  return { plan, report };
}

/** Applique un plan calculé par planSenateSeats. Supprime avant d'insérer. */
export async function applySenateSeats(
  db: Db,
  plan: SeatPlan,
  sourceFetchedAt: Date,
): Promise<void> {
  if (plan.toDelete.length > 0) {
    await db
      .delete(senateSeats)
      .where(inArray(senateSeats.officialId, plan.toDelete));
  }
  if (plan.toInsert.length > 0) {
    await db.insert(senateSeats).values(
      plan.toInsert.map((row) => ({
        officialId: row.officialId,
        seatNumber: row.seatNumber,
        sourceFetchedAt,
      })),
    );
  }
}
