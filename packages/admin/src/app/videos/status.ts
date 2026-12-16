/**
 * Statuts des shorts : liste, libellés et couleurs, partagés par la liste et le
 * détail, et lecture de la trace de revue automatique (`reviewBadge`, libellés
 * en texte, jamais la couleur seule). Module client : un module 'use server' ne
 * peut exporter que des fonctions, d'où la liste ici et non dans actions.ts.
 */
import {
  parseAutoReview,
  videoShortStatusEnum,
  type VideoShortStatus,
} from '@elupedia/shared';

export const VIDEO_STATUSES: readonly VideoShortStatus[] = videoShortStatusEnum;

/** Filtre de liste : brouillons laissés à la main par la revue automatique. */
export const TO_REVIEW_FILTER = 'to_review';
export const TO_REVIEW_LABEL = 'À revoir à la main';

export const STATUS_LABELS: Record<string, string> = {
  candidate: 'Candidat',
  draft: 'Brouillon',
  approved: 'Approuvé',
  published: 'Publié',
  rejected: 'Rejeté',
};

export const STATUS_COLORS: Record<string, string> = {
  candidate: 'gray',
  draft: 'blue',
  approved: 'green',
  published: 'teal',
  rejected: 'red',
};

export interface ReviewBadge {
  /** Libellé en toutes lettres : jamais la couleur seule. */
  text: string;
  /** Brouillon laissé par la revue automatique, à relire à la main. */
  toReview: boolean;
  /** Contrôles en doute, en clair (« libellé : motif »). */
  motifs: string[];
}

/**
 * Trace de la revue automatique lue dans les notes du short (voir
 * packages/shared/src/video-review-trace.ts). Null quand il n'y a ni revue
 * automatique ni retour à la main.
 */
export function reviewBadge(
  status: string,
  notes: string | null | undefined,
): ReviewBadge | null {
  const trace = parseAutoReview(notes);
  if (status === 'draft' && trace.reopened) {
    return {
      text: 'Remis en brouillon à la main',
      toReview: false,
      motifs: [],
    };
  }
  if (!trace.block) return null;
  if (trace.block.approved) {
    return status === 'approved'
      ? { text: 'Approuvé automatiquement', toReview: false, motifs: [] }
      : null;
  }
  if (status !== 'draft') return null;
  return {
    text: 'Brouillon : à revoir',
    toReview: true,
    motifs: trace.block.checks
      .filter((c) => !c.ok)
      .map((c) => `${c.label} : ${c.motif ?? 'sans motif'}`),
  };
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
