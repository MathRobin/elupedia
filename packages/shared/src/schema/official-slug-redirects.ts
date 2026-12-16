/**
 * Table `official_slug_redirects` : anciens slugs (permaliens `/elus/<slug>`)
 * d'une fiche élu dont le slug a été corrigé. Chaque ligne associe un ancien
 * slug publié à la fiche qui le porte désormais, pour répondre en 301 vers le
 * nouveau permalien au lieu d'une page d'erreur ou d'un renvoi vers /elus.
 *
 * Rôle du lot 1 (#504) : schéma seul. Aucun code ne lit ou n'écrit cette
 * table pour l'instant : le repli 301 (site) et le script de correction
 * (ingest) arrivent dans un lot ultérieur, une fois la migration en prod.
 *
 * Pièges :
 * - `old_slug` est la clé primaire : un ancien slug ne pointe que vers une
 *   fiche. Il ne doit pas non plus être le slug courant d'une autre fiche
 *   (contrôle applicatif, pas de contrainte SQL croisée ici).
 * - Supprimée avec la fiche (cascade), comme `official_aliases`.
 *
 * Appelants : aucun pour l'instant (export via `schema/index.ts`).
 */
import { pgTable, uuid, varchar, timestamp, index } from 'drizzle-orm/pg-core';
import { officials } from './officials.js';

export const officialSlugRedirects = pgTable(
  'official_slug_redirects',
  {
    /** Ancien slug publié, tel qu'il figurait dans `officials.slug`. */
    oldSlug: varchar('old_slug', { length: 512 }).primaryKey(),
    officialId: uuid('official_id')
      .notNull()
      .references(() => officials.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('official_slug_redirects_official_id_idx').on(table.officialId),
  ],
);
