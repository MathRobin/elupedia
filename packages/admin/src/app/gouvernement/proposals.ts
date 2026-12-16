/**
 * Décision sur une proposition de changement de mandat gouvernemental (#475,
 * table `mandate_proposals`), prise depuis /gouvernement (#484).
 *
 * - `accept` sur une fermeture : `mandates.end_date` = date proposée (à défaut,
 *   date du snapshot). Refusé si le mandat est déjà clos.
 * - `accept` sur une ouverture : le mandat clos existant est rouvert
 *   (`end_date` = null) ; la proposition vise toujours un mandat existant
 *   (`mandate_id` NOT NULL). Refusé si le mandat est déjà en cours ou si un
 *   autre mandat du même type est déjà en cours pour l'élu. Choix de réouverture
 *   à faire valider par Mathieu (consigné au ticket).
 * - `reject` : statut `rejected`, aucune écriture dans `mandates`. La ligne
 *   reste : l'ingestion ne repropose pas (idempotence sur kind + mandate_id).
 *
 * `accept` est refusé si le mandat est marqué `erroneous` ou s'il a une décision
 * dans `mandate_corrections` (page « Mandats en mission »).
 *
 * Tables lues : `mandate_proposals`, `mandates`, `mandate_corrections`.
 * Tables écrites : `mandate_proposals` (statut, decided_by, decided_at) et, pour
 * `accept`, `mandates` (end_date).
 *
 * Garanties, exactement :
 * - `reject` : un seul update de la proposition, conditionné à `status = 'pending'`
 *   et renvoyé (`returning`). Zéro ligne = déjà décidée : erreur, rien d'écrit.
 * - `accept` : un `db.batch` (Neon HTTP, exécuté dans une transaction). Le batch
 *   place d'abord l'update de la proposition (conditionné à `pending`, renvoyé) :
 *   il verrouille la ligne jusqu'au commit. Vient ensuite l'update du mandat,
 *   gardé par `exists` sur une proposition `accepted` portant notre `decided_at`.
 *   Si la proposition n'a pas été prise par cet appel, le mandat n'est pas touché.
 *   Après le batch, le statut de la proposition est relu : s'il n'est pas
 *   `accepted`, l'appel lève « proposition déjà décidée ».
 * - Hors batch, avant écriture : les contrôles de lecture (mandat en cours ou
 *   clos, autre mandat du même type en cours pour l'élu, erroné, déjà corrigé).
 *   Une décision concurrente sur ces lignes annexes peut passer entre la lecture
 *   et l'écriture : fenêtre de course mineure, consignée dans KNOWN-ISSUES.
 *
 * Appelée par `actions.ts` (rôle admin vérifié là-bas). Les erreurs sont levées
 * en français ; `actions.ts` les filtre (`userMessage`) avant de les renvoyer.
 */
import { and, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  mandateCorrections,
  mandateProposals,
  mandates,
} from '@elupedia/shared';

export type ProposalDecision = 'accept' | 'reject';

export interface DecideProposalInput {
  proposalId: string;
  decision: ProposalDecision;
  /** Identifiant de l'administrateur connecté (email, voir lib/auth.ts). */
  decidedBy: string;
  decidedAt?: Date;
}

const STATUS_LABELS: Record<string, string> = {
  accepted: 'acceptée',
  rejected: 'refusée',
};

const ALREADY_DECIDED = 'proposition déjà décidée : aucune nouvelle décision';

/** Décide une proposition et applique l'effet sur le mandat ; renvoie un message. */
export async function decideMandateProposal(
  db: NeonHttpDatabase,
  input: DecideProposalInput,
): Promise<string> {
  const decidedBy = input.decidedBy.trim();
  if (decidedBy === '') throw new Error('auteur de la décision manquant');

  const [proposal] = await db
    .select({
      id: mandateProposals.id,
      kind: mandateProposals.kind,
      mandateId: mandateProposals.mandateId,
      status: mandateProposals.status,
      proposedDate: mandateProposals.proposedDate,
      snapshotDate: mandateProposals.snapshotDate,
    })
    .from(mandateProposals)
    .where(eq(mandateProposals.id, input.proposalId))
    .limit(1);
  if (!proposal) throw new Error('proposition introuvable');
  if (proposal.status !== 'pending') {
    throw new Error(
      `proposition déjà décidée (${STATUS_LABELS[proposal.status] ?? proposal.status}) : aucune nouvelle décision`,
    );
  }

  const decidedAt = input.decidedAt ?? new Date();
  const status = input.decision === 'accept' ? 'accepted' : 'rejected';
  // `returning` : une ligne touchée = la décision est bien la nôtre.
  const updateProposal = db
    .update(mandateProposals)
    .set({ status, decidedBy, decidedAt, updatedAt: decidedAt })
    .where(
      and(
        eq(mandateProposals.id, proposal.id),
        eq(mandateProposals.status, 'pending'),
      ),
    )
    .returning({ id: mandateProposals.id });

  if (input.decision === 'reject') {
    const touched = await updateProposal;
    if (touched.length === 0) throw new Error(ALREADY_DECIDED);
    return 'Proposition refusée. Le mandat n’a pas été modifié.';
  }

  const [mandate] = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      type: mandates.type,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      erroneous: mandates.erroneous,
    })
    .from(mandates)
    .where(eq(mandates.id, proposal.mandateId))
    .limit(1);
  if (!mandate) throw new Error('mandat introuvable');
  if (mandate.erroneous) {
    throw new Error(
      'mandat marqué erroné (information fausse) : la proposition ne peut pas être validée, la refuser',
    );
  }

  const [corrected] = await db
    .select({ id: mandateCorrections.id })
    .from(mandateCorrections)
    .where(eq(mandateCorrections.mandateId, mandate.id))
    .limit(1);
  if (corrected) {
    throw new Error(
      'mandat déjà traité dans « Mandats en mission » : la proposition ne peut pas être validée, la refuser',
    );
  }

  // Garde du mandat : n'écrit que si la proposition est encore `pending`.
  const acceptedHere = sql`exists (select 1 from mandate_proposals p where p.id = ${proposal.id} and p.status = 'accepted' and p.decided_at = ${decidedAt.toISOString()}::timestamptz)`;

  let mandateUpdate;
  let message: string;
  if (proposal.kind === 'closure') {
    if (mandate.endDate !== null) {
      throw new Error(
        `mandat déjà clos (fin ${mandate.endDate}) : refuser la proposition`,
      );
    }
    const endDate = proposal.proposedDate ?? proposal.snapshotDate;
    if (endDate < mandate.startDate) {
      throw new Error('la date de fin proposée précède le début du mandat');
    }
    mandateUpdate = db
      .update(mandates)
      .set({ endDate, updatedAt: decidedAt })
      .where(
        and(
          eq(mandates.id, mandate.id),
          isNull(mandates.endDate),
          acceptedHere,
        ),
      );
    message = `Fermeture validée : fin du mandat au ${endDate}.`;
  } else if (proposal.kind === 'opening') {
    if (mandate.endDate === null) {
      throw new Error('mandat déjà en cours : refuser la proposition');
    }
    const [other] = await db
      .select({ id: mandates.id })
      .from(mandates)
      .where(
        and(
          eq(mandates.officialId, mandate.officialId),
          eq(mandates.type, mandate.type),
          isNull(mandates.endDate),
          ne(mandates.id, mandate.id),
        ),
      )
      .limit(1);
    if (other) {
      throw new Error(
        'un autre mandat de ce type est déjà en cours pour cet élu : réouverture impossible',
      );
    }
    mandateUpdate = db
      .update(mandates)
      .set({ endDate: null, updatedAt: decidedAt })
      .where(
        and(
          eq(mandates.id, mandate.id),
          isNotNull(mandates.endDate),
          acceptedHere,
        ),
      );
    message = 'Réouverture validée : le mandat est de nouveau en cours.';
  } else {
    throw new Error(`type de proposition inconnu : ${proposal.kind}`);
  }

  // Proposition d'abord (verrou sur la ligne), mandat ensuite (gardé par `acceptedHere`).
  const [touched] = await db.batch([updateProposal, mandateUpdate]);
  const [after] = await db
    .select({ status: mandateProposals.status })
    .from(mandateProposals)
    .where(eq(mandateProposals.id, proposal.id))
    .limit(1);
  if (touched.length === 0 || after?.status !== 'accepted') {
    throw new Error(ALREADY_DECIDED);
  }
  return message;
}
