/**
 * Table `senate_seats` : place de chaque sénateur actuel dans l'hémicycle du
 * Sénat (348 sièges, numérotés 1 à 348). Ticket #511, lot 2a.
 *
 * Alimentation : commande autonome `ingest:senat:seats`, étape du DAG `ingest-senat`
 * (mardi), à partir de
 * `https://www.senat.fr/api-senat/senateurs.json` (champ `siege`), rattachée à
 * `officials` par `senat_id` = matricule. Les JSON de scrutins
 * (`siege` par vote) ne sont pas une source de cette table : ils diffèrent
 * d'environ 40 % de la liste courante (écart relevé en 2025, cause probable non
 * établie : place actuelle ici, place du jour du vote là-bas), donc ils ne sont
 * jamais lus ici. Depuis #797, le site et les vidéos ne lisent plus cette table :
 * les places affichées viennent de `votes.seat_number`.
 *
 * Choix de modélisation : une table dédiée plutôt qu'une colonne sur
 * `officials`. Le champ ne concerne que les sénateurs (pas les autres élus),
 * la clé primaire est `official_id` (une place par fiche), l'unicité de
 * `seat_number` est garantie par la base (deux sénateurs ne peuvent occuper le
 * même siège), et une place retirée se traduit par la suppression de la ligne,
 * sans valeur `null` ambiguë. `source_fetched_at` garde la date du relevé.
 *
 * Invariants : `seat_number` entre 1 et 348 (contrainte CHECK). Un sénateur
 * absent du JSON n'a pas de ligne : sa place est vidée, jamais déduite.
 */
import {
  pgTable,
  uuid,
  integer,
  timestamp,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { officials } from './officials.js';

/** Nombre de sièges de l'hémicycle du Sénat. */
export const SENATE_SEAT_COUNT = 348;

export const senateSeats = pgTable(
  'senate_seats',
  {
    officialId: uuid('official_id')
      .primaryKey()
      .references(() => officials.id),
    seatNumber: integer('seat_number').notNull(),
    // Date de récupération du JSON Sénat qui a fourni la place.
    sourceFetchedAt: timestamp('source_fetched_at', {
      withTimezone: true,
    }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('senate_seats_seat_number_idx').on(table.seatNumber),
    check(
      'senate_seats_seat_number_check',
      sql`${table.seatNumber} between 1 and ${sql.raw(String(SENATE_SEAT_COUNT))}`,
    ),
  ],
);
