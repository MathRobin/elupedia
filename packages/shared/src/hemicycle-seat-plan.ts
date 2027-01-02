/**
 * Plans de salle des hémicycles, dans un repère commun, pour les vidéos (#795)
 * et le site. Repère : SVG, y croissant vers le bas, tribune en bas du dessin,
 * x croissant vers la droite de l'image (gauche de l'assemblée à gauche, vu du
 * perchoir). Toute conversion d'un plan vers ce repère est faite ici, à un seul
 * endroit : la scène ne connaît pas la chambre, elle lit `layout`.
 *
 * - Assemblée nationale : `hemicycle-seats.json` (582 sièges, numéro officiel
 *   `votes.seat_number`) est déjà dans ce repère : tribune à y maximal, rangs du
 *   fond vers y petit. Aucune conversion.
 * - Sénat : `senate-layout.ts` a sa tribune à y = 0 ; on retourne y (y' = 100 - y).
 *   Le cadrage (viewBox) est celui qui était dessiné avant #795, inchangé.
 *
 * Le site importe directement le JSON de l'Assemblée (`HemicycleChart`, sans
 * passer par ici), mais prend `placeVotesOnSeats` et les coordonnées du Sénat
 * par l'index de `@elupedia/shared`. Ce module n'importe pas cet index.
 *
 * Pièges : un numéro absent du plan n'a pas de coordonnées ; un siège pris par
 * deux votes d'un même scrutin n'est posé pour aucun des deux
 * (`placeVotesOnSeats`). Jamais de place déduite du sens d'un vote.
 *
 * Appelants : packages/shorts/src/script-facts.ts (faits, et donc scène),
 * packages/shorts/src/remotion/timeline.ts (`paintHemicycle`), page
 * packages/site/src/pages/scrutins/[id].astro (garde « aucun siège posé ») et
 * packages/site/src/components/HemicycleChart.tsx (via l'index de @elupedia/shared).
 */

import seatPlan from './hemicycle-seats.json' with { type: 'json' };
import { senateSeatCoordinates } from './senate-layout.js';

export type HemicycleChamber = 'assemblee' | 'senat';

/** Un siège dans le repère commun. */
export interface HemicycleSeatPosition {
  seatNumber: number;
  x: number;
  y: number;
}

/** Plan prêt à dessiner : cadrage et textes propres à la chambre, géométrie commune. */
export interface HemicycleLayout {
  /** viewBox SVG qui contient tous les sièges, avec une marge (rien n'est coupé). */
  viewBox: string;
  seats: HemicycleSeatPosition[];
  /** Nom d'un siège dans les libellés (« siège du député », « place du sénateur »). */
  seatNoun: string;
  /** Mention affichée sous le plan, ou null. */
  caveat: string | null;
  /** Mention affichée quand aucun siège n'est posé pour le scrutin, ou null. */
  unavailableNote: string | null;
}

/** Marge autour des sièges, dans les unités du repère (rayon d'un siège ≈ 1,9). */
const FRAME_MARGIN = 6;

const cache = new Map<HemicycleChamber, HemicycleLayout>();

/** Plan d'une chambre dans le repère commun ; calculé une fois, puis mis en cache. */
export function hemicycleLayout(chamber: HemicycleChamber): HemicycleLayout {
  const cached = cache.get(chamber);
  if (cached) return cached;
  const layout = chamber === 'senat' ? senateLayout() : assemblyLayout();
  cache.set(chamber, layout);
  return layout;
}

function assemblyLayout(): HemicycleLayout {
  const seats = Object.entries(seatPlan as Record<string, number[]>)
    .map(([n, [x, y]]) => ({ seatNumber: Number(n), x, y }))
    .sort((a, b) => a.seatNumber - b.seatNumber);
  const xs = seats.map((s) => s.x);
  const ys = seats.map((s) => s.y);
  const minX = Math.min(...xs) - FRAME_MARGIN;
  const minY = Math.min(...ys) - FRAME_MARGIN;
  const width = Math.max(...xs) - Math.min(...xs) + 2 * FRAME_MARGIN;
  const height = Math.max(...ys) - Math.min(...ys) + 2 * FRAME_MARGIN;
  return {
    viewBox: [minX, minY, width, height].map((v) => round(v)).join(' '),
    seats,
    seatNoun: 'siège du député',
    caveat: null,
    unavailableNote: 'Les places ne sont pas disponibles pour ce scrutin.',
  };
}

function senateLayout(): HemicycleLayout {
  const seats = [...senateSeatCoordinates()]
    .map(([seatNumber, [x, y]]) => ({ seatNumber, x, y: 100 - y }))
    .sort((a, b) => a.seatNumber - b.seatNumber);
  return {
    viewBox: '-102 -8 204 112',
    seats,
    seatNoun: 'place du sénateur',
    caveat: 'Places selon le plan du Sénat, dessin simplifié',
    unavailableNote: 'Les places ne sont pas disponibles pour ce scrutin.',
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Répartit des votes (un par votant) entre sièges posés et votes non placés.
 * Un vote est non placé si son siège est absent, n'est pas dans le plan
 * (`coords.has`), ou s'il est partagé avec un autre vote du même scrutin : dans
 * ce cas aucun des deux n'est posé (jamais d'ordre d'arrivée pour trancher).
 */
export function placeVotesOnSeats<T extends { seatNumber: number | null }>(
  items: readonly T[],
  coords: { has(seatNumber: number): boolean },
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
