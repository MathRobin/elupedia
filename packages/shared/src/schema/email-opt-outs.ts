/**
 * Table `email_opt_outs` : liste d'opposition, une empreinte par adresse et
 * par type désinscrit (#658, M32T4). Aucune autre donnée.
 *
 * L'empreinte est un HMAC-SHA256 du type et de l'adresse normalisée, calculé
 * avec la clé de la variable d'environnement `EMAIL_OPT_OUT_KEY` (hors base,
 * hors dépôt) : une table volée ne permet pas de retrouver les adresses par
 * essais. Voir `fingerprintEmail`. Une désinscription d'un type ne bloque que
 * ce type ; « tout » écrit une empreinte par type.
 *
 * Écrite par `unsubscribeEmailSubscription` ; retirée, pour son seul type, par
 * `confirmEmailSubscription` quand la personne s'inscrit à nouveau d'elle-même.
 * Jamais purgée : c'est la trace de l'opposition. Supprimer une adresse
 * (`deleteEmailAddress`) ne la retire pas.
 *
 * Pièges :
 * - Perdre la clé rend la liste inopérante : aucune nouvelle adresse ne
 *   correspond plus aux empreintes existantes. La clé doit être conservée à
 *   deux endroits (gestionnaire de secrets, copie chiffrée), jamais dans le dépôt.
 * - Changer la clé revient à perdre la liste : les empreintes ne se recalculent
 *   pas sans les adresses.
 * - Changer le format de l'empreinte (type inclus) invalide toutes les lignes
 *   existantes : à ne pas faire sans migration des données.
 *
 * Appelants : packages/shared/src/email-subscriptions.ts.
 */
import { pgTable, varchar, timestamp, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const emailOptOuts = pgTable(
  'email_opt_outs',
  {
    /** HMAC-SHA256 hexadécimal (64 caractères) de l'adresse normalisée. */
    fingerprint: varchar('fingerprint', { length: 64 }).primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      'email_opt_outs_fingerprint_check',
      sql`char_length(${table.fingerprint}) = 64 and ${table.fingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);
