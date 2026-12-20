/**
 * Conseillers municipaux — lecteur du fichier RNE (Répertoire national des
 * élus) publié sur data.gouv.fr (`elus-conseillers-municipaux-cm.csv`,
 * ~65 Mo, ~510 000 lignes pour ~35 000 communes, relevé du 2026-11-20).
 *
 * Format brut : CSV `;` sans guillemets, UTF-8, CRLF, première ligne = en-tête,
 * 16 colonnes dans cet ordre :
 *   0 Code du département · 1 Libellé du département · 2-3 Code/Libellé de la
 *   collectivité à statut particulier (quasi toujours vides) · 4 Code de la
 *   commune (INSEE ; Paris/Lyon/Marseille = code de la ville entière, pas
 *   d'arrondissement) · 5 Libellé de la commune · 6 Nom · 7 Prénom · 8 Code
 *   sexe (M/F) · 9 Date de naissance (AAAA-MM-JJ) · 10 Code CSP · 11 Libellé CSP
 *   · 12 Date de début du mandat de conseiller · 13 Libellé de la fonction
 *   (vide, « 1er adjoint au Maire », « 2ème adjoint au Maire », « Maire »,
 *   « Maire délégué » ; rang lu par `parseAdjointRank`) · 14 Date de début de
 *   la fonction · 15 Code nationalité (ignoré).
 *
 * Pièges : le fichier contient aussi les maires (déjà couverts par le type
 * `maire`) et liste deux fois un maire de commune nouvelle (« Maire » puis
 * « Maire délégué ») : le dédoublonnage par (personne, commune) est fait par
 * `dedupeConseillers`. Les lignes incomplètes (champ clé ou début de mandat
 * vide, ou moins de 16 colonnes) sont écartées mais comptées et journalisées
 * (`rejected`) : l'upsert ne clôture pas les mandats de leurs titulaires. Mise à jour trimestrielle, pas de
 * pagination. Appelé par run-conseillers-municipaux.ts, consommé par
 * upsert/conseillers-municipaux.ts. Voir docs/DOMAINS.md.
 */
import { logger } from '../logger.js';

const RNE_CONSEILLERS_MUNICIPAUX_URL =
  'https://www.data.gouv.fr/api/1/datasets/r/d5f400de-ae3f-4966-8cb6-a85c70c6c24a';

/** Nombre de colonnes attendu par ligne ; en deçà, la ligne est rejetée. */
const EXPECTED_COLUMNS = 16;

export interface RneConseillerMunicipal {
  departmentCode: string;
  departmentName: string;
  communeCode: string;
  communeName: string;
  lastName: string;
  firstName: string;
  gender: 'M' | 'F';
  birthDate: string;
  mandateStartDate: string;
  functionLabel: string;
  functionStartDate: string;
}

/**
 * Ligne écartée du fichier, avec ce qu'on peut en lire (chaîne vide si la
 * colonne manque). Sert à ne pas clôturer les mandats de la personne concernée
 * (voir upsert/conseillers-municipaux.ts) : une ligne rejetée n'est pas une
 * disparition.
 */
export interface RejectedRow {
  reason: 'short' | 'missing_field';
  communeCode: string;
  lastName: string;
  firstName: string;
}

export interface ParsedRneFile {
  rows: RneConseillerMunicipal[];
  rejected: RejectedRow[];
}

/**
 * Parse une ligne de données (hors en-tête) et, si elle est écartée, dit
 * pourquoi et pour qui. Rejet : ligne trop courte, ou champ clé (commune, nom,
 * prénom, naissance, début de mandat) vide. Tout code sexe autre que « F » est
 * lu comme « M ».
 */
export function parseCsvRowDetailed(
  line: string,
): { row: RneConseillerMunicipal } | { rejected: RejectedRow } {
  const cols = line.split(';');
  const communeCode = cols[4]?.trim() ?? '';
  const lastName = cols[6]?.trim() ?? '';
  const firstName = cols[7]?.trim() ?? '';

  if (cols.length < EXPECTED_COLUMNS) {
    return {
      rejected: { reason: 'short', communeCode, lastName, firstName },
    };
  }

  const birthDate = cols[9]?.trim();
  const mandateStartDate = cols[12]?.trim();

  if (
    !communeCode ||
    !lastName ||
    !firstName ||
    !birthDate ||
    !mandateStartDate
  ) {
    return {
      rejected: { reason: 'missing_field', communeCode, lastName, firstName },
    };
  }

  return {
    row: {
      departmentCode: cols[0]?.trim() ?? '',
      departmentName: cols[1]?.trim() ?? '',
      communeCode,
      communeName: cols[5]?.trim() ?? '',
      lastName,
      firstName,
      gender: cols[8]?.trim() === 'F' ? 'F' : 'M',
      birthDate,
      mandateStartDate,
      functionLabel: cols[13]?.trim() ?? '',
      functionStartDate: cols[14]?.trim() ?? '',
    },
  };
}

/** Parse une ligne ; undefined si elle est écartée (voir parseCsvRowDetailed). */
export function parseCsvRow(line: string): RneConseillerMunicipal | undefined {
  const result = parseCsvRowDetailed(line);
  return 'row' in result ? result.row : undefined;
}

/**
 * Parse le texte complet du CSV (ligne 0 = en-tête) : lignes valides et lignes
 * rejetées (les lignes vides ne comptent pas). Séparée du fetch pour être
 * testable sans réseau.
 */
export function parseCsvDetailed(text: string): ParsedRneFile {
  const lines = text.split('\n');
  const rows: RneConseillerMunicipal[] = [];
  const rejected: RejectedRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const result = parseCsvRowDetailed(line);
    if ('row' in result) rows.push(result.row);
    else rejected.push(result.rejected);
  }
  return { rows, rejected };
}

/** Lignes valides seules (voir parseCsvDetailed pour les rejets). */
export function parseCsv(text: string): RneConseillerMunicipal[] {
  return parseCsvDetailed(text).rows;
}

/**
 * Résultat de `parseAdjointRank` pour un libellé qui désigne un adjoint dont
 * le rang n'a pas pu être lu (ex. « Adjoint au Maire » sans ordinal).
 */
export const ADJOINT_RANK_UNKNOWN = 'adjoint_rang_inconnu' as const;

/**
 * Rang d'adjoint lu dans « Libellé de la fonction » : entier (1 pour « 1er
 * adjoint au Maire »), `ADJOINT_RANK_UNKNOWN` si le libellé désigne un adjoint
 * sans rang lisible, `null` si ce n'est pas un adjoint (vide, « Maire »,
 * « Maire délégué », etc.).
 */
export type AdjointRank = number | typeof ADJOINT_RANK_UNKNOWN | null;

/** Rangs écrits en toutes lettres, sans accent (après normalisation). */
const RANK_WORDS: Record<string, number> = {
  premier: 1,
  premiere: 1,
  second: 2,
  seconde: 2,
  deuxieme: 2,
  troisieme: 3,
  quatrieme: 4,
  cinquieme: 5,
  sixieme: 6,
  septieme: 7,
  huitieme: 8,
  neuvieme: 9,
  dixieme: 10,
};

/** Casse, accents, espaces multiples : forme comparable du libellé. */
function normalizeFunctionLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Lit le rang d'un adjoint dans le libellé de fonction du RNE. Accepte « 1er »,
 * « 2ème » (ou « 2eme », « 2e »), « Premier » / « Première », variantes de
 * casse, d'accents et d'espaces, et le féminin « adjointe ». Pure, ne lève
 * jamais : un libellé d'adjoint sans rang lisible donne `ADJOINT_RANK_UNKNOWN`,
 * à compter et journaliser par l'appelant.
 */
export function parseAdjointRank(
  label: string | null | undefined,
): AdjointRank {
  if (!label) return null;
  const normalized = normalizeFunctionLabel(label);
  if (!/\badjoint/.test(normalized)) return null;

  const digits = /^(\d{1,3})(?:er|ere|re|eme|ieme|e)?\s+adjoint/.exec(
    normalized,
  );
  if (digits) {
    const rank = Number(digits[1]);
    return rank >= 1 ? rank : ADJOINT_RANK_UNKNOWN;
  }

  const words = /^([a-z]+)\s+adjoint/.exec(normalized);
  const wordRank = words ? RANK_WORDS[words[1]] : undefined;
  return wordRank ?? ADJOINT_RANK_UNKNOWN;
}

/**
 * Télécharge le CSV complet (un GET, ~65 Mo en mémoire) et retourne les
 * lignes valides et les lignes rejetées (comptées et journalisées). Lève une
 * erreur sur réponse HTTP non 2xx.
 */
export async function fetchRneConseillersMunicipaux(
  fetchFn: typeof fetch = fetch,
): Promise<ParsedRneFile> {
  const response = await fetchFn(RNE_CONSEILLERS_MUNICIPAUX_URL);
  if (!response.ok) {
    throw new Error(
      `RNE conseillers municipaux error: ${response.status} ${response.statusText}`,
    );
  }

  const parsed = parseCsvDetailed(await response.text());

  logger.info(
    `RNE conseillers municipaux: ${parsed.rows.length} conseillers parsed`,
  );
  if (parsed.rejected.length > 0) {
    const short = parsed.rejected.filter((r) => r.reason === 'short').length;
    logger.warn(
      `RNE conseillers municipaux: ${parsed.rejected.length} lignes rejetées (${short} trop courtes, ${parsed.rejected.length - short} à champ clé vide) ; leurs titulaires ne sont pas clôturés`,
    );
  }
  return parsed;
}
