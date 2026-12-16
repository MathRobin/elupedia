/**
 * Écriture des propositions de changement d'un mandat gouvernemental (#475) dans
 * la table `mandate_proposals`. Appelée par `upsert/officials.ts` pour chaque
 * élu présent dans le jeu AN, avec les résultats de `government-closure.ts`.
 *
 * Idempotence : une seule proposition par (kind, mandate_id), clé unique de la
 * table. Une fermeture pour absence ou une réouverture n'est pas réécrite si la
 * proposition existe, quel que soit son statut (`onConflictDoNothing`). Une fin
 * publiée (`replacePending`) met à jour la proposition en attente seulement si
 * sa date ou son motif change ; une proposition décidée n'est jamais modifiée.
 *
 * Tables écrites : `mandate_proposals` uniquement. Aucune écriture dans `mandates`.
 * Source : l'AN (jeu AMO30 de la 17e législature), voir `sources/assemblee-nationale.ts`.
 */
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import { mandateProposals, type MandateProposalKind } from '@elupedia/shared';
import type { ExistingMandate } from './mandate-match.js';

export const PROPOSAL_SOURCE = 'Assemblée nationale - Open Data';
export const PROPOSAL_DATASET =
  'AMO30 tous acteurs, tous mandats, tous organes, historique (XVIIe législature)';

export interface MandateProposalInput {
  kind: MandateProposalKind;
  mandateId: string;
  officialId: string;
  mandateType: string;
  portfolio: string | null;
  /** Date de fin proposée (fermeture) ; null pour une réouverture. */
  proposedDate: string | null;
  reason: string;
  snapshotDate: string;
  /**
   * Vrai : une proposition en attente de fermeture sur le même mandat est
   * remplacée par celle-ci (date et motif), si l'un des deux change. Sert à la
   * fin publiée, plus précise qu'une fermeture pour absence. Une proposition
   * déjà décidée n'est pas touchée.
   */
  replacePending?: boolean;
}

/**
 * Construit une proposition de fermeture d'un mandat gouvernemental ouvert
 * absent de la source.
 */
export function closureProposal(
  officialId: string,
  mandate: ExistingMandate,
  runDate: string,
): MandateProposalInput {
  return {
    kind: 'closure',
    mandateId: mandate.id,
    officialId,
    mandateType: mandate.type,
    portfolio: mandate.district ?? null,
    proposedDate: runDate,
    reason: `Absent de la source AN au ${runDate} : aucun mandat en cours de ce type n'est publié pour cet élu.`,
    snapshotDate: runDate,
  };
}

/**
 * Construit une proposition de fermeture d'un mandat gouvernemental ouvert
 * rapproché dont la source publie la fin : la date proposée est celle publiée.
 */
export function endDateProposal(
  officialId: string,
  mandate: ExistingMandate,
  proposedDate: string,
  runDate: string,
): MandateProposalInput {
  return {
    replacePending: true,
    kind: 'closure',
    mandateId: mandate.id,
    officialId,
    mandateType: mandate.type,
    portfolio: mandate.district ?? null,
    proposedDate,
    reason: `La source AN publie la fin de ce mandat au ${proposedDate}, alors que la base le tient ouvert.`,
    snapshotDate: runDate,
  };
}

/**
 * Construit une proposition de réouverture d'un mandat gouvernemental clos en
 * base que la source publie en cours.
 */
export function openingProposal(
  officialId: string,
  mandate: ExistingMandate,
  runDate: string,
): MandateProposalInput {
  return {
    kind: 'opening',
    mandateId: mandate.id,
    officialId,
    mandateType: mandate.type,
    portfolio: mandate.district ?? null,
    proposedDate: null,
    reason: `La source AN publie ce mandat en cours (début ${mandate.startDate}), alors que la base le tient clos.`,
    snapshotDate: runDate,
  };
}

/**
 * Écrit les propositions : insertion, ou mise à jour d'une fin publiée en attente
 * quand sa date ou son motif change. Renvoie le nombre de propositions écrites
 * (les conflits sans écriture ne comptent pas).
 */
export async function insertMandateProposals(
  db: NeonHttpDatabase,
  proposals: MandateProposalInput[],
): Promise<number> {
  let created = 0;
  for (const p of proposals) {
    const values = {
      kind: p.kind,
      mandateId: p.mandateId,
      officialId: p.officialId,
      mandateType: p.mandateType,
      portfolio: p.portfolio,
      proposedDate: p.proposedDate,
      reason: p.reason,
      source: PROPOSAL_SOURCE,
      dataset: PROPOSAL_DATASET,
      snapshotDate: p.snapshotDate,
      status: 'pending',
    } as const;
    const target = [mandateProposals.kind, mandateProposals.mandateId];
    const inserted = await (
      p.replacePending
        ? db
            .insert(mandateProposals)
            .values(values)
            .onConflictDoUpdate({
              target,
              set: {
                proposedDate: p.proposedDate,
                reason: p.reason,
                snapshotDate: p.snapshotDate,
                updatedAt: sql`now()`,
              },
              setWhere: sql`${mandateProposals.status} = 'pending' and (${mandateProposals.proposedDate} is distinct from excluded.proposed_date or ${mandateProposals.reason} is distinct from excluded.reason)`,
            })
        : db
            .insert(mandateProposals)
            .values(values)
            .onConflictDoNothing({ target })
    ).returning({ id: mandateProposals.id });
    created += inserted.length;
  }
  return created;
}
