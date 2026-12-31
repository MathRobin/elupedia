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
 *   jugement sur l'élu. Sur `/gouvernement`, la note donne le nombre de mandats
 *   puis (#519) la liste nominative des mandats corrigés, une ligne par mandat :
 *   nom (lien vers la fiche), mandat tel que publié par la source, correction en
 *   toutes lettres. Cela remplace la règle de #488 (« aucun nom d'élu ») : un
 *   mandat « information fausse » n'est affiché nulle part ailleurs, cette liste
 *   est alors sa seule trace publique avec la note de la fiche élu. Le nom n'est
 *   jamais dans la phrase du jeu de données, seulement dans la liste.
 * - La liste est lue à part du décompte (`details` de `buildGovernmentNotes`) :
 *   sans elle, la note garde son texte de décompte et la page s'affiche.
 * - Le lien de la source de la correction est réémis seulement s'il est http(s)
 *   (`safeHttpUrl`), même si la base le garantit déjà par un CHECK : la valeur
 *   finit dans un `href`.
 * - Un mandat `information_fausse` n'est pas affiché dans la liste des mandats
 *   (filtre `mandates.erroneous`) : la note est alors la seule trace publique.
 * - `mission_validee` n'a de note nulle part (#527) : le mandat reste affiché
 *   sur la fiche avec son nouveau type, « Chargé de mission », et la ligne est
 *   bien publiée comme mission par la source (l'erreur venait de l'ingestion
 *   Élupedia, pas du jeu de données). Sur `/gouvernement`, seules
 *   `information_fausse` et `fin_sourcee` comptent (`GOVERNMENT_NOTE_DECISIONS`),
 *   sur les mandats dont `previous_type` est dans GOVERNMENT_MANDATE_TYPES. Si
 *   seules des missions validées existent, aucune note. La page filtre déjà en
 *   SQL ; `buildGovernmentNotes` refiltre (décompte et liste) pour ne jamais
 *   dépendre de la requête.
 * - `previous_type` est le type publié par la source avant la décision ; il
 *   porte le libellé du mandat dans la note.
 * - Objet de la mission (#546, lot 3) : `mandate_corrections.mission_subject`
 *   d'une `mission_validee` s'affiche sous le type du mandat `charge_de_mission`,
 *   sur la fiche (« Tous les mandats » et carte du mandat en cours). Règle
 *   unique : `missionSubjectText` (texte tel quel, rien d'inventé, null si vide
 *   ou absent). Affiché en texte, jamais en HTML. Aucune note, aucun libellé de
 *   décision ne dépend de ce champ.
 * - Lien « Décret de mission » (#536) : `mission_validee` ne produit aucune
 *   note (#488, inchangé). Sur la fiche, seul le mandat `charge_de_mission`
 *   porteur d'un `source_url` http(s) reçoit un lien (`missionDecreeUrl`,
 *   `buildMissionDecreeLinks`). Sans `source_url`, rien ne change. Le lien ne
 *   sort pas de ce module : le lien affiché est composé par `lib/decree-link.ts`
 *   (#538), qui lit d'abord `mandates.decree_url` puis ce lien de mission.
 */
import { MANDATE_TYPE_LABELS } from '@elupedia/shared';
import {
  formatIsoDateFr as formatDateFr,
  officialFullName,
  officialHref,
} from './government.js';

/** Date en toutes lettres, avec « 1er » pour le premier du mois. */
function formatIsoDateFr(isoDate: string): string {
  return formatDateFr(isoDate).replace(/^1 /, '1er ');
}

/** Décisions qui donnent une note sur la fiche de l'élu. */
export const OFFICIAL_NOTE_DECISIONS = [
  'information_fausse',
  'fin_sourcee',
] as const;

/** Décisions comptées et listées par la note de `/gouvernement` (#527) : pas `mission_validee`. */
export const GOVERNMENT_NOTE_DECISIONS = [
  'information_fausse',
  'fin_sourcee',
] as const;

function isGovernmentNoteDecision(decision: string): boolean {
  return (GOVERNMENT_NOTE_DECISIONS as readonly string[]).includes(decision);
}

/**
 * Décisions lues pour la fiche élu : celles de la note (#488) et
 * `mission_validee`, pour le lien « Décret de mission » (#536). La note ignore
 * cette dernière (`buildOfficialNotes`).
 */
export const OFFICIAL_QUERY_DECISIONS = [
  ...OFFICIAL_NOTE_DECISIONS,
  'mission_validee',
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

/** Une décision lue en base pour le lien « Décret de mission » (#536) et l'objet (#546). */
export interface MissionDecreeRow {
  /** Mandat corrigé (`mandates.id`). */
  mandateId: string;
  decision: string;
  sourceUrl: string | null;
  /** Objet de la mission (décret JORF), saisi dans l'admin (#546), ou null. */
  missionSubject: string | null;
}

/** Une décision lue en base pour `/gouvernement`. */
export interface GovernmentCorrectionRow {
  decision: string;
  previousType: string;
  sourceUrl: string | null;
  datasetName: string;
  datasetFetchedAt: string;
}

/** Une décision lue en base pour la liste nominative de `/gouvernement` (#519). */
export interface GovernmentCorrectionDetailRow extends GovernmentCorrectionRow {
  officialId: string;
  slug: string | null;
  firstName: string;
  lastName: string;
  /** Portefeuille du mandat corrigé (`mandates.district`), ou null. */
  district: string | null;
}

/** Une ligne de la liste des mandats corrigés : un mandat, une correction. */
export interface GovernmentNoteItem {
  key: string;
  fullName: string;
  /** Lien vers la fiche élu (slug, sinon UUID). */
  href: string;
  /** Mandat tel que publié par la source : « Ministre (Santé) ». */
  mandate: string;
  /** Correction en toutes lettres : « information fausse », « mission validée », « fin sourcée ». */
  decisionLabel: string;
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
  /** Mandats corrigés, par nom puis prénom ; vide si la liste n'a pas pu être lue. */
  items: GovernmentNoteItem[];
}

/** Correction en toutes lettres (jamais la couleur seule). */
const DECISION_LABELS: Readonly<Record<string, string>> = {
  information_fausse: 'information fausse',
  mission_validee: 'mission validée',
  fin_sourcee: 'fin sourcée',
};

/** Libellé d'une décision ; une décision inconnue est renvoyée telle quelle. */
export function decisionLabel(decision: string): string {
  return DECISION_LABELS[decision] ?? decision;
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
 * Source du lien « Décret de mission » (#536) : le `source_url` d'une correction
 * `mission_validee`, seulement s'il est http(s) (`safeHttpUrl`, comme
 * `/gouvernement`). Repli du lien « Décret de mission » quand `mandates.decree_url`
 * est vide (#538 : `decreeLinkFor`, `lib/decree-link.ts`).
 */
export function missionDecreeUrl(row: {
  decision: string;
  sourceUrl: string | null;
}): string | null {
  return row.decision === 'mission_validee' ? safeHttpUrl(row.sourceUrl) : null;
}

/**
 * Liens « Décret de mission » par id de mandat. Un mandat sans lien http(s)
 * n'a pas d'entrée. Le type `charge_de_mission` est vérifié par la page.
 */
export function buildMissionDecreeLinks(
  rows: readonly MissionDecreeRow[],
): Map<string, string> {
  const links = new Map<string, string>();
  for (const row of rows) {
    const url = missionDecreeUrl(row);
    if (url) links.set(row.mandateId, url);
  }
  return links;
}

/**
 * Objet de la mission affiché sur la fiche (#546, lot 3) : le `mission_subject`
 * d'une `mission_validee`, sans espaces en bord. Null si la décision n'est pas
 * une mission validée, ou si l'objet est vide ou absent (rien n'est inventé).
 * Le texte est renvoyé tel quel : l'affichage l'échappe (jamais de HTML brut).
 */
export function missionSubjectText(row: {
  decision: string;
  missionSubject: string | null | undefined;
}): string | null {
  if (row.decision !== 'mission_validee') return null;
  const subject = row.missionSubject?.trim();
  return subject ? subject : null;
}

/**
 * Objets de mission par id de mandat. Un mandat sans objet connu n'a pas
 * d'entrée. Le type `charge_de_mission` est vérifié par la page.
 */
export function buildMissionSubjects(
  rows: readonly MissionDecreeRow[],
): Map<string, string> {
  const subjects = new Map<string, string>();
  for (const row of rows) {
    const subject = missionSubjectText(row);
    if (subject) subjects.set(row.mandateId, subject);
  }
  return subjects;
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

/** Ligne de la liste : nom, mandat publié (type et portefeuille), correction. */
function governmentItem(
  row: GovernmentCorrectionDetailRow,
): GovernmentNoteItem {
  const district = row.district?.trim();
  return {
    key: `${row.officialId}:${row.decision}:${row.previousType}:${district ?? ''}`,
    fullName: officialFullName(row),
    href: officialHref(row),
    mandate: district
      ? `${typeLabel(row.previousType)} (${district})`
      : typeLabel(row.previousType),
    decisionLabel: decisionLabel(row.decision),
  };
}

/**
 * Notes de `/gouvernement` : les décisions `mission_validee` sont ignorées
 * (#527, `rows` comme `details`) ; les autres sont regroupées par jeu de données
 * et date de récupération ; chaque groupe donne une phrase avec le nombre de
 * mandats, sans nom d'élu, puis la liste des mandats corrigés quand `details`
 * (lecture jointe à `officials` et `mandates`) est fournie : une ligne par
 * mandat, par nom (français) puis prénom, portefeuille, type. Le décompte vient
 * de `rows` seul : sans `details`, la note garde son texte de décompte. Tri des
 * notes : date de récupération puis nom du jeu.
 */
export function buildGovernmentNotes(
  rows: readonly GovernmentCorrectionRow[],
  details: readonly GovernmentCorrectionDetailRow[] = [],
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
    if (!isGovernmentNoteDecision(row.decision)) continue;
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
      items: details
        .filter(
          (d) =>
            isGovernmentNoteDecision(d.decision) &&
            d.datasetFetchedAt === g.datasetFetchedAt &&
            d.datasetName === g.datasetName,
        )
        .sort(
          (a, b) =>
            a.lastName.localeCompare(b.lastName, 'fr') ||
            a.firstName.localeCompare(b.firstName, 'fr') ||
            (a.district ?? '').localeCompare(b.district ?? '', 'fr') ||
            a.previousType.localeCompare(b.previousType),
        )
        .map(governmentItem),
    }));
}
