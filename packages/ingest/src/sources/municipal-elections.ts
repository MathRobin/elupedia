/**
 * Résultats des élections municipales (2008 → 2026) par commune et par tour.
 *
 * Copie quasi identique de legislative-elections.ts (même source, mêmes
 * CSV data.gouv.fr « Données des élections agrégées », mêmes lecteurs dans
 * sources/elections-agregees.ts, même logique d'agrégation) : voir son
 * en-tête pour le détail. Les différences :
 * - filtre `_muni_` sur l'identifiant d'élection ;
 * - pas de code département dans le résultat ;
 * - chaque candidat porte le nom de sa liste (`liste`).
 *
 * Appelé par run-maires.ts via upsert/municipal-elections.ts.
 */
import { logger } from '../logger.js';
import {
  CANDIDATES_EXPECTED_COLUMNS,
  CANDIDATES_RESULTS_URL,
  GENERAL_EXPECTED_COLUMNS,
  GENERAL_RESULTS_URL,
  streamCsv,
} from './elections-agregees.js';

/** Identifiant d'élection du CSV → date du tour. */
const ELECTION_DATES: Record<string, string> = {
  '2008_muni_t1': '2008-03-09',
  '2008_muni_t2': '2008-03-16',
  '2014_muni_t1': '2014-03-23',
  '2014_muni_t2': '2014-03-30',
  '2020_muni_t1': '2020-03-15',
  '2020_muni_t2': '2020-06-28',
  '2026_muni_t1': '2026-03-15',
  '2026_muni_t2': '2026-03-22',
};

/** Sous-chaîne de l'identifiant d'élection qui sélectionne les municipales. */
const ELECTION_ID_FILTER = '_muni_';

/**
 * En-tête attendu de candidats_results.csv : les deux colonnes de nom de liste
 * sont vérifiées (15 lue en priorité, 14 en repli si 15 est vide).
 */
const MUNICIPAL_CANDIDATES_EXPECTED_COLUMNS: Readonly<Record<number, string>> =
  {
    ...CANDIDATES_EXPECTED_COLUMNS,
    14: 'libelle_abrege_liste',
    15: 'libelle_etendu_liste',
  };

// Positions des colonnes dans general_results.csv.
const GENERAL_COL_ELECTION_ID = 0;
const GENERAL_COL_COMMUNE_CODE = 6;
const GENERAL_COL_COMMUNE_NAME = 7;
const GENERAL_COL_INSCRITS = 11;
const GENERAL_COL_ABSTENTIONS = 12;
const GENERAL_COL_VOTANTS = 13;
const GENERAL_COL_BLANCS = 14;
const GENERAL_COL_NULS = 15;
const GENERAL_COL_EXPRIMES = 16;

// Positions des colonnes dans candidats_results.csv.
const CANDIDATE_COL_ELECTION_ID = 0;
const CANDIDATE_COL_COMMUNE_CODE = 3;
const CANDIDATE_COL_PANNEAU = 5;
const CANDIDATE_COL_VOIX = 6;
const CANDIDATE_COL_NUANCE = 9;
const CANDIDATE_COL_SEXE = 10;
const CANDIDATE_COL_NOM = 11;
const CANDIDATE_COL_PRENOM = 12;
/** Nom de liste : lu en 15, à défaut en 14 (repli). */
const CANDIDATE_COL_LISTE_ALT = 14;
const CANDIDATE_COL_LISTE = 15;

export type MunicipalCandidate = {
  /** Numéro de panneau : identifie le candidat au sein d'une élection. */
  panneau: number;
  nom: string;
  prenom: string;
  sexe: string | null;
  nuance: string | null;
  liste: string | null;
  voix: number;
  ratioInscrits: number;
  ratioExprimes: number;
};

export type MunicipalGeneralResult = {
  electionId: string;
  communeCode: string;
  communeName: string | null;
  round: number;
  electionDate: string;
  inscrits: number;
  abstentions: number;
  votants: number;
  blancs: number;
  nuls: number;
  exprimes: number;
  candidates: MunicipalCandidate[];
};

/** Participation d'une commune avant rattachement des candidats. */
type GeneralAggregate = Omit<MunicipalGeneralResult, 'candidates'>;

/** Entier du CSV, 0 si vide ou invalide. */
function toInt(raw: string | undefined): number {
  return parseInt(raw!) || 0;
}

/** Pourcentage arrondi à 2 décimales, 0 si le dénominateur est nul. */
function toPercent(numerator: number, denominator: number): number {
  return denominator > 0
    ? Math.round((numerator / denominator) * 10000) / 100
    : 0;
}

/**
 * Télécharge et agrège les deux CSV. Effets : deux téléchargements de
 * plusieurs centaines de Mo, logs de progression.
 */
export async function fetchMunicipalElections(): Promise<
  MunicipalGeneralResult[]
> {
  logger.info('  Fetching general results...');

  // Clé : `${electionId}|${communeCode}` ; les bureaux de vote d'une même
  // commune sont additionnés.
  const generalByKey = new Map<string, GeneralAggregate>();

  await streamCsv(
    GENERAL_RESULTS_URL,
    ELECTION_ID_FILTER,
    GENERAL_EXPECTED_COLUMNS,
    (fields) => {
      const electionId = fields[GENERAL_COL_ELECTION_ID];
      const communeCode = fields[GENERAL_COL_COMMUNE_CODE];
      const key = `${electionId}|${communeCode}`;
      const round = electionId.endsWith('_t2') ? 2 : 1;
      const electionDate = ELECTION_DATES[electionId];
      if (!electionDate) return;

      const existing = generalByKey.get(key);
      if (existing) {
        existing.inscrits += toInt(fields[GENERAL_COL_INSCRITS]);
        existing.abstentions += toInt(fields[GENERAL_COL_ABSTENTIONS]);
        existing.votants += toInt(fields[GENERAL_COL_VOTANTS]);
        existing.blancs += toInt(fields[GENERAL_COL_BLANCS]);
        existing.nuls += toInt(fields[GENERAL_COL_NULS]);
        existing.exprimes += toInt(fields[GENERAL_COL_EXPRIMES]);
      } else {
        generalByKey.set(key, {
          electionId,
          communeCode,
          communeName: fields[GENERAL_COL_COMMUNE_NAME] || null,
          round,
          electionDate,
          inscrits: toInt(fields[GENERAL_COL_INSCRITS]),
          abstentions: toInt(fields[GENERAL_COL_ABSTENTIONS]),
          votants: toInt(fields[GENERAL_COL_VOTANTS]),
          blancs: toInt(fields[GENERAL_COL_BLANCS]),
          nuls: toInt(fields[GENERAL_COL_NULS]),
          exprimes: toInt(fields[GENERAL_COL_EXPRIMES]),
        });
      }
    },
  );

  logger.info(`  ${generalByKey.size} commune/tour combinations loaded`);
  logger.info('  Fetching candidate results...');

  // Même clé que generalByKey ; par commune, les candidats sont indexés par
  // panneau pour additionner leurs voix sur les bureaux.
  const candidatesByKey = new Map<string, Map<number, MunicipalCandidate>>();

  await streamCsv(
    CANDIDATES_RESULTS_URL,
    ELECTION_ID_FILTER,
    MUNICIPAL_CANDIDATES_EXPECTED_COLUMNS,
    (fields) => {
      const electionId = fields[CANDIDATE_COL_ELECTION_ID];
      const communeCode = fields[CANDIDATE_COL_COMMUNE_CODE];
      const key = `${electionId}|${communeCode}`;
      const panneau = toInt(fields[CANDIDATE_COL_PANNEAU]);

      if (!candidatesByKey.has(key)) {
        candidatesByKey.set(key, new Map());
      }

      const byPanneau = candidatesByKey.get(key)!;
      const existing = byPanneau.get(panneau);
      if (existing) {
        existing.voix += toInt(fields[CANDIDATE_COL_VOIX]);
      } else {
        byPanneau.set(panneau, {
          panneau,
          nom: fields[CANDIDATE_COL_NOM] || '',
          prenom: fields[CANDIDATE_COL_PRENOM] || '',
          sexe: fields[CANDIDATE_COL_SEXE] || null,
          nuance: fields[CANDIDATE_COL_NUANCE] || null,
          liste:
            fields[CANDIDATE_COL_LISTE] ||
            fields[CANDIDATE_COL_LISTE_ALT] ||
            null,
          voix: toInt(fields[CANDIDATE_COL_VOIX]),
          ratioInscrits: 0,
          ratioExprimes: 0,
        });
      }
    },
  );

  logger.info(`  ${candidatesByKey.size} commune/tour candidate sets loaded`);

  const results: MunicipalGeneralResult[] = [];

  for (const [key, general] of generalByKey) {
    const candidates = candidatesByKey.get(key);
    const candidateList = candidates ? [...candidates.values()] : [];

    for (const candidate of candidateList) {
      candidate.ratioInscrits = toPercent(candidate.voix, general.inscrits);
      candidate.ratioExprimes = toPercent(candidate.voix, general.exprimes);
    }

    candidateList.sort((a, b) => b.voix - a.voix);

    results.push({
      ...general,
      candidates: candidateList,
    });
  }

  logger.info(`  ${results.length} total results built`);
  return results;
}
