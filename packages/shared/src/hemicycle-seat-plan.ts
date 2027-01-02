/**
 * Plan de salle de l'Assemblée nationale : coordonnées des 582 sièges, par
 * numéro officiel (`votes.seat_number`, 17e législature), et règle de pose
 * commune aux deux chambres. Consommé par le site (`HemicycleChart`, via un
 * import direct du JSON) et par les vidéos (`script-facts.ts`, scène
 * hémicycle). Ce fichier ne porte que le plan et la
 * pose d'un vote sur son siège ; il n'importe pas l'index de `@elupedia/shared`.
 *
 * Repère : x centré sur 0, y croissant en s'éloignant de la tribune (y petit
 * = près du perchoir, voir `hemicycle-seats.json`). Les vidéos dessinent
 * `100 - y` pour tribune en bas ; le site dessine y tel quel.
 *
 * Pièges : un numéro absent du plan n'a pas de coordonnées, et un siège
 * occupé par deux votes d'un même scrutin n'est posé pour aucun des deux
 * (`placeVotesOnSeats`). Ce module ne déduit jamais une place du sens d'un vote.
 * Le Sénat utilise la même règle avec son plan (`senate-layout.ts`).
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
 * Règle commune au Sénat et à l'Assemblée : un vote est non placé si son siège
 * est absent, s'il n'est pas dans `coords` (plan de la chambre), ou si son
 * siège apparaît plus d'une fois dans le scrutin. Dans ce dernier cas, les
 * deux votes sont non placés : on ne choisit pas un vainqueur, et on ne
 * déduit jamais une place du sens du vote. Pur, testable.
 */
export function placeVotesOnSeats<T extends { seatNumber: number | null }>(
  items: readonly T[],
  coords: ReadonlyMap<number, unknown>,
): { placed: Map<number, T>; unplaced: T[] } {
  const count = new Map<number, number>();
  for (const item of items) {
    if (item.seatNumber != null) {
      count.set(item.seatNumber, (count.get(item.seatNumber) ?? 0) + 1);
    }
  }
  const placed = new Map<number, T>();
  const unplaced: T[] = [];
  for (const item of items) {
    const seat = item.seatNumber;
    if (seat == null || !coords.has(seat) || count.get(seat) !== 1) {
      unplaced.push(item);
    } else {
      placed.set(seat, item);
    }
  }
  return { placed, unplaced };
}
