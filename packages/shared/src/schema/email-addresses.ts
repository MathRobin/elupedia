/**
 * Table `email_addresses` : adresses e-mail des inscriptions (alerte
 * parrainages, liste d'attente), #658 (M32T4).
 *
 * Une ligne par adresse, normalisée (trim + minuscules) à l'écriture : la
 * contrainte `unique` sur `email` suffit donc à comparer sans casse. Une même
 * adresse peut porter plusieurs inscriptions (`email_subscriptions`), une par
 * type. Supprimer une ligne supprime ses inscriptions (cascade) : c'est la
 * suppression définitive (`deleteEmailAddress`).
 *
 * Écrite par `createEmailSubscription` (packages/shared/src/email-subscriptions.ts) ;
 * lue par les fonctions de confirmation, de désinscription et de destinataires.
 * Les lignes sans inscription sont supprimées par `purgeEmailSubscriptions`.
 *
 * Pièges :
 * - Ne jamais écrire l'adresse non normalisée : la contrainte `_normalized_check`
 *   refuse tout écart, mais le code doit passer par `normalizeEmail`.
 * - Aucune autre donnée personnelle ici (pas d'IP, pas de nom).
 *
 * Appelants : packages/shared/src/email-subscriptions.ts, packages/ingest/src/run-email-purge.ts.
 */
import { pgTable, uuid, varchar, timestamp, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const emailAddresses = pgTable(
  'email_addresses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Adresse normalisée (voir `normalizeEmail`) : minuscules, sans espaces. */
    email: varchar('email', { length: 320 }).notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      'email_addresses_normalized_check',
      sql`${table.email} = lower(btrim(${table.email})) and ${table.email} like '%@%'`,
    ),
  ],
);
