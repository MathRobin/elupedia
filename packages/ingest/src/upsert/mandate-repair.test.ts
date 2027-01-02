import { describe, it, expect } from 'vitest';
import {
  checkApplyGuards,
  planHash,
  planMandateRepair,
  type RepairInput,
  type RepairMandateRow,
} from './mandate-repair.js';

// Noms fictifs : aucune donnée réelle dans les tests.
const row = (
  id: string,
  officialId: string,
  type: string,
  startDate: string,
  endDate: string | null,
): RepairMandateRow => ({ id, officialId, type, startDate, endDate });

function input(partial: Partial<RepairInput>): RepairInput {
  return {
    mandates: [],
    mandateCountByOfficial: new Map(),
    referencedMandateIds: new Set(),
    officials: [],
    senatTermsByMatricule: new Map(),
    ...partial,
  };
}

describe('planMandateRepair, plages-doublons', () => {
  it('deletes a zero-length maire mandate when the official keeps another mandate', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'maire', '2026-03-15', '2026-03-15'),
          row('b', 'o1', 'conseiller_municipal', '2020-03-15', null),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations).toHaveLength(1);
    expect(plan.operations[0]).toMatchObject({
      kind: 'delete',
      rule: 'plage-vide',
    });
    expect(plan.intact).toHaveLength(0);
  });

  it('refuses to delete a mandate that is referenced by a decision table', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'maire', '2026-03-15', '2026-03-15'),
          row('b', 'o1', 'maire', '2020-03-15', null),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
        referencedMandateIds: new Set(['a']),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations).toHaveLength(0);
    expect(plan.intact[0]).toMatchObject({ rule: 'plage-vide' });
    expect(plan.intact[0].reason).toContain('mandate_corrections');
  });

  it('refuses to delete the only mandate of an official', () => {
    const plan = planMandateRepair(
      input({
        mandates: [row('a', 'o1', 'maire', '2026-03-15', '2026-03-15')],
        mandateCountByOfficial: new Map([['o1', 1]]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations).toHaveLength(0);
    expect(plan.intact[0].reason).toContain('sans autre mandat');
  });

  it('ignores empty ranges of other types (government mandates have their own circuit)', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'secretaire_etat', '2016-08-01', '2016-08-01'),
          row('b', 'o1', 'depute', '2010-01-01', null),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations).toHaveLength(0);
    expect(plan.intact).toHaveLength(0);
  });

  it('deletes the AN copy of a senate term when the Senate publishes the same term exactly', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('exact', 'o1', 'senateur', '2023-10-04', '2026-09-30'),
          row('an-copy', 'o1', 'senateur', '2023-10-01', '2026-09-30'),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
        officials: [{ id: 'o1', senatId: 'M1', deathDate: null }],
        senatTermsByMatricule: new Map([
          ['M1', [{ start: '2023-10-04', end: '2026-09-30' }]],
        ]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations.map((o) => o.mandate.id)).toEqual(['an-copy']);
    expect(plan.operations[0]).toMatchObject({
      kind: 'delete',
      rule: 'doublon-senat',
    });
  });

  it('keeps a senate row that the Senate publishes exactly', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('s1', 'o1', 'senateur', '2017-10-02', '2023-10-01'),
          row('s2', 'o1', 'senateur', '2017-10-04', '2023-10-01'),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
        officials: [{ id: 'o1', senatId: 'M1', deathDate: null }],
        senatTermsByMatricule: new Map([
          ['M1', [{ start: '2017-10-02', end: '2023-10-01' }]],
        ]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations.map((o) => o.mandate.id)).toEqual(['s2']);
  });

  it('does not touch a senate row whose end differs from every published term', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('exact', 'o1', 'senateur', '2023-10-04', '2026-09-30'),
          row('other', 'o1', 'senateur', '2023-10-01', '2025-09-30'),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
        officials: [{ id: 'o1', senatId: 'M1', deathDate: null }],
        senatTermsByMatricule: new Map([
          ['M1', [{ start: '2023-10-04', end: '2026-09-30' }]],
        ]),
      }),
      ['plages-doublons'],
    );
    expect(plan.operations).toHaveLength(0);
  });

  it('plans nothing once the plan has been applied (idempotence)', () => {
    const before = input({
      mandates: [
        row('a', 'o1', 'maire', '2026-03-15', '2026-03-15'),
        row('b', 'o1', 'maire', '2020-03-15', null),
      ],
      mandateCountByOfficial: new Map([['o1', 2]]),
    });
    const first = planMandateRepair(before, ['plages-doublons']);
    const deleted = new Set(first.operations.map((o) => o.mandate.id));
    const after = input({
      ...before,
      mandates: before.mandates.filter((m) => !deleted.has(m.id)),
      mandateCountByOfficial: new Map([['o1', 1]]),
    });
    expect(
      planMandateRepair(after, ['plages-doublons']).operations,
    ).toHaveLength(0);
  });
});

describe('planMandateRepair, deces', () => {
  it('closes an open mandate at the death date when it started before', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'conseiller_departemental', '2021-07-01', null),
        ],
        mandateCountByOfficial: new Map([['o1', 1]]),
        officials: [{ id: 'o1', senatId: null, deathDate: '2026-12-03' }],
      }),
      ['deces'],
    );
    expect(plan.operations).toEqual([
      expect.objectContaining({
        kind: 'update',
        rule: 'deces',
        endDate: '2026-12-03',
      }),
    ]);
  });

  it('leaves a closed mandate and a living official alone', () => {
    const plan = planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'depute', '2007-06-01', '2010-06-01'),
          row('b', 'o2', 'depute', '2010-06-01', null),
        ],
        officials: [
          { id: 'o1', senatId: null, deathDate: '2027-01-01' },
          { id: 'o2', senatId: null, deathDate: null },
        ],
      }),
      ['deces'],
    );
    expect(plan.operations).toHaveLength(0);
  });

  it('reports, without closing, a mandate that starts after the death', () => {
    const plan = planMandateRepair(
      input({
        mandates: [row('a', 'o1', 'maire', '2027-02-01', null)],
        officials: [{ id: 'o1', senatId: null, deathDate: '2026-12-03' }],
      }),
      ['deces'],
    );
    expect(plan.operations).toHaveLength(0);
    expect(plan.intact[0].rule).toBe('deces');
  });
});

describe('planHash et garde-fous de --apply', () => {
  const plan = () =>
    planMandateRepair(
      input({
        mandates: [
          row('a', 'o1', 'maire', '2026-03-15', '2026-03-15'),
          row('b', 'o1', 'conseiller_municipal', '2020-03-15', null),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
      }),
      ['plages-doublons'],
    );

  it('is stable for the same plan', () => {
    expect(planHash(plan().operations)).toBe(planHash(plan().operations));
  });

  it('changes when the plan changes', () => {
    const other = planMandateRepair(
      input({
        mandates: [
          row('c', 'o1', 'maire', '2026-04-01', '2026-04-01'),
          row('b', 'o1', 'conseiller_municipal', '2020-03-15', null),
        ],
        mandateCountByOfficial: new Map([['o1', 2]]),
      }),
      ['plages-doublons'],
    );
    expect(planHash(other.operations)).not.toBe(planHash(plan().operations));
  });

  it('accepts the plan whose count and hash were read in the dry-run', () => {
    const p = plan();
    expect(() =>
      checkApplyGuards(p, {
        expect: 1,
        expectHash: planHash(p.operations),
      }),
    ).not.toThrow();
  });

  it('refuses when the count differs from --expect', () => {
    const p = plan();
    expect(() =>
      checkApplyGuards(p, { expect: 2, expectHash: planHash(p.operations) }),
    ).toThrow(/--expect vaut 2/);
  });

  it('refuses when the hash differs from --expect-hash', () => {
    const p = plan();
    expect(() =>
      checkApplyGuards(p, { expect: 1, expectHash: '0'.repeat(64) }),
    ).toThrow(/--expect-hash/);
  });
});
