import { describe, it, expect } from 'vitest';
import { planAnFullRestores, type DualOfficialRow } from './an-full-restore.js';

const AN_JSON = { uid: 'PA720001', acteur: { mandats: { mandat: [] } } };
const SENAT_JSON = { Matricule: '12345', Etat: 'Actif' };

function row(overrides: Partial<DualOfficialRow>): DualOfficialRow {
  return {
    officialId: 'official-1',
    firstName: 'Françoise',
    lastName: 'Gatel',
    anId: 'PA720001',
    senatId: '12345',
    full: SENAT_JSON,
    anRaw: AN_JSON,
    hasAnProvenance: true,
    ...overrides,
  };
}

describe('planAnFullRestores (#486)', () => {
  it("restaure full depuis la provenance AN quand le JSON Sénat l'a remplacé", () => {
    const plan = planAnFullRestores([row({})]);

    expect(plan.restores).toEqual([
      {
        officialId: 'official-1',
        label: 'Françoise Gatel',
        anId: 'PA720001',
        senatId: '12345',
        anRaw: AN_JSON,
      },
    ]);
    expect(plan.unchanged).toBe(0);
    expect(plan.skipped).toEqual([]);
  });

  it('ne réécrit pas une fiche déjà conforme, même si les clés sont dans un autre ordre', () => {
    const plan = planAnFullRestores([
      row({
        full: { uid: 'PA720001', acteur: { mandats: { mandat: [] } } },
        anRaw: { acteur: { mandats: { mandat: [] } }, uid: 'PA720001' },
      }),
    ]);

    expect(plan.restores).toEqual([]);
    expect(plan.unchanged).toBe(1);
  });

  it('ne touche pas une fiche sans provenance AN ni raw_data', () => {
    const plan = planAnFullRestores([
      row({ hasAnProvenance: false, anRaw: null }),
      row({ officialId: 'official-2', hasAnProvenance: true, anRaw: null }),
    ]);

    expect(plan.restores).toEqual([]);
    expect(plan.skipped.map((s) => s.officialId)).toEqual([
      'official-1',
      'official-2',
    ]);
  });

  it('liste chaque cas une seule fois sur un lot mixte', () => {
    const plan = planAnFullRestores([
      row({ officialId: 'a' }),
      row({ officialId: 'b', full: AN_JSON }),
      row({ officialId: 'c', hasAnProvenance: false, anRaw: null }),
    ]);

    expect(plan.restores.map((r) => r.officialId)).toEqual(['a']);
    expect(plan.unchanged).toBe(1);
    expect(plan.skipped.map((s) => s.officialId)).toEqual(['c']);
  });
});

describe('applyAnFullRestores (#486)', () => {
  it('écrit full = JSON AN pour chaque fiche du plan, sans toucher aux autres colonnes', async () => {
    const calls: { set: Record<string, unknown>; where: unknown }[] = [];
    const db = {
      update: () => ({
        set: (set: Record<string, unknown>) => ({
          where: (where: unknown) => {
            calls.push({ set, where });
            return Promise.resolve();
          },
        }),
      }),
    };
    const { applyAnFullRestores } = await import('./an-full-restore.js');

    const written = await applyAnFullRestores(db as never, [
      {
        officialId: 'official-1',
        label: 'Françoise Gatel',
        anId: 'PA720001',
        senatId: '12345',
        anRaw: AN_JSON,
      },
    ]);

    expect(written).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].set).toMatchObject({ full: AN_JSON });
    expect(Object.keys(calls[0].set).sort()).toEqual(['full', 'updatedAt']);
  });
});
