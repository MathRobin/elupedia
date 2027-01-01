/**
 * Table `commune_slug_redirects` : anciens slugs (permaliens `/commune/<slug>`)
 * d'une commune dont le nom a changé dans le COG (#642). Chaque ligne associe
 * un ancien slug publié au code INSEE de la commune, pour répondre en 301 vers
 * le slug courant au lieu d'une erreur 404.
 *
 * Écrite par `ingest:communes` (packages/ingest, `upsert/communes.ts`) au
 * moment du changement de slug ; lue par la page commune via
 * `resolveCommuneSlug` (packages/shared/src/communes-queries.ts).
 *
 * Pièges :
 * - Le lien pointe vers la ligne (code INSEE, type), pas vers le slug courant : le 301 se
 *   fait vers le slug actuel de la commune, même si celui-ci a changé depuis.
 * - `old_slug` est la clé primaire : un ancien slug ne désigne qu'une commune.
 *   Contrôle applicatif : il ne doit pas être le slug courant d'une autre ligne.
 * - Supprimée avec la commune (cascade).
 */
import {
  pgTable,
  varchar,
  timestamp,
  index,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { communes } from './communes.js';

export const communeSlugRedirects = pgTable(
  'commune_slug_redirects',
  {
    /** Ancien slug publié, tel qu'il figurait dans `communes.slug`. */
    oldSlug: varchar('old_slug', { length: 220 }).primaryKey(),
    communeCode: varchar('commune_code', { length: 5 }).notNull(),
    communeType: varchar('commune_type', { length: 30 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.communeCode, table.communeType],
      foreignColumns: [communes.codeInsee, communes.type],
    }).onDelete('cascade'),
    index('commune_slug_redirects_commune_idx').on(
      table.communeCode,
      table.communeType,
    ),
  ],
);
