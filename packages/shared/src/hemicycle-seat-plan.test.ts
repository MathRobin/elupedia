import { describe, it, expect } from 'vitest';
import seatPlan from './hemicycle-seats.json' with { type: 'json' };
import { senateSeatCoordinates } from './senate-layout.js';
import {
  hemicycleLayout,
  placeVotesOnSeats,
  type HemicycleChamber,
} from './hemicycle-seat-plan.js';

/**
 * Orientation (#795) : tribune en bas du dessin (y max), rangs du fond au-dessus
 * du premier rang, extrémités des rangs dans la moitié basse, x non inversé.
 * Ces tests échouent si on réinverse y dans `hemicycle-seat-plan.ts`.
 */
/** Plan brut de la chambre (repère d'origine, avant conversion). */
function rawPlan(chamber: HemicycleChamber): Map<number, [number, number]> {
  if (chamber === 'senat') return new Map(senateSeatCoordinates());
  return new Map(
    Object.entries(seatPlan as Record<string, [number, number]>).map(
      ([n, xy]) => [Number(n), xy],
    ),
  );
}

/**
 * Tribune dans le repère d'origine : Assemblée, bas du plan (y maximal) ;
 * Sénat, origine (y = 0). Les rangs sont repérés par leur distance à cette
 * tribune dans le plan brut, puis on regarde leur position dans le dessin : si
 * la conversion est fausse, le test échoue.
 */
function frame(chamber: HemicycleChamber) {
  const raw = rawPlan(chamber);
  const rawYs = [...raw.values()].map(([, y]) => y);
  const tribune = { x: 0, y: chamber === 'senat' ? 0 : Math.max(...rawYs) };
  const rawDist = (n: number) => {
    const [x, y] = raw.get(n)!;
    return Math.hypot(x - tribune.x, y - tribune.y);
  };
  const { seats } = hemicycleLayout(chamber);
  const ys = seats.map((s) => s.y);
  return { seats, minY: Math.min(...ys), maxY: Math.max(...ys), rawDist };
}

describe.each<HemicycleChamber>(['assemblee', 'senat'])(
  'orientation du plan (%s)',
  (chamber) => {
    it('au centre, le premier rang est sous le rang du fond', () => {
      const { seats, rawDist } = frame(chamber);
      const centre = seats.filter((s) => Math.abs(s.x) <= 4);
      expect(centre.length).toBeGreaterThan(0);
      const front = centre.reduce((a, b) =>
        rawDist(b.seatNumber) < rawDist(a.seatNumber) ? b : a,
      );
      const back = centre.reduce((a, b) =>
        rawDist(b.seatNumber) > rawDist(a.seatNumber) ? b : a,
      );
      expect(back.y).toBeLessThan(front.y);
    });

    it('les extrémités des rangs sont dans la moitié basse du dessin', () => {
      const { seats, minY, maxY } = frame(chamber);
      const middle = (minY + maxY) / 2;
      const ends = [...seats]
        .sort((a, b) => Math.abs(b.x) - Math.abs(a.x))
        .slice(0, 4);
      for (const end of ends) expect(end.y).toBeGreaterThan(middle);
    });

    it('les sièges gardent leur x du plan (gauche à gauche, rien n’est miroité)', () => {
      const { seats } = hemicycleLayout(chamber);
      const planX = new Map<number, number>();
      if (chamber === 'assemblee') {
        for (const [n, [x]] of Object.entries(
          seatPlan as Record<string, number[]>,
        )) {
          planX.set(Number(n), x);
        }
      } else {
        for (const [n, [x]] of senateSeatCoordinates()) planX.set(n, x);
      }
      for (const s of seats) expect(s.x).toBe(planX.get(s.seatNumber));
    });

    it('le cadrage contient tous les sièges', () => {
      const { seats } = hemicycleLayout(chamber);
      const [vx, vy, vw, vh] = hemicycleLayout(chamber)
        .viewBox.split(' ')
        .map(Number);
      for (const s of seats) {
        expect(s.x).toBeGreaterThanOrEqual(vx + 1.9);
        expect(s.x).toBeLessThanOrEqual(vx + vw - 1.9);
        expect(s.y).toBeGreaterThanOrEqual(vy + 1.9);
        expect(s.y).toBeLessThanOrEqual(vy + vh - 1.9);
      }
    });
  },
);

describe('placeVotesOnSeats', () => {
  it('ne pose pas un numéro absent du plan ni un siège partagé', () => {
    const coords = new Set([1, 2]);
    const { placed, unplaced } = placeVotesOnSeats(
      [
        { seatNumber: 1, p: 'for' },
        { seatNumber: 1, p: 'against' },
        { seatNumber: 2, p: 'for' },
        { seatNumber: 9, p: 'for' },
        { seatNumber: null, p: 'for' },
      ],
      coords,
    );
    // Le siège 1 apparaît deux fois : aucun des deux n'est posé.
    expect([...placed.keys()]).toEqual([2]);
    expect(unplaced).toHaveLength(4);
  });
});

describe('placeVotesOnSeats (#797, Sénat et Assemblée)', () => {
  const coords = new Set([1, 2, 7, 8]);

  it('place les votes sur leur siège et compte à part ceux sans siège connu', () => {
    const { placed, unplaced } = placeVotesOnSeats(
      [
        { id: 'a', seatNumber: 1 },
        { id: 'b', seatNumber: 2 },
        { id: 'c', seatNumber: null },
      ],
      coords,
    );
    expect([...placed.keys()].sort((x, y) => x - y)).toEqual([1, 2]);
    expect(unplaced.map((u) => u.id)).toEqual(['c']);
  });

  it('met à part les deux votes d’un siège en double, et un numéro hors plan', () => {
    const { placed, unplaced } = placeVotesOnSeats(
      [
        { id: 'a', seatNumber: 0 },
        { id: 'b', seatNumber: 7 },
        { id: 'c', seatNumber: 7 },
        { id: 'd', seatNumber: 8 },
      ],
      coords,
    );
    expect([...placed.keys()]).toEqual([8]);
    expect(unplaced.map((u) => u.id)).toEqual(['a', 'b', 'c']);
  });
});
