import { describe, it, expect } from 'vitest';
import {
  formatAutoReviewBlock,
  formatReopenLine,
  parseAutoReview,
} from './video-review-trace.js';

describe('formatAutoReviewBlock et parseAutoReview', () => {
  it('relit un bloc approuvé', () => {
    const text = formatAutoReviewBlock({
      date: '2026-12-16',
      approved: true,
      fingerprint: '0123456789ab',
      checks: [
        { label: 'faits figés et scrutin lié', ok: true, motif: null },
        { label: 'vocabulaire', ok: true, motif: null },
      ],
    });
    expect(text).toBe(
      '[revue auto 2026-12-16] Approuvé automatiquement. Empreinte 0123456789ab.\n  - faits figés et scrutin lié : ok\n  - vocabulaire : ok',
    );
    const trace = parseAutoReview(text);
    expect(trace.reopened).toBe(false);
    expect(trace.block).toEqual({
      date: '2026-12-16',
      approved: true,
      fingerprint: '0123456789ab',
      checks: [
        { label: 'faits figés et scrutin lié', ok: true, motif: null },
        { label: 'vocabulaire', ok: true, motif: null },
      ],
    });
  });

  it('garde le motif d un doute, sur une ligne', () => {
    const text = formatAutoReviewBlock({
      date: '2026-12-16',
      approved: false,
      fingerprint: 'aaaaaaaaaaaa',
      checks: [
        {
          label: 'validation du script',
          ok: false,
          motif: 'Durée totale 30 s,\nminimum 35 s',
        },
      ],
    });
    expect(text.split('\n')).toHaveLength(2);
    const trace = parseAutoReview(text);
    expect(trace.block?.approved).toBe(false);
    expect(trace.block?.checks[0]).toEqual({
      label: 'validation du script',
      ok: false,
      motif: 'Durée totale 30 s, minimum 35 s',
    });
  });

  it('le dernier bloc fait foi et un retour à la main est repéré', () => {
    const first = formatAutoReviewBlock({
      date: '2026-12-14',
      approved: false,
      fingerprint: '111111111111',
      checks: [{ label: 'fichiers', ok: false, motif: 'vidéo absente' }],
    });
    const last = formatAutoReviewBlock({
      date: '2026-12-16',
      approved: true,
      fingerprint: '222222222222',
      checks: [{ label: 'fichiers', ok: true, motif: null }],
    });
    const notes = `Note ancienne\n${first}\n${last}\n${formatReopenLine('2026-12-17', 'doute sur le ton')}`;
    const trace = parseAutoReview(notes);
    expect(trace.block?.fingerprint).toBe('222222222222');
    expect(trace.block?.approved).toBe(true);
    expect(trace.reopened).toBe(true);
  });

  it('un retour avant le dernier bloc ne compte pas', () => {
    const block = formatAutoReviewBlock({
      date: '2026-12-16',
      approved: true,
      fingerprint: '333333333333',
      checks: [],
    });
    const notes = `${formatReopenLine('2026-12-15')}\n${block}`;
    expect(parseAutoReview(notes).reopened).toBe(false);
  });

  it('un retour sans bloc auto (approbation humaine avant) est repéré', () => {
    const notes = `[revue 2026-12-10] approuvé\n${formatReopenLine('2026-12-17')}`;
    expect(parseAutoReview(notes)).toEqual({ block: null, reopened: true });
  });

  it('renvoie un bloc nul sans trace', () => {
    expect(parseAutoReview(null)).toEqual({ block: null, reopened: false });
    expect(parseAutoReview('[revue 2026-12-01] note humaine')).toEqual({
      block: null,
      reopened: false,
    });
  });

  it('formatReopenLine sans note', () => {
    expect(formatReopenLine('2026-12-17')).toBe(
      '[revue 2026-12-17] Remis en brouillon à la main',
    );
  });
});
