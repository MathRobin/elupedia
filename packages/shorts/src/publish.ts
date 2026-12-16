import { stat } from 'node:fs/promises';
import path from 'node:path';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { and, asc, eq } from 'drizzle-orm';
import { videoShorts } from '@elupedia/shared';
import { logger } from './logger.js';
import type { StoredScript } from './generate-script.js';
import { buildDescription, isSyntheticVoice } from './description.js';
import type { StoredVoiceover } from './voiceover.js';
import { factsDrift, formatDrift } from './facts-drift.js';
import { loadShortFacts } from './script-facts.js';
import type {
  PrivacyStatus,
  VideoMetadata,
  YoutubeUploader,
} from './youtube.js';

/**
 * Publication YouTube des shorts `approved` (`--max 1` par défaut, `all`
 * dans le DAG horaire). L'identifiant YouTube est enregistré dès l'upload
 * réussi, pour ne jamais republier une vidéo déjà en ligne si la suite
 * échoue. Pas de vignette personnalisée : YouTube choisit une image de la
 * vidéo (une vignette envoyée exigerait un compte vérifié, choix abandonné
 * le 10/11/2026) ; `thumbnail.png` reste produite au rendu pour l'admin.
 */

export interface PublishOptions {
  shortId?: string;
  outputDir: string;
  privacyStatus: PrivacyStatus;
  max: number;
  dryRun: boolean;
  /** Recopier la description en commentaire après l'upload (défaut : true). */
  comment?: boolean;
}

export function buildMetadata(
  stored: Pick<StoredScript, 'script' | 'facts'>,
  privacyStatus: PrivacyStatus,
  voiceover: { provider: string } | null = null,
): VideoMetadata {
  return {
    title: stored.script.title,
    description: buildDescription(stored.facts, stored.script, {
      syntheticVoice: isSyntheticVoice(voiceover),
    }),
    tags: stored.script.hashtags,
    privacyStatus,
  };
}

export async function publishShorts(
  db: NeonHttpDatabase,
  uploader: YoutubeUploader,
  options: PublishOptions,
): Promise<{ published: string[]; failed: string[] }> {
  const published: string[] = [];
  const failed: string[] = [];

  const columns = {
    id: videoShorts.id,
    status: videoShorts.status,
    script: videoShorts.script,
    voiceover: videoShorts.voiceover,
    videoKey: videoShorts.videoKey,
    youtubeVideoId: videoShorts.youtubeVideoId,
  };
  const targets = options.shortId
    ? await db
        .select(columns)
        .from(videoShorts)
        .where(eq(videoShorts.id, options.shortId))
    : await db
        .select(columns)
        .from(videoShorts)
        .where(eq(videoShorts.status, 'approved'))
        .orderBy(asc(videoShorts.updatedAt))
        .limit(options.max);

  if (options.shortId && targets.length === 0) {
    throw new Error(`video_short ${options.shortId} introuvable`);
  }
  logger.info(`${targets.length} short(s) à publier`);

  for (const target of targets) {
    const stored = target.script as StoredScript | null;
    if (target.status !== 'approved') {
      logger.error(
        `short ${target.id} : statut ${target.status}, seul un short approuvé se publie`,
      );
      failed.push(target.id);
      continue;
    }
    if (target.youtubeVideoId) {
      logger.error(
        `short ${target.id} : déjà en ligne (${target.youtubeVideoId}), rien à faire`,
      );
      failed.push(target.id);
      continue;
    }
    if (!stored?.script || !target.videoKey) {
      logger.error(`short ${target.id} : script ou vidéo manquants`);
      failed.push(target.id);
      continue;
    }
    const videoPath = path.join(options.outputDir, target.videoKey);
    try {
      await stat(videoPath);
    } catch {
      logger.error(`short ${target.id} : fichier absent ${videoPath}`);
      failed.push(target.id);
      continue;
    }
    // Les chiffres de la vidéo doivent encore correspondre à la source
    // officielle au moment de publier (mises au point de l'AN après coup).
    const drift = factsDrift(stored.facts, await loadShortFacts(db, target.id));
    if (drift.length > 0) {
      logger.error(
        `short ${target.id} : les faits ont changé depuis le script, publication refusée — ${formatDrift(drift)}. Regénérer (make ${target.id} --rescript) ou réviser à la main.`,
      );
      failed.push(target.id);
      continue;
    }
    const meta = buildMetadata(
      stored,
      options.privacyStatus,
      target.voiceover as StoredVoiceover | null,
    );
    if (options.dryRun) {
      logger.info(
        `[dry-run] short ${target.id} : « ${meta.title} » (${meta.privacyStatus}) depuis ${videoPath}${
          options.comment === false
            ? ''
            : `, puis description en commentaire (${meta.description.length} caractères)`
        }`,
      );
      published.push(target.id);
      continue;
    }
    try {
      const videoId = await uploader.uploadVideo(videoPath, meta);
      // Garde de statut : un `review reopen` pendant l'upload ne doit pas être écrasé.
      const updated = await db
        .update(videoShorts)
        .set({
          youtubeVideoId: videoId,
          status: 'published',
          publishedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(videoShorts.id, target.id),
            eq(videoShorts.status, 'approved'),
          ),
        )
        .returning({ id: videoShorts.id });
      if (updated.length === 0) {
        logger.error(
          `short ${target.id} : en ligne (${videoId}) mais statut changé pendant l'upload, à vérifier à la main`,
        );
      }
      logger.info(
        `short ${target.id} : publié https://youtube.com/shorts/${videoId} (${meta.privacyStatus})`,
      );
      published.push(target.id);
      if (options.comment !== false) {
        // La vidéo est en ligne : un commentaire raté ne doit rien annuler.
        try {
          const commentId = await uploader.postComment(
            videoId,
            meta.description,
          );
          logger.info(
            `short ${target.id} : description recopiée en commentaire (${commentId}) — épinglage à faire à la main dans Studio`,
          );
        } catch (error) {
          logger.warn(
            `short ${target.id} : publié, mais commentaire non posté — ${error}`,
          );
        }
      }
    } catch (error) {
      logger.error(`short ${target.id} : publication échouée — ${error}`);
      failed.push(target.id);
    }
  }

  return { published, failed };
}
