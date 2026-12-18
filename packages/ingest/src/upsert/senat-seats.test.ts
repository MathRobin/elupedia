/**
 * diffSeats (#511, PR 2) : calcul pur du plan d'écriture de senate_seats.
 * Garantit qu'aucun siège n'est tenu deux fois pendant l'application (suppression
 * avant insertion) et que l'exécution est idempotente (un second plan est vide).
 */
import { describe, it, expect } from 'vitest';
import { officials } from '@elupedia/shared';
import {
  applySenateSeats,
  blockingProblem,
  diffSeats,
  largeChangeProblem,
  MIN_ATTACHED,
  planSenateSeats,
  type SenatSeatsReport,
} from './senat-seats.js';
import type { ParsedSenatSeats } from '../sources/senat-seats.js';

describe('diffSeats', () => {
  it("ne fait rien quand l'état est déjà à jour (idempotence)", () => {
    const state = [
      { officialId: 'a', seatNumber: 1 },
      { officialId: 'b', seatNumber: 2 },
    ];
    expect(diffSeats(state, state)).toEqual({
      toDelete: [],
      toInsert: [],
      unchanged: 2,
    });
  });

  it('insère une place nouvelle', () => {
    expect(diffSeats([], [{ officialId: 'a', seatNumber: 1 }])).toEqual({
      toDelete: [],
      toInsert: [{ officialId: 'a', seatNumber: 1 }],
      unchanged: 0,
    });
  });

  it("supprime la place d'une fiche absente du relevé", () => {
    const plan = diffSeats([{ officialId: 'a', seatNumber: 1 }], []);
    expect(plan.toDelete).toEqual(['a']);
    expect(plan.toInsert).toEqual([]);
  });

  it('supprime puis réinsère une place qui change, sans doublon de siège', () => {
    const plan = diffSeats(
      [
        { officialId: 'a', seatNumber: 5 },
        { officialId: 'b', seatNumber: 6 },
      ],
      [
        { officialId: 'a', seatNumber: 6 },
        { officialId: 'b', seatNumber: 5 },
      ],
    );
    expect(plan.toDelete.sort()).toEqual(['a', 'b']);
    expect(plan.toInsert.map((r) => r.officialId).sort()).toEqual(['a', 'b']);
    expect(plan.unchanged).toBe(0);
  });

  it('ne laisse aucun siège occupé par deux fiches après application', () => {
    const current = [{ officialId: 'a', seatNumber: 5 }];
    const desired = [{ officialId: 'b', seatNumber: 5 }];
    const plan = diffSeats(current, desired);
    const after = new Map<number, string>();
    for (const c of current) {
      if (!plan.toDelete.includes(c.officialId))
        after.set(c.seatNumber, c.officialId);
    }
    for (const r of plan.toInsert) {
      expect(after.has(r.seatNumber)).toBe(false);
      after.set(r.seatNumber, r.officialId);
    }
    expect(after.get(5)).toBe('b');
  });
});

/** Faux client : lectures sur officials / senate_seats, écritures journalisées dans l'ordre. */
function fakeDb(opts: {
  officials?: { id: string; senatId: string | null }[];
  current?: { officialId: string; seatNumber: number }[];
}) {
  const writes: string[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === officials ? (opts.officials ?? []) : (opts.current ?? []);
        return Object.assign(Promise.resolve(rows), {
          where: () => Promise.resolve(rows),
        });
      },
    }),
    delete: () => ({
      where: async () => {
        writes.push('delete');
      },
    }),
    insert: () => ({
      values: async () => {
        writes.push('insert');
      },
    }),
  };
  return { db: db as unknown as Parameters<typeof planSenateSeats>[0], writes };
}

const senators = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    matricule: `M${i + 1}`,
    seat: i + 1,
  }));
const parsedOf = (
  entries: { matricule: string; seat: number }[],
): ParsedSenatSeats => ({
  entries,
  rejected: [],
  total: entries.length,
});

describe('planSenateSeats', () => {
  it('rattache par senat_id, en ignorant les espaces autour du matricule', async () => {
    const { db } = fakeDb({
      officials: [{ id: 'o1', senatId: ' M1 ' }],
    });
    const { report } = await planSenateSeats(
      db,
      parsedOf([{ matricule: 'M1', seat: 1 }]),
    );
    expect(report.attached).toBe(1);
    expect(report.unattached).toBe(0);
  });

  it('compte sans fiche comme non rattaché, sans écrire', async () => {
    const { db, writes } = fakeDb({ officials: [] });
    const { report } = await planSenateSeats(db, parsedOf(senators(3)));
    expect(report.unattached).toBe(3);
    expect(report.inserted).toBe(0);
    expect(writes).toEqual([]);
  });

  it('aucun senat_id : rien rattaché, et le garde-fou bloque', async () => {
    const { db } = fakeDb({ officials: [{ id: 'o1', senatId: null }] });
    const { report } = await planSenateSeats(db, parsedOf(senators(348)));
    expect(report.attached).toBe(0);
    expect(blockingProblem(report)).toMatch(/abandon sans écriture/);
  });
});

describe('applySenateSeats', () => {
  it('supprime avant d’insérer', async () => {
    const { db, writes } = fakeDb({});
    await applySenateSeats(
      db,
      {
        toDelete: ['a'],
        toInsert: [{ officialId: 'b', seatNumber: 5 }],
        unchanged: 0,
      },
      new Date(0),
    );
    expect(writes).toEqual(['delete', 'insert']);
  });

  it('n’écrit rien quand le plan est vide', async () => {
    const { db, writes } = fakeDb({});
    await applySenateSeats(
      db,
      { toDelete: [], toInsert: [], unchanged: 348 },
      new Date(0),
    );
    expect(writes).toEqual([]);
  });
});

function report(overrides: Partial<SenatSeatsReport>): SenatSeatsReport {
  return {
    current: 348,
    valid: 348,
    rejected: 0,
    attached: 348,
    unattached: 0,
    deleted: 0,
    inserted: 0,
    unchanged: 348,
    ...overrides,
  };
}

describe('garde-fous', () => {
  it('bloque sous MIN_ATTACHED rattachements, sans dérogation', () => {
    expect(
      blockingProblem(report({ attached: MIN_ATTACHED - 1 })),
    ).not.toBeNull();
    expect(blockingProblem(report({ attached: MIN_ATTACHED }))).toBeNull();
  });

  it('signale un changement massif (plus de 20 et plus de 10 %)', () => {
    expect(
      largeChangeProblem(report({ current: 100, deleted: 25 })),
    ).not.toBeNull();
    expect(
      largeChangeProblem(report({ current: 348, deleted: 170 })),
    ).not.toBeNull();
  });

  it('laisse passer les petits changements (20 ou moins, ou moins de 10 %)', () => {
    expect(largeChangeProblem(report({ current: 10, deleted: 5 }))).toBeNull();
    expect(
      largeChangeProblem(report({ current: 348, deleted: 20 })),
    ).toBeNull();
    expect(
      largeChangeProblem(report({ current: 300, deleted: 25 })),
    ).toBeNull();
  });
});
