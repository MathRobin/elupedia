/**
 * Table `mandate_corrections` : décision humaine prise sur un mandat dont la
 * source publie une information erronée ou incomplète (#487). Une ligne par
 * mandat corrigé (index unique sur `mandate_id`).
 *
 * Trois décisions (`MANDATE_CORRECTION_DECISIONS`) :
 * - `mission_validee` : la mission existe (ligne AN « en mission »). Le mandat
 *   prend le type `charge_de_mission` et sort de `/gouvernement`.
 * - `fin_sourcee` : la mission a une fin. `end_date` et `source_url` (http/https)
 *   sont obligatoires ; `end_date` est écrite dans `mandates.end_date`.
 * - `information_fausse` : le jeu de données a publié un mandat qui n'a jamais
 *   existé. La ligne `mandates` n'est pas supprimée : elle est marquée
 *   `erroneous` et exclue des affichages publics.
 *
 * Source de `information_fausse` (#513) : la décision retire un mandat de
 * l'affichage, la note publique est sa seule trace ; le lecteur doit pouvoir la
 * vérifier. `source_url` est donc obligatoire. Seule exception, explicite et
 * tracée : `source_absent` vrai (« aucune source publique »), réservé à
 * `information_fausse` sans `source_url`, avec une note non vide qui dit
 * pourquoi (par exemple un mandat jamais exercé, dont aucune source positive
 * n'existe). Les lignes antérieures à la contrainte sans source ont reçu
 * `source_absent` et une note de reprise par la migration 0054.
 *
 * `previous_type` : type du mandat au moment de la décision (snapshot). Sert à
 * l'ingestion, qui reconnaît la ligne source corrigée (type publié + date de
 * début) même après un changement de type.
 *
 * `dataset_name` et `dataset_fetched_at` : lus dans `data_provenance` quand la
 * ligne existe, sinon saisis par la décision (voir `upsert/mandate-corrections.ts`).
 *
 * Écrite uniquement par `applyMandateCorrection` (ingest), appelée par la page admin
 * /gouvernement (#484). Jamais supprimée.
 * `decided_by` : identifiant de l'administrateur qui décide.
 */
import {
  pgTable,
  uuid,
  varchar,
  date,
  text,
  boolean,
  timestamp,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { mandates } from './mandates.js';

export const MANDATE_CORRECTION_DECISIONS = [
  'mission_validee',
  'fin_sourcee',
  'information_fausse',
] as const;
export type MandateCorrectionDecision =
  (typeof MANDATE_CORRECTION_DECISIONS)[number];

export const mandateCorrections = pgTable(
  'mandate_corrections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    mandateId: uuid('mandate_id')
      .notNull()
      .references(() => mandates.id),
    decision: varchar('decision', { length: 30 }).notNull(),
    previousType: varchar('previous_type', { length: 100 }).notNull(),
    // Date de fin décidée (fin_sourcee) ; écrite dans mandates.end_date.
    endDate: date('end_date'),
    // Lien vers la source de la décision (http ou https).
    sourceUrl: text('source_url'),
    // Exception à l'obligation de source de `information_fausse` (#513) : aucune
    // source publique n'existe ; la note en donne la raison.
    sourceAbsent: boolean('source_absent').notNull().default(false),
    datasetName: varchar('dataset_name', { length: 255 }).notNull(),
    // Date de récupération du jeu de données lu par la décision.
    datasetFetchedAt: date('dataset_fetched_at').notNull(),
    note: text('note'),
    decidedBy: varchar('decided_by', { length: 255 }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('mandate_corrections_mandate_idx').on(table.mandateId),
    check(
      'mandate_corrections_decision_check',
      sql`${table.decision} in ('mission_validee', 'fin_sourcee', 'information_fausse')`,
    ),
    check(
      'mandate_corrections_fin_sourcee_check',
      sql`${table.decision} <> 'fin_sourcee' or (${table.endDate} is not null and ${table.sourceUrl} is not null)`,
    ),
    check(
      'mandate_corrections_information_fausse_source_check',
      sql`${table.decision} <> 'information_fausse' or ${table.sourceUrl} is not null or (${table.sourceAbsent} and ${table.note} is not null and btrim(${table.note}) <> '')`,
    ),
    check(
      'mandate_corrections_source_absent_check',
      sql`not ${table.sourceAbsent} or (${table.decision} = 'information_fausse' and ${table.sourceUrl} is null)`,
    ),
    check(
      'mandate_corrections_source_url_check',
      sql`${table.sourceUrl} is null or ${table.sourceUrl} ~* '^https?://'`,
    ),
  ],
);
