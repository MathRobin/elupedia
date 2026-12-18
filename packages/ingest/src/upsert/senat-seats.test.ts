/**
 * diffSeats (#511, PR 2) : calcul pur du plan d'écriture de senate_seats.
 * Garantit qu'aucun siège n'est tenu deux fois pendant l'application (suppression
 * avant insertion) et que l'exécution est idempotente (un second plan est vide).
 */
import { describe, it, expect } from 'vitest';
import { diffSeats } from './senat-seats.js';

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
