/**
 * Table `votes` : position d'un élu sur un scrutin de `ballots`.
 *
 * Alimentée par les upserts de scrutins AN, Sénat et Parlement européen,
 * avec traduction des libellés source en anglais (`votePositionEnum`).
 * Pour le Parlement européen, seules les positions publiées (pour/contre/
 * abstention) sont enregistrées ; aucune ligne 'absent' n'est déduite.
 *
 * `group_name` : groupe du votant au moment du scrutin, tel que la source le
 * ventile (AN : `ventilationVotes`). Les mandats (`mandates.political_group`)
 * ne le donnent pas : un ancien mandat y porte le groupe actuel de l'élu.
 * Null quand la source ne le publie pas ou pour les lignes écrites avant
 * l'ajout de la colonne.
 *
 * Index sur `official_id` (fiche élu) et `ballot_id` (page scrutin, upsert) :
 * la table dépasse le million de lignes avec les législatures AN 14 à 16.
 */
import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';
import { ballots } from './ballots.js';
import { officials } from './officials.js';

export const votePositionEnum = [
  'for',
  'against',
  'abstain',
  'absent',
] as const;

export const votes = pgTable(
  'votes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ballotId: uuid('ballot_id')
      .notNull()
      .references(() => ballots.id),
    officialId: uuid('official_id')
      .notNull()
      .references(() => officials.id),
    position: varchar('position', { length: 20 }).notNull(),
    // Numéro de siège dans l'hémicycle pour la visualisation : `numPlace`
    // AN, `siege` Sénat (place le jour du vote, #796). Null hors AN et Sénat,
    // ou si la source ne donne pas de siège valide (entier 1 à 348, unique
    // dans le scrutin).
    seatNumber: integer('seat_number'),
    // Groupe politique du votant au moment du scrutin (voir en-tête).
    groupName: varchar('group_name', { length: 255 }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('votes_official_id_idx').on(table.officialId),
    index('votes_ballot_id_idx').on(table.ballotId),
  ],
);
