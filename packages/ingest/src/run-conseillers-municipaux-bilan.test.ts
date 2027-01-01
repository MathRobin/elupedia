/**
 * Tests du bilan (created / updated) de run-conseillers-municipaux.ts en mode
 * écriture : source et upsert mockés, aucune base ni réseau. Vérifie que les
 * mandats et adjoints créés ne sont plus comptés dans `updated`, et que la
 * somme created + updated (base de hasChanges) reste celle d'avant.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@elupedia/shared', () => ({ createDb: vi.fn(() => ({ db: true })) }));
vi.mock('./utils/retry.js', () => ({
  withRetry: (fn: () => Promise<unknown>) => fn(),
}));
vi.mock('./sources/rne-conseillers-municipaux.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('./sources/rne-conseillers-municipaux.js')
  >()),
  fetchRneConseillersMunicipaux: vi.fn(async () => ({
    rows: [],
    rejected: [],
  })),
}));
vi.mock('./upsert/conseillers-municipaux.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('./upsert/conseillers-municipaux.js')
  >()),
  upsertConseillersMunicipaux: vi.fn(),
}));

import { upsertConseillersMunicipaux } from './upsert/conseillers-municipaux.js';
import { runConseillersMunicipaux } from './run-conseillers-municipaux.js';
import { detectChanges } from './utils/change-detector.js';

// Forme du retour de upsertConseillersMunicipaux, limitée aux compteurs lus
// par le bilan (le reste est à 0).
const counts = (over: Record<string, number>) => ({
  officials: 0,
  mandates: 0,
  mandatesUpdated: 0,
  ended: 0,
  reelected: 0,
  reopened: 0,
  unchanged: 0,
  skipped: 0,
  adjointCreated: 0,
  adjointHistorized: 0,
  adjointReopened: 0,
  adjointUpdated: 0,
  adjointUnchanged: 0,
  adjointEnded: 0,
  adjointSkipped: 0,
  adjointUnknownRank: 0,
  ...over,
});

describe('runConseillersMunicipaux : bilan created / updated', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DATABASE_URL = 'postgres://localhost/test';
  });

  it('range les créations (officials, mandats, adjoints) dans created', async () => {
    vi.mocked(upsertConseillersMunicipaux).mockResolvedValue(
      counts({
        officials: 2,
        mandates: 5,
        mandatesUpdated: 2,
        adjointCreated: 1,
        adjointHistorized: 1,
        adjointReopened: 1,
        adjointUpdated: 1,
        adjointEnded: 1,
      }) as never,
    );

    const [result] = await runConseillersMunicipaux(undefined);

    // created : 2 officials + 3 mandats créés + 2 adjoints créés
    // updated : 2 mandats en place + 3 adjoints réouverts, mis à jour, clos
    expect(result).toMatchObject({ created: 7, updated: 5 });
  });

  it("garde la somme created + updated d'avant (hasChanges inchangé)", async () => {
    vi.mocked(upsertConseillersMunicipaux).mockResolvedValue(
      counts({
        officials: 2,
        mandates: 5,
        mandatesUpdated: 2,
        adjointCreated: 1,
        adjointHistorized: 1,
        adjointReopened: 1,
        adjointUpdated: 1,
        adjointEnded: 1,
      }) as never,
    );

    const results = await runConseillersMunicipaux(undefined);

    // Avant le correctif : created = officials (2), updated = mandats (5) +
    // adjoints touchés (5) = 10. Total 12, comme aujourd'hui.
    expect(detectChanges(results)).toMatchObject({
      hasChanges: true,
      totalCreated: 7,
      totalUpdated: 5,
    });
    expect(results[0].created + results[0].updated).toBe(12);
  });

  it("ne signale aucun changement quand rien n'a été écrit", async () => {
    vi.mocked(upsertConseillersMunicipaux).mockResolvedValue(
      counts({ unchanged: 40 }) as never,
    );

    const results = await runConseillersMunicipaux(undefined);

    expect(detectChanges(results).hasChanges).toBe(false);
  });
});
