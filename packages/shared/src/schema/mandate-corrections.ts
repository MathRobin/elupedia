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
 * vérifier. `source_url` (http/https) est donc obligatoire, sans exception : la
 * contrainte `mandate_corrections_information_fausse_source_check` le garantit
 * (migration 0054).
 *
 * `previous_type` : type du mandat au moment de la décision (snapshot). Sert à
 * l'ingestion, qui reconnaît la ligne source corrigée (type publié + date de
 * début) même après un changement de type.
 *
 * `dataset_name` et `dataset_fetched_at` : lus dans `data_provenance` quand la
 * ligne existe, sinon saisis par la décision (voir `upsert/mandate-corrections.ts`).
 *
 * Écrite par `applyMandateCorrection` (ingest), appelée par la page admin
 * /gouvernement (#484), et par la requalification one-shot #535 (`upsert/mission-validee-decrees.ts`,
 * `applyMissionValideeDecree` et `restoreMissionValideeDecree`, SQL direct, gardes
 * sur l'état). Jamais supprimée.
 * `decided_by` : identifiant de l'administrateur qui décide.
 *
 * `mission_subject` (#546, migration 0055) : objet de la mission (décret JORF),
 * texte nullable de 1 à 500 caractères (CHECK `mandate_corrections_mission_subject_check`).
 * Écrite par `applyMandateCorrection` pour `mission_validee` (saisie à la
 * validation) et par `updateMissionValideeDecision` (modification d'une décision
 * existante, condition sur la note relue). Lue par la page /gouvernement (admin).
 * Non affichée publiquement (lot 3 : front).
 */
import {
  pgTable,
  uuid,
  varchar,
  date,
  text,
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
    // Objet de la mission (mission_validee, #546) : saisi depuis le décret
    // JORF. Nullable ; sans objet connu, rien n'est affiché.
    missionSubject: text('mission_subject'),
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
      sql`${table.decision} <> 'information_fausse' or ${table.sourceUrl} is not null`,
    ),
    check(
      'mandate_corrections_source_url_check',
      sql`${table.sourceUrl} is null or ${table.sourceUrl} ~* '^https?://'`,
    ),
    check(
      'mandate_corrections_mission_subject_check',
      sql`${table.missionSubject} is null or char_length(${table.missionSubject}) between 1 and 500`,
    ),
  ],
);
