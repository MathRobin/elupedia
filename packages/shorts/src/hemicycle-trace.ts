/**
 * Contrôle de l'hémicycle d'un short (#799) : la vidéo rendue montre-t-elle les
 * votes enregistrés, siège par siège ?
 *
 * Deux côtés. Le rendu écrit `hemicycle-trace.json` à côté de la vidéo
 * (`buildHemicycleTrace`, appelé par `renderShort`) : les sièges réellement
 * passés à la scène, calculés par `paintHemicycle`, la fonction que la scène
 * appelle, avec leurs coordonnées, les votes non placés et les totaux affichés.
 * La revue (`review-auto.ts`) relit les votes en base (`loadExpectedBallots`,
 * requêtes brutes) et compare (`compareHemicycle`). Aucun calcul de pixel : la
 * trace est ce que la scène a reçu, pas ce qui a été peint à l'écran.
 *
 * Commun aux deux chambres : la place de chaque vote vient de `loadSeatRows`
 * (script-facts.ts), la même lecture que le rendu, et la règle de validité des
 * places (`seatsApply`) aussi ; le plan est `hemicycleLayout(chambre)` ; la pose
 * suit `placeVotesOnSeats`.
 *
 * Seuil : plus de `UNPLACED_DOUBT_MAX` votes non placés sur un scrutin dont le
 * plan est connu, c'est un doute. Données au 2027-01-02 : 17e législature,
 * 122 votes sans siège sur 40 scrutins (environ 3 par scrutin) ; Sénat, jusqu'à
 * 9 sur un scrutin. 10 laisse passer tout ce qui a été observé.
 *
 * Pièges : une trace absente ou illisible (vidéo rendue avant #799) reste en
 * brouillon et demande de refaire le rendu. Un scrutin sans aucun siège
 * posé est « chiffres seuls » : permis, mais écrit dans la trace de la revue.
 *
 * Fichier : `clearHemicycleTrace` retire la trace avant un rendu, et
 * `saveHemicycleTrace` l'écrit une fois le rendu réussi : une vidéo refaite
 * n'a jamais une trace périmée à côté, ni une trace neuve à côté d'une vidéo
 * restée ancienne après un échec.
 *
 * Appelants : packages/shorts/src/render.ts (écriture), review-auto.ts
 * (lecture et comparaison), packages/shorts/src/hemicycle-trace.test.ts.
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  hemicycleLayout,
  placeVotesOnSeats,
  type HemicycleChamber,
} from '@elupedia/shared/src/hemicycle-seat-plan.js';
import {
  loadSeatRows,
  seatOfVote,
  seatsApply,
  type BallotFacts,
} from './script-facts.js';
import { paintHemicycle } from './remotion/timeline.js';

export const HEMICYCLE_TRACE_FILE = 'hemicycle-trace.json';

/** Au-delà, un scrutin à plan connu est en doute (voir l'en-tête). */
export const UNPLACED_DOUBT_MAX = 10;

export type TracePosition = 'for' | 'against' | 'abstain' | 'absent';

export interface TracedSeat {
  seatNumber: number;
  position: TracePosition;
  x: number;
  y: number;
}

export interface HemicycleTraceBallot {
  ballotId: string;
  chamber: HemicycleChamber;
  date: string;
  /** Faux quand les places ne valent pas pour ce scrutin (Sénat avant 2026). */
  available: boolean;
  /** Sièges passés à la scène avec un vote : seuls ceux-là sont dessinés. */
  seats: TracedSeat[];
  unplaced: number;
  /** Totaux affichés dans la vidéo (chiffres du scrutin). */
  totals: Record<TracePosition, number>;
}

export interface HemicycleTrace {
  version: 1;
  shortId: string;
  generatedAt: string;
  ballots: HemicycleTraceBallot[];
}

export interface ExpectedBallot {
  ballotId: string;
  chamber: HemicycleChamber;
  date: string;
  /** Les places valent-elles pour ce scrutin ? Même règle que le rendu (`seatsApply`). */
  applies: boolean;
  /** Un vote par votant, avec le numéro de son siège (null si inconnu). */
  votes: { seatNumber: number | null; position: string }[];
}

export interface HemicycleVerdict {
  ok: boolean;
  /** Vrai si au moins un scrutin est sans hémicycle (chiffres seuls), sans écart. */
  chiffresSeuls: boolean;
  motifs: string[];
}

const POSITIONS: readonly TracePosition[] = [
  'for',
  'against',
  'abstain',
  'absent',
];
const CHAMBERS: readonly HemicycleChamber[] = ['assemblee', 'senat'];

/** Position d'un vote en base : tout code inconnu compte comme « absent » (comme `buildSeating`). */
export function normalizePosition(position: string): TracePosition {
  return (POSITIONS as readonly string[]).includes(position)
    ? (position as TracePosition)
    : 'absent';
}

/** Trace écrite au rendu, à partir des faits que reçoit la composition. */
export function buildHemicycleTrace(
  shortId: string,
  facts: BallotFacts[],
  generatedAt: string,
): HemicycleTrace {
  return {
    version: 1,
    shortId,
    generatedAt,
    ballots: facts.map((ballot) => {
      const seating = ballot.seating ?? null;
      const totals = {
        for: ballot.counts.for,
        against: ballot.counts.against,
        abstain: ballot.counts.abstain,
        absent: ballot.counts.absent,
      };
      const sent = seating?.seats ?? [];
      const sentNumbers = new Set(sent.map((s) => s.seatNumber));
      const painted = paintHemicycle(sent, seating?.layout.seats ?? []);
      return {
        ballotId: ballot.ballotId,
        chamber: ballot.chamber === 'Sénat' ? 'senat' : 'assemblee',
        date: ballot.date,
        available: seating?.available ?? false,
        seats: painted
          .filter((p) => sentNumbers.has(p.seatNumber))
          .map((p) => ({
            seatNumber: p.seatNumber,
            position: p.position,
            x: p.x,
            y: p.y,
          })),
        // Sans données de siège, tous les votes sont non placés.
        unplaced: seating
          ? seating.unplaced
          : totals.for + totals.against + totals.abstain + totals.absent,
        totals,
      };
    }),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Lit une trace relue du disque. `null` si elle manque une clé ou la forme est fausse. */
export function parseHemicycleTrace(raw: unknown): HemicycleTrace | null {
  if (!isObject(raw) || raw.version !== 1) return null;
  if (typeof raw.shortId !== 'string' || !Array.isArray(raw.ballots))
    return null;
  const ballotsOk = raw.ballots.every((b) => {
    if (!isObject(b)) return false;
    if (typeof b.ballotId !== 'string' || typeof b.date !== 'string')
      return false;
    if (!CHAMBERS.includes(b.chamber as HemicycleChamber)) return false;
    if (typeof b.available !== 'boolean' || !isCount(b.unplaced)) return false;
    if (!isObject(b.totals)) return false;
    if (
      !POSITIONS.every((p) =>
        isCount(b.totals && (b.totals as Record<string, unknown>)[p]),
      )
    ) {
      return false;
    }
    return (
      Array.isArray(b.seats) &&
      b.seats.every(
        (s) =>
          isObject(s) &&
          isCount(s.seatNumber) &&
          POSITIONS.includes(s.position as TracePosition) &&
          typeof s.x === 'number' &&
          typeof s.y === 'number',
      )
    );
  });
  if (!ballotsOk) return null;
  return raw as unknown as HemicycleTrace;
}

/** Libellé d'un scrutin dans un motif : chambre et date, jamais un nom d'élu. */
function ballotLabel(chamber: HemicycleChamber, date: string): string {
  return `${chamber === 'senat' ? 'Sénat' : 'Assemblée'} ${date}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

/**
 * Compare la trace du rendu aux votes en base, scrutin par scrutin. Pur. Un
 * écart donne un motif ; aucun motif = conforme. Un scrutin sans aucun siège
 * posé, dans la base comme dans le rendu, est « chiffres seuls ».
 */
export function compareHemicycle(
  trace: HemicycleTrace,
  expected: ExpectedBallot[],
  unplacedMax: number = UNPLACED_DOUBT_MAX,
): HemicycleVerdict {
  const motifs: string[] = [];
  let chiffresSeuls = false;

  for (const e of expected) {
    const label = ballotLabel(e.chamber, e.date);
    const traced = trace.ballots.find((b) => b.ballotId === e.ballotId);
    if (!traced) {
      motifs.push(`${label} : scrutin absent de la trace`);
      continue;
    }
    const total = e.votes.length;
    const applies = e.applies;
    const plan = new Map(
      hemicycleLayout(e.chamber).seats.map((s) => [s.seatNumber, s]),
    );
    const { placed, unplaced } = applies
      ? placeVotesOnSeats(e.votes, { has: (n) => plan.has(n) })
      : { placed: new Map(), unplaced: e.votes };
    const expectedByNumber = new Map(
      [...placed].map(([n, v]) => [n, normalizePosition(v.position)]),
    );
    const local: string[] = [];

    if (traced.available !== applies) {
      local.push('places non concordantes avec la date du scrutin');
    }

    const seen = new Map<number, number>();
    for (const s of traced.seats) {
      seen.set(s.seatNumber, (seen.get(s.seatNumber) ?? 0) + 1);
    }
    const doubled = [...seen.values()].filter((c) => c > 1).length;
    if (doubled > 0)
      local.push(
        plural(doubled, 'siège dessiné deux fois', 'sièges dessinés deux fois'),
      );

    const extra = traced.seats.filter(
      (s) => !expectedByNumber.has(s.seatNumber),
    ).length;
    if (extra > 0)
      local.push(
        plural(
          extra,
          'siège dessiné sans vote posé',
          'sièges dessinés sans vote posé',
        ),
      );

    const missing = [...expectedByNumber.keys()].filter(
      (n) => !seen.has(n),
    ).length;
    if (missing > 0)
      local.push(
        plural(
          missing,
          "vote posé absent de l'hémicycle",
          "votes posés absents de l'hémicycle",
        ),
      );

    const wrongPosition = traced.seats.filter(
      (s) =>
        expectedByNumber.has(s.seatNumber) &&
        expectedByNumber.get(s.seatNumber) !== s.position,
    ).length;
    if (wrongPosition > 0) {
      local.push(
        plural(
          wrongPosition,
          'siège au mauvais sens de vote',
          'sièges au mauvais sens de vote',
        ),
      );
    }

    const offPlan = traced.seats.filter((s) => {
      const c = plan.get(s.seatNumber);
      return !c || c.x !== s.x || c.y !== s.y;
    }).length;
    if (offPlan > 0)
      local.push(
        plural(
          offPlan,
          'siège hors du plan partagé',
          'sièges hors du plan partagé',
        ),
      );

    if (traced.unplaced !== unplaced.length) {
      local.push(
        `votes non placés : ${traced.unplaced} dans la vidéo, ${unplaced.length} en base`,
      );
    }

    const tracedTotal = POSITIONS.reduce((sum, p) => sum + traced.totals[p], 0);
    if (tracedTotal !== total) {
      local.push(`total : ${tracedTotal} dans la vidéo, ${total} en base`);
    }
    if (traced.seats.length + traced.unplaced !== total) {
      local.push(
        `dessinés et non placés : ${traced.seats.length + traced.unplaced}, ${total} en base`,
      );
    }
    const basePositions = new Map<TracePosition, number>(
      POSITIONS.map((p) => [p, 0]),
    );
    for (const v of e.votes) {
      const p = normalizePosition(v.position);
      basePositions.set(p, (basePositions.get(p) ?? 0) + 1);
    }
    const LABELS: Record<TracePosition, string> = {
      for: 'pour',
      against: 'contre',
      abstain: 'abstention',
      absent: 'absent',
    };
    for (const p of POSITIONS) {
      if (traced.totals[p] !== basePositions.get(p)) {
        local.push(
          `${LABELS[p]} : ${traced.totals[p]} dans la vidéo, ${basePositions.get(p)} en base`,
        );
      }
    }

    if (placed.size > 0 && unplaced.length > unplacedMax) {
      local.push(
        `${unplaced.length} votes non placés, au-delà de ${unplacedMax} (à vérifier)`,
      );
    }

    if (local.length > 0) {
      motifs.push(`${label} : ${local.join(', ')}`);
    } else if (placed.size === 0 && traced.seats.length === 0) {
      chiffresSeuls = true;
    }
  }

  return { ok: motifs.length === 0, chiffresSeuls, motifs };
}

/** Écrit la trace d'un rendu réussi à côté de la vidéo. */
export async function saveHemicycleTrace(
  shortDir: string,
  trace: HemicycleTrace,
): Promise<void> {
  await mkdir(shortDir, { recursive: true });
  await writeFile(
    path.join(shortDir, HEMICYCLE_TRACE_FILE),
    JSON.stringify(trace, null, 2),
  );
}

/** Retire la trace d'un rendu précédent (absente : rien à faire). */
export async function clearHemicycleTrace(shortDir: string): Promise<void> {
  await rm(path.join(shortDir, HEMICYCLE_TRACE_FILE), { force: true });
}

/** Votes des scrutins d'un short, relus en base : la place vient de `loadSeatRows`, comme au rendu. */
export async function loadExpectedBallots(
  db: NeonHttpDatabase,
  refs: { ballotId: string; chamber: string; date: string }[],
): Promise<ExpectedBallot[]> {
  if (refs.length === 0) return [];
  const rows = await loadSeatRows(
    db,
    refs.map((r) => r.ballotId),
  );
  return refs.map((ref) => {
    const chamber: 'Assemblée nationale' | 'Sénat' =
      ref.chamber === 'Sénat' ? 'Sénat' : 'Assemblée nationale';
    return {
      ballotId: ref.ballotId,
      chamber: chamber === 'Sénat' ? 'senat' : 'assemblee',
      date: ref.date,
      applies: seatsApply(chamber, ref.date),
      votes: rows
        .filter((r) => r.ballotId === ref.ballotId)
        .map((r) => ({
          seatNumber: seatOfVote(r, chamber),
          position: r.position,
        })),
    };
  });
}
