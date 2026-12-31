/**
 * Table `officials` : une fiche par personne élue, pivot de toute la base
 * (les autres tables pointent vers `officials.id`).
 *
 * Alimentée par plusieurs ingestions qui se rattachent à une même fiche via
 * les identifiants source (`an_id`, `senat_id`, `europarl_id`) ou, pour les
 * sources sans identifiant (RNE, Wikidata, parrainages...), par nom
 * normalisé + date de naissance. Une personne cumulant ou enchaînant des
 * mandats n'a qu'une seule ligne ici et plusieurs lignes `mandates`.
 *
 * Index d'expression `officials_search_*_idx` (#571) : recherche par préfixe
 * normalisé (`search-name.ts`). Son expression doit rester identique à celle de
 * la requête de recherche du site (lib/search-elus.ts), sinon l'index n'est pas
 * utilisé. Migration 0057.
 *
 * Index `officials_name_order_idx` (#583) : tri par nom de l'annuaire /elus,
 * qui sert aussi au curseur keyset. Migration 0058.
 *
 * Colonnes `photo_credit_*` (#727) : crédit affiché sous la photo (Commons
 * seulement), migration 0061. Les photos AN, Sénat et Parlement européen
 * n'en ont pas : leur crédit est dérivé de `photo_url` à l'affichage.
 *
 * `slug` est le permalink public (`/elus/{slug}`), généré à l'insertion par
 * `slugifyText`, suffixé `-1`, `-2`... pour les homonymes : ne jamais le
 * recalculer sur une fiche existante.
 */
import {
  pgTable,
  uuid,
  varchar,
  text,
  date,
  jsonb,
  timestamp,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { officialSearchKeySql } from '../search-name.js';

export const officials = pgTable(
  'officials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firstName: varchar('first_name', { length: 255 }).notNull(),
    lastName: varchar('last_name', { length: 255 }).notNull(),
    // Identifiants dans les open data respectifs (ex. AN « PA123456 »).
    // Nullables : un maire issu du RNE n'en a aucun.
    anId: varchar('an_id', { length: 50 }).unique(),
    senatId: varchar('senat_id', { length: 50 }).unique(),
    europarlId: varchar('europarl_id', { length: 50 }).unique(),
    birthDate: date('birth_date'),
    // URL d'origine de la photo (AN, Sénat, Wikidata...) et sa copie S3 ;
    // le site privilégie `s3_photo_url` pour ne pas dépendre de la source.
    photoUrl: varchar('photo_url', { length: 1024 }),
    s3PhotoUrl: varchar('s3_photo_url', { length: 1024 }),
    // Crédit de la photo (#727), à côté de `photo_url` : renseigné pour les
    // photos Wikimedia Commons seulement. Auteur en texte brut : le HTML de
    // Commons est retiré à l'ingestion (#748), la base ne le vérifie pas.
    // Nom court de la licence, adresse de son texte et de la page du fichier
    // Commons. Tout est nullable : sans photo, aucun crédit.
    photoCreditAuthor: text('photo_credit_author'),
    photoCreditLicense: varchar('photo_credit_license', { length: 100 }),
    photoCreditLicenseUrl: varchar('photo_credit_license_url', {
      length: 1024,
    }),
    photoCreditSourceUrl: varchar('photo_credit_source_url', { length: 1024 }),
    deathDate: date('death_date'),
    slug: varchar('slug', { length: 512 }).unique(),
    // Enregistrement source brut (JSON AN ou Sénat) conservé tel quel pour
    // les champs non modélisés.
    full: jsonb('full'),
    // 'pending' quand une déclaration HATVP est déposée mais pas encore
    // publiée (bandeau sur la fiche), null sinon. Posé par hatvp-status.
    hatvpStatus: varchar('hatvp_status', { length: 20 }),
    // Dernière fois où l'ingestion presse a vérifié cet élu (qu'un nouvel
    // article ait été trouvé ou non). Sert à prioriser le lot suivant
    // (ingest:press:maires) sur les élus jamais/plus anciennement vérifiés,
    // plutôt qu'un tirage aléatoire. Colonne ajoutée par la migration 0034.
    pressCheckedAt: timestamp('press_checked_at', { withTimezone: true }),
    // Dernière fois où l'ingestion fact-checks a interrogé cet élu (qu'un
    // signalement ait été trouvé ou non). Même logique que pressCheckedAt.
    factchecksCheckedAt: timestamp('factchecks_checked_at', {
      withTimezone: true,
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Recherche d'élus de l'accueil (#571) : préfixe sur « nom prénom » et
    // « prénom nom », normalisés (accents, casse, tirets). L'expression doit
    // rester identique à celle de packages/site/src/lib/search-elus.ts.
    index('officials_search_last_first_idx').on(
      sql`${officialSearchKeySql(table.firstName, table.lastName, true)} text_pattern_ops`,
    ),
    index('officials_search_first_last_idx').on(
      sql`${officialSearchKeySql(table.firstName, table.lastName, false)} text_pattern_ops`,
    ),
    // Tri par défaut de l'annuaire /elus (#583) : `ORDER BY last_name, first_name, id`
    // et curseur keyset sur le même triplet (lib/annuaire-elus.ts). Colonnes
    // brutes, sans normalisation : le tri SQL ne normalise pas. Migration 0058.
    index('officials_name_order_idx').on(
      table.lastName,
      table.firstName,
      table.id,
    ),
    // Adresses du crédit photo en https uniquement (#727) : pas d'espace. Les
    // caractères HTML ne sont pas bloqués ici : l'échappement se fait à
    // l'affichage (#748). Migration 0061.
    check(
      'officials_photo_credit_license_url_check',
      sql`${table.photoCreditLicenseUrl} is null or ${table.photoCreditLicenseUrl} ~ '^https://[^[:space:]]+$'`,
    ),
    check(
      'officials_photo_credit_source_url_check',
      sql`${table.photoCreditSourceUrl} is null or ${table.photoCreditSourceUrl} ~ '^https://[^[:space:]]+$'`,
    ),
  ],
);
