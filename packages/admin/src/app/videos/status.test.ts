import { describe, it, expect } from 'vitest';
import { formatAutoReviewBlock, formatReopenLine } from '@elupedia/shared';
import { reviewBadge } from './status';

const approvedNotes = formatAutoReviewBlock({
  date: '2026-12-16',
  approved: true,
  fingerprint: '0123456789ab',
  checks: [{ label: 'vocabulaire', ok: true, motif: null }],
});

const draftNotes = formatAutoReviewBlock({
  date: '2026-12-16',
  approved: false,
  fingerprint: 'aaaaaaaaaaaa',
  checks: [
    { label: 'faits figés et scrutin lié', ok: true, motif: null },
    { label: 'vocabulaire', ok: false, motif: 'termes : « réforme » imprécis' },
  ],
});

describe('reviewBadge', () => {
  it('texte « Approuvé automatiquement » pour un short approuvé par la revue', () => {
    expect(reviewBadge('approved', approvedNotes)).toEqual({
      text: 'Approuvé automatiquement',
      toReview: false,
      motifs: [],
    });
  });

  it('brouillon laissé par la revue : à revoir, avec les motifs en clair', () => {
    expect(reviewBadge('draft', draftNotes)).toEqual({
      text: 'Brouillon : à revoir',
      toReview: true,
      motifs: ['vocabulaire : termes : « réforme » imprécis'],
    });
  });

  it('retour à la main : libellé propre, pas à revoir par la revue', () => {
    const notes = `${approvedNotes}\n${formatReopenLine('2026-12-17', 'doute')}`;
    expect(reviewBadge('draft', notes)).toEqual({
      text: 'Remis en brouillon à la main',
      toReview: false,
      motifs: [],
    });
  });

  it('pas de badge sans trace de revue automatique', () => {
    expect(reviewBadge('draft', '[revue 2026-12-01] note humaine')).toBeNull();
    expect(reviewBadge('draft', null)).toBeNull();
  });

  it('une approbation automatique relue en brouillon sans retour noté n est pas affichée comme approuvée', () => {
    expect(reviewBadge('draft', approvedNotes)).toBeNull();
  });
});

describe('retour à la main sans bloc auto', () => {
  it('affiche le retour quand le short n a jamais eu de revue automatique', () => {
    const notes = `[revue 2026-12-10] approuvé à la main\n${formatReopenLine('2026-12-17', 'doute')}`;
    expect(reviewBadge('draft', notes)).toEqual({
      text: 'Remis en brouillon à la main',
      toReview: false,
      motifs: [],
    });
  });
});
