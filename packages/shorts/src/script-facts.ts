/**
 * Faits d'un scrutin, seule matière autorisée pour le script. Tout ce que le
 * modèle écrit doit pouvoir être retrouvé ici (voir `script-validate.ts`).
 *
 * Hémicycle (#511 Sénat, #795 Assemblée) : `seating` pose chaque vote sur le
 * siège de son votant pour la scène hémicycle. Sénat : place de `senate_seats` ;
 * Assemblée : `votes.seat_number`. Lue une seule fois par `loadSeatRows`, aussi
 * par la revue de l'hémicycle (#799, `hemicycle-trace.ts`). C'est du visuel, la voix ne dit jamais une
 * place et la dérive des faits (`facts-drift.ts`) l'ignore. Les places ne
 * partent jamais dans le prompt du script (`factsMessage`). Les votes sans
 * siège connu, ou en double sur un siège, sont comptés (`unplaced`), jamais
 * placés d'office.
 */

import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  ballots,
  votes,
  ballotGroupPositions,
  officials,
  senateSeats,
  videoShorts,
  videoShortBallots,
} from '@elupedia/shared';
import {
  officialBallotSources,
  politicalBloc,
  senateSeatsApply,
  type BallotSourceLink,
} from '@elupedia/shared';
import {
  hemicycleLayout,
  placeVotesOnSeats,
  type HemicycleLayout,
} from '@elupedia/shared/src/hemicycle-seat-plan.js';
import { CHAMBER_SIZE_FALLBACK, chamberOf } from './select-candidates.js';

export const SITE_URL = 'https://www.elupedia.fr';

const POSITION_LABELS: Record<string, string> = {
  for: 'pour',
  against: 'contre',
  abstain: 'abstention',
  absent: 'absent',
};

export interface GroupFacts {
  name: string;
  /** Nom complet, sans le sigle entre parenthèses : celui qu'on prononce. */
  spokenName: string;
  memberCount: number | null;
  majorityPosition: string;
  for: number;
  against: number;
  abstain: number;
  absent: number;
}

/** Vote commun des groupes d'un côté de l'hémicycle. */
export interface BlocFacts {
  /** Noms prononçables des groupes du bloc présents dans ce scrutin. */
  groups: string[];
  /** Position majoritaire commune à tous ces groupes, null s'ils divergent. */
  unanimousPosition: 'pour' | 'contre' | 'abstention' | null;
}

/** Position d'un siège de l'hémicycle : un vote, ou « absent » (aucun vote enregistré). */
export type SeatVotePosition = 'for' | 'against' | 'abstain' | 'absent';

/**
 * Un vote posé sur le siège de son votant (#511 Sénat, #795 Assemblée). Un
 * vote sans siège connu, ou sur un siège déjà pris dans le scrutin, n'est pas
 * posé : il est seulement compté dans `unplaced`, jamais placé d'après le sens
 * du vote.
 */
export interface SeatingFacts {
  seats: { seatNumber: number; position: SeatVotePosition }[];
  unplaced: number;
  /** Plan de la chambre, dans le repère commun (`hemicycle-seat-plan.ts`). */
  layout: HemicycleLayout;
  /**
   * Faux quand les places ne valent pas pour ce scrutin : Sénat d'avant le
   * renouvellement de 2026 (`senate_seats` ne porte que les places actuelles).
   * Aucun vote n'est posé dans ce cas.
   */
  available: boolean;
}

/**
 * Fonction commune à l'Assemblée et au Sénat : pose les lignes {siège, position}
 * d'un scrutin sur le plan `layout` de sa chambre. Pur, testable. `applies` : les
 * places valent-elles pour la date du scrutin ? Sinon rien n'est posé.
 */
export function buildSeating(
  voteRows: { seatNumber: number | null; position: string }[],
  layout: HemicycleLayout,
  applies: boolean,
): SeatingFacts {
  if (!applies) {
    return { seats: [], unplaced: voteRows.length, available: false, layout };
  }
  const known = new Set(layout.seats.map((seat) => seat.seatNumber));
  const { placed, unplaced } = placeVotesOnSeats(voteRows, known);
  return {
    available: true,
    layout,
    seats: [...placed.entries()]
      .sort(([a], [b]) => a - b)
      .map(([seatNumber, v]) => ({
        seatNumber,
        position: (v.position in POSITION_LABELS
          ? v.position
          : 'absent') as SeatVotePosition,
      })),
    unplaced: unplaced.length,
  };
}

/** Pose les votes d'un scrutin du Sénat sur les places `senate_seats` (#511). */
export function buildSenateSeating(
  voteRows: { seatNumber: number | null; position: string }[],
  ballotDate: string,
): SeatingFacts {
  return buildSeating(
    voteRows,
    hemicycleLayout('senat'),
    seatsApply('Sénat', ballotDate),
  );
}

/** Pose les votes d'un scrutin de l'Assemblée sur `votes.seat_number` (#795). */
export function buildAssemblySeating(
  voteRows: { seatNumber: number | null; position: string }[],
): SeatingFacts {
  return buildSeating(voteRows, hemicycleLayout('assemblee'), true);
}

/** Ligne d'un vote avec les deux places possibles du votant, telle que lue par `loadSeatRows`. */
export interface SeatRow {
  ballotId: string;
  position: string;
  assemblySeat: number | null;
  senateSeat: number | null;
}

/**
 * Lecture unique des places des votants (#511 Sénat, #795 Assemblée). Le rendu
 * (`loadSeating`, `loadFacts`) et la revue de l'hémicycle (`loadExpectedBallots`,
 * #799) passent tous par ici : une source changée ici change le rendu et le
 * contrôle ensemble.
 */
export async function loadSeatRows(
  db: NeonHttpDatabase,
  ballotIds: string[],
): Promise<SeatRow[]> {
  if (ballotIds.length === 0) return [];
  return db
    .select({
      ballotId: votes.ballotId,
      position: votes.position,
      assemblySeat: votes.seatNumber,
      senateSeat: senateSeats.seatNumber,
    })
    .from(votes)
    .leftJoin(senateSeats, eq(senateSeats.officialId, votes.officialId))
    .where(inArray(votes.ballotId, ballotIds));
}

/** Siège d'un vote pour sa chambre : `senate_seats` au Sénat, `votes.seat_number` à l'Assemblée. Null si inconnu. */
export function seatOfVote(
  row: Pick<SeatRow, 'assemblySeat' | 'senateSeat'>,
  chamber: 'Assemblée nationale' | 'Sénat',
): number | null {
  return chamber === 'Sénat' ? row.senateSeat : row.assemblySeat;
}

/** Les places de la chambre valent-elles pour un scrutin de cette date (AAAA-MM-JJ) ? Rien n'est posé sinon. */
export function seatsApply(
  chamber: 'Assemblée nationale' | 'Sénat',
  ballotDate: string,
): boolean {
  return chamber === 'Sénat' ? senateSeatsApply(ballotDate) : true;
}

/**
 * Votes d'un scrutin avec le siège de chaque votant, pour sa chambre (lecture
 * commune : `loadSeatRows`). Le siège est null si le votant n'a pas de place connue.
 */
export async function loadSeating(
  db: NeonHttpDatabase,
  ballotId: string,
  ballotDate: string,
  chamber: 'Assemblée nationale' | 'Sénat',
): Promise<SeatingFacts> {
  const rows = await loadSeatRows(db, [ballotId]);
  return seatingFromRows(
    rows.map((r) => ({
      position: r.position,
      seatNumber: seatOfVote(r, chamber),
    })),
    chamber,
    ballotDate,
  );
}

function seatingFromRows(
  rows: { seatNumber: number | null; position: string }[],
  chamber: 'Assemblée nationale' | 'Sénat',
  ballotDate: string,
): SeatingFacts {
  return chamber === 'Sénat'
    ? buildSenateSeating(rows, ballotDate)
    : buildAssemblySeating(rows);
}

/**
 * Remet à jour la pose des votes dans des faits figés avec le script : les
 * sièges ne sont jamais énoncés par la voix, ne comptent pas dans la dérive
 * des faits, et un script écrit avant #511 (Sénat) ou #795 (Assemblée) n'en
 * porte pas. Relu en base pour chaque scrutin, les autres champs inchangés.
 */
export async function withSeating(
  db: NeonHttpDatabase,
  facts: ShortFacts,
): Promise<ShortFacts> {
  const ballots = await Promise.all(
    facts.ballots.map(async (b) => ({
      ...b,
      seating: await loadSeating(db, b.ballotId, b.date, b.chamber),
    })),
  );
  return { ...facts, ballots };
}

export interface BallotFacts {
  ballotId: string;
  chamber: 'Assemblée nationale' | 'Sénat';
  date: string;
  dateLabel: string;
  title: string;
  type: string;
  result: 'adopté' | 'rejeté' | null;
  /** Jour de la semaine de la séance (ex. « jeudi »). L'heure du scrutin n'est pas publiée. */
  weekday: string;
  /** Auteurs du texte (initiateurs du dossier législatif), vide si inconnus. */
  proposers: {
    officialId: string;
    name: string;
    group: string | null;
    /** Photo de l'élu (copie S3 de préférence), null si aucune. */
    photoUrl: string | null;
  }[];
  /** Qui a demandé le scrutin public — pas l'auteur du texte. */
  requestedBy: string | null;
  counts: {
    for: number;
    against: number;
    abstain: number;
    /** Non-votants déclarés par la source (ex. président de séance). */
    absent: number;
    /** Pour + contre + abstention. */
    expressed: number;
    /** Effectif de l'assemblée au moment du scrutin (sièges pourvus). */
    seats: number;
    /**
     * Députés/sénateurs n'ayant pas pris part au vote : sièges moins suffrages
     * exprimés. L'AN ne liste pas les absents (seulement les non-votants
     * présents), ils ne se déduisent que par différence avec l'effectif.
     */
    notVoting: number;
  };
  percentOfExpressed: { for: number; against: number; abstain: number };
  /** Part de l'effectif ayant exprimé un vote, en %. */
  participationPercent: number;
  groups: GroupFacts[];
  /**
   * Chaque vote posé sur le siège de son votant (Sénat #511, Assemblée #795).
   * Absent des faits figés avant ces tickets : complété au rendu (`withSeating`).
   */
  seating?: SeatingFacts | null;
  /** « La gauche » / « La droite » : seulement si ≥ 2 groupes de ce côté. */
  blocs: { left: BlocFacts | null; right: BlocFacts | null };
  mostDividedGroup: {
    name: string;
    majorityPosition: string;
    minorityShare: number;
  } | null;
  url: string;
  /** Pages officielles d'où viennent les chiffres (voir `officialSources`). */
  sources: SourceLink[];
}

export type SourceLink = BallotSourceLink;

/** Pages officielles d'un scrutin ; implémentation partagée dans `@elupedia/shared`. */
export const officialSources = officialBallotSources;

/** Une barre d'un graphique de short « thème ». */
export interface ChartBar {
  /** Libellé à l'écran (sigle d'un groupe, « 3 », « 6 et plus »…). */
  label: string;
  /** Libellé à voix haute (nom complet du groupe…), sinon le libellé. */
  spokenLabel: string;
  value: number;
  /** Nom complet du groupe quand la barre en représente un (couleur du groupe). */
  group: string | null;
  /** Effectif derrière la valeur (nombre de députés), affiché en second si présent. */
  count: number | null;
}

export interface ChartFacts {
  id: string;
  title: string;
  /** Unité affichée après la valeur (« », « %», « €»). */
  unit: string;
  /** Décimales affichées (0 pour des effectifs, 1 pour une moyenne). */
  decimals: number;
  /** Unité de `bars[].count` à l'écran (« députés », « questions », « comptes »). */
  countUnit: string;
  bars: ChartBar[];
}

/**
 * Faits d'un short « thème » (pas de scrutin) : chiffres datés, calculés
 * depuis la base ou repris de pages officielles, et graphiques à afficher.
 * Même règle que pour un scrutin : la voix ne cite que des nombres présents
 * ici (`numbers`, barres des graphiques, date).
 */
export interface TopicFacts {
  kind: string;
  /** Libellé d'en-tête, ex. « Assemblée nationale ». */
  chamber: string;
  /** Date des données, ex. « 15 octobre 2026 » (en-tête et voix). */
  dateLabel: string;
  asOf: string;
  title: string;
  /** Nombres que la voix et le texte peuvent citer, par nom explicite. */
  numbers: Record<string, number>;
  charts: ChartFacts[];
  url: string;
  /** Ce que la page Elupedia apporte, ex. « Les collaborateurs de chaque député, sur sa fiche Elupedia ». */
  elupediaLabel: string;
  /** Producteur des données, pour « Données : … » (ex. « Assemblée nationale », « CNCCFP »). */
  dataSourceLabel: string;
  sources: SourceLink[];
}

export interface ShortFacts {
  shortId: string;
  /** Vide pour un short « thème ». */
  ballots: BallotFacts[];
  /** Renseigné pour un short « thème » (voir `topics/`). */
  topic?: TopicFacts;
  /**
   * Scrutin ancien : retenu en repli hors fenêtre (ticket #624, `chooseArchive`),
   * donc à présenter comme passé, avec sa date complète. Absent ou faux pour
   * tout autre short, y compris les faits figés avant ce champ.
   */
  archive?: boolean;
}

/**
 * Vrai si la sélection a retenu le scrutin en repli hors fenêtre : c'est le
 * `ageRule` « sans limite d'âge » consigné dans `score_details.selection` au
 * moment de la sélection (`select-candidates.ts`).
 */
export function isArchiveSelection(scoreDetails: unknown): boolean {
  if (typeof scoreDetails !== 'object' || scoreDetails === null) return false;
  const selection = (scoreDetails as { selection?: unknown }).selection;
  if (typeof selection !== 'object' || selection === null) return false;
  return (selection as { ageRule?: unknown }).ageRule === "sans limite d'âge";
}

/**
 * Sigles qui se prononcent naturellement à voix haute : on peut les dire tels
 * quels (et ils raccourcissent le texte). Tous les autres (SOC, HOR, GDR,
 * EPR…) sont imprononçables et se disent par le nom complet.
 */
export const PRONOUNCEABLE_ACRONYMS: readonly string[] = ['LFI-NFP', 'LIOT'];

/**
 * Ponctuation qu'un nom de groupe ne peut pas emporter dans la voix : la règle
 * `punctuation` de `validateScript` interdit « ? ! … — » dans un texte lu, et
 * un nom de groupe peut en porter — « À Droite ! (AD) ». Elle disparaît donc
 * ici, à la source, sans quoi toute scène citant le groupe est rejetée et le
 * short entier échoue (constaté le 23/11/2026 : le thème « questions-ecrites »
 * cite le groupe le mieux et le moins bien répondu, et bloquait le repli du
 * DAG `ingest-votes`). Le libellé affiché, lui, garde sa ponctuation : il
 * n'est pas lu.
 */
const SPOKEN_NAME_PUNCTUATION = /[?!…—]|\.\.\./gu;

/**
 * Ce qu'on dit à voix haute : sigle s'il se prononce, sinon nom complet, et
 * « & » remplacé par « et » (« Horizons & Indépendants »). La synthèse vocale
 * prononce le signe « and », en anglais, au milieu d'une phrase française :
 * il est donc écarté ici, à la source des faits, et interdit dans la voix par
 * `validateScript`, comme la ponctuation de SPOKEN_NAME_PUNCTUATION.
 */
export function spokenGroupName(name: string): string {
  const acronym = name.match(/\(([^)]+)\)\s*$/)?.[1];
  if (acronym && PRONOUNCEABLE_ACRONYMS.includes(acronym)) return acronym;
  const full = name.replace(/\s*\([^)]*\)\s*$/, '').trim() || name;
  return full
    .replace(/\s*&\s*/g, ' et ')
    .replace(SPOKEN_NAME_PUNCTUATION, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function groupAcronym(name: string): string | null {
  return name.match(/\(([^)]+)\)\s*$/)?.[1] ?? null;
}

export function buildBlocFacts(
  groups: GroupFacts[],
  side: 'left' | 'right',
): BlocFacts | null {
  const members = groups.filter(
    (g) => politicalBloc(g.name) === side && (g.memberCount ?? 0) > 0,
  );
  if (members.length < 2) return null;
  const positions = new Set(members.map((g) => g.majorityPosition));
  const only = positions.size === 1 ? [...positions][0] : null;
  return {
    groups: members.map((g) => g.spokenName),
    unanimousPosition:
      only === 'pour' || only === 'contre' || only === 'abstention'
        ? only
        : null,
  };
}

export function formatDateLabel(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildBallotFacts(input: {
  id: string;
  anId: string | null;
  title: string;
  date: string;
  type: string;
  result: string | null;
  proposers?:
    | {
        officialId: string;
        name: string;
        group: string | null;
        photoUrl?: string | null;
      }[]
    | null;
  requestedBy?: string | null;
  dossierRef?: string | null;
  counts: { for: number; against: number; abstain: number; absent: number };
  /**
   * Votes avec le siège de chaque votant (Sénat : `senate_seats` ; Assemblée :
   * `votes.seat_number`), voir `buildSeating`. Absent : pas de hémicycle.
   */
  seatVotes?: { seatNumber: number | null; position: string }[] | null;
  groups: {
    groupName: string;
    memberCount: number | null;
    position: string;
    votesFor: number;
    votesAgainst: number;
    votesAbstain: number;
    votesAbsent: number;
  }[];
}): BallotFacts {
  const expressed =
    input.counts.for + input.counts.against + input.counts.abstain;
  const pct = (n: number) =>
    expressed > 0 ? Math.round((100 * n) / expressed) : 0;
  const chamber = chamberOf(input.anId);
  const fromGroups = input.groups.reduce(
    (sum, g) => sum + (g.memberCount ?? 0),
    0,
  );
  const recorded = expressed + input.counts.absent;
  const seats = Math.max(
    fromGroups,
    recorded,
    fromGroups === 0 && recorded === 0 ? CHAMBER_SIZE_FALLBACK[chamber] : 0,
  );
  const notVoting = Math.max(0, seats - expressed);

  const groups: GroupFacts[] = input.groups
    .map((g) => ({
      name: g.groupName,
      spokenName: spokenGroupName(g.groupName),
      memberCount: g.memberCount,
      majorityPosition: POSITION_LABELS[g.position] ?? g.position,
      for: g.votesFor,
      against: g.votesAgainst,
      abstain: g.votesAbstain,
      absent: g.votesAbsent,
    }))
    .sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0));

  let mostDividedGroup: BallotFacts['mostDividedGroup'] = null;
  for (const g of groups) {
    const total = g.for + g.against + g.abstain;
    if (total < 10) continue;
    const minorityShare = 1 - Math.max(g.for, g.against, g.abstain) / total;
    if (!mostDividedGroup || minorityShare > mostDividedGroup.minorityShare) {
      mostDividedGroup = {
        name: g.name,
        majorityPosition: g.majorityPosition,
        minorityShare: Math.round(minorityShare * 100) / 100,
      };
    }
  }
  if (mostDividedGroup && mostDividedGroup.minorityShare < 0.1) {
    mostDividedGroup = null;
  }

  return {
    ballotId: input.id,
    chamber: chamber === 'senat' ? 'Sénat' : 'Assemblée nationale',
    date: input.date,
    dateLabel: formatDateLabel(input.date),
    weekday: new Date(`${input.date}T12:00:00Z`).toLocaleDateString('fr-FR', {
      weekday: 'long',
      timeZone: 'UTC',
    }),
    proposers: (input.proposers ?? []).map((p) => ({
      officialId: p.officialId,
      name: p.name,
      group: p.group,
      photoUrl: p.photoUrl ?? null,
    })),
    requestedBy: input.requestedBy ?? null,
    title: input.title,
    type: input.type,
    result:
      input.result === 'adopted'
        ? 'adopté'
        : input.result === 'rejected'
          ? 'rejeté'
          : null,
    counts: { ...input.counts, expressed, seats, notVoting },
    percentOfExpressed: {
      for: pct(input.counts.for),
      against: pct(input.counts.against),
      abstain: pct(input.counts.abstain),
    },
    participationPercent: seats > 0 ? Math.round((100 * expressed) / seats) : 0,
    groups,
    seating: input.seatVotes
      ? seatingFromRows(
          input.seatVotes,
          chamber === 'senat' ? 'Sénat' : 'Assemblée nationale',
          input.date,
        )
      : null,
    blocs: {
      left: buildBlocFacts(groups, 'left'),
      right: buildBlocFacts(groups, 'right'),
    },
    mostDividedGroup,
    url: `${SITE_URL}/scrutins/${input.id}`,
    sources: officialSources(input),
  };
}

export async function loadShortFacts(
  db: NeonHttpDatabase,
  shortId: string,
): Promise<ShortFacts> {
  const [short] = await db
    .select({ id: videoShorts.id, scoreDetails: videoShorts.scoreDetails })
    .from(videoShorts)
    .where(eq(videoShorts.id, shortId))
    .limit(1);
  if (!short) throw new Error(`video_short ${shortId} introuvable`);
  // Relu à chaque chargement : --force, --rescript et select → script le
  // retrouvent tels quels, la sélection étant la seule source.
  const archive = isArchiveSelection(short.scoreDetails);

  const links = await db
    .select({
      ballotId: videoShortBallots.ballotId,
      position: videoShortBallots.position,
    })
    .from(videoShortBallots)
    .where(eq(videoShortBallots.videoShortId, shortId))
    .orderBy(videoShortBallots.position);
  // Short « thème » : aucun scrutin, les faits figés avec le script font foi
  // (chiffres datés, pas de dérive à contrôler).
  if (links.length === 0) return { shortId, ballots: [] };
  const ids = links.map((l) => l.ballotId);

  const rows = await db
    .select({
      id: ballots.id,
      anId: ballots.anId,
      title: ballots.title,
      date: ballots.date,
      type: ballots.type,
      result: ballots.result,
      proposers: ballots.proposers,
      requestedBy: ballots.requestedBy,
      dossierRef: ballots.dossierRef,
    })
    .from(ballots)
    .where(inArray(ballots.id, ids));

  const countRows = await db
    .select({
      ballotId: votes.ballotId,
      position: votes.position,
      n: sql<number>`count(*)::int`,
    })
    .from(votes)
    .where(inArray(votes.ballotId, ids))
    .groupBy(votes.ballotId, votes.position);

  const groupRows = await db
    .select({
      ballotId: ballotGroupPositions.ballotId,
      groupName: ballotGroupPositions.groupName,
      memberCount: ballotGroupPositions.memberCount,
      position: ballotGroupPositions.position,
      votesFor: ballotGroupPositions.votesFor,
      votesAgainst: ballotGroupPositions.votesAgainst,
      votesAbstain: ballotGroupPositions.votesAbstain,
      votesAbsent: ballotGroupPositions.votesAbsent,
    })
    .from(ballotGroupPositions)
    .where(inArray(ballotGroupPositions.ballotId, ids));

  // Place de chaque votant, pour poser les votes dans l'hémicycle (`loadSeatRows`,
  // lue par chambre dans le mapping ci-dessous).
  const seatVoteRows = await loadSeatRows(db, ids);

  const proposerIds = [
    ...new Set(
      rows.flatMap((r) => (r.proposers ?? []).map((p) => p.officialId)),
    ),
  ];
  const photoRows =
    proposerIds.length === 0
      ? []
      : await db
          .select({
            id: officials.id,
            photoUrl: officials.photoUrl,
            s3PhotoUrl: officials.s3PhotoUrl,
          })
          .from(officials)
          .where(inArray(officials.id, proposerIds));
  const photoById = new Map(
    photoRows.map((r) => [r.id, r.s3PhotoUrl ?? r.photoUrl ?? null]),
  );

  const facts = ids.map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`scrutin ${id} introuvable`);
    const counts = { for: 0, against: 0, abstain: 0, absent: 0 };
    for (const c of countRows) {
      if (c.ballotId === id && c.position in counts) {
        counts[c.position as keyof typeof counts] = c.n;
      }
    }
    return buildBallotFacts({
      ...row,
      proposers: (row.proposers ?? []).map((p) => ({
        ...p,
        photoUrl: photoById.get(p.officialId) ?? null,
      })),
      counts,
      seatVotes: seatVoteRows
        .filter((v) => v.ballotId === id)
        .map((v) => ({
          position: v.position,
          seatNumber: seatOfVote(
            v,
            chamberOf(row.anId) === 'senat' ? 'Sénat' : 'Assemblée nationale',
          ),
        })),
      groups: groupRows.filter((g) => g.ballotId === id),
    });
  });

  return { shortId, ballots: facts, archive };
}
