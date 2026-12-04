/**
 * Tables `video_shorts` et `video_short_ballots` : pipeline des shorts vidéo
 * (packages/shorts) qui résument un ou plusieurs scrutins récents.
 *
 * `video_shorts` porte l'état d'un short (statut, score de sélection, script
 * JSON généré par LLM, voix off, clés S3 de la vidéo et de la miniature,
 * identifiant YouTube) ; `video_short_ballots` lie un short aux scrutins
 * qu'il couvre, avec un ordre ; `video_short_stats` garde l'audience relevée
 * sur YouTube, un point par jour et par short. Écrites uniquement par
 * packages/shorts (select → script → voiceover → render → review → publish,
 * puis stats) ; le site ne les lit pas.
 */
import {
  pgTable,
  uuid,
  varchar,
  integer,
  text,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { ballots } from './ballots.js';

/**
 * Cycle de vie d'un short vidéo :
 * - candidate : sélectionné automatiquement, en attente de relecture
 * - draft     : script et/ou rendu générés, à vérifier
 * - approved  : validé par un humain, prêt à publier
 * - published : mis en ligne
 * - rejected  : écarté lors de la relecture
 */
export const videoShortStatusEnum = [
  'candidate',
  'draft',
  'approved',
  'published',
  'rejected',
] as const;
export type VideoShortStatus = (typeof videoShortStatusEnum)[number];

export const videoShorts = pgTable('video_shorts', {
  id: uuid('id').defaultRandom().primaryKey(),
  status: varchar('status', { length: 20 }).notNull().default('candidate'),
  /** Score de sélection (voir packages/shorts/src/select-candidates.ts). */
  score: integer('score').notNull(),
  /** Détail des critères ayant produit le score, pour traçabilité. */
  scoreDetails: jsonb('score_details'),
  /** Script structuré (scènes, voix off, textes à l'écran), rempli plus tard. */
  script: jsonb('script'),
  /** Voix off synthétisée : fichiers audio par scène et horodatage des mots. */
  voiceover: jsonb('voiceover'),
  videoKey: varchar('video_key', { length: 512 }),
  thumbnailKey: varchar('thumbnail_key', { length: 512 }),
  youtubeVideoId: varchar('youtube_video_id', { length: 32 }),
  notes: text('notes'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** Un short peut couvrir plusieurs scrutins (ex. deux votes mineurs la même semaine). */
export const videoShortBallots = pgTable(
  'video_short_ballots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoShortId: uuid('video_short_id')
      .notNull()
      .references(() => videoShorts.id, { onDelete: 'cascade' }),
    ballotId: uuid('ballot_id')
      .notNull()
      .references(() => ballots.id),
    position: integer('position').notNull().default(0),
  },
  (t) => [
    uniqueIndex('video_short_ballots_short_ballot_idx').on(
      t.videoShortId,
      t.ballotId,
    ),
  ],
);

/**
 * Audience d'un short publié, relevée sur YouTube (`videos.list?part=statistics`,
 * voir packages/shorts/src/youtube-stats.ts). Un relevé par jour et par short,
 * conservé en série : la question à laquelle cette table doit répondre est
 * « le barème de sélection choisit-il les scrutins qui intéressent », et il
 * faut l'écart entre deux dates pour la trancher, pas seulement le dernier
 * chiffre. Jamais d'écrasement : chaque relevé est une ligne de plus.
 *
 * `likes` et `comments` sont nuls quand YouTube ne les renvoie pas (compteur
 * masqué par la chaîne, commentaires désactivés) ; `views` est toujours
 * présent, un short sans relevé n'a pas de ligne du tout.
 */
export const videoShortStats = pgTable(
  'video_short_stats',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoShortId: uuid('video_short_id')
      .notNull()
      .references(() => videoShorts.id, { onDelete: 'cascade' }),
    /** Identifiant YouTube au moment du relevé (le short peut être republié). */
    youtubeVideoId: varchar('youtube_video_id', { length: 32 }).notNull(),
    capturedAt: timestamp('captured_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    views: integer('views').notNull(),
    likes: integer('likes'),
    comments: integer('comments'),
  },
  (t) => [
    index('video_short_stats_short_captured_idx').on(
      t.videoShortId,
      t.capturedAt,
    ),
  ],
);
