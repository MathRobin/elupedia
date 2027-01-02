/**
 * Statuts des shorts : liste, libellés et couleurs, partagés par la liste et le
 * détail, et lecture de la trace de revue automatique (`reviewBadge`, libellés
 * en texte, jamais la couleur seule), et résultat du contrôle d'hémicycle
 * (`hemicycleResult`, #799). Module client : un module 'use server' ne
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

/** État du contrôle d'hémicycle (#799), lu dans la trace de revue. */
export type HemicycleState =
  'conforme' | 'ecarts' | 'chiffres-seuls' | 'non-controle';

export interface HemicycleResult {
  state: HemicycleState;
  /** Libellé en toutes lettres, avec un symbole devant (jamais la couleur seule). */
  text: string;
  /** Glyphe décoratif, masqué aux lecteurs d'écran. */
  glyph: string;
  /** Écarts ou raison de ne pas contrôler, en clair ; null si conforme. */
  motif: string | null;
}

const HEMICYCLE_UNCONTROLLED = [
  'trace absente',
  'trace illisible',
  'contrôle indisponible',
];

/**
 * Résultat du contrôle d'hémicycle d'un short : conforme, écarts (avec motif),
 * chiffres seuls (permis, pas d'hémicycle), non contrôlé (pas de trace, ou
 * revue antérieure à #799).
 */
export function hemicycleResult(
  notes: string | null | undefined,
): HemicycleResult {
  const check = parseAutoReview(notes).block?.checks.find(
    (c) => c.label === 'hémicycle',
  );
  if (!check) {
    return {
      state: 'non-controle',
      text: 'Hémicycle non contrôlé',
      glyph: '?',
      motif: 'aucune revue de l’hémicycle pour ce short',
    };
  }
  if (check.ok) {
    if (check.motif === 'chiffres seuls') {
      return {
        state: 'chiffres-seuls',
        text: 'Hémicycle absent : chiffres seuls',
        glyph: '○',
        motif: null,
      };
    }
    return {
      state: 'conforme',
      text: 'Hémicycle conforme aux votes enregistrés',
      glyph: '✓',
      motif: null,
    };
  }
  const motif = check.motif ?? 'sans motif';
  if (HEMICYCLE_UNCONTROLLED.some((t) => motif.startsWith(t))) {
    return {
      state: 'non-controle',
      text: 'Hémicycle non contrôlé',
      glyph: '?',
      motif,
    };
  }
  return {
    state: 'ecarts',
    text: 'Écart avec les votes enregistrés',
    glyph: '✗',
    motif,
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
