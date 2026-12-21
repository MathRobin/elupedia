/**
 * Règles pures de la section « Mandats en mission » de /gouvernement (#484,
 * partie B). Aucun import de base : le fichier sert au serveur (actions.ts) et
 * au client (page.tsx), et se teste sans base. Seule exception : le contrôle
 * pur de l'objet de la mission (#546), importé depuis
 * `@elupedia/shared/src/mission-subject.js` (sans le client DB de shared).
 *
 * Repérage d'un mandat « en mission » (`isMissionMandate`) : la fiche AN de
 * l'élu (`officials.full`, `acteur.mandats.mandat`) contient une entrée
 * `typeOrgane = 'MINISTERE'` dont la qualité n'est pas gouvernementale et dont
 * la date de début est celle du mandat ; une autre entrée gouvernementale à
 * la même date l'écarte. La regex reprend `GOVERNMENT_QUALITY` de
 * `packages/ingest/src/sources/assemblee-nationale.ts` (non exportée).
 *
 * Construction des lignes (`buildMissionRows`) : mandats gouvernementaux non
 * erronés repérés « en mission », plus les mandats déjà décidés (`mandate_corrections`,
 * ceux-là restent listés en lecture seule, décision affichée). Filtres et
 * pagination (`filterMissionRows`, `paginateRows`) et action groupée
 * (`runInformationFausseBatch`) sont aussi ici.
 *
 * Filtres « année de début » et « Sans lien » (#590) : `filterMissionRows`
 * accepte `year` (AAAA, année de `startDate`) et `withoutLink` (`sourceUrl`
 * vide, décidé ou non). `missionStartYears` donne les années proposées dans
 * la liste. `googleMissionSearchUrl` construit le lien « Recherche Google » de
 * chaque ligne : une URL google.com ouverte au clic seulement, sans appel
 * serveur ni écriture.
 *
 * Pièges :
 * - `mandat` peut être un objet seul (un seul mandat dans la fiche AN) au lieu
 *   d'un tableau : `normalizeMandats` les traite pareil.
 * - Limite connue : si `senators.ts` a réécrit `officials.full` (fiche AN +
 *   Sénat), le mandat n'est pas repéré.
 * - `MissionDecision` duplique `MANDATE_CORRECTION_DECISIONS` de
 *   `@elupedia/shared` : le garder aligné si une décision est ajoutée.
 * - `INFORMATION_FAUSSE_TYPES` duplique `GOVERNMENT_MANDATE_TYPES` de
 *   `@elupedia/shared` (le client ne l'importe pas) : même remarque.
 *
 * Objet de la mission (#546) : `validateMissionInput` contrôle `missionSubject`
 * (même règle que le serveur, module pur `@elupedia/shared/src/mission-subject.js`) :
 * seulement pour « Mission validée ».
 *
 * Source d'une « information fausse » (#513) : `INFORMATION_FAUSSE_SOURCE_HELP`
 * et `checkInformationFausseSource` (lien http(s) obligatoire, sans exception),
 * partagés par le formulaire, la modale et les actions serveur.
 *
 * « Information fausse » hors de l'onglet « en mission » (#514) :
 * `isInformationFausseType` (la fiche /elus/[id] n'affiche le bouton que pour
 * ces types) et `checkInformationFausseTarget` (contrôle serveur : mandat
 * gouvernemental, en cours, pas déjà erroné).
 */

import { normalizeMissionSubject } from '@elupedia/shared/src/mission-subject.js';

export type MissionDecision =
  'mission_validee' | 'fin_sourcee' | 'information_fausse';

export const MISSION_DECISION_LABELS: Record<MissionDecision, string> = {
  mission_validee: 'Mission validée',
  fin_sourcee: 'Fin sourcée',
  information_fausse: 'Information fausse',
};

/** Libellés des types gouvernementaux (miroir de `MANDATE_TYPE_LABELS`, pour le client). */
export const GOVERNMENT_TYPE_LABELS: Record<string, string> = {
  premier_ministre: 'Premier ministre',
  ministre: 'Ministre',
  secretaire_etat: "Secrétaire d'État",
  charge_de_mission: 'Chargé de mission',
};

/** Types de mandat sur lesquels « Information fausse » est proposé hors « en mission » (#514). */
export const INFORMATION_FAUSSE_TYPES: readonly string[] = [
  'premier_ministre',
  'ministre',
  'secretaire_etat',
];

/** Vrai si le type de mandat est gouvernemental (premier_ministre, ministre, secretaire_etat). */
export function isInformationFausseType(type: string): boolean {
  return INFORMATION_FAUSSE_TYPES.includes(type);
}

/**
 * Contrôle d'un mandat avant « Information fausse » depuis /gouvernement ou la
 * fiche élu : gouvernemental, en cours (sans fin), pas déjà erroné. Renvoie le
 * message à montrer, ou null si la décision peut suivre.
 */
export function checkInformationFausseTarget(mandate: {
  type: string;
  endDate: string | null;
  erroneous: boolean;
}): string | null {
  if (mandate.erroneous) return 'mandat déjà marqué comme information fausse';
  if (!isInformationFausseType(mandate.type)) {
    return 'aucun mandat gouvernemental : « Information fausse » ne s’applique ici qu’à un Premier ministre, un ministre ou un secrétaire d’État';
  }
  if (mandate.endDate !== null) {
    return 'aucun mandat en cours : ce mandat gouvernemental a déjà une fin';
  }
  return null;
}

/** Filtre de la liste : « à traiter » = pas encore de décision. */
export type MissionFilter = 'a_traiter' | MissionDecision | 'toutes';

export const MISSION_FILTER_LABELS: Record<MissionFilter, string> = {
  a_traiter: 'À traiter',
  mission_validee: 'Mission validée',
  fin_sourcee: 'Fin sourcée',
  information_fausse: 'Information fausse',
  toutes: 'Toutes',
};

/** Plafond d'une action groupée (lignes par appel). */
export const MAX_BATCH_SIZE = 100;

/** Qualité AN gouvernementale : miroir de `GOVERNMENT_QUALITY` (ingest). */
const GOVERNMENT_QUALITY = /ministre|secr[ée]taire d.[ée]tat|haut-commissaire/i;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HTTP_URL = /^https?:\/\/\S+$/i;

/**
 * Texte montré quand la source d'une « information fausse » manque ou est
 * invalide (#513) : dit quoi fournir. Sans exception.
 */
export const INFORMATION_FAUSSE_SOURCE_HELP =
  'le lien source est obligatoire pour une information fausse : une URL http(s) publique qui permet de constater l’erreur (par exemple la liste officielle du Gouvernement)';

/**
 * Contrôle du lien source d'une « information fausse » (#513) : obligatoire,
 * http(s). Renvoie le message à montrer, ou null si le lien est valable.
 */
export function checkInformationFausseSource(
  sourceUrl: string | null | undefined,
): string | null {
  const url = sourceUrl?.trim() ?? '';
  if (url === '') return INFORMATION_FAUSSE_SOURCE_HELP;
  if (!HTTP_URL.test(url)) {
    return 'le lien source doit commencer par http:// ou https://';
  }
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Mandats AN d'une fiche : tableau, objet seul, ou rien. */
export function normalizeMandats(raw: unknown): Record<string, unknown>[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(isRecord);
}

function qualiteOf(mandat: Record<string, unknown>): string {
  const infos = mandat.infosQualite;
  if (!isRecord(infos)) return '';
  return typeof infos.libQualite === 'string' ? infos.libQualite : '';
}

/**
 * Vrai si la fiche AN porte une entrée « en mission » pour un mandat débutant
 * le `startDate` (AAAA-MM-JJ) : MINISTERE, qualité non gouvernementale, et
 * aucune autre entrée gouvernementale à la même date.
 */
export function isMissionMandate(
  rawMandats: unknown,
  startDate: string,
): boolean {
  const sameDate = normalizeMandats(rawMandats).filter(
    (m) => m.typeOrgane === 'MINISTERE' && m.dateDebut === startDate,
  );
  const hasGovernmentEntry = sameDate.some((m) =>
    GOVERNMENT_QUALITY.test(qualiteOf(m)),
  );
  if (hasGovernmentEntry) return false;
  return sameDate.length > 0;
}

/** Date calendaire réelle au format AAAA-MM-JJ. */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Erreurs de la modale « Mission validée » (#546), une par champ, null si valide. */
export interface MissionEditFieldErrors {
  subject: string | null;
  url: string | null;
}

/**
 * Contrôle côté client de l'édition d'un « Mission validée » : chaque champ a
 * son propre contrôle, donc pas de routage des messages par mot-clé. Le serveur
 * refait le même contrôle (`updateMissionValidee`).
 */
export function checkMissionEditFields(input: {
  missionSubject: string;
  sourceUrl: string;
}): MissionEditFieldErrors {
  const url = input.sourceUrl.trim();
  return {
    subject: normalizeMissionSubject(input.missionSubject).error,
    url:
      url !== '' && !HTTP_URL.test(url)
        ? 'le lien source doit commencer par http:// ou https://'
        : null,
  };
}

export interface MissionFormInput {
  decision: string;
  endDate?: string;
  sourceUrl?: string;
  datasetName?: string;
  datasetFetchedAt?: string;
  /** Objet de la mission (#546) : décision `mission_validee` seulement. */
  missionSubject?: string;
}

/**
 * Contrôle d'une décision saisie (formulaire et serveur). Renvoie les messages
 * d'erreur en français, vide si valide. Le contrôle final (mandat, provenance,
 * fin existante) reste à `applyMandateCorrection`.
 */
export function validateMissionInput(input: MissionFormInput): string[] {
  const errors: string[] = [];
  if (
    !(Object.keys(MISSION_DECISION_LABELS) as string[]).includes(input.decision)
  ) {
    errors.push('décision inconnue');
    return errors;
  }
  const url = input.sourceUrl?.trim() ?? '';
  if (url !== '' && !HTTP_URL.test(url)) {
    errors.push('le lien source doit commencer par http:// ou https://');
  }
  if (input.decision === 'information_fausse' && url === '') {
    errors.push(INFORMATION_FAUSSE_SOURCE_HELP);
  }
  if (input.decision === 'fin_sourcee') {
    if (!input.endDate || !isIsoDate(input.endDate)) {
      errors.push('la date de fin est obligatoire (date valide)');
    }
    if (url === '') {
      errors.push('le lien source est obligatoire pour une fin sourcée');
    }
  }
  const fetched = input.datasetFetchedAt?.trim() ?? '';
  if (fetched !== '' && !isIsoDate(fetched)) {
    errors.push('la date de récupération du jeu de données est invalide');
  }
  const subject = normalizeMissionSubject(input.missionSubject);
  if (subject.error) errors.push(subject.error);
  if (input.decision !== 'mission_validee' && subject.value !== null) {
    errors.push("l'objet de la mission ne s'applique qu'à « Mission validée »");
  }
  return errors;
}

/** Entrée d'un mandat gouvernemental, pour la construction des lignes. */
export interface MissionCandidate {
  mandateId: string;
  officialId: string;
  firstName: string;
  lastName: string;
  slug: string | null;
  mandateType: string;
  district: string | null;
  startDate: string;
  endDate: string | null;
  erroneous: boolean;
  /** `acteur.mandats.mandat` de la fiche AN, tel quel (JSON). */
  mandats: unknown;
  /** Jeu de données lu dans `data_provenance` (fiche AN), sinon null. */
  datasetName: string | null;
  datasetFetchedAt: string | null;
}

/** Décision déjà prise sur un mandat (`mandate_corrections`). */
export interface MissionCorrection {
  mandateId: string;
  decision: MissionDecision;
  endDate: string | null;
  sourceUrl: string | null;
  /** Objet de la mission (#546), décision `mission_validee` seulement. */
  missionSubject: string | null;
  note: string | null;
  decidedBy: string;
  decidedAt: string;
  datasetName: string;
  datasetFetchedAt: string;
}

export interface MissionRow {
  mandateId: string;
  officialId: string;
  name: string;
  /** Nom de famille tel qu'en base (requête Google, #590). */
  lastName: string;
  slug: string | null;
  mandateType: string;
  district: string | null;
  startDate: string;
  endDate: string | null;
  /** Lien vers le décret : `decision.sourceUrl` si décidé, sinon null (#590). */
  sourceUrl: string | null;
  dataset: { name: string; fetchedAt: string } | null;
  decision: {
    decision: MissionDecision;
    endDate: string | null;
    sourceUrl: string | null;
    missionSubject: string | null;
    note: string | null;
    decidedBy: string;
    decidedAt: string;
  } | null;
}

function compareRows(a: MissionRow, b: MissionRow): number {
  const byName = a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
  if (byName !== 0) return byName;
  if (a.startDate !== b.startDate) return a.startDate < b.startDate ? -1 : 1;
  return a.mandateId < b.mandateId ? -1 : a.mandateId > b.mandateId ? 1 : 0;
}

/**
 * Lignes de la section : mandats décidés (avec leur décision) et mandats
 * gouvernementaux non erronés repérés « en mission » et non décidés. Un mandat
 * décidé reste listé même après `mission_validee` (type changé) ou
 * `information_fausse` (erroné).
 */
export function buildMissionRows(
  candidates: MissionCandidate[],
  corrections: MissionCorrection[],
): MissionRow[] {
  const byMandate = new Map(corrections.map((c) => [c.mandateId, c]));
  const rows: MissionRow[] = [];
  for (const c of candidates) {
    const correction = byMandate.get(c.mandateId);
    if (
      !correction &&
      (c.erroneous || !isMissionMandate(c.mandats, c.startDate))
    ) {
      continue;
    }
    rows.push({
      mandateId: c.mandateId,
      officialId: c.officialId,
      name: `${c.firstName} ${c.lastName}`,
      lastName: c.lastName,
      slug: c.slug,
      mandateType: c.mandateType,
      district: c.district,
      startDate: c.startDate,
      endDate: c.endDate,
      sourceUrl: correction?.sourceUrl ?? null,
      dataset: correction
        ? {
            name: correction.datasetName,
            fetchedAt: correction.datasetFetchedAt,
          }
        : c.datasetName && c.datasetFetchedAt
          ? { name: c.datasetName, fetchedAt: c.datasetFetchedAt }
          : null,
      decision: correction
        ? {
            decision: correction.decision,
            endDate: correction.endDate,
            sourceUrl: correction.sourceUrl,
            missionSubject: correction.missionSubject,
            note: correction.note,
            decidedBy: correction.decidedBy,
            decidedAt: correction.decidedAt,
          }
        : null,
    });
  }
  return rows.sort(compareRows);
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Filtre par décision (ou à traiter), recherche par nom (casse et accents
 * ignorés), année de début (`year`, AAAA) et « Sans lien » (`withoutLink` :
 * `sourceUrl` vide, décidé ou non). Tous les critères se combinent.
 */
export function filterMissionRows(
  rows: MissionRow[],
  filter: {
    decision: MissionFilter;
    search: string;
    year?: string | null;
    withoutLink?: boolean;
  },
): MissionRow[] {
  const needle = normalizeText(filter.search);
  return rows.filter((r) => {
    if (filter.decision === 'a_traiter' && r.decision !== null) return false;
    if (
      filter.decision !== 'a_traiter' &&
      filter.decision !== 'toutes' &&
      r.decision?.decision !== filter.decision
    ) {
      return false;
    }
    if (filter.year && r.startDate.slice(0, 4) !== filter.year) return false;
    if (filter.withoutLink && (r.sourceUrl ?? '').trim() !== '') return false;
    return needle === '' || normalizeText(r.name).includes(needle);
  });
}

/** Années de début des lignes (AAAA), sans doublon, la plus récente d'abord (#590). */
export function missionStartYears(rows: MissionRow[]): string[] {
  const years = new Set(rows.map((r) => r.startDate.slice(0, 4)));
  return [...years].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/** Expression de recherche des décrets de mission (schéma #590, guillemets compris). */
export const MISSION_SEARCH_PHRASE = '"chargé d\'une mission temporaire"';

/** Domaine Legifrance ciblé par la recherche Google (#590). */
export const MISSION_SEARCH_SITE = 'site:https://www.legifrance.gouv.fr/jorf';

/**
 * Requête Google d'un mandat en mission : `site:… "chargé d'une mission
 * temporaire" <année de début> <nom de famille>`. Le nom est repris tel qu'en
 * base (seuls les espaces en bordure sont retirés) ; l'encodage est fait ici.
 */
export function missionSearchQuery(input: {
  lastName: string;
  startDate: string;
}): string {
  const year = input.startDate.slice(0, 4);
  return `${MISSION_SEARCH_SITE} ${MISSION_SEARCH_PHRASE} ${year} ${input.lastName.trim()}`;
}

/** URL Google (`https://www.google.com/search?q=…`) de la requête d'un mandat (#590). */
export function googleMissionSearchUrl(input: {
  lastName: string;
  startDate: string;
}): string {
  return `https://www.google.com/search?q=${encodeURIComponent(missionSearchQuery(input))}`;
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageCount: number;
}

/** Une page ; le numéro est borné à 1..pageCount (pageCount vaut au moins 1). */
export function paginateRows<T>(
  rows: T[],
  page: number,
  pageSize: number,
): Page<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const start = (current - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    total: rows.length,
    page: current,
    pageCount,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Vrai si la valeur est un identifiant UUID. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/**
 * Contrôle d'une sélection d'identifiants de mandats : non vide, au plus
 * `MAX_BATCH_SIZE` ids distincts, tous des UUID. Renvoie le message à montrer,
 * ou null. Aucune écriture ne doit suivre un message non nul.
 */
export function checkBatchIds(ids: string[]): string | null {
  const unique = new Set(ids);
  if (unique.size === 0) return 'aucun mandat sélectionné';
  if (unique.size > MAX_BATCH_SIZE) {
    return `${unique.size} mandats sélectionnés : maximum ${MAX_BATCH_SIZE} par action. Sélectionner moins de lignes.`;
  }
  if ([...unique].some((id) => !isUuid(id))) {
    return 'identifiant de mandat invalide : aucun mandat n’a été modifié';
  }
  return null;
}

export interface BatchReport {
  total: number;
  succeeded: number;
  failures: { mandateId: string; message: string }[];
}

/** Résultat d'une lecture ou d'une action : message déjà prêt pour l'interface. */
export type Result<T> = { ok: true; data: T } | { ok: false; message: string };

/** Erreur métier levée par nos propres contrôles (accès, décision refusée). */
export class DecisionError extends Error {}

const GENERIC_MESSAGE =
  'Erreur technique : opération non effectuée, réessayer. Si l’erreur persiste, consulter les journaux du serveur.';

/**
 * Messages métier levés par l'ingestion (`applyMandateCorrection`) et par
 * `decideMandateProposal`. Tout le reste (Drizzle, Postgres, réseau) est
 * remplacé par un message générique.
 */
const BUSINESS_MESSAGE =
  /^(décision refusée|modification refusée|aucune modification|aucune décision pour ce mandat|la décision a changé|décision inconnue|mandat introuvable|mandat déjà|mandat marqué|un autre mandat|proposition introuvable|proposition déjà décidée|auteur de la décision|la date de fin|le mandat a déjà une fin|provenance absente|accès réservé|type de proposition|aucun mandat)/i;

/** Retire les emails et identifiants UUID d'un message métier avant affichage. */
function sanitize(message: string): string {
  return message
    .replace(/[^\s@:]+@[^\s@:]+/g, '[email]')
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      '[identifiant]',
    );
}

/**
 * Message affichable d'une erreur : le texte d'une erreur métier, sans email
 * ni identifiant, ou un message générique pour toute autre erreur.
 */
export function userMessage(e: unknown): string {
  if (e instanceof DecisionError) return sanitize(e.message);
  if (e instanceof Error && BUSINESS_MESSAGE.test(e.message)) {
    return sanitize(e.message);
  }
  return GENERIC_MESSAGE;
}

/** Exécute une lecture et renvoie un `Result` sans jamais lever. */
export async function guard<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    return { ok: false, message: userMessage(e) };
  }
}

/**
 * Applique `apply` à chaque mandat, dans l'ordre, sans arrêt sur erreur : une
 * ligne en échec est rapportée, les autres continuent. Les doublons sont
 * ignorés.
 */
export async function runInformationFausseBatch(
  mandateIds: string[],
  apply: (mandateId: string) => Promise<void>,
): Promise<BatchReport> {
  const ids = [...new Set(mandateIds)];
  const failures: BatchReport['failures'] = [];
  let succeeded = 0;
  for (const id of ids) {
    try {
      await apply(id);
      succeeded += 1;
    } catch (e) {
      failures.push({ mandateId: id, message: userMessage(e) });
    }
  }
  return { total: ids.length, succeeded, failures };
}

/** Une page des mandats « en mission » et les années de début proposées (#590). */
export type MissionPage = Page<MissionRow> & { startYears: string[] };

/** Paramètres de la liste « en mission » (#590), tels que reçus du client. */
export interface MissionListQuery {
  decision: MissionFilter;
  search: string;
  page: number;
  pageSize: number;
  year?: string | null;
  withoutLink?: boolean;
}

const YEAR = /^\d{4}$/;

/**
 * Contrôle des paramètres « année de début » et « Sans lien » (#590) côté
 * serveur : AAAA entre 1900 et 2100 (vide = toutes), booléen. Renvoie le
 * message à montrer, ou null.
 */
export function checkMissionListQuery(query: {
  year?: unknown;
  withoutLink?: unknown;
}): string | null {
  const { year, withoutLink } = query;
  if (year !== undefined && year !== null && year !== '') {
    if (typeof year !== 'string' || !YEAR.test(year)) {
      return 'année de début invalide : format AAAA attendu';
    }
    const n = Number(year);
    if (n < 1900 || n > 2100) {
      return 'année de début hors de la plage 1900 à 2100';
    }
  }
  if (withoutLink !== undefined && typeof withoutLink !== 'boolean') {
    return 'filtre « Sans lien » invalide : booléen attendu';
  }
  return null;
}

/**
 * Composition de la liste « en mission » (#590) : `listed` = lignes de la
 * décision et de la recherche (sert aux années proposées, sans l'année ni
 * « Sans lien » pour ne pas vider la liste en changeant de filtre), `filtered`
 * = `listed` filtré par année et « Sans lien », puis une page.
 */
export function composeMissionList(
  rows: MissionRow[],
  query: MissionListQuery,
): MissionPage {
  const size = query.pageSize === 50 ? 50 : 25;
  const listed = filterMissionRows(rows, {
    decision: query.decision,
    search: query.search,
  });
  const filtered = filterMissionRows(listed, {
    decision: 'toutes',
    search: '',
    year: query.year ?? null,
    withoutLink: query.withoutLink ?? false,
  });
  return {
    ...paginateRows(filtered, query.page, size),
    startYears: missionStartYears(listed),
  };
}
