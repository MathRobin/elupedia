/**
 * Tests de view.ts : transmission du champ `counted` du rapport de cohérence
 * et libellé du compte (« hors total » pour un cas non compté). Données fictives.
 */
import { describe, expect, it } from 'vitest';
import { coherenceCountLabel, toCoherenceView } from './view';
import type { CoherenceReport } from '@elupedia/ingest/src/check-coherence.js';

const report: CoherenceReport = {
  totalIssues: 1234 + 3,
  results: [
    {
      key: 'official_without_mandate',
      description: 'Fiche élu sans aucune ligne de mandat',
      count: 1234,
      counted: true,
      truncated: true,
      samples: [
        'fiche-fictive-1 (id 1) : mis à jour le 2026-12-01, source : AN',
      ],
      durationMs: 10,
    },
    {
      key: 'sponsorship_without_history',
      description: 'Parrainage sans historique en base (hors total)',
      count: 8149,
      counted: false,
      truncated: true,
      samples: [],
      durationMs: 7,
    },
    {
      key: 'legacy_short_list',
      description: 'Règle existante, quelques cas',
      count: 3,
      counted: true,
      truncated: false,
      samples: [],
      durationMs: 2,
    },
  ],
};

describe('toCoherenceView', () => {
  it('transmet counted pour chaque règle, sans le modifier', () => {
    const view = toCoherenceView(report, '2026-12-27T00:00:00.000Z', 42);
    expect(view.results.map((r) => [r.key, r.counted])).toEqual([
      ['official_without_mandate', true],
      ['sponsorship_without_history', false],
      ['legacy_short_list', true],
    ]);
    expect(view.totalIssues).toBe(report.totalIssues);
    expect(view.durationMs).toBe(42);
  });
});

describe('coherenceCountLabel', () => {
  it('affiche le compte exact, même au-delà de 200', () => {
    expect(coherenceCountLabel({ count: 1234, counted: true })).toBe('1234');
  });

  it('ajoute la mention « hors total » à un cas non compté', () => {
    expect(coherenceCountLabel({ count: 8149, counted: false })).toBe(
      '8149 (hors total)',
    );
  });

  it("n'ajoute rien aux petits comptes comptés", () => {
    expect(coherenceCountLabel({ count: 3, counted: true })).toBe('3');
    expect(coherenceCountLabel({ count: 0, counted: true })).toBe('0');
  });
});
