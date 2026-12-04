/**
 * Relevé d'audience YouTube : `videos.list?part=statistics`, par lots de 50
 * identifiants (limite de l'API pour le paramètre `id`).
 *
 * Source : YouTube Data API v3, mêmes identifiants OAuth que la publication.
 * Le scope `youtube.force-ssl` déjà porté par YOUTUBE_REFRESH_TOKEN depuis le
 * 24/11/2026 couvre cette lecture : aucun consentement à redonner. La
 * rétention, les impressions et le taux de clic ne sont PAS ici — ils relèvent
 * de l'API YouTube Analytics (`yt-analytics.readonly`, un scope de plus, donc
 * un nouveau consentement) ; ce fichier ne lit que vues, likes et commentaires.
 *
 * Pièges : une vidéo supprimée, privée ou dont l'identifiant a changé est
 * simplement absente de `items` (pas d'erreur HTTP) — l'appelant compare ce
 * qu'il a demandé à ce qu'il reçoit. `likeCount` et `commentCount` manquent
 * quand la chaîne masque les likes ou désactive les commentaires : null, pas 0.
 * Les compteurs arrivent en chaînes de caractères.
 *
 * Appelants : stats.ts (collectStats).
 */

const VIDEOS_URL = 'https://www.googleapis.com/youtube/v3/videos';

/** Nombre d'identifiants acceptés par appel `videos.list`. */
export const MAX_IDS_PER_CALL = 50;

export interface VideoStats {
  youtubeVideoId: string;
  views: number;
  likes: number | null;
  comments: number | null;
}

/** Lecteur injectable, pour tester sans réseau. */
export type StatsFetcher = (ids: string[]) => Promise<VideoStats[]>;

function count(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function parseStatsResponse(payload: unknown): VideoStats[] {
  const items = (payload as { items?: unknown[] } | null)?.items;
  if (!Array.isArray(items)) return [];
  const stats: VideoStats[] = [];
  for (const item of items) {
    const row = item as {
      id?: unknown;
      statistics?: Record<string, unknown>;
    };
    if (typeof row.id !== 'string' || !row.statistics) continue;
    const views = count(row.statistics.viewCount);
    // Sans vues, le relevé n'apprend rien et la colonne est NOT NULL.
    if (views === null) continue;
    stats.push({
      youtubeVideoId: row.id,
      views,
      likes: count(row.statistics.likeCount),
      comments: count(row.statistics.commentCount),
    });
  }
  return stats;
}

export function createStatsFetcher(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): StatsFetcher {
  return async (ids) => {
    const stats: VideoStats[] = [];
    for (let i = 0; i < ids.length; i += MAX_IDS_PER_CALL) {
      const batch = ids.slice(i, i + MAX_IDS_PER_CALL);
      const url = `${VIDEOS_URL}?part=statistics&id=${batch.join(',')}`;
      const res = await fetchFn(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        throw new Error(
          `YouTube videos.list HTTP ${res.status} : ${(await res.text()).slice(0, 300)}`,
        );
      }
      stats.push(...parseStatsResponse(await res.json()));
    }
    return stats;
  };
}
