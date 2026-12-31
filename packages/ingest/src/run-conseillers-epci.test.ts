/**
 * Tests de run-conseillers-epci.ts : source et upsert mockés, aucune base ni
 * réseau. Vérifie que le bilan range les officials et les mandats créés dans
 * `created` (sans les compter dans `updated`), que les mises à jour en place
 * et les fins ne sont pas comptées, et que hasChanges reste vrai dès qu'une
 * ligne est créée.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@elupedia/shared', () => ({ createDb: vi.fn(() => ({ db: true })) }));
vi.mock('./utils/retry.js', () => ({
  withRetry: (fn: () => Promise<unknown>) => fn(),
}));
vi.mock('./sources/rne-conseillers-epci.js', () => ({
  fetchRneConseillersEpci: vi.fn(async () => []),
}));
vi.mock('./upsert/conseillers-epci.js', () => ({
  upsertConseillersEpci: vi.fn(),
}));

import { fetchRneConseillersEpci } from './sources/rne-conseillers-epci.js';
import { upsertConseillersEpci } from './upsert/conseillers-epci.js';
import { runConseillersEpci } from './run-conseillers-epci.js';
import { detectChanges } from './utils/change-detector.js';

const emptySummary = {
  officials: 0,
  mandates: 0,
  updated: 0,
  reelected: 0,
  ended: 0,
  skipped: 0,
};

describe('runConseillersEpci : bilan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchRneConseillersEpci).mockResolvedValue([]);
  });

  it('range les officials et les mandats créés dans created, pas dans updated', async () => {
    vi.mocked(upsertConseillersEpci).mockResolvedValue({
      ...emptySummary,
      officials: 2,
      mandates: 3,
    });

    const [result] = await runConseillersEpci(new Set(['conseillers-epci']));

    expect(result).toMatchObject({
      source: 'conseillers-epci',
      created: 5,
      updated: 0,
    });
  });

  it('ne compte pas les mises à jour en place ni les fins (hasChanges inchangé)', async () => {
    vi.mocked(upsertConseillersEpci).mockResolvedValue({
      ...emptySummary,
      updated: 4,
      ended: 1,
    });

    const [result] = await runConseillersEpci(new Set(['conseillers-epci']));

    expect(result).toMatchObject({ created: 0, updated: 0 });
    expect(detectChanges([result]).hasChanges).toBe(false);
  });

  it('range une réélection dans created : elle insère un mandat', async () => {
    // Une réélection clôt l'ancien mandat et insère le nouveau : l'upsert
    // incrémente `reelected` ET `mandates`, donc le bilan la compte une fois.
    vi.mocked(upsertConseillersEpci).mockResolvedValue({
      ...emptySummary,
      reelected: 2,
      mandates: 2,
    });

    const [result] = await runConseillersEpci(new Set(['conseillers-epci']));

    expect(result).toMatchObject({ created: 2, updated: 0 });
    expect(detectChanges([result]).hasChanges).toBe(true);
  });

  it("signale un changement dès qu'un mandat est créé seul", async () => {
    vi.mocked(upsertConseillersEpci).mockResolvedValue({
      ...emptySummary,
      mandates: 1,
    });

    const results = await runConseillersEpci(new Set(['conseillers-epci']));

    expect(detectChanges(results)).toMatchObject({
      hasChanges: true,
      totalCreated: 1,
      totalUpdated: 0,
    });
  });
});
