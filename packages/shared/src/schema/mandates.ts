/**
 * Table `mandates` : historique des mandats d'un élu, une ligne par
 * (élu, type de mandat, date de début).
 *
 * Alimentée par les ingestions AN, Sénat, Parlement européen et les
 * fichiers RNE (maires, conseillers municipaux, communautaires,
 * départementaux, régionaux, d'arrondissement, assemblées à statut
 * particulier, Français de l'étranger). Un mandat en cours a `end_date` null ; les upserts
 * « ferment » l'ancien mandat (end_date) et en ouvrent un nouveau quand la
 * source change de ligne pour la même personne.
 *
 * `type` est un varchar libre (valeurs dans `MANDATE_TYPE_LABELS`), pas un
 * enum Postgres. `department` porte toujours un libellé de
 * `DEPARTMENT_CODES` (clé du filtre « Département » du site), y compris
 * la constante « Français établis hors de France ».
 *
 * `erroneous` (#487) : vrai pour un mandat jugé erroné par `mandate_corrections`
 * (information_fausse) ; il est exclu de tous les affichages publics (pages et API du site).
 *
 * `rank` (#559, M28) : rang d'un adjoint au maire (type `adjoint_maire`), NULL
 * pour tous les autres types. CHECK : NULL ou entre 1 et 99.
 *
 * `decree_url` (#538) : lien du décret JORF (nomination ou mission) d'un mandat
 * gouvernemental, saisi à la main. CHECK : NULL ou URL http(s) du domaine
 * `legifrance.gouv.fr`, sans aucun caractère d'espacement (la chaîne vide est
 * refusée : enregistrer NULL). Saisie dans l'admin (`/gouvernement`) ; le site
 * ne la lit pas encore.
 * Index `mandates_commune_code_current_idx` et `mandates_parent_commune_code_current_idx`
 *   (#643, migration 0063) : partiels sur les mandats en cours, pour la page et
 *   l'API commune (requête `commune_code = X or parent_commune_code = X`).
 */
import {
  index,
  pgTable,
  uuid,
  varchar,
  date,
  integer,
  smallint,
  text,
  boolean,
  timestamp,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { officials } from './officials.js';

export const mandates = pgTable(
  'mandates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    officialId: uuid('official_id')
      .notNull()
      .references(() => officials.id),
    type: varchar('type', { length: 100 }).notNull(),
    // Circonscription au sens large selon le type : « 3e circonscription »
    // (député), canton, section départementale, secteur d'arrondissement,
    // circonscription AFE...
    district: varchar('district', { length: 255 }),
    department: varchar('department', { length: 255 }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    // Groupe parlementaire courant, libellé « Nom complet (SIGLE) » (clé de
    // POLITICAL_GROUP_COLORS / POLITICAL_GROUP_URLS). L'historique des
    // changements est dans `affiliations`.
    politicalGroup: varchar('political_group', { length: 255 }),
    // Numéro de législature (ex. 10 pour le Parlement européen 2024-2029). Non renseigné pour AN/Sénat, où les dates suffisent.
    legislature: integer('legislature'),
    // Renseigné pour type = 'maire' et 'conseiller_municipal' (code INSEE de la commune),
    // 'conseiller_arrondissement' (code de la ville entière, pas d'arrondissement
    // dédié dans le RNE) et 'conseiller_communautaire' (commune de rattachement ;
    // le libellé de l'EPCI est dans `district`). Pour 'conseiller_departemental'/'conseiller_regional',
    // la circonscription électorale (canton/section) est stockée dans `district`.
    communeCode: varchar('commune_code', { length: 10 }),
    // Code INSEE de la ville de rattachement d'un arrondissement PLM ;
    // prévu mais jamais renseigné par l'ingestion actuelle (seule l'API
    // /api/commune/[code] le lit).
    parentCommuneCode: varchar('parent_commune_code', { length: 10 }),
    // Mandat jugé erroné par une décision `information_fausse` de
    // `mandate_corrections` (#487) : conservé, exclu des affichages publics.
    erroneous: boolean('erroneous').notNull().default(false),
    // Rang d'un adjoint au maire (1, 2, 3…), type `adjoint_maire` (#559). NULL
    // pour tous les autres types. Colonne seule : rien ne l'écrit ni ne la lit
    // avant la PR qui l'alimente (M28).
    rank: smallint('rank'),
    // Lien du décret au JORF d'un mandat gouvernemental (#538).
    decreeUrl: text('decree_url'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Mandats en cours par commune (#643) : page et API commune. Partiels sur
    // end_date nul ; l'index sur parent_commune_code ne porte que les lignes
    // renseignées (aucune à ce jour sur dev).
    index('mandates_commune_code_current_idx')
      .on(table.communeCode)
      .where(sql`end_date is null`),
    index('mandates_parent_commune_code_current_idx')
      .on(table.parentCommuneCode)
      .where(sql`end_date is null and parent_commune_code is not null`),
    // Clé naturelle d'upsert : un élu ne peut pas commencer deux mandats
    // du même type le même jour.
    uniqueIndex('mandates_official_type_start_idx').on(
      table.officialId,
      table.type,
      table.startDate,
    ),
    check(
      'mandates_rank_check',
      sql`${table.rank} is null or ${table.rank} between 1 and 99`,
    ),
    // `\\S` : `\S` en SQL (tout sauf un espacement), même sens dans Postgres et en JS.
    check(
      'mandates_decree_url_check',
      sql`${table.decreeUrl} is null or ${table.decreeUrl} ~* '^https?://([a-z0-9-]+[.])*legifrance[.]gouv[.]fr([/?#]\\S*)?$'`,
    ),
  ],
);
