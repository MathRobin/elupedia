/**
 * Table `electoral_results` : résumé du score d'un élu à une élection
 * (pourcentage, tour, nombre d'adversaires), pour la frise « Historique
 * électoral » de la fiche.
 *
 * Alimentée par deux sources : `sources/senat-elections.ts` →
 * `upsert/senat-electoral-results.ts` (`election_type` = 'sénatoriales') et
 * `sources/europeennes-2024.ts` → `upsert/europe-electoral-results.ts`
 * (`election_type` = 'européennes', tête de liste). Aucune source AN n'est
 * câblée (l'ancien upsert data.gouv.fr a été retiré, #712). Les résultats
 * complets par commune/candidat sont dans les tables `*_elections` /
 * `*_candidates`, pas ici.
 */
import {
  pgTable,
  uuid,
  varchar,
  date,
  integer,
  real,
  timestamp,
} from 'drizzle-orm/pg-core';
import { officials } from './officials.js';

export const electoralResults = pgTable('electoral_results', {
  id: uuid('id').defaultRandom().primaryKey(),
  officialId: uuid('official_id')
    .notNull()
    .references(() => officials.id),
  electionType: varchar('election_type', { length: 100 }).notNull(),
  electionDate: date('election_date').notNull(),
  round: integer('round').notNull(),
  scorePercent: real('score_percent').notNull(),
  opponentCount: integer('opponent_count').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
