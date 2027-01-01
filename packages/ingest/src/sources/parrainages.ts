/**
 * Parrainages (« signatures ») des candidats à l'élection présidentielle,
 * publiés par le Conseil constitutionnel via data.gouv.fr.
 *
 * Source : un CSV par scrutin (PARRAINAGES_ELECTIONS), séparateur « ; »,
 * valeurs parfois entre guillemets, une ligne par parrainage. Colonnes dans
 * l'ordre : civilité, nom, prénom, mandat, circonscription (commune ou
 * territoire), département, candidat parrainé, date de publication
 * (JJ/MM/AAAA). L'en-tête de la colonne candidat change selon l'année
 * (`candidateColumn`), mais la position des colonnes est stable : le parsing
 * est positionnel.
 *
 * Extrait : une `ParrainageRow` par ligne complète, date au format ISO.
 *
 * Pièges : les guillemets ne sont retirés qu'en début/fin de champ ; un
 * champ contenant « ; » décalerait les colonnes. Une date illisible est
 * conservée telle quelle. Une élection sans adresse (2027 avant publication)
 * lève ParrainageNotPublishedError au lieu de tenter un téléchargement. Un
 * téléservice de transmission est annoncé pour 2027 (source secondaire) : son
 * effet sur le fichier publié est inconnu, à contrôler à la première
 * publication 2027 (colonnes, séparateur).
 *
 * Appelé par main-parrainages.ts via upsert/sponsorships.ts.
 */
import { logger } from '../logger.js';

export interface ParrainageElection {
  year: number;
  /** Adresse du CSV final publié par le Conseil constitutionnel ; null tant qu'elle n'est pas publiée. */
  url: string | null;
  /** Intitulé de la colonne « candidat » dans l'en-tête de ce millésime ; null tant que le fichier n'existe pas. */
  candidateColumn: string | null;
}

/**
 * Levée quand une élection est configurée sans adresse de fichier (2027
 * avant la première publication). Ce n'est pas une erreur de collecte : le
 * run sort sans rien lire ni écrire.
 */
export class ParrainageNotPublishedError extends Error {
  constructor(public readonly year: number) {
    super(
      `[Parrainages] ${year} : aucune adresse de fichier configurée (url null dans PARRAINAGES_ELECTIONS). Rien lu, rien écrit. Renseigner l'adresse du CSV publié par le Conseil constitutionnel une fois disponible.`,
    );
    this.name = 'ParrainageNotPublishedError';
  }
}

export const PARRAINAGES_ELECTIONS: ParrainageElection[] = [
  {
    year: 2022,
    url: 'https://static.data.gouv.fr/resources/parrainages-des-candidats-a-lelection-presidentielle-francaise-de-2022/20220307-183308/parrainagestotal.csv',
    candidateColumn: 'Candidat',
  },
  {
    year: 2017,
    url: 'https://static.data.gouv.fr/resources/parrainages/20170320-103202/parrainagestotal.csv',
    candidateColumn: 'Candidat-e parrainé-e',
  },
  // 2027 : aucun jeu publié à la date de vérification (31/12/2026), adresse
  // non devinée. Renseigner url et candidateColumn dès la première
  // publication, après contrôle du format (voir docs/DOMAINS.md, procédure
  // présidentielle). Tant que url est null, l'ingestion sort sans écrire.
  { year: 2027, url: null, candidateColumn: null },
];

export interface ParrainageRow {
  civilite: string;
  nom: string;
  prenom: string;
  mandat: string;
  circonscription: string;
  departement: string;
  candidat: string;
  datePublication: string;
}

const CSV_SEPARATOR = ';';

// Positions des colonnes dans le CSV.
const COL_CIVILITE = 0;
const COL_NOM = 1;
const COL_PRENOM = 2;
const COL_MANDAT = 3;
const COL_CIRCONSCRIPTION = 4;
const COL_DEPARTEMENT = 5;
const COL_CANDIDAT = 6;
const COL_DATE_PUBLICATION = 7;
const MIN_COLUMNS = 8;

/** « JJ/MM/AAAA » → AAAA-MM-JJ ; null si autre format. */
function parseDateFr(raw: string): string | null {
  const match = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function stripQuotes(value: string): string {
  if (value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1);
  return value;
}

/**
 * Télécharge et parse le CSV d'un scrutin. Lève `ParrainageNotPublishedError`
 * si l'élection n'a pas d'adresse, et une erreur si le téléchargement échoue
 * ou si le fichier n'a pas au moins une ligne après l'en-tête.
 */
export async function fetchParrainages(
  election: ParrainageElection,
  fetchFn: typeof fetch = fetch,
): Promise<ParrainageRow[]> {
  if (election.url === null) {
    throw new ParrainageNotPublishedError(election.year);
  }
  logger.info(`[Parrainages] Fetching ${election.year} from ${election.url}`);
  const response = await fetchFn(election.url);
  if (!response.ok) {
    throw new Error(
      `Parrainages fetch error: ${response.status} ${response.statusText}`,
    );
  }

  const text = await response.text();
  const lines = text.split(/\r?\n/);

  if (lines.length < 2) {
    throw new Error('Parrainages CSV: too few lines');
  }

  const rows: ParrainageRow[] = [];

  // La première ligne est l'en-tête.
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const columns = line.split(CSV_SEPARATOR).map(stripQuotes);
    if (columns.length < MIN_COLUMNS) continue;

    rows.push({
      civilite: columns[COL_CIVILITE],
      nom: columns[COL_NOM],
      prenom: columns[COL_PRENOM],
      mandat: columns[COL_MANDAT],
      circonscription: columns[COL_CIRCONSCRIPTION],
      departement: columns[COL_DEPARTEMENT],
      candidat: columns[COL_CANDIDAT],
      datePublication:
        parseDateFr(columns[COL_DATE_PUBLICATION]) ??
        columns[COL_DATE_PUBLICATION],
    });
  }

  logger.info(`[Parrainages] Parsed ${rows.length} rows for ${election.year}`);
  return rows;
}
