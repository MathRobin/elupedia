import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { asc, isNotNull } from 'drizzle-orm';
import { videoShorts, videoShortStats } from '@elupedia/shared';
import { logger } from './logger.js';
import type { StoredScript } from './generate-script.js';
import type { StatsFetcher } from './youtube-stats.js';

/**
 * Collecte et lecture de l'audience des shorts publiés (table
 * `video_short_stats`, relevés via youtube-stats.ts).
 *
 * Raison d'être : le barème de sélection (select-candidates.ts) décide chaque
 * jour quel scrutin devient une vidéo, sans jamais avoir été confronté à ce
 * qui a été regardé. Un relevé par jour et par short donne la série dont ce
 * barème a besoin. `collectStats` écrit, `listStats` relit, `formatStats`
 * affiche score et vues côte à côte.
 *
 * Cible : tout short qui porte un `youtube_video_id`, quel que soit son statut
 * — un short publié dont le statut a été remis à la main reste en ligne, donc
 * compte (voir docs/KNOWN-ISSUES.md, « Short du jour »).
 *
 * Pièges : un seul relevé par jour UTC et par short (le DAG tourne en UTC) ;
 * `--force` en ajoute un de plus le même jour. Une vidéo absente de la réponse
 * (supprimée, privée) est signalée, pas enregistrée. Rien n'est jamais mis à
 * jour : chaque relevé est une ligne.
 *
 * Appelants : main-stats.ts.
 */

export interface CollectOptions {
  /** Un short précis, sinon tous ceux qui ont un identifiant YouTube. */
  shortId?: string;
  /** Relever même si le short a déjà un relevé du jour. */
  force: boolean;
  dryRun: boolean;
  /** Injectable pour les tests. */
  now?: Date;
}

export interface CollectResult {
  /** Shorts pour lesquels un relevé a été écrit. */
  captured: string[];
  /** Shorts déjà relevés aujourd'hui (sans --force). */
  skipped: string[];
  /** Shorts dont la vidéo n'est pas revenue de YouTube. */
  missing: string[];
}

/** Jour UTC d'un relevé, clé de déduplication. */
export const dayKey = (d: Date): string => d.toISOString().slice(0, 10);

export interface StatsTarget {
  id: string;
  youtubeVideoId: string | null;
}

/**
 * Qui relever aujourd'hui : un short déjà relevé le même jour UTC est ignoré,
 * sauf `force`. Séparé de la base pour être testable.
 */
export function planCollect(
  targets: StatsTarget[],
  lastCaptureDay: Map<string, string>,
  today: string,
  force: boolean,
): { todo: StatsTarget[]; skipped: string[] } {
  const todo: StatsTarget[] = [];
  const skipped: string[] = [];
  for (const target of targets) {
    if (!force && lastCaptureDay.get(target.id) === today)
      skipped.push(target.id);
    else todo.push(target);
  }
  return { todo, skipped };
}

export async function collectStats(
  db: NeonHttpDatabase,
  fetchStats: StatsFetcher,
  options: CollectOptions,
): Promise<CollectResult> {
  const now = options.now ?? new Date();
  const targets = (
    await db
      .select({
        id: videoShorts.id,
        youtubeVideoId: videoShorts.youtubeVideoId,
      })
      .from(videoShorts)
      .where(isNotNull(videoShorts.youtubeVideoId))
      .orderBy(asc(videoShorts.publishedAt))
  ).filter((t) => !options.shortId || t.id === options.shortId);

  if (options.shortId && targets.length === 0) {
    throw new Error(
      `video_short ${options.shortId} introuvable ou jamais publié`,
    );
  }

  const lastCapture = new Map<string, string>();
  if (!options.force) {
    for (const row of await db
      .select({
        videoShortId: videoShortStats.videoShortId,
        capturedAt: videoShortStats.capturedAt,
      })
      .from(videoShortStats)) {
      const key = dayKey(row.capturedAt);
      const previous = lastCapture.get(row.videoShortId);
      if (!previous || previous < key) lastCapture.set(row.videoShortId, key);
    }
  }

  const { todo, skipped } = planCollect(
    targets,
    lastCapture,
    dayKey(now),
    options.force,
  );
  logger.info(
    `${todo.length} short(s) à relever, ${skipped.length} déjà relevé(s) aujourd'hui`,
  );
  if (todo.length === 0) return { captured: [], skipped, missing: [] };

  const stats = await fetchStats(todo.map((t) => t.youtubeVideoId!));
  const byVideoId = new Map(stats.map((s) => [s.youtubeVideoId, s]));
  const missing = todo
    .filter((t) => !byVideoId.has(t.youtubeVideoId!))
    .map((t) => t.id);
  for (const id of missing) {
    const target = todo.find((t) => t.id === id)!;
    logger.warn(
      `short ${id} : vidéo ${target.youtubeVideoId} absente de la réponse YouTube (supprimée, privée ou identifiant changé)`,
    );
  }

  const rows = todo
    .filter((t) => byVideoId.has(t.youtubeVideoId!))
    .map((t) => {
      const s = byVideoId.get(t.youtubeVideoId!)!;
      return {
        videoShortId: t.id,
        youtubeVideoId: s.youtubeVideoId,
        capturedAt: now,
        views: s.views,
        likes: s.likes,
        comments: s.comments,
      };
    });

  if (options.dryRun) {
    for (const row of rows) {
      logger.info(
        `[dry-run] short ${row.videoShortId} : ${row.views} vues, ${plural(row.likes, 'like')}, ${plural(row.comments, 'commentaire')}`,
      );
    }
    return { captured: rows.map((r) => r.videoShortId), skipped, missing };
  }

  if (rows.length > 0) await db.insert(videoShortStats).values(rows);
  return { captured: rows.map((r) => r.videoShortId), skipped, missing };
}

export interface StatsRow {
  id: string;
  score: number;
  title: string | null;
  youtubeVideoId: string;
  publishedAt: Date | null;
  /** Dernier relevé connu ; null si le short n'a jamais été relevé. */
  views: number | null;
  likes: number | null;
  comments: number | null;
  capturedAt: Date | null;
  /** Vues du relevé précédent, pour lire la progression. */
  previousViews: number | null;
}

export async function listStats(db: NeonHttpDatabase): Promise<StatsRow[]> {
  const shorts = await db
    .select({
      id: videoShorts.id,
      score: videoShorts.score,
      script: videoShorts.script,
      youtubeVideoId: videoShorts.youtubeVideoId,
      publishedAt: videoShorts.publishedAt,
    })
    .from(videoShorts)
    .where(isNotNull(videoShorts.youtubeVideoId));
  if (shorts.length === 0) return [];

  const captures = await db
    .select({
      videoShortId: videoShortStats.videoShortId,
      capturedAt: videoShortStats.capturedAt,
      views: videoShortStats.views,
      likes: videoShortStats.likes,
      comments: videoShortStats.comments,
    })
    .from(videoShortStats)
    .orderBy(asc(videoShortStats.capturedAt));

  return shorts
    .map((s) => {
      const mine = captures.filter((c) => c.videoShortId === s.id);
      const last = mine.at(-1);
      const previous = mine.at(-2);
      const stored = s.script as StoredScript | null;
      return {
        id: s.id,
        score: s.score,
        title: stored?.script.title ?? null,
        youtubeVideoId: s.youtubeVideoId!,
        publishedAt: s.publishedAt,
        views: last?.views ?? null,
        likes: last?.likes ?? null,
        comments: last?.comments ?? null,
        capturedAt: last?.capturedAt ?? null,
        previousViews: previous?.views ?? null,
      };
    })
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
}

/** « 1 commentaire », « 2 commentaires », « – » quand YouTube n'a rien renvoyé. */
function plural(count: number | null, word: string): string {
  if (count === null) return `– ${word}`;
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** Tranches de score, pour confronter le barème à l'audience. */
const SCORE_BANDS = [
  { label: 'score < 30 ', min: 0, max: 29 },
  { label: 'score 30–49', min: 30, max: 49 },
  { label: 'score ≥ 50 ', min: 50, max: Number.MAX_SAFE_INTEGER },
];

/**
 * Vues par jour depuis la publication : sans ça, comparer deux shorts revient
 * à comparer leurs âges. Plancher à un jour (un short du jour n'est pas
 * divisé par 0,2) ; null si la date de publication manque.
 */
export function viewsPerDay(row: StatsRow): number | null {
  if (row.views === null || !row.publishedAt || !row.capturedAt) return null;
  const days = Math.max(
    1,
    (row.capturedAt.getTime() - row.publishedAt.getTime()) / 86_400_000,
  );
  return Math.round(row.views / days);
}

export function formatStats(rows: StatsRow[]): string {
  if (rows.length === 0) return 'Aucun short publié.';
  const lines = rows.map((r) => {
    const perDay = viewsPerDay(r);
    const views =
      r.views === null
        ? 'jamais relevé'
        : `${r.views} vues${perDay === null ? '' : ` (${perDay}/jour)`}`;
    const delta =
      r.views !== null && r.previousViews !== null
        ? ` (+${r.views - r.previousViews} depuis le relevé précédent)`
        : '';
    const engagement =
      r.views === null
        ? ''
        : ` · ${plural(r.likes, 'like')} · ${plural(r.comments, 'commentaire')}`;
    return [
      `score ${String(r.score).padStart(3)}  ${views}${delta}${engagement}`,
      `  titre   : ${r.title ?? '(pas de script)'}`,
      `  publié  : ${r.publishedAt ? r.publishedAt.toISOString().slice(0, 10) : '(date inconnue)'} · https://youtube.com/shorts/${r.youtubeVideoId}`,
      `  relevé  : ${r.capturedAt ? r.capturedAt.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '(aucun)'}`,
    ].join('\n');
  });

  const measured = rows.filter((r) => r.views !== null);
  if (measured.length > 0) {
    const summary = [
      'Par tranche de score (vues médianes, puis vues/jour médianes depuis la publication) :',
    ];
    for (const band of SCORE_BANDS) {
      const inBand = measured.filter(
        (r) => r.score >= band.min && r.score <= band.max,
      );
      if (inBand.length === 0) {
        summary.push(`  ${band.label} : aucun short relevé`);
        continue;
      }
      const perDay = inBand
        .map(viewsPerDay)
        .filter((v): v is number => v !== null);
      summary.push(
        `  ${band.label} : ${median(inBand.map((r) => r.views!))} vues` +
          (perDay.length > 0 ? ` · ${median(perDay)} vues/jour` : '') +
          ` · ${inBand.length} short(s)`,
      );
    }
    lines.push(summary.join('\n'));
  }
  return lines.join('\n\n');
}
