/**
 * Mise en forme du rapport de cohérence pour l'admin (page « Données →
 * Cohérence »). Fonctions pures, sans `'use server'` : elles ne peuvent pas
 * vivre dans actions.ts, qui n'exporte que des fonctions asynchrones.
 *
 * Source : `checkCoherence` (packages/ingest/src/check-coherence.ts). Le
 * champ `exact` indique si `count` est le total réel ; faux quand il s'agit
 * d'une borne basse (liste limitée à 200), auquel cas la page affiche « + ».
 */
import type { CoherenceReport } from '@elupedia/ingest/src/check-coherence.js';

export interface CoherenceView {
  ranAt: string;
  durationMs: number;
  totalIssues: number;
  results: {
    key: string;
    description: string;
    count: number;
    exact: boolean;
    truncated: boolean;
    samples: string[];
  }[];
}

export function toCoherenceView(
  report: CoherenceReport,
  ranAt: string,
  durationMs: number,
): CoherenceView {
  return {
    ranAt,
    durationMs,
    totalIssues: report.totalIssues,
    results: report.results.map((r) => ({
      key: r.key,
      description: r.description,
      count: r.count,
      exact: r.exact,
      truncated: r.truncated,
      samples: r.samples,
    })),
  };
}

/** Libellé du compte : « 1234 » quand il est exact, « 200+ » quand c'est une borne basse. */
export function coherenceCountLabel(result: {
  count: number;
  exact: boolean;
}): string {
  return result.exact ? String(result.count) : `${result.count}+`;
}
