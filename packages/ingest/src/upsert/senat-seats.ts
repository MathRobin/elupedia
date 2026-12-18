/**
 * Écriture de la table `senate_seats` (#511, PR 2) à partir des places validées
 * par sources/senat-seats.ts. Rattachement : `officials.senat_id` = matricule.
 *
 * Idempotent. Règles :
 * - une place présente dans le relevé et déjà en base à la même valeur : inchangée ;
 * - une place nouvelle ou changée : insérée (la ligne existante est supprimée
 *   avant, pour qu'aucun siège ne soit tenu par deux fiches à la fois) ;
 * - une fiche absente du relevé, ou dont l'entrée a été rejetée : sa ligne est
 *   supprimée (place vidée, jamais déduite) ;
 * - un matricule sans fiche dans `officials` : compté « non rattaché », rien écrit.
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

export interface SenatSeatsReport {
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
    linked.map((o) => [o.senatId as string, o.id]),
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
    const officialId = officialByMatricule.get(entry.matricule);
    if (!officialId) {
      unattached++;
      continue;
    }
    desired.push({ officialId, seatNumber: entry.seat });
  }

  const plan = diffSeats(current, desired);
  const report: SenatSeatsReport = {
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
