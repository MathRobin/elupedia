/**
 * Plan de salle de l'Assemblée nationale : coordonnées des 582 sièges, par
 * numéro officiel (`votes.seat_number`, 17e législature). Consommé par le site
 * (`HemicycleChart`, via un import direct du JSON) et par les vidéos
 * (`script-facts.ts`, scène hémicycle). Ce fichier ne porte que le plan et la
 * pose d'un vote sur son siège ; il n'importe pas l'index de `@elupedia/shared`.
 *
 * Repère : x centré sur 0, y croissant en s'éloignant de la tribune (y petit
 * = près du perchoir, voir `hemicycle-seats.json`). Les vidéos dessinent
 * `100 - y` pour tribune en bas ; le site dessine y tel quel.
 *
 * Pièges : un numéro absent du plan n'a pas de coordonnées, et un siège
 * occupé par deux votes d'un même scrutin n'est posé pour aucun des deux
 * (`placeVotesOnSeats`). Ce module ne déduit jamais une place du sens d'un vote.
 *
 * Appelants : packages/shorts/src/script-facts.ts (faits), packages/site
 * (`HemicycleChart.tsx`, import direct du JSON).
 */

import seatPlan from './hemicycle-seats.json' with { type: 'json' };

let cached: ReadonlyMap<number, [number, number]> | null = null;

/** Coordonnées [x, y] par numéro de siège de l'Assemblée. Calculé une fois, puis mis en cache. */
export function assemblySeatCoordinates(): ReadonlyMap<
  number,
  [number, number]
> {
  if (cached) return cached;
  cached = new Map(
    Object.entries(seatPlan as Record<string, number[]>).map(
      ([n, [x, y]]): [number, [number, number]] => [Number(n), [x, y]],
    ),
  );
  return cached;
}

/**
 * Répartit des votes (un par votant) entre sièges posés et votes non placés.
 * Un vote est non placé si son siège est absent, n'est pas dans `coords`, ou
 * s'il est déjà pris par un autre vote du même scrutin. Pur, testable.
 */
export function placeVotesOnSeats<T extends { seatNumber: number | null }>(
  items: readonly T[],
  coords: ReadonlyMap<number, unknown>,
): { placed: Map<number, T>; unplaced: T[] } {
  const placed = new Map<number, T>();
  const unplaced: T[] = [];
  for (const item of items) {
    const seat = item.seatNumber;
    if (seat == null || !coords.has(seat) || placed.has(seat)) {
      unplaced.push(item);
    } else {
      placed.set(seat, item);
    }
  }
  return { placed, unplaced };
}
