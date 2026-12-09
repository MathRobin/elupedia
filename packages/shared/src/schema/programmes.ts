/**
 * Tables de la milestone M23 (présidentielle 2027) : comparaison entre
 * propositions de programme des candidats et votes à l'Assemblée.
 *
 * - `themes` : référentiel de thèmes partagé. Clé de jointure entre une
 *   proposition et un scrutin : deux éléments ne se présentent côte à côte
 *   que s'ils pointent vers le même thème (M23T2, M23T4).
 * - `elections` : un scrutin à venir ou passé (type, année, dates des tours).
 *   Pensée pour accueillir d'autres élections que la présidentielle.
 * - `candidates` : une candidature à une élection. `official_id` est renseigné
 *   quand la personne a déjà un mandat en base, sinon le candidat est autonome.
 * - `proposals` : une proposition de programme, citée exactement ou résumée
 *   (`quote_kind`). Le statut `draft` / `published` / `withdrawn` est
 *   obligatoire : une saisie n'est visible qu'après validation humaine.
 * - `proposal_revisions` : journal des saisies et modifications (auteur, date,
 *   état avant/après) pour la traçabilité (M23T3).
 * - `ballot_themes` : rattachement d'un scrutin (`ballots`) à un ou plusieurs
 *   thèmes, avec sa méthode (règle par mots-clés ou saisie manuelle). Un
 *   scrutin sans thème est un état valide.
 *
 * Saisie humaine : aucune table n'est alimentée par une ingestion automatique
 * de programmes (il n'existe pas de source structurée). Les lignes de
 * `proposals` viennent de l'admin (`packages/admin`, M23T3).
 */
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  date,
  jsonb,
  timestamp,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { officials } from './officials.js';
import { ballots } from './ballots.js';

/** Statut d'une proposition : seule `published` est visible sur le site. */
export const proposalStatusEnum = ['draft', 'published', 'withdrawn'] as const;
export type ProposalStatus = (typeof proposalStatusEnum)[number];

/** Nature du texte saisi : citation exacte ou résumé (droit d'auteur, M23T1). */
export const proposalQuoteKindEnum = ['exact', 'summary'] as const;
export type ProposalQuoteKind = (typeof proposalQuoteKindEnum)[number];

/**
 * Déclaration d'une candidature. `declared` : déclarée par la personne ;
 * `press_reported` : attestée par la presse seulement ; `withdrawn` : retirée.
 */
export const candidateDeclarationEnum = [
  'declared',
  'press_reported',
  'withdrawn',
] as const;
export type CandidateDeclaration = (typeof candidateDeclarationEnum)[number];

/** Méthode de rattachement d'un scrutin à un thème. */
export const ballotThemeMethodEnum = ['keyword', 'manual'] as const;
export type BallotThemeMethod = (typeof ballotThemeMethodEnum)[number];

export const themes = pgTable(
  'themes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 100 }).notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex('themes_slug_idx').on(table.slug)],
);

export const elections = pgTable(
  'elections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    // Type d'élection, ex. « presidentielle ».
    type: varchar('type', { length: 50 }).notNull(),
    year: integer('year').notNull(),
    label: varchar('label', { length: 255 }).notNull(),
    firstRoundDate: date('first_round_date'),
    secondRoundDate: date('second_round_date'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('elections_type_year_idx').on(table.type, table.year),
  ],
);

export const candidates = pgTable(
  'candidates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    electionId: uuid('election_id')
      .notNull()
      .references(() => elections.id, { onDelete: 'cascade' }),
    // Rattachement à la fiche élu quand elle existe ; null = candidat autonome.
    officialId: uuid('official_id').references(() => officials.id),
    slug: varchar('slug', { length: 255 }).notNull(),
    firstName: varchar('first_name', { length: 255 }).notNull(),
    lastName: varchar('last_name', { length: 255 }).notNull(),
    party: varchar('party', { length: 255 }),
    declaration: varchar('declaration', { length: 30 })
      .notNull()
      .default('declared'),
    // Date et source de la déclaration, en texte libre (ex. « 22/05/2026 (presse) »).
    declarationNote: text('declaration_note'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('candidates_election_slug_idx').on(
      table.electionId,
      table.slug,
    ),
  ],
);

export const proposals = pgTable('proposals', {
  id: uuid('id').defaultRandom().primaryKey(),
  candidateId: uuid('candidate_id')
    .notNull()
    .references(() => candidates.id, { onDelete: 'cascade' }),
  themeId: uuid('theme_id')
    .notNull()
    .references(() => themes.id),
  // Texte de la proposition : citation exacte ou résumé selon `quote_kind`.
  quote: text('quote').notNull(),
  quoteKind: varchar('quote_kind', { length: 20 }).notNull(),
  // URL de la source primaire (site de campagne ou du parti), jamais une reprise de presse.
  sourceUrl: text('source_url').notNull(),
  // Date de publication du texte par le candidat, si connue.
  publishedAt: date('published_at'),
  // Date de collecte de la proposition par Élupedia.
  collectedAt: timestamp('collected_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  status: varchar('status', { length: 20 }).notNull().default('draft'),
  createdBy: varchar('created_by', { length: 255 }).notNull(),
  updatedBy: varchar('updated_by', { length: 255 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const proposalRevisions = pgTable('proposal_revisions', {
  id: uuid('id').defaultRandom().primaryKey(),
  proposalId: uuid('proposal_id')
    .notNull()
    .references(() => proposals.id, { onDelete: 'cascade' }),
  // 'create', 'update', 'status'.
  action: varchar('action', { length: 20 }).notNull(),
  author: varchar('author', { length: 255 }).notNull(),
  // État de la proposition après l'action.
  snapshot: jsonb('snapshot').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const ballotThemes = pgTable(
  'ballot_themes',
  {
    ballotId: uuid('ballot_id')
      .notNull()
      .references(() => ballots.id, { onDelete: 'cascade' }),
    themeId: uuid('theme_id')
      .notNull()
      .references(() => themes.id, { onDelete: 'cascade' }),
    method: varchar('method', { length: 20 }).notNull(),
    classifiedAt: timestamp('classified_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.ballotId, table.themeId] })],
);
