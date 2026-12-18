/**
 * Tests de la disposition des sièges du Sénat : 348 numéros uniques de 1 à
 * 348, coordonnées dans le demi-plan supérieur, gauche → droite cohérent
 * avec la numérotation par rang, et pas de recouvrement entre sièges.
 */
import { describe, it, expect } from 'vitest';
import {
  SENATE_LAYOUT,
  SENATE_SEATS_TOTAL,
  senateSeatCoordinates,
  placeSenateVotes,
  senateSeatsApply,
} from './senate-layout.js';
import { SENATE_SEAT_COUNT } from './schema/senate-seats.js';

describe('SENATE_LAYOUT', () => {
  const numbers = SENATE_LAYOUT.flat(2).filter((n) => n > 0);

  it('couvre exactement les sièges 1 à 348, sans doublon', () => {
    expect(SENATE_SEATS_TOTAL).toBe(SENATE_SEAT_COUNT);
    expect(numbers).toHaveLength(348);
    expect(new Set(numbers).size).toBe(348);
    expect(Math.min(...numbers)).toBe(1);
    expect(Math.max(...numbers)).toBe(348);
  });

  it('porte le siège 16 (écrit « 15 » deux fois dans la source tierce)', () => {
    expect(numbers.filter((n) => n === 15)).toHaveLength(1);
    expect(numbers).toContain(16);
    expect(SENATE_LAYOUT[1][0].slice(0, 4)).toEqual([14, 15, 16, 17]);
  });

  it('numérote les sièges dans l’ordre de lecture (rang, bloc, place)', () => {
    const sorted = [...numbers].sort((a, b) => a - b);
    expect(numbers).toEqual(sorted);
  });
});

describe('senateSeatCoordinates', () => {
  const coords = senateSeatCoordinates();

  it('donne des coordonnées aux 348 sièges, pas à un numéro inconnu', () => {
    expect(coords.size).toBe(348);
    expect(coords.has(0)).toBe(false);
    expect(coords.has(349)).toBe(false);
    for (let n = 1; n <= 348; n++) expect(coords.has(n)).toBe(true);
  });

  it('reste dans le demi-plan supérieur, rayon 34 à 95', () => {
    for (const [x, y] of coords.values()) {
      expect(y).toBeGreaterThanOrEqual(-0.001);
      const radius = Math.hypot(x, y);
      expect(radius).toBeGreaterThanOrEqual(33.99);
      expect(radius).toBeLessThanOrEqual(95.01);
    }
  });

  it('place les premiers sièges de chaque rang à gauche et les derniers à droite', () => {
    for (const row of SENATE_LAYOUT) {
      const seats = row.flat().filter((n) => n > 0);
      const first = coords.get(seats[0])!;
      const last = coords.get(seats[seats.length - 1])!;
      expect(first[0]).toBeLessThan(0);
      expect(last[0]).toBeGreaterThan(0);
    }
  });

  it('ne superpose aucun siège (distance minimale supérieure au diamètre d’un point)', () => {
    const pts = [...coords.values()];
    let min = Infinity;
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        min = Math.min(
          min,
          Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]),
        );
    expect(min).toBeGreaterThan(3.2);
  });

  it('laisse six emplacements vides à gauche du premier rang avant le siège 1', () => {
    const [x] = coords.get(1)!;
    // Rang 0 : 6 emplacements sans siège, puis le siège 1 (à gauche du centre).
    expect(x).toBeLessThan(-10);
    expect(x).toBeGreaterThan(-30);
  });
});

describe('placeSenateVotes', () => {
  it('place les votes sur leur siège et compte à part ceux sans siège connu', () => {
    const { placed, unplaced } = placeSenateVotes([
      { id: 'a', seatNumber: 12 },
      { id: 'b', seatNumber: 340 },
      { id: 'c', seatNumber: null },
    ]);
    expect([...placed.keys()].sort((x, y) => x - y)).toEqual([12, 340]);
    expect(placed.get(12)?.id).toBe('a');
    expect(unplaced.map((u) => u.id)).toEqual(['c']);
  });

  it('refuse un numéro hors salle et un siège pris deux fois, sans rien déduire', () => {
    const { placed, unplaced } = placeSenateVotes([
      { id: 'a', seatNumber: 0 },
      { id: 'b', seatNumber: 349 },
      { id: 'c', seatNumber: 7 },
      { id: 'd', seatNumber: 7 },
    ]);
    expect([...placed.keys()]).toEqual([7]);
    expect(placed.get(7)?.id).toBe('c');
    expect(unplaced.map((u) => u.id)).toEqual(['a', 'b', 'd']);
  });

  it('ne place rien sans données de siège (table vide)', () => {
    const { placed, unplaced } = placeSenateVotes([
      { seatNumber: null },
      { seatNumber: null },
    ]);
    expect(placed.size).toBe(0);
    expect(unplaced).toHaveLength(2);
  });
});

describe('senateSeatsApply', () => {
  it('refuse les scrutins d’avant le renouvellement de 2026, accepte ceux d’après', () => {
    expect(senateSeatsApply('2025-10-09')).toBe(false);
    expect(senateSeatsApply('2026-09-30')).toBe(false);
    expect(senateSeatsApply('2026-10-01')).toBe(true);
    expect(senateSeatsApply('2026-12-10')).toBe(true);
  });
});
