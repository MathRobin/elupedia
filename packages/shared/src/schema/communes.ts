/**
 * Table `communes` : référentiel des communes (et de leurs démembrements)
 * tiré du Code officiel géographique (COG) de l'Insee, #642.
 *
 * Une ligne par code INSEE publié dans le millésime : communes (`commune`),
 * communes déléguées (`commune_deleguee`), communes associées
 * (`commune_associee`), arrondissements municipaux (`arrondissement_municipal`)
 * et communes des collectivités d'outre-mer (`commune`, département = code
 * de la collectivité, voir docs/DATA-LICENSES.md). Pas de population.
 *
 * Écrite par `ingest:communes` (packages/ingest, `upsert/communes.ts`) ;
 * lue par les pages commune (`/commune/{slug}`) via `communeHref` et les
 * helpers de `packages/shared/src/communes.ts`.
 *
 * Pièges :
 * - Le slug est unique pour les seules communes (`type = commune`).
 * - La clé est le couple (`code_insee`, `type`) : dans le COG, une commune
 *   déléguée peut garder le code de sa commune nouvelle (584 codes). `slug` =
 *   `{code}-{nom}` reste unique ; il peut changer
 *   si le nom change. L'ancien slug part alors dans `commune_slug_redirects`.
 * - Une commune disparue du millésime reçoit `is_active = false`, jamais de
 *   suppression : les mandats la référencent encore.
 * - `parent_code` : commune mère d'une déléguée, d'une associée ou d'un
 *   arrondissement municipal (COMPARENT du COG). Renseigné pour ces types
 *   seulement ; les communes actuelles n'ont pas de parent.
 * - Les communes d'outre-mer ne sont pas dans le COG de métropole/DOM : leur
 *   `department_code` porte le code de la collectivité (975, 977, 978, 986,
 *   987, 988) et `region_code` est nul.
 *
 * Appelants : packages/ingest/src/upsert/communes.ts, packages/shared/src/communes-queries.ts.
 */
import {
  pgTable,
  varchar,
  smallint,
  boolean,
  timestamp,
  index,
  primaryKey,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const communes = pgTable(
  'communes',
  {
    /** Code INSEE (5 caractères, 2A004 et 97501 compris). */
    codeInsee: varchar('code_insee', { length: 5 }).notNull(),
    /** `commune`, `commune_deleguee`, `commune_associee`, `arrondissement_municipal`. */
    type: varchar('type', { length: 30 }).notNull(),
    /** Libellé officiel (COG, colonne LIBELLE), avec article : « L'Abergement-Clémenciat ». */
    name: varchar('name', { length: 200 }).notNull(),
    /** `{code_insee}-{nom normalisé}`, unique. Voir `buildCommuneSlug`. */
    slug: varchar('slug', { length: 220 }).notNull(),
    departmentCode: varchar('department_code', { length: 3 }),
    departmentName: varchar('department_name', { length: 120 }),
    regionCode: varchar('region_code', { length: 3 }),
    regionName: varchar('region_name', { length: 120 }),
    /**
     * Commune mère (type `commune`) pour une déléguée, une associée ou un
     * arrondissement. Pas de clé étrangère : la mère est la ligne de type
     * `commune` de même code, ce que SQL ne peut pas exprimer ici.
     */
    parentCode: varchar('parent_code', { length: 5 }),
    /** Faux si la commune n'est plus dans le dernier millésime importé. */
    isActive: boolean('is_active').notNull().default(true),
    /** Millésime du COG qui a fourni la dernière version de la ligne (ex. 2026). */
    millesime: smallint('millesime').notNull(),
    /** Source, URL de téléchargement et licence : provenance de la ligne. */
    source: varchar('source', { length: 60 }).notNull(),
    sourceUrl: varchar('source_url', { length: 300 }).notNull(),
    licence: varchar('licence', { length: 60 }).notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.codeInsee, table.type] }),
    // Unicité du slug pour les seules communes : une déléguée peut porter le
    // même code et le même nom que sa commune nouvelle (pas de page propre).
    uniqueIndex('communes_slug_commune_uidx')
      .on(table.slug)
      .where(sql`type = 'commune'`),
    index('communes_parent_code_idx').on(table.parentCode),
    index('communes_department_code_idx').on(table.departmentCode),
  ],
);
