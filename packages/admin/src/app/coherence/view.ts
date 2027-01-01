/**
 * Mise en forme du rapport de cohérence pour l'admin (page « Données →
 * Cohérence »). Fonctions pures, sans `'use server'` : elles ne peuvent pas
 * vivre dans actions.ts, qui n'exporte que des fonctions asynchrones.
 *
 * Source : `checkCoherence` (packages/ingest/src/check-coherence.ts). `count`
 * est le total exact de chaque contrôle ; `counted` est faux pour un cas hors
 * total (historique absent), affiché avec la mention « hors total », jamais
 * seulement par sa couleur.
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
    counted: boolean;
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
      counted: r.counted,
      truncated: r.truncated,
      samples: r.samples,
    })),
  };
}

/** Libellé du compte : « 1234 », suivi de « hors total » pour un cas non compté. */
export function coherenceCountLabel(result: {
  count: number;
  counted: boolean;
}): string {
  return result.counted ? String(result.count) : `${result.count} (hors total)`;
}
