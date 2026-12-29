import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  and,
  eq,
  gte,
  inArray,
  lt,
  ne,
  notInArray,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import {
  ballots,
  votes,
  ballotGroupPositions,
  videoShorts,
  videoShortBallots,
} from '@elupedia/shared';
import { logger } from './logger.js';

/**
 * Sélection des scrutins candidats à un short vidéo.
 *
 * Déterministe et traçable : chaque critère produit un sous-score conservé
 * dans `video_shorts.score_details`. Aucun LLM ici — la pertinence doit
 * pouvoir être expliquée et rejouée à l'identique.
 *
 * Critères (voir `scoreBallot`) :
 * - objet du scrutin, lu dans le titre (ensemble d'un texte, motion de
 *   censure, article, amendement…) — le poids dominant
 * - type de scrutin (solennel, motion de censure)
 * - participation (part de l'assemblée ayant exprimé un vote)
 * - écart pour/contre (un vote serré est plus parlant)
 * - division interne des groupes (AN uniquement : le Sénat ne publie pas de
 *   position par groupe)
 * - critères spécifiques et rares (voir `scoreBonuses`) : écart en voix,
 *   Gouvernement mis en minorité sur son propre amendement, unanimité,
 *   ensemble d'un texte budgétaire. Ils se cumulent, n'apparaissent dans
 *   `score_details.bonuses` que lorsqu'ils s'appliquent, et rattrapent ce que
 *   les cinq critères généraux manquent : un vote à deux voix près en séance
 *   clairsemée, que le ratio d'écart sature à quelques points, et un vote
 *   unanime, que ce même ratio met à zéro alors qu'il se raconte.
 *
 * Les scrutins du Parlement européen sont exclus : seule la délégation
 * française est ingérée, le résultat ne peut pas en être déduit.
 *
 * Seuil dégressif : le DAG `ingest-votes` attend un short par jour, mais une
 * semaine sans vote marquant ne produit que des amendements et des articles,
 * tous sous le seuil nominal (constaté : meilleur scrutin à 19 points pour un
 * seuil à 50, donc aucun candidat). Quand rien n'atteint `minScore`, le seuil
 * redescend donc par paliers de SCORE_LADDER_STEP jusqu'à `minScoreFloor`, et
 * le premier palier qui donne un scrutin l'emporte — un seul, le meilleur :
 * un jour creux ne doit pas remplir la file de scrutins anecdotiques. Le
 * palier retenu est consigné dans `score_details.selection`, pour qu'un short
 * faible se reconnaisse à la relecture. Égaliser `minScoreFloor` et
 * `minScore` rétablit l'ancien comportement, tout ou rien.
 *
 * Dédoublonnage éditorial (04/12/2026) : le dédoublonnage ne portait que sur
 * le scrutin (`video_short_ballots`), jamais sur le texte dont il relève. Deux
 * amendements au même article du même texte faisaient donc deux shorts le même
 * jour, avec la même accroche — constaté les 09 et 10/11, le 25/11 et le
 * 01/12/2026 (amendements n° 6 et n° 7 à l'article 2 de la proposition de loi
 * sur les essais nucléaires), et un short rejeté à la relecture porte la note
 * « doublon ». `parentTextKey` donne la clé du texte parent, et elle agit deux
 * fois : dans une même exécution, `dedupeByParentText` ne garde que le mieux
 * noté des scrutins d'un même texte ; d'une exécution à l'autre, un texte déjà
 * traité dans les REPEAT_TEXT_WINDOW_DAYS derniers jours coûte
 * REPEAT_TEXT_PENALTY points. Pénalité et non exclusion, parce que la suite
 * d'un texte se raconte quand elle est plus grosse que ce qui a déjà été
 * publié : un vote sur l'ensemble à 80 points reste candidat après un short
 * sur l'un de ses amendements, un amendement jumeau à 55 points tombe sous le
 * seuil.
 *
 * Un palier dégradé exige en plus un scrutin encore d'actualité, mais la
 * limite dépend du score : DEGRADED_AGE_LADDER (voir `maxAgeHours`). Un
 * amendement à 20 points ne se raconte que deux jours, un scrutin à 48 points
 * tient cinq jours. L'ancienne limite unique de 36 h, pensée quand un repli
 * « thème » prenait la journée à défaut, laissait des semaines entières sans
 * vidéo dès que l'Assemblée ne votait plus pendant deux jours : constaté le
 * 23 et le 24/11/2026, où un article de loi à 48 points attendait, libre et
 * inutilisé (anomalie corrigée le 24/11/2026). Le seuil nominal n'est
 * toujours pas concerné : un vote marquant reste racontable sur toute la
 * fenêtre `days`.
 *
 * Repli hors fenêtre (ticket #624, décision du 28/12/2026) : un scrutin à
 * NO_AGE_LIMIT_SCORE (40) points et plus, sans limite de date, ne sort que
 * s'il n'y a rien de récent. D'abord la sélection ci-dessus sur `days` ; si
 * elle ne retient rien, le mieux noté parmi les scrutins à 40 points et plus,
 * un seul short, dont le texte parent n'a jamais eu de short (`chooseArchive`),
 * et seulement dans la législature en cours (`CURRENT_LEGISLATURE_START`).
 * Ce short porte `ageRule` « sans limite d'âge » dans `score_details.selection`.
 * Les vacances parlementaires laissaient sinon une semaine sans vidéo.
 */

/** Effectif de référence quand la source ne donne pas la taille de l'assemblée. */
export const CHAMBER_SIZE_FALLBACK: Record<'an' | 'senat', number> = {
  an: 577,
  senat: 348,
};

const CLOSENESS_FULL_WEIGHT_VOTERS = 150;

/** Écart en voix d'un scrutin « à quelques voix près » (voir `scoreBonuses`). */
export const TIGHT_MARGIN_VOTES = 5;
/** Écart en voix d'un scrutin joué à presque rien. */
export const VERY_TIGHT_MARGIN_VOTES = 2;
/**
 * Voix « pour » minimales pour qu'une unanimité compte : sous ce seuil, un vote
 * sans opposition n'est qu'une séance clairsemée, pas un accord de l'assemblée.
 */
export const UNANIMITY_MIN_VOTES = 50;

/**
 * Vote sur l'ensemble d'un texte. Sert deux fois : au critère d'objet et au
 * critère budgétaire, qui doivent rester d'accord sur ce qu'est un vote
 * d'ensemble.
 */
const ENSEMBLE_PATTERN =
  /l'ensemble (du|de la|de l')\s*(projet|proposition|texte)|ensemble du texte/i;

/** Textes financiers : loi de finances, loi de financement de la sécurité sociale. */
const BUDGET_PATTERN = /loi de finances|financement de la sécurité sociale/i;

/**
 * Amendement déposé ou repris par le Gouvernement. Un titre peut citer
 * plusieurs amendements identiques : le Gouvernement cosignataire d'un
 * amendement rejeté compte aussi comme mis en minorité.
 */
const GOVERNMENT_AMENDMENT = /amendements?\b[\s\S]*\bdu Gouvernement\b/i;

/** Pas de la descente du seuil quand aucun scrutin n'atteint `minScore`. */
export const SCORE_LADDER_STEP = 10;

/** Âge maximal, en heures, d'un scrutin retenu par un palier dégradé. */
export const MAX_DEGRADED_AGE_HOURS = 36;

/**
 * Début de la 17e législature de l'AN (ouverte le 18/07/2024). Le repli hors
 * fenêtre ne remonte pas au-delà, pour l'AN comme pour le Sénat (décision du
 * 28/12/2026). À CHANGER à chaque nouvelle législature, dissolution comprise.
 * La législature en cours est `CURRENT_LEGISLATURE` dans
 * packages/ingest/src/sources/an-scrutins.ts ; elle n'est pas importée ici,
 * `shorts` ne dépendant pas d'`ingest`.
 */
export const CURRENT_LEGISLATURE_START = '2024-07-18';

/**
 * Score à partir duquel un scrutin peut sortir en repli hors fenêtre, sans
 * limite de date (voir `chooseArchive`).
 */
export const NO_AGE_LIMIT_SCORE = 40;

/**
 * Âge maximal accepté hors du seuil nominal, selon le score du scrutin : plus
 * il est noté, plus il reste racontable longtemps. Lu du plus exigeant au plus
 * permissif, le premier palier dont `minTotal` est atteint gagne.
 */
export const DEGRADED_AGE_LADDER: { minTotal: number; hours: number }[] = [
  { minTotal: 40, hours: 120 },
  { minTotal: 30, hours: 72 },
  { minTotal: 0, hours: MAX_DEGRADED_AGE_HOURS },
];

/** Âge maximal, en heures, pour un scrutin de ce score hors seuil nominal. */
export function maxAgeHours(total: number): number {
  return (
    DEGRADED_AGE_LADDER.find((p) => total >= p.minTotal)?.hours ??
    MAX_DEGRADED_AGE_HOURS
  );
}

/**
 * Date la plus ancienne qu'un palier dégradé accepte, au format
 * `YYYY-MM-DD` (comme `ballots.date`).
 *
 * Piège : `ballots.date` est une date sans heure, les sources ne publiant pas
 * l'horaire du scrutin. L'âge est donc compté depuis la fin de la journée du
 * scrutin — l'instant le plus tardif où il a pu avoir lieu —, ce qui revient
 * à comparer les dates. Un scrutin de la veille reste donc admis jusqu'à midi
 * le lendemain avec 36 heures, et l'avant-veille jusqu'à minuit passé.
 */
export function freshnessFloorDate(
  now: Date,
  hours = MAX_DEGRADED_AGE_HOURS,
): string {
  return new Date(now.getTime() - hours * 3_600_000).toISOString().slice(0, 10);
}

/** Vrai si un scrutin est encore d'actualité pour son score (`maxAgeHours`). */
export function isWithinAgeLimit(
  ballotDate: string,
  total: number,
  now: Date,
): boolean {
  return ballotDate >= freshnessFloorDate(now, maxAgeHours(total));
}

/**
 * Seuils à essayer, du plus exigeant au plus permissif : `minScore`, puis les
 * multiples de SCORE_LADDER_STEP strictement en dessous, puis le plancher.
 * Un plancher supérieur ou égal au seuil demandé ne donne qu'un palier.
 */
export function thresholdLadder(minScore: number, floor: number): number[] {
  const ladder = [minScore];
  if (floor >= minScore) return ladder;
  let next = Math.floor((minScore - 1) / SCORE_LADDER_STEP) * SCORE_LADDER_STEP;
  for (; next > floor; next -= SCORE_LADDER_STEP) ladder.push(next);
  ladder.push(floor);
  return ladder;
}

export interface BallotForScoring {
  id: string;
  anId: string | null;
  title: string;
  /** Dossier législatif du texte ; null au Sénat, qui ne le publie pas. */
  dossierRef: string | null;
  date: string;
  type: string;
  result: string | null;
  counts: { for: number; against: number; abstain: number; absent: number };
  groups: {
    groupName: string;
    memberCount: number | null;
    votesFor: number;
    votesAgainst: number;
    votesAbstain: number;
  }[];
}

/**
 * Critère spécifique déclenché par un scrutin. Rare par construction : la
 * liste est vide pour la grande majorité des scrutins, et un ancien
 * `score_details` n'a pas le champ du tout (lecture tolérante attendue).
 */
export interface ScoreBonus {
  label: string;
  points: number;
}

export interface ScoreDetails {
  subject: { label: string; points: number };
  ballotType: { label: string; points: number };
  participation: { ratio: number; points: number };
  closeness: { margin: number | null; points: number };
  division: { group: string | null; minorityShare: number; points: number };
  bonuses: ScoreBonus[];
  total: number;
}

export function chamberOf(anId: string | null): 'an' | 'senat' {
  return anId?.startsWith('senat-') ? 'senat' : 'an';
}

/** Points retirés à un scrutin dont le texte a déjà fait l'objet d'un short. */
export const REPEAT_TEXT_PENALTY = 25;

/** Fenêtre, en jours, où un texte déjà traité pénalise ses autres scrutins. */
export const REPEAT_TEXT_WINDOW_DAYS = 14;

/**
 * Texte soumis à l'assemblée, lu dans l'intitulé du scrutin à défaut de
 * dossier législatif. Le premier des libellés rencontrés gagne : l'intitulé
 * cite d'abord ce qui est voté (amendement, article, motion) puis le texte
 * auquel il s'applique, jamais l'inverse.
 */
const PARENT_TEXT_PATTERN =
  /(projets? de loi|propositions? de loi|propositions? de résolution|projets? de révision)\b[\s\S]*/i;

/**
 * Clé du texte dont relève un scrutin, pour ne pas raconter deux fois le même
 * texte (voir l'en-tête). Le dossier législatif quand la source le donne —
 * l'AN pour les 1 196 scrutins de septembre à novembre 2026 —, sinon le
 * libellé du texte normalisé, seule prise au Sénat, qui ne publie aucun
 * dossier (217 scrutins sur la même période) mais nomme le texte en fin
 * d'intitulé (« … figurant à l'état B du projet de loi de finances pour
 * 2027 »).
 *
 * `null` quand l'intitulé ne nomme aucun texte (motion de censure,
 * déclaration du Gouvernement) : sans texte parent, rien à dédoublonner, et un
 * scrutin ne doit jamais être écarté faute de clé.
 *
 * Piège : la clé est tronquée, donc deux lectures d'un même texte au Sénat
 * (« première lecture », « nouvelle lecture ») peuvent rester distinctes. Côté
 * AN le dossier les réunit, et la pénalité — non l'exclusion — laisse de
 * toute façon passer la lecture suivante si elle pèse plus lourd.
 */
export function parentTextKey(
  ballot: Pick<BallotForScoring, 'dossierRef' | 'title'>,
): string | null {
  if (ballot.dossierRef) return `dossier:${ballot.dossierRef}`;
  const match = ballot.title.match(PARENT_TEXT_PATTERN);
  if (!match) return null;
  const normalised = match[0]
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 120);
  return normalised === '' ? null : `texte:${normalised}`;
}

interface SubjectRule {
  label: string;
  pattern: RegExp;
  points: number;
}

/** Première règle qui matche gagne : du plus spécifique au plus général. */
const SUBJECT_RULES: SubjectRule[] = [
  { label: 'motion de censure', pattern: /motion de censure/i, points: 50 },
  {
    label: 'confiance / déclaration du Gouvernement',
    // « article 49 » seul serait ambigu : les textes examinés ont aussi un
    // article 49. On vise l'alinéa 3 ou l'engagement de responsabilité.
    pattern:
      /déclaration du gouvernement|question de confiance|49[\s.,-]*(alinéa\s*)?3\b|engag\w* (de )?(la |sa )?responsabilité/i,
    points: 45,
  },
  { label: 'ensemble du texte', pattern: ENSEMBLE_PATTERN, points: 40 },
  {
    label: 'proposition de résolution',
    pattern: /proposition de résolution/i,
    points: 35,
  },
  {
    label: 'motion de rejet / renvoi',
    pattern: /motion de (rejet|renvoi)/i,
    points: 30,
  },
  { label: 'sous-amendement', pattern: /sous-amendement/i, points: -5 },
  { label: 'amendement', pattern: /amendement/i, points: 0 },
  { label: 'article', pattern: /\bl'article\b|\barticle \d/i, points: 10 },
];

export function scoreSubject(title: string): ScoreDetails['subject'] {
  for (const rule of SUBJECT_RULES) {
    if (rule.pattern.test(title)) {
      return { label: rule.label, points: rule.points };
    }
  }
  return { label: 'autre', points: 15 };
}

export function scoreBallotType(type: string): ScoreDetails['ballotType'] {
  const t = type.toLowerCase();
  if (t.includes('motion de censure')) return { label: type, points: 15 };
  if (t.includes('solennel')) return { label: type, points: 15 };
  return { label: type, points: 0 };
}

/**
 * Critères spécifiques, cumulables, qui ne s'appliquent presque jamais (sur les
 * 1 079 scrutins AN/Sénat de septembre à novembre 2026 : 115 scrutins à cinq
 * voix près dont 56 à deux, 44 unanimités, 8 amendements du Gouvernement
 * rejetés, 2 votes sur l'ensemble d'un texte budgétaire).
 *
 * Ils existent parce que les critères généraux manquent deux situations :
 * l'écart en ratio sature un vote serré joué à deux voix dans un hémicycle
 * clairsemé (25 contre 23 ne vaut que quelques points), et il met à zéro un
 * vote unanime, qui est pourtant un fait en soi.
 */
export function scoreBonuses(ballot: BallotForScoring): ScoreBonus[] {
  const bonuses: ScoreBonus[] = [];
  const decided = ballot.counts.for + ballot.counts.against;
  const gap = Math.abs(ballot.counts.for - ballot.counts.against);
  if (decided > 0 && gap <= TIGHT_MARGIN_VOTES) {
    bonuses.push({
      label: gap === 0 ? 'égalité des voix' : `écart de ${gap} voix`,
      points: gap <= VERY_TIGHT_MARGIN_VOTES ? 15 : 10,
    });
  }
  // Le Gouvernement battu sur son propre amendement : un fait notable que le
  // critère d'objet note 0, « amendement » étant la matière ordinaire.
  if (ballot.result === 'rejected' && GOVERNMENT_AMENDMENT.test(ballot.title)) {
    bonuses.push({
      label: 'amendement du Gouvernement rejeté',
      points: 20,
    });
  }
  if (ballot.counts.against === 0 && ballot.counts.for >= UNANIMITY_MIN_VOTES) {
    bonuses.push({
      label: `unanimité (${ballot.counts.for} voix pour, aucune contre)`,
      points: 10,
    });
  }
  if (
    ENSEMBLE_PATTERN.test(ballot.title) &&
    BUDGET_PATTERN.test(ballot.title)
  ) {
    bonuses.push({ label: "ensemble d'un texte budgétaire", points: 15 });
  }
  return bonuses;
}

export function scoreBallot(ballot: BallotForScoring): ScoreDetails {
  const subject = scoreSubject(ballot.title);
  const ballotType = scoreBallotType(ballot.type);

  const expressed =
    ballot.counts.for + ballot.counts.against + ballot.counts.abstain;
  const fromGroups = ballot.groups.reduce(
    (s, g) => s + (g.memberCount ?? 0),
    0,
  );
  const recorded = expressed + ballot.counts.absent;
  const chamberSize = Math.max(
    fromGroups,
    recorded,
    fromGroups === 0 && recorded === 0
      ? CHAMBER_SIZE_FALLBACK[chamberOf(ballot.anId)]
      : 0,
  );
  const ratio = chamberSize > 0 ? expressed / chamberSize : 0;
  const participation = {
    ratio: round(ratio),
    points: Math.round(20 * Math.min(ratio, 1)),
  };

  const decided = ballot.counts.for + ballot.counts.against;
  const margin =
    decided > 0
      ? Math.abs(ballot.counts.for - ballot.counts.against) / decided
      : null;
  // Un vote serré n'est parlant que s'il y a eu des votants : un 25-25 sur un
  // amendement en séance clairsemée ne vaut pas un 280-260. Saturation à
  // CLOSENESS_FULL_WEIGHT_VOTERS votants exprimés.
  const weight = Math.min(1, expressed / CLOSENESS_FULL_WEIGHT_VOTERS);
  const closeness = {
    margin: margin === null ? null : round(margin),
    points: margin === null ? 0 : Math.round(20 * (1 - margin) * weight),
  };

  let division: ScoreDetails['division'] = {
    group: null,
    minorityShare: 0,
    points: 0,
  };
  for (const g of ballot.groups) {
    const total = g.votesFor + g.votesAgainst + g.votesAbstain;
    // Les petits groupes (non-inscrits, etc.) divergent par nature : ignorés.
    if (total < 10) continue;
    const majority = Math.max(g.votesFor, g.votesAgainst, g.votesAbstain);
    const minorityShare = 1 - majority / total;
    if (minorityShare > division.minorityShare) {
      division = {
        group: g.groupName,
        minorityShare: round(minorityShare),
        // 50 % de dissidents (division maximale) = 15 points.
        points: Math.round(15 * Math.min(minorityShare / 0.5, 1)),
      };
    }
  }

  const bonuses = scoreBonuses(ballot);
  const total =
    subject.points +
    ballotType.points +
    participation.points +
    closeness.points +
    division.points +
    bonuses.reduce((sum, b) => sum + b.points, 0);

  return {
    subject,
    ballotType,
    participation,
    closeness,
    division,
    bonuses,
    total,
  };
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export interface SelectionOptions {
  /** Fenêtre glissante, en jours, sur `ballots.date`. */
  days: number;
  /** Nombre maximal de candidats créés par exécution. */
  maxShorts: number;
  /** Score minimal pour devenir candidat. */
  minScore: number;
  /**
   * Plancher sous lequel le seuil ne descend pas quand rien n'atteint
   * `minScore`. Égal à `minScore` : pas de descente.
   */
  minScoreFloor: number;
  dryRun: boolean;
  now?: Date;
}

/**
 * Règle qui a retenu un scrutin, consignée dans `score_details.selection` :
 * `nominal` (seuil demandé, fenêtre `days`), `palier dégradé` (seuil abaissé,
 * limite d'âge de DEGRADED_AGE_LADDER respectée), `sans limite d'âge` (repli
 * hors fenêtre à NO_AGE_LIMIT_SCORE points et plus, voir `chooseArchive`).
 */
export type AgeRule = 'nominal' | 'palier dégradé' | "sans limite d'âge";

/** Comment le seuil a été atteint, consigné dans `score_details.selection`. */
export interface SelectionTrace {
  /** Seuil demandé (`--min-score`). */
  requested: number;
  /** Seuil qui a effectivement retenu ce scrutin. */
  applied: number;
  /** true quand le scrutin n'aurait pas passé le seuil demandé. */
  degraded: boolean;
  /** Règle qui a retenu ce scrutin (voir `AgeRule`). */
  ageRule: AgeRule;
  /** Âge du scrutin, en jours, compté depuis `ballots.date`. */
  ageDays: number;
}

/** Trace de sélection d'un scrutin retenu (voir `SelectionTrace`). */
export function selectionTrace(
  ranked: Pick<RankedBallot, 'ballot' | 'details'>,
  options: {
    requested: number;
    applied: number;
    now: Date;
    /** true pour un repli hors fenêtre (`chooseArchive`). */
    archive?: boolean;
  },
): SelectionTrace {
  const degraded = options.applied < options.requested;
  const today = options.now.toISOString().slice(0, 10);
  const ageDays = Math.round(
    (Date.parse(today) - Date.parse(ranked.ballot.date)) / 86_400_000,
  );
  const ageRule: AgeRule = options.archive
    ? "sans limite d'âge"
    : degraded
      ? 'palier dégradé'
      : 'nominal';
  return {
    requested: options.requested,
    applied: options.applied,
    degraded,
    ageRule,
    ageDays,
  };
}

export interface RankedBallot {
  ballot: BallotForScoring;
  details: ScoreDetails;
  /** Clé du texte parent (`parentTextKey`), null si l'intitulé n'en nomme aucun. */
  parentTextKey: string | null;
  alreadyUsed: boolean;
}

/**
 * Scrutins AN/Sénat dont la date répond à `scope`, avec leurs votes et leurs
 * positions de groupe. Les sous-requêtes passent par la même condition, sans
 * liste d'identifiants : l'historique entier tient dans une seule requête.
 */
async function loadBallots(
  db: NeonHttpDatabase,
  scope: SQL,
): Promise<BallotForScoring[]> {
  const rows = await db
    .select({
      id: ballots.id,
      anId: ballots.anId,
      title: ballots.title,
      date: ballots.date,
      type: ballots.type,
      result: ballots.result,
      dossierRef: ballots.dossierRef,
    })
    .from(ballots)
    .where(scope);
  if (rows.length === 0) return [];

  const scopedIds = db.select({ id: ballots.id }).from(ballots).where(scope);

  const countRows = await db
    .select({
      ballotId: votes.ballotId,
      position: votes.position,
      n: sql<number>`count(*)::int`,
    })
    .from(votes)
    .where(inArray(votes.ballotId, scopedIds))
    .groupBy(votes.ballotId, votes.position);

  const groupRows = await db
    .select({
      ballotId: ballotGroupPositions.ballotId,
      groupName: ballotGroupPositions.groupName,
      memberCount: ballotGroupPositions.memberCount,
      votesFor: ballotGroupPositions.votesFor,
      votesAgainst: ballotGroupPositions.votesAgainst,
      votesAbstain: ballotGroupPositions.votesAbstain,
    })
    .from(ballotGroupPositions)
    .where(inArray(ballotGroupPositions.ballotId, scopedIds));

  const byId = new Map<string, BallotForScoring>(
    rows.map((r) => [
      r.id,
      {
        ...r,
        counts: { for: 0, against: 0, abstain: 0, absent: 0 },
        groups: [],
      },
    ]),
  );
  for (const c of countRows) {
    const b = byId.get(c.ballotId);
    if (b && c.position in b.counts) {
      b.counts[c.position as keyof typeof b.counts] = c.n;
    }
  }
  for (const g of groupRows) {
    byId.get(g.ballotId)?.groups.push(g);
  }
  return [...byId.values()];
}

/** Scrutins datés à partir de `since` (fenêtre `days`). */
export async function loadRecentBallots(
  db: NeonHttpDatabase,
  since: string,
): Promise<BallotForScoring[]> {
  return loadBallots(
    db,
    and(gte(ballots.date, since), ne(ballots.type, 'europarl'))!,
  );
}

/**
 * Scrutins datés avant `since` : seuls ceux qui atteignent NO_AGE_LIMIT_SCORE
 * peuvent servir, et c'est `chooseCandidates` qui le tranche.
 */
export async function loadBallotsBefore(
  db: NeonHttpDatabase,
  since: string,
): Promise<BallotForScoring[]> {
  return loadBallots(
    db,
    olderBallotsScope(
      since,
      db
        .select({ ballotId: videoShortBallots.ballotId })
        .from(videoShortBallots),
    ),
  );
}

/**
 * Condition SQL des scrutins du repli hors fenêtre : datés avant `since`, dans
 * la législature en cours (CURRENT_LEGISLATURE_START), hors europarl et hors
 * scrutins déjà liés à un short (`usedBallotIds`, sous-requête).
 */
export function olderBallotsScope(
  since: string,
  usedBallotIds: SQLWrapper,
): SQL {
  return and(
    lt(ballots.date, since),
    gte(ballots.date, CURRENT_LEGISLATURE_START),
    ne(ballots.type, 'europarl'),
    notInArray(ballots.id, usedBallotIds),
  )!;
}

/**
 * Textes parents déjà portés par un short, et la date du scrutin le plus
 * récent de chacun, sans limite de date. Les shorts rejetés à la relecture
 * sont écartés : leur texte n'a jamais été publié. Les candidats et brouillons
 * comptent : ils sont en route vers la publication. `recentUsedTexts` ne
 * garde que la fenêtre de la pénalité ; le repli hors fenêtre les exclut tous.
 */
export async function loadUsedTexts(
  db: NeonHttpDatabase,
): Promise<Map<string, string>> {
  const rows = await db
    .select({
      dossierRef: ballots.dossierRef,
      title: ballots.title,
      date: ballots.date,
    })
    .from(videoShortBallots)
    .innerJoin(ballots, eq(ballots.id, videoShortBallots.ballotId))
    .innerJoin(videoShorts, eq(videoShorts.id, videoShortBallots.videoShortId))
    .where(ne(videoShorts.status, 'rejected'));

  const used = new Map<string, string>();
  for (const row of rows) {
    const key = parentTextKey(row);
    if (key === null) continue;
    const previous = used.get(key);
    if (previous === undefined || row.date > previous) used.set(key, row.date);
  }
  return used;
}

/**
 * Sous-ensemble de `loadUsedTexts` dont le scrutin le plus récent tombe dans
 * les REPEAT_TEXT_WINDOW_DAYS derniers jours : seuls ceux-là pénalisent la
 * sélection habituelle.
 */
export function recentUsedTexts(
  used: Map<string, string>,
  now: Date,
  days = REPEAT_TEXT_WINDOW_DAYS,
): Map<string, string> {
  const since = freshnessFloorDate(now, days * 24);
  return new Map([...used].filter(([, date]) => date >= since));
}

/**
 * Classement décroissant, pénalité de texte déjà traité comprise.
 *
 * `usedTexts` donne, par clé de texte parent, la date du scrutin le plus
 * récent déjà porté par un short (voir `loadUsedTexts`). Elle retire
 * REPEAT_TEXT_PENALTY points et se lit dans `score_details.bonuses`, comme
 * les autres critères : un short faible doit pouvoir s'expliquer à la
 * relecture. Un scrutin déjà utilisé n'est pas pénalisé — c'est son propre
 * short que la pénalité compterait.
 */
export function rankBallots(
  candidates: BallotForScoring[],
  usedBallotIds: Set<string>,
  usedTexts: Map<string, string> = new Map(),
): RankedBallot[] {
  return candidates
    .map((ballot) => {
      const details = scoreBallot(ballot);
      const key = parentTextKey(ballot);
      const alreadyUsed = usedBallotIds.has(ballot.id);
      const previous = key === null ? undefined : usedTexts.get(key);
      if (previous !== undefined && !alreadyUsed) {
        details.bonuses.push({
          label: `texte déjà traité le ${previous}`,
          points: -REPEAT_TEXT_PENALTY,
        });
        details.total -= REPEAT_TEXT_PENALTY;
      }
      return { ballot, details, parentTextKey: key, alreadyUsed };
    })
    .sort(
      (a, b) =>
        b.details.total - a.details.total ||
        b.ballot.date.localeCompare(a.ballot.date),
    );
}

/**
 * Un scrutin au plus par texte parent, le mieux noté. Attend une liste déjà
 * classée (`rankBallots`) : c'est le premier de chaque texte qui est gardé.
 * Un scrutin sans clé passe toujours.
 */
export function dedupeByParentText(ranked: RankedBallot[]): RankedBallot[] {
  const seen = new Set<string>();
  return ranked.filter((r) => {
    if (r.parentTextKey === null) return true;
    if (seen.has(r.parentTextKey)) return false;
    seen.add(r.parentTextKey);
    return true;
  });
}

/**
 * Sélection sur la fenêtre `days`, comme avant #624 : le seuil nominal retient
 * jusqu'à `maxShorts` scrutins de `since` ; sinon, les seuils dégradés (limite
 * d'âge de son score, DEGRADED_AGE_LADDER) retiennent un seul scrutin, le
 * mieux noté. L'éligibilité à l'âge filtre avant le dédoublonnage par texte :
 * un ancien scrutin hors limite ne doit pas évincer un frais du même texte.
 * Un seul texte par exécution (`dedupeByParentText`), exclusion des scrutins
 * déjà utilisés.
 */
export function chooseCandidates(
  ranked: RankedBallot[],
  options: Pick<
    SelectionOptions,
    'minScore' | 'minScoreFloor' | 'maxShorts' | 'now'
  > & {
    /** Début de la fenêtre `days` (`YYYY-MM-DD`) pour le seuil nominal. */
    since?: string;
  },
): { chosen: RankedBallot[]; applied: number } {
  const candidates = ranked.filter((r) => !r.alreadyUsed);
  const now = options.now ?? new Date();
  const ladder = thresholdLadder(options.minScore, options.minScoreFloor);
  for (const [index, threshold] of ladder.entries()) {
    const aged = candidates.filter((r) =>
      index === 0
        ? options.since === undefined || r.ballot.date >= options.since
        : isWithinAgeLimit(r.ballot.date, r.details.total, now),
    );
    const eligible = dedupeByParentText(aged).filter(
      (r) => r.details.total >= threshold,
    );
    if (eligible.length === 0) continue;
    return {
      chosen: eligible.slice(0, index === 0 ? options.maxShorts : 1),
      applied: threshold,
    };
  }
  return { chosen: [], applied: options.minScore };
}

/**
 * Repli hors fenêtre (ticket #624) : le mieux noté parmi les scrutins à
 * NO_AGE_LIMIT_SCORE points et plus, sans limite de date, un seul. Exclut les
 * scrutins déjà utilisés et ceux dont le texte parent a déjà eu un short, quelle
 * que soit sa date (`excludedTexts`, voir `loadUsedTexts`). Un scrutin sans texte
 * parent reste éligible. Attend une liste classée (`rankBallots`).
 */
export function chooseArchive(
  ranked: RankedBallot[],
  excludedTexts: ReadonlySet<string>,
): RankedBallot | null {
  const pool = dedupeByParentText(
    ranked.filter(
      (r) =>
        !r.alreadyUsed &&
        r.details.total >= NO_AGE_LIMIT_SCORE &&
        (r.parentTextKey === null || !excludedTexts.has(r.parentTextKey)),
    ),
  );
  return pool[0] ?? null;
}

/**
 * Décision complète : `chooseCandidates` sur les scrutins récents ; si rien
 * n'est retenu, `chooseArchive` sur les anciens, chargés seulement à ce
 * moment (`loadOlder`). Un short hors fenêtre est toujours seul, au seuil
 * NO_AGE_LIMIT_SCORE.
 */
export async function selectWithFallback(
  recent: RankedBallot[],
  options: Pick<
    SelectionOptions,
    'minScore' | 'minScoreFloor' | 'maxShorts' | 'now'
  > & { since?: string },
  archive: {
    excludedTexts: ReadonlySet<string>;
    loadOlder: () => Promise<RankedBallot[]>;
  },
): Promise<{ chosen: RankedBallot[]; applied: number; archive: boolean }> {
  const first = chooseCandidates(recent, options);
  if (first.chosen.length > 0) return { ...first, archive: false };
  const pick = chooseArchive(await archive.loadOlder(), archive.excludedTexts);
  if (pick === null) {
    return { chosen: [], applied: options.minScore, archive: false };
  }
  return { chosen: [pick], applied: NO_AGE_LIMIT_SCORE, archive: true };
}

export async function selectShortCandidates(
  db: NeonHttpDatabase,
  options: SelectionOptions,
): Promise<{ ranked: RankedBallot[]; created: string[] }> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - options.days * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const recent = await loadRecentBallots(db, since);
  logger.info(
    `${recent.length} scrutins AN/Sénat depuis le ${since} (${options.days} j)`,
  );

  const used = new Set<string>();
  const usedRows = await db
    .select({ ballotId: videoShortBallots.ballotId })
    .from(videoShortBallots);
  for (const r of usedRows) used.add(r.ballotId);

  const allUsedTexts = await loadUsedTexts(db);
  const usedTexts = recentUsedTexts(allUsedTexts, now);
  const ranked = rankBallots(recent, used, usedTexts);

  let olderRanked: RankedBallot[] = [];
  const { chosen, applied, archive } = await selectWithFallback(
    ranked,
    { ...options, now, since },
    {
      excludedTexts: new Set(allUsedTexts.keys()),
      loadOlder: async () => {
        const older = await loadBallotsBefore(db, since);
        logger.info(
          `aucun scrutin récent retenu : ${older.length} scrutins plus anciens examinés pour le repli à ${NO_AGE_LIMIT_SCORE} points (depuis le ${CURRENT_LEGISLATURE_START}, législature en cours)`,
        );
        olderRanked = rankBallots(older, used, usedTexts);
        return olderRanked;
      },
    },
  );

  if (archive) {
    logger.info(
      `repli sur un scrutin à ${NO_AGE_LIMIT_SCORE} points et plus, sans limite de date (rien de récent)`,
    );
  } else if (chosen.length === 0) {
    logger.warn(
      `rien retenu : aucun scrutin récent ne passe la limite d'âge de son score sous le seuil (${DEGRADED_AGE_LADDER.map(
        (p) => `${p.hours} h à partir de ${p.minTotal}`,
      ).join(
        ', ',
      )}), ni scrutin à ${NO_AGE_LIMIT_SCORE} points et plus hors fenêtre sans texte déjà traité`,
    );
  } else if (applied < options.minScore) {
    logger.warn(
      `aucun scrutin à ${options.minScore} points : seuil ramené à ${applied}, 1 short retenu`,
    );
  }

  const created: string[] = [];
  for (const r of chosen) {
    if (options.dryRun) {
      logger.info(
        `[dry-run] candidat : ${r.ballot.title} (${r.details.total})`,
      );
      continue;
    }
    const [short] = await db
      .insert(videoShorts)
      .values({
        status: 'candidate',
        score: r.details.total,
        scoreDetails: {
          ...r.details,
          selection: selectionTrace(r, {
            requested: options.minScore,
            applied,
            now,
            archive,
          }),
        },
      })
      .returning({ id: videoShorts.id });
    await db.insert(videoShortBallots).values({
      videoShortId: short!.id,
      ballotId: r.ballot.id,
      position: 0,
    });
    created.push(short!.id);
    logger.info(
      `candidat ${short!.id} : ${r.ballot.title} (score ${r.details.total})`,
    );
  }

  const ordered = [...ranked, ...olderRanked].sort(
    (a, b) => b.details.total - a.details.total,
  );
  return { ranked: ordered, created };
}

export function formatRanking(ranked: RankedBallot[], limit = 15): string {
  const lines = ranked.slice(0, limit).map((r, i) => {
    const d = r.details;
    const flag = r.alreadyUsed ? ' [déjà utilisé]' : '';
    const title =
      r.ballot.title.length > 90
        ? `${r.ballot.title.slice(0, 87)}…`
        : r.ballot.title;
    return [
      `${String(i + 1).padStart(2)}. ${d.total.toString().padStart(3)}  ${r.ballot.date}  ${chamberOf(r.ballot.anId).toUpperCase().padEnd(5)} ${title}${flag}`,
      `      objet ${d.subject.points} (${d.subject.label}) · type ${d.ballotType.points} · participation ${d.participation.points} (${Math.round(d.participation.ratio * 100)} %) · écart ${d.closeness.points}${d.closeness.margin === null ? '' : ` (marge ${Math.round(d.closeness.margin * 100)} %)`} · division ${d.division.points}${d.division.group ? ` (${d.division.group}, ${Math.round(d.division.minorityShare * 100)} %)` : ''}${(d.bonuses ?? []).map((b) => ` · ${b.points >= 0 ? '+' : ''}${b.points} ${b.label}`).join('')} · résultat ${r.ballot.result ?? '?'}`,
    ].join('\n');
  });
  return lines.join('\n');
}
