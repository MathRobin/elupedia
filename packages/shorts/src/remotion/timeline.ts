/**
 * Découpage temporel du short : une entrée par scène, en frames.
 *
 * - Avec une voix enregistrée, c'est la voix qui commande : la scène dure sa
 *   prise plus une respiration, avec un plancher par visuel pour laisser le
 *   temps à l'animation (compteurs, morphing des barres). Une voix plus
 *   rapide que prévu ne laisse donc pas de blanc.
 * - Sans voix (démo, sous-titres estimés), la durée prévue par le script sert
 *   de base, allongée si les sous-titres estimés dépassent.
 *
 * Hors découpage : `paintHemicycle` (pose des votes sur les sièges, #795), et
 * les regroupements des scènes de groupes (`groupBreakdown`, `orderGroups`).
 */

import type { Scene, ShortScript } from '../script-schema.js';
import type { StoredVoiceover, VoiceoverScene } from '../voiceover.js';
import type { WordTiming } from '../words.js';
import { politicalGroupRank } from '@elupedia/shared/src/political-group-order.js';

export const SCENE_TAIL_SEC = 0.6;

/** Durée minimale d'une scène voisée, selon ce qu'elle doit montrer. */
export const MIN_SCENE_SEC: Record<string, number> = {
  title: 3,
  hemicycle: 5.5,
  bars: 6.5,
  group_focus: 4,
  source: 4,
  chart: 6,
};

export interface TimelineScene {
  scene: Scene;
  from: number;
  durationInFrames: number;
  audio: VoiceoverScene | null;
}

export interface Timeline {
  fps: number;
  scenes: TimelineScene[];
  totalFrames: number;
}

export function buildTimeline(
  script: ShortScript,
  voiceover: StoredVoiceover | null,
  fps: number,
): Timeline {
  const audioById = new Map(
    (voiceover?.scenes ?? []).map((s) => [s.sceneId, s]),
  );
  let from = 0;
  const scenes: TimelineScene[] = script.scenes.map((scene) => {
    const audio = audioById.get(scene.id) ?? null;
    const voiced = audio !== null && audio.file !== '';
    const seconds = voiced
      ? Math.max(
          audio.durationSec + SCENE_TAIL_SEC,
          MIN_SCENE_SEC[scene.visual] ?? 3,
        )
      : Math.max(
          scene.durationSec,
          audio ? audio.durationSec + SCENE_TAIL_SEC : 0,
        );
    const durationInFrames = Math.max(1, Math.ceil(seconds * fps));
    const entry = { scene, from, durationInFrames, audio };
    from += durationInFrames;
    return entry;
  });
  return { fps, scenes, totalFrames: from };
}

export interface SubtitleChunk {
  words: WordTiming[];
  start: number;
  end: number;
}

export const SUBTITLE_MAX_CHARS = 30;
/** Temps d'affichage conservé après le dernier mot d'un groupe. */
const CHUNK_TAIL_SEC = 0.25;

/**
 * Regroupe les mots en lignes courtes lisibles d'un coup d'œil. Une ligne se
 * termine quand elle atteint la longueur maximale ou sur une ponctuation
 * forte, pour suivre le rythme des phrases.
 */
export function chunkWords(
  words: WordTiming[],
  maxChars = SUBTITLE_MAX_CHARS,
): SubtitleChunk[] {
  const chunks: SubtitleChunk[] = [];
  let current: WordTiming[] = [];
  let length = 0;
  const flush = () => {
    if (current.length === 0) return;
    chunks.push({
      words: current,
      start: current[0].start,
      end: current[current.length - 1].end + CHUNK_TAIL_SEC,
    });
    current = [];
    length = 0;
  };
  for (const w of words) {
    const extra = w.word.length + (current.length > 0 ? 1 : 0);
    if (current.length > 0 && length + extra > maxChars) flush();
    current.push(w);
    length += extra;
    if (/[.!?;:]$/.test(w.word)) flush();
  }
  flush();
  // Pas de trou entre deux groupes consécutifs : le suivant commence quand
  // le précédent finit, sauf vraie pause.
  for (let i = 0; i < chunks.length - 1; i++) {
    if (chunks[i].end > chunks[i + 1].start)
      chunks[i].end = chunks[i + 1].start;
  }
  return chunks;
}

export function activeChunk(
  chunks: SubtitleChunk[],
  t: number,
): SubtitleChunk | null {
  return chunks.find((c) => t >= c.start && t < c.end) ?? null;
}

export type SeatPosition = 'for' | 'against' | 'abstain' | 'absent';

/** Un siège à dessiner : son numéro, sa place dans le repère commun et la position de son vote. */
export interface PaintedSeat {
  seatNumber: number;
  x: number;
  y: number;
  position: SeatPosition;
}

/**
 * Pose chaque vote sur le siège de son votant (`seating`, #795 Assemblée,
 * #511 Sénat). `seats` : plan de la chambre dans le repère commun. Sortie : tous
 * les sièges du plan, triés par numéro. Un siège sans vote posé reste « absent »
 * (gris). Aucune place n'est déduite du sens d'un vote ; un vote dont le numéro
 * n'est pas dans le plan n'est pas dessiné.
 */
export function paintHemicycle(
  seating: readonly { seatNumber: number; position: SeatPosition }[],
  seats: readonly { seatNumber: number; x: number; y: number }[],
): PaintedSeat[] {
  const byNumber = new Map(seating.map((s) => [s.seatNumber, s.position]));
  return [...seats]
    .sort((a, b) => a.seatNumber - b.seatNumber)
    .map((seat) => ({
      seatNumber: seat.seatNumber,
      x: seat.x,
      y: seat.y,
      position: byNumber.get(seat.seatNumber) ?? 'absent',
    }));
}

export interface GroupSeatCounts {
  name: string;
  memberCount: number | null;
  for: number;
  against: number;
  abstain: number;
}

/**
 * Répartition des membres d'un groupe : pour, abstention, sans vote (membres
 * n'ayant pas pris part au vote, par différence avec l'effectif), contre.
 * Même découpage pour l'hémicycle et la scène des groupes.
 */
export function groupBreakdown(g: GroupSeatCounts): {
  members: number;
  for: number;
  abstain: number;
  grey: number;
  against: number;
} {
  const members = g.memberCount ?? 0;
  const forN = Math.min(g.for, members);
  const abstainN = Math.min(g.abstain, members - forN);
  const againstN = Math.min(g.against, members - forN - abstainN);
  return {
    members,
    for: forN,
    abstain: abstainN,
    grey: members - forN - abstainN - againstN,
    against: againstN,
  };
}

/** Groupes triés de gauche à droite, sans ceux dont l'effectif est inconnu. */
export function orderGroups<T extends GroupSeatCounts>(
  groups: readonly T[],
): T[] {
  return [...groups]
    .filter((g) => (g.memberCount ?? 0) > 0)
    .sort(
      (a, b) =>
        politicalGroupRank(a.name) - politicalGroupRank(b.name) ||
        a.name.localeCompare(b.name, 'fr'),
    );
}

/** Débit de lecture retenu pour estimer des sous-titres sans voix off. */
export const ESTIMATED_WORDS_PER_SEC = 2.6;

/**
 * Horodatage estimé des mots d'un texte, quand aucune voix off n'existe
 * (démo, voix pas encore importée) : débit constant, pause un peu plus longue après
 * une ponctuation forte. Les sous-titres restent affichables, sans audio.
 */
export function estimateWordTimings(
  text: string,
  startSec = 0.3,
  wordsPerSec = ESTIMATED_WORDS_PER_SEC,
): WordTiming[] {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const step = 1 / wordsPerSec;
  let t = startSec;
  return words.map((word) => {
    const start = t;
    const end = start + step * 0.85;
    t += step + (/[.!?;:]$/.test(word) ? 0.35 : 0);
    return { word, start, end };
  });
}
