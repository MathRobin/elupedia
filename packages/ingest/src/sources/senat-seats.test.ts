/**
 * Validation de senateurs.json (#511, PR 2) : parseSenateSeats est pure, testée
 * sans réseau. Cas : entrée valide, siège hors bornes, siège non entier,
 * matricule absent, matricule ou siège en double, réponse non tableau.
 */
import { describe, it, expect } from 'vitest';
import { parseSenateSeats, SEAT_MAX, SEAT_MIN } from './senat-seats.js';

describe('parseSenateSeats', () => {
  it('garde les entrées valides et leur place', () => {
    const parsed = parseSenateSeats([
      { matricule: '19591F', siege: 1 },
      { matricule: '21071F', siege: 138 },
    ]);
    expect(parsed.entries).toEqual([
      { matricule: '19591F', seat: 1 },
      { matricule: '21071F', seat: 138 },
    ]);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.total).toBe(2);
  });

  it('rejette un siège hors 1..348', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 0 },
      { matricule: 'B', siege: SEAT_MAX + 1 },
      { matricule: 'C', siege: SEAT_MIN },
    ]);
    expect(parsed.entries.map((e) => e.matricule)).toEqual(['C']);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      `siège hors ${SEAT_MIN}..${SEAT_MAX}`,
      `siège hors ${SEAT_MIN}..${SEAT_MAX}`,
    ]);
  });

  it('rejette un siège non entier ou absent', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 3.5 },
      { matricule: 'B', siege: '12' },
      { matricule: 'C' },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected).toHaveLength(3);
  });

  it('rejette une entrée sans matricule', () => {
    const parsed = parseSenateSeats([
      { siege: 4 },
      { matricule: '  ', siege: 5 },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected.every((r) => r.matricule === null)).toBe(true);
  });

  it('rejette toutes les entrées qui partagent un même siège', () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 7 },
      { matricule: 'B', siege: 7 },
      { matricule: 'C', siege: 8 },
    ]);
    expect(parsed.entries).toEqual([{ matricule: 'C', seat: 8 }]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'siège 7 en double',
      'siège 7 en double',
    ]);
  });

  it("rejette toutes les entrées d'un même matricule", () => {
    const parsed = parseSenateSeats([
      { matricule: 'A', siege: 7 },
      { matricule: 'A', siege: 9 },
    ]);
    expect(parsed.entries).toEqual([]);
    expect(parsed.rejected.map((r) => r.reason)).toEqual([
      'matricule en double',
      'matricule en double',
    ]);
  });

  it("refuse une réponse qui n'est pas un tableau", () => {
    expect(() => parseSenateSeats({ senateurs: [] })).toThrow(/tableau/);
  });
});
