/**
 * Tests de la pose des votes sur leur siège (`placeVotesOnSeats`), règle
 * commune au Sénat et à l'Assemblée (#797) : un siège en double met les deux
 * votes à part, un numéro hors plan aussi, rien n'est déduit du sens du vote.
 */
import { describe, it, expect } from 'vitest';
import { placeVotesOnSeats } from './hemicycle-seat-plan.js';
import { senateSeatCoordinates } from './senate-layout.js';

describe('placeVotesOnSeats', () => {
  const coords = senateSeatCoordinates();

  it('place les votes sur leur siège et compte à part ceux sans siège connu', () => {
    const { placed, unplaced } = placeVotesOnSeats(
      [
        { id: 'a', seatNumber: 12 },
        { id: 'b', seatNumber: 340 },
        { id: 'c', seatNumber: null },
      ],
      coords,
    );
    expect([...placed.keys()].sort((x, y) => x - y)).toEqual([12, 340]);
    expect(placed.get(12)?.id).toBe('a');
    expect(unplaced.map((u) => u.id)).toEqual(['c']);
  });

  it('refuse un numéro hors plan, et met à part les deux votes d’un siège en double', () => {
    const { placed, unplaced } = placeVotesOnSeats(
      [
        { id: 'a', seatNumber: 0 },
        { id: 'b', seatNumber: 349 },
        { id: 'c', seatNumber: 7 },
        { id: 'd', seatNumber: 7 },
        { id: 'e', seatNumber: 8 },
      ],
      coords,
    );
    expect([...placed.keys()]).toEqual([8]);
    expect(placed.get(8)?.id).toBe('e');
    expect(unplaced.map((u) => u.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ne place rien sans données de siège', () => {
    const { placed, unplaced } = placeVotesOnSeats(
      [{ seatNumber: null }, { seatNumber: null }],
      coords,
    );
    expect(placed.size).toBe(0);
    expect(unplaced).toHaveLength(2);
  });
});
