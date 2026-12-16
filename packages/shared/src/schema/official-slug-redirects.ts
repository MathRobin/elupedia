/**
 * Table `official_slug_redirects` : anciens slugs (permaliens `/elus/<slug>`)
 * d'une fiche élu dont le slug a été corrigé. Chaque ligne associe un ancien
 * slug publié à la fiche qui le porte désormais, pour répondre en 301 vers le
 * nouveau permalien au lieu d'une page d'erreur ou d'un renvoi vers /elus.
 *
 * Écrite par `ingest:official-slugs --apply` (packages/ingest, #504) ; lue par
 * les pages élus (`elus/[slug]`, `embed`), l'image OG et oEmbed via
 * `lib/official-slug-redirect.ts` (packages/site) pour répondre en 301.
 * La migration 0052 doit être appliquée avant de déployer le site.
 *
 * Pièges :
 * - `old_slug` est la clé primaire : un ancien slug ne pointe que vers une
 *   fiche. Il ne doit pas non plus être le slug courant d'une autre fiche
 *   (contrôle applicatif, pas de contrainte SQL croisée ici).
 * - Supprimée avec la fiche (cascade), comme `official_aliases`.
 *
 * Appelants : packages/ingest/src/official-slug-repair.ts, packages/site/src/lib/official-slug-redirect.ts.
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
