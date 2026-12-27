/**
 * Tests de view.ts : transmission du champ `exact` du rapport de cohérence et
 * libellé du compte (« + » seulement pour une borne basse). Données fictives.
 *
 * Les règles existantes n'ont pas de comptage séparé : leur `exact` vaut
 * `rows.length < 200`, donc « + » s'affiche exactement quand il s'affichait
 * avant (liste pleine à 200).
 */
import { describe, expect, it } from 'vitest';
import { coherenceCountLabel, toCoherenceView } from './view';
import type { CoherenceReport } from '@elupedia/ingest/src/check-coherence.js';

const report: CoherenceReport = {
  totalIssues: 1234 + 200 + 3,
  results: [
    {
      key: 'official_without_mandate',
      description: 'Fiche élu sans aucune ligne de mandat',
      count: 1234,
      exact: true,
      truncated: true,
      samples: [
        'fiche-fictive-1 (id 1) : mis à jour le 2026-12-01, source : AN',
      ],
      durationMs: 10,
    },
    {
      key: 'legacy_full_list',
      description: 'Règle existante, liste pleine à 200',
      count: 200,
      exact: false,
      truncated: true,
      samples: [],
      durationMs: 5,
    },
    {
      key: 'legacy_short_list',
      description: 'Règle existante, quelques cas',
      count: 3,
      exact: true,
      truncated: false,
      samples: [],
      durationMs: 2,
    },
  ],
};

describe('toCoherenceView', () => {
  it('transmet exact pour chaque règle, sans le modifier', () => {
    const view = toCoherenceView(report, '2026-12-27T00:00:00.000Z', 42);
    expect(view.results.map((r) => [r.key, r.exact])).toEqual([
      ['official_without_mandate', true],
      ['legacy_full_list', false],
      ['legacy_short_list', true],
    ]);
    expect(view.totalIssues).toBe(report.totalIssues);
    expect(view.durationMs).toBe(42);
  });
});

describe('coherenceCountLabel', () => {
  it('affiche le compte exact sans « + », même au-delà de 200', () => {
    expect(coherenceCountLabel({ count: 1234, exact: true })).toBe('1234');
  });

  it('affiche « + » pour une borne basse (liste pleine, comme avant)', () => {
    expect(coherenceCountLabel({ count: 200, exact: false })).toBe('200+');
  });

  it('affiche les règles existantes comme avant : aucun « + » sous 200 cas', () => {
    expect(coherenceCountLabel({ count: 3, exact: true })).toBe('3');
    expect(coherenceCountLabel({ count: 0, exact: true })).toBe('0');
  });
});
