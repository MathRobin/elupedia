/**
 * Table `mandate_proposals` : propositions de changement d'un mandat
 * gouvernemental, en attente d'une décision humaine (#475).
 *
 * Écrite par l'ingestion AN (`upsert/officials.ts`, `upsert/mandate-proposals.ts`) :
 * - `closure` : un mandat gouvernemental ouvert que la source ne contient plus
 *   (et qu'aucun mandat en cours du même type ne remplace) ; `proposed_date` = date du run ;
 * - `opening` : un mandat gouvernemental clos en base que la source publie en cours ;
 *   `proposed_date` reste vide.
 *
 * L'ingestion n'écrit jamais dans `mandates` pour ces cas : `mandates` ne change
 * que si Mathieu accepte la proposition sur la page admin /gouvernement (#484).
 *
 * Idempotence : une seule proposition par (`kind`, `mandate_id`). Une proposition
 * de fermeture pour absence ou de réouverture n'est pas réécrite (`onConflictDoNothing`),
 * quel que soit son statut. Une fin publiée remplace la proposition de fermeture
 * en attente seulement si sa date ou son motif change ; une proposition décidée
 * n'est jamais modifiée.
 *
 * `status` : `pending` (défaut), `accepted`, `rejected`. Varchar libre, pas un
 * enum Postgres. `decided_by` : identifiant de l'administrateur qui a décidé
 * (renseigné par l'admin, jamais par l'ingestion).
 */
import {
  pgTable,
  uuid,
  varchar,
  date,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { officials } from './officials.js';
import { mandates } from './mandates.js';

export const MANDATE_PROPOSAL_KINDS = ['closure', 'opening'] as const;
export type MandateProposalKind = (typeof MANDATE_PROPOSAL_KINDS)[number];

export const MANDATE_PROPOSAL_STATUSES = [
  'pending',
  'accepted',
  'rejected',
] as const;
export type MandateProposalStatus = (typeof MANDATE_PROPOSAL_STATUSES)[number];

export const mandateProposals = pgTable(
  'mandate_proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    kind: varchar('kind', { length: 20 }).notNull(),
    // Mandat visé. Obligatoire : l'index unique (kind, mandate_id) ne déduplique
    // pas les NULL dans PostgreSQL.
    mandateId: uuid('mandate_id')
      .notNull()
      .references(() => mandates.id),
    officialId: uuid('official_id')
      .notNull()
      .references(() => officials.id),
    mandateType: varchar('mandate_type', { length: 100 }).notNull(),
    // Portefeuille (intitulé AN du mandat gouvernemental).
    portfolio: varchar('portfolio', { length: 255 }),
    // Date de fin proposée (fermeture) ; vide pour une ouverture.
    proposedDate: date('proposed_date'),
    reason: text('reason').notNull(),
    source: varchar('source', { length: 255 }).notNull(),
    dataset: varchar('dataset', { length: 255 }).notNull(),
    // Date du snapshot de la source lu par le run.
    snapshotDate: date('snapshot_date').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    decidedBy: varchar('decided_by', { length: 255 }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('mandate_proposals_kind_mandate_idx').on(
      table.kind,
      table.mandateId,
    ),
  ],
);
