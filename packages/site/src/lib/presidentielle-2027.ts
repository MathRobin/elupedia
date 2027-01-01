/**
 * Données éditoriales de la page « Présidentielle 2027 »
 * (`pages/elections/presidentielle-2027.astro`).
 *
 * Source : recensement M23T1 du 08/12/2026, docs/DOMAINS.md, « Programmes
 * présidentielle 2027 », étape 1 (tableau des candidatures déclarées). Ce
 * n'est PAS la liste officielle : seul le Conseil constitutionnel l'arrête,
 * après validation des 500 parrainages. Mettre à jour `LAST_UPDATED` à chaque
 * modification de la liste.
 *
 * Neutralité (charte M23) : même champs pour chaque candidat, tri
 * alphabétique par nom (`sortCandidates`), aucun score ni classement, aucune
 * reprise de programme.
 *
 * `slug` : fiche Élupedia vérifiée à la main sur elupedia.fr le 08/12/2026
 * (homonymes écartés par mandat et date de naissance). Ce peut être un ancien
 * slug : la page le ramène au slug courant (#553, alias), et ne crée le lien
 * que si la fiche existe encore en base au rendu. Les votes par chambre
 * sont calculés par la page ; `buildVoteCoverage` met en forme les lignes.
 *
 * Calendrier (`PRESIDENTIAL_CALENDAR`, dates du scrutin et du recueil) : les
 * dates annoncées par l'Élysée le 23/12/2026 portent le statut « official » ; la
 * date limite des parrainages est déduite des textes (« derived »).
 *
 * Pur, sans accès base. Testé par `presidentielle-2027.test.ts`.
 */
import { BALLOT_CHAMBER_LABELS, type BallotChamber } from '@elupedia/shared';

/** Date de dernière mise à jour du contenu éditorial (ISO). */
export const LAST_UPDATED = '2026-12-08';

/**
 * Date du 1er tour, annoncée par l'Élysée le 23/12/2026 (affichée aussi sur
 * l'accueil). Source : communiqué de l'Élysée du 23/12/2026.
 */
export const FIRST_ROUND_DATE = '2027-04-11';

export interface DeclaredCandidate {
  firstName: string;
  lastName: string;
  /** Clé de tri alphabétique (nom sans particule, puis prénom). */
  sortKey: string;
  /** Parti ou mouvement, tel que recensé en M23T1. */
  party: string;
  /** Date et source de la déclaration, telles que recensées en M23T1. */
  declaration: string;
  /**
   * Slug de la fiche Élupedia, ou null si aucune fiche. Peut être un ancien
   * slug, résolu en base par la page (#553).
   */
  slug: string | null;
}

export const DECLARED_CANDIDATES: readonly DeclaredCandidate[] = [
  {
    firstName: 'Nathalie',
    lastName: 'Arthaud',
    sortKey: 'Arthaud Nathalie',
    party: 'Lutte ouvrière',
    declaration: '08/12/2025 (presse) ; candidate sur son site',
    slug: null,
  },
  {
    firstName: 'François',
    lastName: 'Asselineau',
    sortKey: 'Asselineau François',
    party: 'Union populaire républicaine',
    declaration:
      'Candidat selon le site du parti (appel aux parrainages du 04/12/2026)',
    slug: null,
  },
  {
    firstName: 'Gabriel',
    lastName: 'Attal',
    sortKey: 'Attal Gabriel',
    party: 'Renaissance',
    declaration: '22/05/2026 (presse) ; candidat sur son site',
    slug: 'gabriel-attal-2',
  },
  {
    firstName: 'Delphine',
    lastName: 'Batho',
    sortKey: 'Batho Delphine',
    party: 'Génération écologie',
    declaration: '26/11/2025 (site du parti)',
    slug: 'delphine-batho-2',
  },
  {
    firstName: 'Olivier',
    lastName: 'Becht',
    sortKey: 'Becht Olivier',
    party: 'Sans étiquette',
    declaration: '24/09/2026 ; vidéo d’annonce sur son site',
    slug: 'olivier-becht-2',
  },
  {
    firstName: 'Juan',
    lastName: 'Branco',
    sortKey: 'Branco Juan',
    party: 'Les Ruches',
    declaration: 'Intention annoncée le 19/12/2025 sur son site',
    slug: null,
  },
  {
    firstName: 'Nicolas',
    lastName: 'Dupont-Aignan',
    sortKey: 'Dupont-Aignan Nicolas',
    party: 'Debout la France',
    declaration: '08/03/2025 (presse)',
    slug: 'nicolas-dupont-aignan-1',
  },
  {
    firstName: 'Clara',
    lastName: 'Egger',
    sortKey: 'Egger Clara',
    party: 'Solution démocratique',
    declaration: 'Candidate sur le site du parti (date non connue)',
    slug: null,
  },
  {
    firstName: 'Raphaël',
    lastName: 'Glucksmann',
    sortKey: 'Glucksmann Raphaël',
    party: 'Place publique',
    declaration: 'Lettre aux Français du 25/08/2026 (site du parti)',
    slug: 'raphael-glucksmann',
  },
  {
    firstName: 'Anasse',
    lastName: 'Kazib',
    sortKey: 'Kazib Anasse',
    party: 'Révolution permanente',
    declaration: '01/06/2026 (site du mouvement)',
    slug: null,
  },
  {
    firstName: 'Selma',
    lastName: 'Labib',
    sortKey: 'Labib Selma',
    party: 'NPA-Révolutionnaires',
    declaration: '17/06/2026 (communiqué du parti)',
    slug: null,
  },
  {
    firstName: 'Francis',
    lastName: 'Lalanne',
    sortKey: 'Lalanne Francis',
    party: 'France libre',
    declaration: '19/08/2026 (presse) ; site de campagne',
    slug: null,
  },
  {
    firstName: 'Marine',
    lastName: 'Le Pen',
    sortKey: 'Le Pen Marine',
    party: 'Rassemblement national',
    declaration: '07/07/2026 (presse)',
    slug: 'marine-le-pen-1',
  },
  {
    firstName: 'David',
    lastName: 'Lisnard',
    sortKey: 'Lisnard David',
    party: 'Nouvelle Énergie',
    declaration: '21/01/2026 ; candidat sur le site du parti',
    slug: 'david-lisnard',
  },
  {
    firstName: 'Mira',
    lastName: 'Markovic',
    sortKey: 'Markovic Mira',
    party: 'Parti animaliste',
    declaration: '02/10/2026 (communiqué du parti)',
    slug: null,
  },
  {
    firstName: 'Jean-Luc',
    lastName: 'Mélenchon',
    sortKey: 'Melenchon Jean-Luc',
    party: 'La France insoumise',
    declaration: '03/05/2026 ; « candidature validée » sur son site',
    slug: 'jean-luc-melenchon-2',
  },
  {
    firstName: 'Édouard',
    lastName: 'Philippe',
    sortKey: 'Philippe Edouard',
    party: 'Horizons',
    declaration: '03/09/2024 (presse)',
    slug: 'edouard-philippe',
  },
  {
    firstName: 'Florian',
    lastName: 'Philippot',
    sortKey: 'Philippot Florian',
    party: 'Les Patriotes',
    declaration: '09/05/2026 (presse), candidature conditionnelle',
    slug: null,
  },
  {
    firstName: 'Gilles',
    lastName: 'Platret',
    sortKey: 'Platret Gilles',
    party: 'Sans étiquette',
    declaration: '08/10/2026 (presse)',
    slug: 'gilles-platret',
  },
  {
    firstName: 'Natacha',
    lastName: 'Polony',
    sortKey: 'Polony Natacha',
    party: 'Sans étiquette',
    declaration: '14/10/2026 (presse) ; candidate sur son site',
    slug: null,
  },
  {
    firstName: 'Bruno',
    lastName: 'Retailleau',
    sortKey: 'Retailleau Bruno',
    party: 'Les Républicains',
    declaration: '12/02/2026, désigné par LR le 19/04/2026 (presse)',
    slug: 'bruno-retailleau-2',
  },
  {
    firstName: 'Teddy',
    lastName: 'Riner',
    sortKey: 'Riner Teddy',
    party: 'Sans étiquette',
    declaration: '09/11/2026 (presse) ; vidéo d’annonce sur son site',
    slug: null,
  },
  {
    firstName: 'Fabien',
    lastName: 'Roussel',
    sortKey: 'Roussel Fabien',
    party: 'Parti communiste français',
    declaration: '06/09/2026 (presse) ; site de campagne',
    slug: 'fabien-roussel-2',
  },
  {
    firstName: 'Marine',
    lastName: 'Tondelier',
    sortKey: 'Tondelier Marine',
    party: 'Les Écologistes',
    declaration:
      'Désignée par le parti en 12/2025 (presse) ; vote des adhérents du 10 au 13/12/2026 sur le maintien de la candidature',
    slug: 'marine-tondelier',
  },
  {
    firstName: 'Dominique',
    lastName: 'de Villepin',
    sortKey: 'Villepin Dominique',
    party: 'La France humaniste',
    declaration: '20/11/2026 (presse) ; candidat sur son site',
    slug: null,
  },
  {
    firstName: 'Éric',
    lastName: 'Zemmour',
    sortKey: 'Zemmour Eric',
    party: 'Reconquête',
    declaration: '10/11/2026 (presse) ; parrainages appelés sur son site',
    slug: null,
  },
];

/** Tri alphabétique français, insensible aux accents et à la casse. */
export function sortCandidates(
  candidates: readonly DeclaredCandidate[],
): DeclaredCandidate[] {
  return [...candidates].sort((a, b) =>
    a.sortKey.localeCompare(b.sortKey, 'fr', { sensitivity: 'base' }),
  );
}

/** Ordre d'affichage des chambres, identique pour tous les candidats. */
export const DISPLAYED_CHAMBERS: readonly BallotChamber[] = [
  'assemblee_nationale',
  'senat',
  'parlement_europeen',
];

/** Ligne agrégée renvoyée par la requête de la page. */
export interface VoteCoverageRow {
  slug: string | null;
  chamber: string | null;
  firstDate: string | null;
  lastDate: string | null;
}

export interface ChamberCoverage {
  chamber: BallotChamber;
  label: string;
  firstDate: string;
  lastDate: string;
}

/**
 * Regroupe les lignes (slug, chambre, première et dernière date) par slug,
 * dans l'ordre fixe de `DISPLAYED_CHAMBERS`. Les chambres inconnues et les
 * lignes incomplètes sont ignorées.
 */
export function buildVoteCoverage(
  rows: readonly VoteCoverageRow[],
): Map<string, ChamberCoverage[]> {
  const bySlug = new Map<string, ChamberCoverage[]>();
  for (const chamber of DISPLAYED_CHAMBERS) {
    for (const row of rows) {
      if (
        row.chamber !== chamber ||
        !row.slug ||
        !row.firstDate ||
        !row.lastDate
      ) {
        continue;
      }
      const list = bySlug.get(row.slug) ?? [];
      list.push({
        chamber,
        label: BALLOT_CHAMBER_LABELS[chamber],
        firstDate: row.firstDate,
        lastDate: row.lastDate,
      });
      bySlug.set(row.slug, list);
    }
  }
  return bySlug;
}

/** `2026-12-08` → `08/12/2026`. */
export function formatFrDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

/** Date du 2d tour, annoncée par l'Élysée le 23/12/2026. */
export const SECOND_ROUND_DATE = '2027-04-25';

/**
 * Date limite de réception des parrainages : déduite des textes (sixième
 * vendredi avant le 1er tour, loi organique du 6/11/1962, art. 3), à
 * confirmer par le décret de convocation.
 */
export const FILING_DEADLINE_DATE = '2027-03-05';

/** Statut d'une date du calendrier, affiché sur la page. */
export type CalendarStatus = 'official' | 'derived' | 'unknown';

export interface CalendarStep {
  /** Libellé affiché de la date (ou « Date non connue »). */
  when: string;
  what: string;
  status: CalendarStatus;
  detail: string;
}

/** Calendrier affiché sur la page, dans l'ordre chronologique. */
export const PRESIDENTIAL_CALENDAR: readonly CalendarStep[] = [
  {
    when: 'Date non connue',
    what: 'Ouverture du recueil des parrainages',
    status: 'unknown',
    detail:
      'Le recueil commence le lendemain de la publication du décret de convocation des électeurs, attendue fin janvier 2027.',
  },
  {
    when: 'Vendredi 5 mars 2027, 18 h',
    what: 'Date limite de réception des parrainages',
    status: 'derived',
    detail:
      'Le sixième vendredi avant le 1er tour, selon l’article 3 de la loi organique du 6 novembre 1962. Date déduite des textes, à confirmer par le décret de convocation.',
  },
  {
    when: 'Date non connue',
    what: 'Publication de la liste officielle des candidats',
    status: 'unknown',
    detail:
      'Le Conseil constitutionnel l’arrête après examen des parrainages. En 2022, elle avait été publiée le 7 mars, pour un 1er tour le 10 avril.',
  },
  {
    when: 'Dimanche 11 avril 2027',
    what: '1er tour',
    status: 'official',
    detail:
      'Date annoncée par l’Élysée le 23/12/2026. Le décret de convocation des électeurs doit la confirmer.',
  },
  {
    when: 'Dimanche 25 avril 2027',
    what: '2d tour, si aucun candidat n’a la majorité absolue',
    status: 'official',
    detail:
      'Date annoncée par l’Élysée le 23/12/2026 : le quatorzième jour après le 1er tour, selon l’article 7 de la Constitution.',
  },
];

/**
 * Sixième vendredi avant une date ISO (jour exclu). Sert à vérifier la date
 * limite des parrainages à partir du 1er tour.
 */
export function sixthFridayBefore(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  let fridays = 0;
  while (fridays < 6) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (d.getUTCDay() === 5) fridays += 1;
  }
  return d.toISOString().slice(0, 10);
}
