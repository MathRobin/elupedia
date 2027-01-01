/**
 * Table `email_subscriptions` : une inscription par adresse et par type
 * (alerte parrainages, liste d'attente), avec la preuve du consentement
 * (#658, M32T4).
 *
 * Cycle de vie : créée non confirmée (`confirmed_at` nul) avec un jeton dont
 * seule l'empreinte SHA-256 est stockée (`token_hash`) ; confirmée par le lien
 * reçu ; désinscrite (`unsubscribed_at`), ce qui ajoute l'adresse pour ce
 * type à `email_opt_outs`. Les lignes désinscrites et les non confirmées sont
 * supprimées par `purgeEmailSubscriptions`.
 *
 * Écrite par `createEmailSubscription`, `confirmEmailSubscription`,
 * `unsubscribeEmailSubscription` ; `recordEmailSubscriptionSent` met à jour
 * `last_sent_at` après chaque envoi. Lue par `listEmailRecipients`, seule
 * fonction qui rend des destinataires.
 *
 * Pièges :
 * - Une seule inscription active (non désinscrite) par adresse et par type :
 *   index unique partiel `email_subscriptions_active_idx`.
 * - `planned_formula` (Essentiel, Suivi, ne sait pas) n'existe que pour la
 *   liste d'attente, facultative : contrainte `_formula_check`.
 * - `source_path` : chemin seul, sans paramètres ni ancre (`normalizeSourcePath`).
 * - Aucun type d'organisation, aucune adresse IP, aucune autre donnée personnelle.
 * - `last_sent_at` est une information par inscription (`recordEmailSubscriptionSent`).
 *   La purge des alertes ne s'en sert pas : elle part de la date de dernier
 *   envoi de la campagne, donnée à la commande (`--alerte-last-send`).
 * - Le délai de confirmation court depuis `consent_at` (renouvelé à chaque
 *   nouvelle demande), pas depuis `created_at`.
 *
 * Appelants : packages/shared/src/email-subscriptions.ts, packages/ingest/src/run-email-purge.ts.
 */
import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { emailAddresses } from './email-addresses.js';

export const EMAIL_SUBSCRIPTION_KINDS = [
  'alerte_parrainages',
  'liste_attente',
] as const;
export type EmailSubscriptionKind = (typeof EMAIL_SUBSCRIPTION_KINDS)[number];

/** Formules envisagées pour l'offre payante (liste d'attente seulement). */
export const EMAIL_PLANNED_FORMULAS = [
  'essentiel',
  'suivi',
  'ne_sait_pas',
] as const;
export type EmailPlannedFormula = (typeof EMAIL_PLANNED_FORMULAS)[number];

export const emailSubscriptions = pgTable(
  'email_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    addressId: uuid('address_id')
      .notNull()
      .references(() => emailAddresses.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 30 }).notNull(),
    /** Instant du consentement (case cochée, soumission du formulaire). */
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    /** Version du texte de consentement affiché à l'inscription. */
    consentVersion: varchar('consent_version', { length: 40 }).notNull(),
    /** SHA-256 hexadécimal du jeton de confirmation et de désinscription. */
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
    /** Dernier envoi d'un e-mail de ce type (alerte : purge 30 jours après). */
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
    /** Page d'origine, chemin seul (ex. `/parrainages`). */
    sourcePath: varchar('source_path', { length: 200 }),
    plannedFormula: varchar('planned_formula', { length: 20 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('email_subscriptions_active_idx')
      .on(table.addressId, table.kind)
      .where(sql`${table.unsubscribedAt} is null`),
    index('email_subscriptions_kind_idx').on(table.kind),
    check(
      'email_subscriptions_kind_check',
      sql`${table.kind} in ('alerte_parrainages', 'liste_attente')`,
    ),
    check(
      'email_subscriptions_formula_check',
      sql`${table.plannedFormula} is null or (${table.kind} = 'liste_attente' and ${table.plannedFormula} in ('essentiel', 'suivi', 'ne_sait_pas'))`,
    ),
    check(
      'email_subscriptions_source_path_check',
      sql`${table.sourcePath} is null or (${table.sourcePath} like '/%' and ${table.sourcePath} not like '%?%' and ${table.sourcePath} not like '%#%')`,
    ),
    check(
      'email_subscriptions_confirmed_check',
      sql`${table.confirmedAt} is null or ${table.confirmedAt} >= ${table.consentAt}`,
    ),
  ],
);
