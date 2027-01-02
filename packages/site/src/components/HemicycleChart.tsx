/**
 * Hémicycle en SVG : un point par votant, coloré selon sa position
 * (pour / contre / abstention / absent), avec info-bulle au survol et légende.
 *
 * Rendu sur `pages/scrutins/[id].astro` avec `client:load` (info-bulle
 * interactive). Une seule règle pour les deux chambres (#797) : chaque vote est
 * posé sur le siège de son votant (`votes.seat_number`, numéro du jour du vote),
 * sur le plan de sa chambre (Sénat : `senateSeatCoordinates`, 348 sièges ;
 * Assemblée : `packages/shared/src/hemicycle-seats.json`, #798). Un vote sans siège connu, hors
 * plan, ou dont le siège apparaît deux fois dans le scrutin n'est jamais posé :
 * il est compté à part (« N votes non placés ») et les sièges sans vote sont
 * dessinés en creux. Le composant ne dessine rien s'il n'a aucun siège posé :
 * la page affiche alors la phrase « Les places ne sont pas disponibles pour ce
 * scrutin. » à la place.
 * Pas de disposition générique : l'europarl n'a pas d'hémicycle sur la page.
 *
 * La position d'un siège se lit à sa forme et à sa couleur (`SeatMark`).
 * Les viewBox de l'AN et du Sénat sont calculés une fois, à l'import, à partir
 * de leurs coordonnées.
 * Le Sénat est dessiné en arche (tribune en bas), l'AN en cuvette.
 */
import { useState, useMemo, useCallback } from 'react';
import seatPositions from '@elupedia/shared/src/hemicycle-seats.json';
import { placeVotesOnSeats, senateSeatCoordinates } from '@elupedia/shared';

type VotePosition = 'for' | 'against' | 'abstain' | 'absent';

interface Seat {
  officialId: string;
  firstName: string;
  lastName: string;
  position: VotePosition;
  politicalGroup: string | null;
  slug: string | null;
  /** Numéro de siège (`votes.seat_number`, les deux chambres), null si inconnu. */
  seatNumber: number | null;
}

/** Props injectées par la page Astro. */
interface Props {
  seats: Seat[];
  /** `senat` : plan et dessin du Sénat (voir l'en-tête). */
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
 * Sénat : coordonnées d'origine de `senate-layout.ts` (tribune à y = 0, y vers
 * le fond), retournées ici en -y pour le SVG (y vers le bas) : l'arche a la
 * tribune en bas. Même forme que la vidéo, décalée de 100 en y (le cadre est
 * calculé par `frameOf`).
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

/**
 * Marque d'un siège : la position se lit à la forme autant qu'à la couleur
 * (point plein = pour, anneau = contre, carré = abstention, petit point =
 * absent), pour qu'un lecteur qui ne distingue pas les couleurs lise le
 * graphique. Mêmes formes que les vidéos (`vote-icons.tsx`) et la légende.
 */
function SeatMark({
  position,
  x,
  y,
  scale = 1,
  ...handlers
}: {
  position: VotePosition;
  x: number;
  y: number;
  /** Échelle de la forme (légende : plus grande, en pixels). */
  scale?: number;
} & React.SVGProps<SVGElement>) {
  const color = POSITION_COLORS[position];
  const events = handlers as Record<string, unknown>;
  // Seules les marques du graphique (avec info-bulle) sont interactives ; celles de la légende non.
  const common = events.onMouseEnter
    ? { className: 'cursor-pointer', pointerEvents: 'all' as const }
    : {};
  switch (position) {
    case 'against':
      return (
        <circle
          cx={x}
          cy={y}
          r={SEAT_RADIUS * 0.8 * scale}
          fill="none"
          stroke={color}
          strokeWidth={0.6 * scale}
          {...common}
          {...events}
        />
      );
    case 'abstain':
      return (
        <rect
          x={x - SEAT_RADIUS * 0.9 * scale}
          y={y - SEAT_RADIUS * 0.9 * scale}
          width={SEAT_RADIUS * 1.8 * scale}
          height={SEAT_RADIUS * 1.8 * scale}
          fill={color}
          stroke="white"
          strokeWidth={0.3 * scale}
          {...common}
          {...events}
        />
      );
    case 'absent':
      return (
        <circle
          cx={x}
          cy={y}
          r={SEAT_RADIUS * 0.65 * scale}
          fill={color}
          {...common}
          {...events}
        />
      );
    default:
      return (
        <circle
          cx={x}
          cy={y}
          r={SEAT_RADIUS * scale}
          fill={color}
          stroke="white"
          strokeWidth={0.3 * scale}
          {...common}
          {...events}
        />
      );
  }
}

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

  const { positioned, unplacedCount } = useMemo<{
    positioned: PositionedSeat[];
    unplacedCount: number;
  }>(() => {
    // Même règle pour les deux chambres (`placeVotesOnSeats`) ; le plan du
    // chart (`seatMap`) porte les numéros connus de chaque chambre.
    const known = new Set(Object.keys(seatMap).map(Number));
    const { placed, unplaced } = placeVotesOnSeats(seats, known);
    return {
      positioned: [...placed.entries()].map(([n, seat]) => {
        const [x, y] = seatMap[String(n)];
        return { seat, x, y };
      }),
      unplacedCount: unplaced.length,
    };
  }, [seats, seatMap]);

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

  if (positioned.length === 0) return null;

  const emptySeats = Object.entries(seatMap)
    .filter(([id]) => !positioned.some((p) => p.seat.seatNumber === Number(id)))
    .map(([, coords]) => coords);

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
          <SeatMark
            key={seat.officialId}
            position={seat.position}
            x={x}
            y={y}
            onMouseEnter={(e: React.MouseEvent) =>
              handleMouseEnter(seat, x, y, e)
            }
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

      {isSenate && (
        <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-400">
          Chaque vote est dessiné à la place du sénateur le jour du scrutin,
          selon la numérotation du Sénat. Le dessin de la salle est une
          représentation simplifiée.
        </p>
      )}

      {unplacedCount > 0 && (
        <p className="mt-2 text-center text-xs text-slate-600 dark:text-slate-400">
          {unplacedCount} vote{unplacedCount > 1 ? 's' : ''} non placé
          {unplacedCount > 1 ? 's' : ''} (
          {isSenate ? 'place du sénateur inconnue' : 'siège inconnu'}), listé
          {unplacedCount > 1 ? 's' : ''} plus bas.
        </p>
      )}

      <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs text-slate-600 dark:text-slate-400">
        {(Object.entries(POSITION_LABELS) as [VotePosition, string][]).map(
          ([position, label]) => (
            <span key={position} className="flex items-center gap-1">
              <svg viewBox="-2 -2 4 4" className="h-3 w-3" aria-hidden="true">
                <SeatMark position={position} x={0} y={0} scale={1.1} />
              </svg>
              {label}
            </span>
          ),
        )}
      </div>
    </div>
  );
}
