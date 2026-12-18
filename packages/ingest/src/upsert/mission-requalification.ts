/**
 * Repérage des « missions » AN requalifiées en `charge_de_mission` (#522).
 *
 * Avant le correctif `5fd4522`, l'ingestion a créé des mandats `ministre` à
 * partir de lignes MINISTERE de qualité « en mission » (chargé de mission
 * confié par le Premier ministre) : ce ne sont pas des mandats gouvernementaux.
 * Décision de Mathieu (18/12/2026, option A) : `mission_validee` en lot, via
 * `applyMandateCorrection` (type `charge_de_mission`, hors `/gouvernement`,
 * pas d'`information_fausse`).
 *
 * Critère de périmètre (pur, sans écriture) :
 * - une ligne MINISTERE de qualité exactement « en mission » (AMO30) ;
 * - sans ligne gouvernementale à la même date de début pour le même acteur ;
 * - rapprochée d'un mandat de type `ministre` de la base sur
 *   (`officials.an_id`, `mandates.start_date`). Un seul mandat possible : sinon
 *   la ligne est écartée et signalée (ambiguë) ;
 * - mandat non déjà corrigé (`mandate_corrections`).
 *
 * Seul le type `ministre` est visé (ticket #522) : `premier_ministre` et
 * `secretaire_etat` ne sont jamais rapprochés ici.
 *
 * Fonctions : `missionCandidates` (lignes AN → candidats), `planMissionRequalifications`
 * (candidats + mandats de la base → plan et motifs d'écart),
 * `mixedMissionActors` (acteurs avec une ligne « en mission » et une ligne
 * gouvernementale à d'autres dates : à signaler, pas à écrire). Aucune lecture
 * ni écriture de base ici : `run-mission-requalification.ts` lit et écrit.
 *
 * Pièges :
 * - Les lignes AN d'un même acteur et d'une même date de début ne forment
 *   qu'un candidat (la première ligne sert de référence pour la fin et la qualité).
 * - Les lignes « en mission » écartées parce qu'une ligne gouvernementale existe
 *   à la même date sont comptées à part (`excludedByGovernmentLine`).
 *
 * Appelé par run-mission-requalification.ts. Testé dans mission-requalification.test.ts.
 */
import {
  isGovernmentQuality,
  type MinistereLine,
} from '../sources/assemblee-nationale.js';

/** Qualité AN exacte d'une mission (comparée sans casse ni espaces de bord). */
const MISSION_QUALITY = /^en mission$/i;

/** Seul type de mandat visé par la requalification (#522). */
export const REQUALIFIABLE_MANDATE_TYPE = 'ministre';

export interface MissionCandidate {
  anId: string;
  startDate: string;
  endDate?: string;
  libQualite: string;
}

export interface MissionCandidatesResult {
  /** Lignes MINISTERE « en mission » lues (avant regroupement). */
  missionLines: number;
  candidates: MissionCandidate[];
  /** Lignes « en mission » écartées : une ligne gouvernementale existe à la même date. */
  excludedByGovernmentLine: number;
}

/** Transforme les lignes MINISTERE de l'AMO30 en candidats à la requalification. */
export function missionCandidates(
  lines: MinistereLine[],
): MissionCandidatesResult {
  const missionLines = lines.filter((l) =>
    MISSION_QUALITY.test(l.libQualite.trim()),
  );
  const govKeys = new Set(
    lines
      .filter((l) => isGovernmentQuality(l.libQualite))
      .map((l) => `${l.anId}|${l.dateDebut}`),
  );
  const seen = new Set<string>();
  const candidates: MissionCandidate[] = [];
  let excludedByGovernmentLine = 0;
  for (const line of missionLines) {
    const key = `${line.anId}|${line.dateDebut}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (govKeys.has(key)) {
      excludedByGovernmentLine++;
      continue;
    }
    candidates.push({
      anId: line.anId,
      startDate: line.dateDebut,
      endDate: line.dateFin,
      libQualite: line.libQualite.trim(),
    });
  }
  return {
    missionLines: missionLines.length,
    candidates,
    excludedByGovernmentLine,
  };
}

/** Mandat gouvernemental de la base, avec l'identifiant AN de sa fiche. */
export interface GovernmentMandateRow {
  mandateId: string;
  officialId: string;
  anId: string;
  type: string;
  startDate: string;
  endDate: string | null;
}

export interface MissionPlanItem {
  mandateId: string;
  officialId: string;
  anId: string;
  previousType: string;
  startDate: string;
  endDate?: string;
  libQualite: string;
}

export type MissionSkipReason =
  | 'aucun mandat ministre à cette date'
  | 'plusieurs mandats ministre à cette date'
  | 'mandat déjà corrigé';

export interface MissionSkip {
  anId: string;
  startDate: string;
  libQualite: string;
  reason: MissionSkipReason;
}

export interface MissionPlan {
  missionLines: number;
  candidates: number;
  excludedByGovernmentLine: number;
  items: MissionPlanItem[];
  skipped: MissionSkip[];
}

/**
 * Rapproche les candidats des mandats `ministre` de la base. `corrected` :
 * identifiants des mandats qui ont déjà une décision (`mandate_corrections`).
 * Un candidat sans mandat, ou avec plusieurs, n'est pas écrit.
 */
export function planMissionRequalifications(
  lines: MinistereLine[],
  mandates: GovernmentMandateRow[],
  corrected: ReadonlySet<string>,
): MissionPlan {
  const { missionLines, candidates, excludedByGovernmentLine } =
    missionCandidates(lines);
  const byKey = new Map<string, GovernmentMandateRow[]>();
  for (const m of mandates) {
    if (m.type !== REQUALIFIABLE_MANDATE_TYPE) continue;
    const key = `${m.anId}|${m.startDate}`;
    const list = byKey.get(key) ?? [];
    list.push(m);
    byKey.set(key, list);
  }

  const items: MissionPlanItem[] = [];
  const skipped: MissionSkip[] = [];
  for (const c of candidates) {
    const matches = byKey.get(`${c.anId}|${c.startDate}`) ?? [];
    const base = {
      anId: c.anId,
      startDate: c.startDate,
      libQualite: c.libQualite,
    };
    if (matches.length === 0) {
      skipped.push({ ...base, reason: 'aucun mandat ministre à cette date' });
      continue;
    }
    if (matches.length > 1) {
      skipped.push({
        ...base,
        reason: 'plusieurs mandats ministre à cette date',
      });
      continue;
    }
    const [m] = matches;
    if (corrected.has(m.mandateId)) {
      skipped.push({ ...base, reason: 'mandat déjà corrigé' });
      continue;
    }
    items.push({
      mandateId: m.mandateId,
      officialId: m.officialId,
      anId: c.anId,
      previousType: m.type,
      startDate: c.startDate,
      endDate: c.endDate,
      libQualite: c.libQualite,
    });
  }
  return {
    missionLines,
    candidates: candidates.length,
    excludedByGovernmentLine,
    items,
    skipped,
  };
}

/** Acteur avec une ligne « en mission » et une ligne gouvernementale à d'autres dates. */
export interface MixedMissionActor {
  anId: string;
  missionDates: string[];
  governmentDates: string[];
}

/**
 * Acteurs qui ont à la fois une ligne « en mission » et une ligne
 * gouvernementale à d'autres dates de début. Ils ne sont pas écartés par la
 * règle de date : le dry-run les liste pour arbitrage humain.
 */
export function mixedMissionActors(
  lines: MinistereLine[],
): MixedMissionActor[] {
  const byActor = new Map<
    string,
    { mission: Set<string>; government: Set<string> }
  >();
  for (const l of lines) {
    const isMission = MISSION_QUALITY.test(l.libQualite.trim());
    const isGov = isGovernmentQuality(l.libQualite);
    if (!isMission && !isGov) continue;
    const entry = byActor.get(l.anId) ?? {
      mission: new Set<string>(),
      government: new Set<string>(),
    };
    if (isMission) entry.mission.add(l.dateDebut);
    if (isGov) entry.government.add(l.dateDebut);
    byActor.set(l.anId, entry);
  }
  const mixed: MixedMissionActor[] = [];
  for (const [anId, entry] of byActor) {
    if (entry.mission.size === 0 || entry.government.size === 0) continue;
    // Au moins une ligne « en mission » et une ligne gouvernementale de dates différentes.
    const otherDates = [...entry.mission].some((m) =>
      [...entry.government].some((g) => g !== m),
    );
    if (!otherDates) continue;
    mixed.push({
      anId,
      missionDates: [...entry.mission].sort(),
      governmentDates: [...entry.government].sort(),
    });
  }
  return mixed.sort((a, b) => a.anId.localeCompare(b.anId));
}
