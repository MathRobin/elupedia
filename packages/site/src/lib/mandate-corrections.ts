/**
 * Notes correctives du site public (#488) : texte des notes qui expliquent
 * qu'une information issue d'une source a été corrigée à la main (table
 * `mandate_corrections`, #487).
 *
 * Deux surfaces, une logique pure (aucune lecture de base ici) :
 * - la fiche élu (`pages/elus/[slug]/index.astro`) : une note par mandat de
 *   l'élu porteur d'une décision `information_fausse` ou `fin_sourcee`
 *   (`buildOfficialNotes`) ;
 * - `/gouvernement` (`pages/gouvernement.astro`) : une note de bas de page
 *   unique par jeu de données et date de récupération (`buildGovernmentNotes`).
 *
 * Testé par `lib/mandate-corrections.test.ts`.
 *
 * Pièges :
 * - Le texte vise le jeu de données, jamais la personne : « le jeu de données X,
 *   récupéré le JJ mois AAAA, a publié une information erronée ». Aucun
 *   jugement sur l'élu. Sur `/gouvernement`, aucun nom d'élu : seulement un
 *   nombre de mandats.
 * - Le lien de la source de la correction est réémis seulement s'il est http(s)
 *   (`safeHttpUrl`), même si la base le garantit déjà par un CHECK : la valeur
 *   finit dans un `href`.
 * - Un mandat `information_fausse` n'est pas affiché dans la liste des mandats
 *   (filtre `mandates.erroneous`) : la note est alors la seule trace publique.
 * - `mission_validee` n'a pas de note sur la fiche (le mandat reste affiché avec
 *   son nouveau type, « Chargé de mission »). Sur `/gouvernement`, les trois
 *   décisions comptent : elles corrigent toutes une ligne publiée comme mandat
 *   gouvernemental (`previous_type` dans GOVERNMENT_MANDATE_TYPES).
 * - `previous_type` est le type publié par la source avant la décision ; il
 *   porte le libellé du mandat dans la note.
 */
import { MANDATE_TYPE_LABELS } from '@elupedia/shared';
import { formatIsoDateFr as formatDateFr } from './government.js';

/** Date en toutes lettres, avec « 1er » pour le premier du mois. */
function formatIsoDateFr(isoDate: string): string {
  return formatDateFr(isoDate).replace(/^1 /, '1er ');
}

/** Décisions qui donnent une note sur la fiche de l'élu. */
export const OFFICIAL_NOTE_DECISIONS = [
  'information_fausse',
  'fin_sourcee',
] as const;

/** Une décision lue en base pour la fiche d'un élu (jointe à son mandat). */
export interface OfficialCorrectionRow {
  decision: string;
  previousType: string;
  /** Date de début du mandat corrigé, « AAAA-MM-JJ ». */
  mandateStartDate: string | null;
  /** Date de fin décidée (fin_sourcee), « AAAA-MM-JJ ». */
  endDate: string | null;
  sourceUrl: string | null;
  datasetName: string;
  /** Date de récupération du jeu de données, « AAAA-MM-JJ ». */
  datasetFetchedAt: string;
}

/** Une décision lue en base pour `/gouvernement`. */
export interface GovernmentCorrectionRow {
  decision: string;
  previousType: string;
  sourceUrl: string | null;
  datasetName: string;
  datasetFetchedAt: string;
}

/** Note d'une fiche élu : un paragraphe et, quand il existe, le lien de la source. */
export interface OfficialNote {
  /** Clé stable pour le rendu (décision, type et dates). */
  key: string;
  text: string;
  sourceUrl: string | null;
}

/** Note de bas de page de `/gouvernement` pour un jeu de données et une date de récupération. */
export interface GovernmentNote {
  key: string;
  datasetName: string;
  /** Date de récupération, « AAAA-MM-JJ ». */
  datasetFetchedAt: string;
  /** Nombre de mandats corrigés (jamais de nom d'élu). */
  count: number;
  text: string;
  /** Liens http(s) des sources de correction, sans doublon. */
  sourceUrls: string[];
}

/** Renvoie l'URL si elle est http(s) valide, sinon null. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

function typeLabel(type: string): string {
  return MANDATE_TYPE_LABELS[type] ?? type;
}

/** « Le jeu de données « X », récupéré le 14 décembre 2026, ». */
function datasetSubject(datasetName: string, fetchedAt: string): string {
  return `Le jeu de données « ${datasetName} », récupéré le ${formatIsoDateFr(fetchedAt)},`;
}

/** Texte de la note d'une décision, sur la fiche de l'élu. */
export function officialNoteText(row: OfficialCorrectionRow): string {
  const subject = datasetSubject(row.datasetName, row.datasetFetchedAt);
  const mandate = `un mandat « ${typeLabel(row.previousType)} »${
    row.mandateStartDate
      ? ` commençant le ${formatIsoDateFr(row.mandateStartDate)}`
      : ''
  }`;
  if (row.decision === 'information_fausse') {
    return `${subject} a publié une information erronée : ${mandate} qui n'a pas existé. Elle a été corrigée à la main : ce mandat n'est pas affiché sur cette fiche.`;
  }
  // fin_sourcee : date de fin et source obligatoires en base ; garde-fou si absente.
  const end = row.endDate
    ? `La fin de ce mandat, le ${formatIsoDateFr(row.endDate)}, a été renseignée à la main`
    : 'La fin de ce mandat a été renseignée à la main';
  return `${subject} a publié une information incomplète sur ${mandate}. ${end}${
    safeHttpUrl(row.sourceUrl) ? " d'après la source indiquée." : '.'
  }`;
}

/**
 * Notes d'une fiche élu : une par décision `information_fausse` ou `fin_sourcee`,
 * dans l'ordre reçu (la requête trie par date de début). Les autres décisions
 * sont ignorées.
 */
export function buildOfficialNotes(
  rows: readonly OfficialCorrectionRow[],
): OfficialNote[] {
  return rows
    .filter((row) =>
      (OFFICIAL_NOTE_DECISIONS as readonly string[]).includes(row.decision),
    )
    .map((row) => ({
      key: `${row.decision}:${row.previousType}:${row.mandateStartDate ?? ''}:${row.datasetFetchedAt}`,
      text: officialNoteText(row),
      sourceUrl: safeHttpUrl(row.sourceUrl),
    }));
}

/**
 * Notes de `/gouvernement` : les décisions sont regroupées par jeu de données
 * et date de récupération ; chaque groupe donne une phrase avec le nombre de
 * mandats, sans nom d'élu. Tri : date de récupération puis nom du jeu.
 */
export function buildGovernmentNotes(
  rows: readonly GovernmentCorrectionRow[],
): GovernmentNote[] {
  const groups = new Map<
    string,
    {
      datasetName: string;
      datasetFetchedAt: string;
      count: number;
      urls: string[];
    }
  >();
  for (const row of rows) {
    const key = `${row.datasetFetchedAt}|${row.datasetName}`;
    const group = groups.get(key) ?? {
      datasetName: row.datasetName,
      datasetFetchedAt: row.datasetFetchedAt,
      count: 0,
      urls: [],
    };
    group.count += 1;
    const url = safeHttpUrl(row.sourceUrl);
    if (url && !group.urls.includes(url)) group.urls.push(url);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(
      ([, a], [, b]) =>
        a.datasetFetchedAt.localeCompare(b.datasetFetchedAt) ||
        a.datasetName.localeCompare(b.datasetName, 'fr'),
    )
    .map(([key, g]) => ({
      key,
      datasetName: g.datasetName,
      datasetFetchedAt: g.datasetFetchedAt,
      count: g.count,
      text: `${datasetSubject(g.datasetName, g.datasetFetchedAt)} a publié des informations erronées ou incomplètes sur ${
        g.count === 1
          ? 'un mandat gouvernemental'
          : `${g.count} mandats gouvernementaux`
      }. ${g.count === 1 ? 'Il a été corrigé' : 'Ils ont été corrigés'} à la main.`,
      sourceUrls: g.urls,
    }));
}
