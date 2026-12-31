/**
 * Tests du bilan (created / updated) de run-conseillers-{arr,dep,fde,reg}.ts :
 * source et upsert mockés, aucune base ni réseau. Vérifie que les officials et
 * mandats créés vont dans `created`, que les mandats mis à jour en place vont
 * dans `updated`, et que hasChanges (somme created + updated) garde sa valeur
 * d'avant dans les quatre cas : création seule, mise à jour seule, fin seule, rien.
 */
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@elupedia/shared', () => ({ createDb: vi.fn(() => ({ db: true })) }));
vi.mock('./utils/retry.js', () => ({
  withRetry: (fn: () => Promise<unknown>) => fn(),
}));
vi.mock('./sources/rne-conseillers-arr.js', () => ({
  fetchRneConseillersArr: vi.fn(async () => []),
}));
vi.mock('./sources/rne-conseillers-dep.js', () => ({
  fetchRneConseillersDep: vi.fn(async () => []),
}));
vi.mock('./sources/rne-conseillers-fde.js', () => ({
  fetchRneConseillersFde: vi.fn(async () => []),
}));
vi.mock('./sources/rne-conseillers-reg.js', () => ({
  fetchRneConseillersReg: vi.fn(async () => []),
}));
vi.mock('./upsert/conseillers-arr.js', () => ({
  upsertConseillersArr: vi.fn(),
}));
vi.mock('./upsert/conseillers-dep.js', () => ({
  upsertConseillersDep: vi.fn(),
}));
vi.mock('./upsert/conseillers-fde.js', () => ({
  upsertConseillersFde: vi.fn(),
}));
vi.mock('./upsert/conseillers-reg.js', () => ({
  upsertConseillersReg: vi.fn(),
}));

import { upsertConseillersArr } from './upsert/conseillers-arr.js';
import { upsertConseillersDep } from './upsert/conseillers-dep.js';
import { upsertConseillersFde } from './upsert/conseillers-fde.js';
import { upsertConseillersReg } from './upsert/conseillers-reg.js';
import { runConseillersArr } from './run-conseillers-arr.js';
import { runConseillersDep } from './run-conseillers-dep.js';
import { runConseillersFde } from './run-conseillers-fde.js';
import { runConseillersReg } from './run-conseillers-reg.js';
import { detectChanges } from './utils/change-detector.js';

const emptySummary = {
  officials: 0,
  mandates: 0,
  mandatesUpdated: 0,
  ended: 0,
  replaced: 0,
  skipped: 0,
};

const cases = [
  {
    step: 'conseillers-arr',
    run: runConseillersArr,
    upsert: upsertConseillersArr as unknown as Mock,
  },
  {
    step: 'conseillers-dep',
    run: runConseillersDep,
    upsert: upsertConseillersDep as unknown as Mock,
  },
  {
    step: 'conseillers-fde',
    run: runConseillersFde,
    upsert: upsertConseillersFde as unknown as Mock,
  },
  {
    step: 'conseillers-reg',
    run: runConseillersReg,
    upsert: upsertConseillersReg as unknown as Mock,
  },
];

describe.each(cases)(
  '$step : bilan created / updated',
  ({ step, run, upsert }) => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('range officials et mandats créés dans created, mises à jour en place dans updated', async () => {
      upsert.mockResolvedValue({
        ...emptySummary,
        officials: 2,
        mandates: 5,
        mandatesUpdated: 2,
        ended: 1,
      });

      const [result] = await run(new Set([step]));

      // created : 2 officials + 3 mandats créés ; updated : 2 mandats en place.
      expect(result).toMatchObject({ source: step, created: 5, updated: 2 });
    });

    it('création seule : hasChanges vrai', async () => {
      upsert.mockResolvedValue({ ...emptySummary, mandates: 1 });

      const results = await run(new Set([step]));

      expect(detectChanges(results)).toMatchObject({
        hasChanges: true,
        totalCreated: 1,
        totalUpdated: 0,
      });
    });

    it('mise à jour en place seule : hasChanges vrai', async () => {
      upsert.mockResolvedValue({
        ...emptySummary,
        mandates: 1,
        mandatesUpdated: 1,
      });

      const results = await run(new Set([step]));

      expect(detectChanges(results)).toMatchObject({
        hasChanges: true,
        totalCreated: 0,
        totalUpdated: 1,
      });
    });

    it('fin de mandat seule : hasChanges faux, comme avant', async () => {
      upsert.mockResolvedValue({ ...emptySummary, ended: 1 });

      const results = await run(new Set([step]));

      expect(detectChanges(results).hasChanges).toBe(false);
    });

    it("rien d'écrit : hasChanges faux", async () => {
      upsert.mockResolvedValue({ ...emptySummary });

      const results = await run(new Set([step]));

      expect(detectChanges(results).hasChanges).toBe(false);
    });
  },
);
