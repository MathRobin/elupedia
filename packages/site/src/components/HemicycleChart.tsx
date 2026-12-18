/**
 * Hémicycle en SVG : un point par votant, coloré selon sa position
 * (pour / contre / abstention / absent), avec info-bulle au survol et légende.
 *
 * Rendu sur `pages/scrutins/[id].astro` avec `client:load` (info-bulle
 * interactive). Trois modes de placement :
 * - Sénat (`chamber="senat"`, ticket #511) : les 348 sièges de la salle
 *   (`senateSeatCoordinates` de `@elupedia/shared`), chaque vote sur la place
 *   de son sénateur (`senate_seats`). Un vote sans place connue n'est jamais
 *   posé : il est compté à part (« N votes non placés ») et les sièges sans
 *   vote sont dessinés en creux ;
 * - plan de salle réel de l'Assemblée nationale (`lib/hemicycle-seats.json`)
 *   dès qu'au moins un votant a un `seatNumber` connu ; les votants sans
 *   siège connu sont alors posés sur les sièges restés libres, et les
 *   sièges vides dessinés en creux ;
 * - disposition générique (`generateHemicycleSeats`) sinon (Parlement
 *   européen), où l'ordre des points suit l'ordre de `seats`.
 *
 * Les viewBox de l'AN et du Sénat sont calculés une fois, à l'import, à partir
 * de leurs coordonnées ; la disposition générique partage le repère de l'AN.
 * Le Sénat est dessiné en arche (tribune en bas), l'AN en cuvette.
 */
import { useState, useMemo, useCallback } from 'react';
import seatPositions from '../lib/hemicycle-seats.json';
import {
  generateHemicycleSeats,
  placeSenateVotes,
  senateSeatCoordinates,
} from '@elupedia/shared';

type VotePosition = 'for' | 'against' | 'abstain' | 'absent';

interface Seat {
  officialId: string;
  firstName: string;
  lastName: string;
  position: VotePosition;
  politicalGroup: string | null;
  slug: string | null;
  /** Numéro de siège (AN : officiel ; Sénat : `senate_seats`), null si inconnu. */
  seatNumber: number | null;
}

/** Props injectées par la page Astro. */
interface Props {
  seats: Seat[];
  /** `senat` : placement par siège du Sénat (voir l'en-tête). */
  chamber?: 'senat' | 'other';
}

const POSITION_COLORS: Record<VotePosition, string> = {
  for: '#10b981',
  against: '#ef4444',
  abstain: '#f59e0b',
  absent: '#cbd5e1',
};

const POSITION_LABELS: Record<VotePosition, string> = {
  for: 'Pour',
  against: 'Contre',
  abstain: 'Abstention',
  absent: 'Absent',
};

/** Coordonnées [x, y] par numéro de siège (clé = numéro en chaîne). */
const anSeatMap = seatPositions as Record<string, [number, number]>;

/**
 * Sénat : mêmes coordonnées que la vidéo, y inversé (le repère partagé a y
 * vers le haut, le SVG vers le bas) pour dessiner l'arche, tribune en bas.
 */
const senateSeatMap: Record<string, [number, number]> = Object.fromEntries(
  [...senateSeatCoordinates().entries()].map(([n, [x, y]]) => [
    String(n),
    [x, -y] as [number, number],
  ]),
);

/** Cadre de dessin d'un plan de salle : bornes des sièges et viewBox. */
function frameOf(map: Record<string, [number, number]>) {
  const coords = Object.values(map);
  const minX = Math.min(...coords.map((c) => c[0]));
  const maxX = Math.max(...coords.map((c) => c[0]));
  const minY = Math.min(...coords.map((c) => c[1]));
  const maxY = Math.max(...coords.map((c) => c[1]));
  // Marge autour des sièges, en unités du repère des sièges.
  const margin = 6;
  return {
    cx: (minX + maxX) / 2,
    maxY,
    vbX: minX - margin,
    vbY: minY - margin,
    vbW: maxX - minX + margin * 2,
    vbH: maxY - minY + margin * 2,
  };
}

const AN_FRAME = frameOf(anSeatMap);
const SENATE_FRAME = frameOf(senateSeatMap);

/** Rayon d'un point-siège, en unités du repère. */
const SEAT_RADIUS = 1.5;
/** Podium du président : cercle sous le dernier rang, marqué « P ». */
const PODIUM_RADIUS = 2.5;
const PODIUM_OFFSET_Y = 2;
const PODIUM_LABEL_OFFSET_Y = 3;

type PositionedSeat = { seat: Seat; x: number; y: number };

export default function HemicycleChart({ seats, chamber = 'other' }: Props) {
  // Info-bulle : siège survolé et position en pixels dans le conteneur.
  const [tooltip, setTooltip] = useState<{
    seat: Seat;
    x: number;
    y: number;
  } | null>(null);

  const isSenate = chamber === 'senat';
  const seatMap = isSenate ? senateSeatMap : anSeatMap;
  const frame = isSenate ? SENATE_FRAME : AN_FRAME;

  const hasSeatData =
    isSenate ||
    seats.some((s) => s.seatNumber != null && anSeatMap[String(s.seatNumber)]);

  const { positioned, unplacedCount } = useMemo<{
    positioned: PositionedSeat[];
    unplacedCount: number;
  }>(() => {
    if (isSenate) {
      // Un vote sans place connue n'est pas posé : compté à part, jamais
      // placé sur un siège libre (#511).
      const { placed, unplaced } = placeSenateVotes(seats);
      return {
        positioned: [...placed.entries()].map(([n, seat]) => {
          const [x, y] = senateSeatMap[String(n)];
          return { seat, x, y };
        }),
        unplacedCount: unplaced.length,
      };
    }

    if (hasSeatData) {
      const placed: PositionedSeat[] = [];
      const unplaced: Seat[] = [];

      for (const seat of seats) {
        const coords =
          seat.seatNumber != null
            ? anSeatMap[String(seat.seatNumber)]
            : undefined;
        if (coords) {
          placed.push({ seat, x: coords[0], y: coords[1] });
        } else {
          unplaced.push(seat);
        }
      }

      // Les votants sans siège connu occupent les sièges restés libres ;
      // s'il n'y en a pas assez, les derniers ne sont pas dessinés.
      if (unplaced.length > 0) {
        const usedPositions = new Set(placed.map((p) => `${p.x},${p.y}`));
        const freeCoords = Object.values(anSeatMap).filter(
          (c) => !usedPositions.has(`${c[0]},${c[1]}`),
        );
        for (let i = 0; i < unplaced.length && i < freeCoords.length; i++) {
          placed.push({
            seat: unplaced[i],
            x: freeCoords[i][0],
            y: freeCoords[i][1],
          });
        }
      }

      return { positioned: placed, unplacedCount: 0 };
    }

    const genericCoords = generateHemicycleSeats(seats.length);
    return {
      positioned: seats.map((seat, i) => ({
        seat,
        x: genericCoords[i][0],
        y: genericCoords[i][1],
      })),
      unplacedCount: 0,
    };
  }, [seats, hasSeatData, isSenate]);

  // Convertit la position du siège (repère SVG) en pixels du conteneur,
  // le SVG étant redimensionné par CSS.
  const handleMouseEnter = useCallback(
    (seat: Seat, seatX: number, seatY: number, e: React.MouseEvent) => {
      const svg = (e.target as SVGElement).closest('svg')!;
      const rect = svg.getBoundingClientRect();
      const tooltipX = ((seatX - frame.vbX) / frame.vbW) * rect.width;
      const tooltipY = ((seatY - frame.vbY) / frame.vbH) * rect.height;
      setTooltip({ seat, x: tooltipX, y: tooltipY });
    },
    [frame],
  );

  const handleMouseLeave = useCallback(() => setTooltip(null), []);

  if (positioned.length === 0 && unplacedCount === 0) return null;

  const emptySeats = hasSeatData
    ? Object.entries(seatMap)
        .filter(
          ([id]) => !positioned.some((p) => p.seat.seatNumber === Number(id)),
        )
        .map(([, coords]) => coords)
    : [];

  return (
    <div className="relative">
      <svg
        viewBox={`${frame.vbX} ${frame.vbY} ${frame.vbW} ${frame.vbH}`}
        className="w-full"
        role="img"
        aria-label="Hémicycle des votes"
      >
        {emptySeats.map(([x, y], i) => (
          <circle
            key={`empty-${i}`}
            cx={x}
            cy={y}
            r={SEAT_RADIUS}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={0.3}
          />
        ))}

        {/* Podium du président */}
        <circle
          cx={frame.cx}
          cy={frame.maxY + PODIUM_OFFSET_Y}
          r={PODIUM_RADIUS}
          fill="none"
          stroke="#94a3b8"
          strokeWidth={0.4}
        />
        <text
          x={frame.cx}
          y={frame.maxY + PODIUM_LABEL_OFFSET_Y}
          textAnchor="middle"
          fontSize="2"
          fill="#94a3b8"
        >
          P
        </text>

        {positioned.map(({ seat, x, y }) => (
          <circle
            key={seat.officialId}
            cx={x}
            cy={y}
            r={SEAT_RADIUS}
            fill={POSITION_COLORS[seat.position]}
            stroke="white"
            strokeWidth={0.3}
            className="cursor-pointer"
            onMouseEnter={(e) => handleMouseEnter(seat, x, y, e)}
            onMouseLeave={handleMouseLeave}
          />
        ))}
      </svg>

      {tooltip && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-600 dark:bg-slate-800"
          style={{
            left: tooltip.x,
            top: tooltip.y,
            transform: 'translate(-50%, -120%)',
          }}
        >
          <p className="font-semibold text-slate-800 dark:text-white">
            {tooltip.seat.firstName} {tooltip.seat.lastName}
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            {tooltip.seat.politicalGroup ?? 'Sans groupe'}
          </p>
          <p
            style={{ color: POSITION_COLORS[tooltip.seat.position] }}
            className="font-semibold"
          >
            {POSITION_LABELS[tooltip.seat.position]}
          </p>
        </div>
      )}

      {unplacedCount > 0 && (
        <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-400">
          {unplacedCount} vote{unplacedCount > 1 ? 's' : ''} non placé
          {unplacedCount > 1 ? 's' : ''} (place du sénateur inconnue), listé
          {unplacedCount > 1 ? 's' : ''} plus bas.
        </p>
      )}

      <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs text-slate-600 dark:text-slate-400">
        {(Object.entries(POSITION_LABELS) as [VotePosition, string][]).map(
          ([position, label]) => (
            <span key={position} className="flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: POSITION_COLORS[position] }}
              />
              {label}
            </span>
          ),
        )}
      </div>
    </div>
  );
}
