/**
 * Résultats des élections européennes du 9 juin 2024, par liste (niveau
 * national), et têtes de liste.
 *
 * Deux sources :
 * - Résultats : CSV « résultats définitifs par circonscription législative »
 *   du jeu « Résultats des élections européennes du 9 juin 2024 »
 *   (data.gouv.fr, ministère de l'Intérieur). Une ligne par circonscription
 *   législative (577 lignes, dont les 11 « Français établis hors de France »,
 *   code ZZ). Chaque ligne porte les colonnes « Numéro de panneau N » et
 *   « Voix N ». Le total national d'une liste est la somme de ses voix sur
 *   les lignes ; le total national des exprimés, la somme de « Exprimés ».
 *   Séparateur « ; », UTF-8, champs entre guillemets possibles.
 *   Piège : le CSV « par région » ne contient pas les Français établis hors
 *   de France. Il donne un total de 24,43 M d'exprimés et 31,64 % pour le RN,
 *   au lieu de 24,75 M et 31,37 % (chiffre officiel) : ne pas l'utiliser.
 * - Têtes de liste : table `TETES_DE_LISTE` ci-dessous, recopiée de l'annexe
 *   1 de l'arrêté du 17 mai 2024 fixant les listes candidates (NOR
 *   IOMA2413000A, JORF n°0115 du 18 mai 2024, modifié par l'arrêté du 23 mai
 *   2024). Le premier candidat de chaque liste est la tête de liste.
 *   Le numéro de panneau correspond à l'ordre des listes de l'article 1 de
 *   l'arrêté, qui est aussi celui du CSV.
 *
 * Modèle : une liste n'est pas une personne. Le score de la liste est
 * rattaché à sa tête de liste uniquement (décision actée : option 1). Les
 * autres candidats de la liste ne reçoivent aucune ligne.
 *
 * Pièges :
 * - Pas de tête de liste pour 2019 : la table ne couvre que 2024.
 * - La table recopie les noms tels qu'ils figurent dans l'arrêté (surnom
 *   inclus) : une faute de frappe rend la tête non rattachable, sans erreur.
 * - Les noms de tête suivent la convention « NOM Prénom » (nom en capitales),
 *   découpée par splitUppercaseLastName. L'arrêté écrit une tête (panneau 1)
 *   prénom d'abord ; la table l'a remise dans l'ordre « NOM Prénom ».
 *
 * Appelé par run-europe.ts (étape `europeennes-resultats`).
 */

export const ELECTION_TYPE = 'européennes';
export const ELECTION_DATE = '2024-06-09';

/**
 * CSV par circonscription législative, résultats définitifs (publié le
 * 13/06/2024). Fichier statique sur static.data.gouv.fr ; l'URL est pinned à
 * cette publication.
 */
export const RESULTS_CSV_URL =
  'https://static.data.gouv.fr/resources/resultats-des-elections-europeennes-du-9-juin-2024/20240613-154902/resultats-definitifs-par-circonscription.csv';

export interface TeteDeListe {
  /** Numéro de panneau = rang dans l'article 1 de l'arrêté. */
  panneau: number;
  /** Nom officiel de la liste, tel que dans l'arrêté (pour contrôle). */
  nomOfficiel: string;
  /** « NOM Prénom » : nom en capitales, puis prénoms. */
  teteDeListe: string;
}

// Source : annexe 1 de l'arrêté du 17 mai 2024 (version en vigueur au 01/06/2024).
export const TETES_DE_LISTE: TeteDeListe[] = [
  {
    panneau: 1,
    nomOfficiel: 'POUR UNE HUMANITE SOUVERAINE',
    teteDeListe: 'DEHER-LESAINT Léopold-Edouard',
  },
  {
    panneau: 2,
    nomOfficiel: 'POUR UNE DEMOCRATIE REELLE : DECIDONS NOUS-MEMES !',
    teteDeListe: 'PONGE Philippe',
  },
  {
    panneau: 3,
    nomOfficiel:
      'LA FRANCE FIERE, MENEE PAR MARION MARECHAL ET SOUTENUE PAR ÉRIC ZEMMOUR',
    teteDeListe: 'MARÉCHAL Marion',
  },
  {
    panneau: 4,
    nomOfficiel: 'LA FRANCE INSOUMISE - UNION POPULAIRE',
    teteDeListe: 'AUBRY Manon',
  },
  {
    panneau: 5,
    nomOfficiel: 'LA FRANCE REVIENT ! AVEC JORDAN BARDELLA ET MARINE LE PEN',
    teteDeListe: 'BARDELLA Jordan',
  },
  {
    panneau: 6,
    nomOfficiel: 'EUROPE ECOLOGIE',
    teteDeListe: 'TOUSSAINT Marie',
  },
  { panneau: 7, nomOfficiel: 'FREE PALESTINE', teteDeListe: 'AZERGUI Nagib' },
  {
    panneau: 8,
    nomOfficiel: 'PARTI ANIMALISTE - LES ANIMAUX COMPTENT, VOTRE VOIX AUSSI',
    teteDeListe: 'THOUY Hélène',
  },
  {
    panneau: 9,
    nomOfficiel: 'PARTI REVOLUTIONNAIRE COMMUNISTES',
    teteDeListe: 'TERRIEN Olivier',
  },
  { panneau: 10, nomOfficiel: 'PARTI PIRATE', teteDeListe: 'ZORN Caroline' },
  { panneau: 11, nomOfficiel: "BESOIN D'EUROPE", teteDeListe: 'HAYER Valérie' },
  {
    panneau: 12,
    nomOfficiel:
      "PACE - PARTI DES CITOYENS EUROPEENS, POUR L'ARMEE EUROPEENNE, POUR L'EUROPE SOCIALE, POUR LA PLANETE !",
    teteDeListe: 'ALEXANDRE Audric',
  },
  {
    panneau: 13,
    nomOfficiel: 'ÉQUINOXE : ÉCOLOGIE PRATIQUE ET RENOUVEAU DÉMOCRATIQUE',
    teteDeListe: 'CHOLLEY Marine',
  },
  {
    panneau: 14,
    nomOfficiel: 'ECOLOGIE POSITIVE ET TERRITOIRES',
    teteDeListe: 'WEHRLING Yann',
  },
  {
    panneau: 15,
    nomOfficiel:
      "LISTE ASSELINEAU-FREXIT, POUR LE POUVOIR D'ACHAT ET POUR LA PAIX",
    teteDeListe: 'ASSELINEAU François',
  },
  {
    panneau: 16,
    nomOfficiel: 'PAIX ET DECROISSANCE',
    teteDeListe: 'SIMONIN Michel',
  },
  {
    panneau: 17,
    nomOfficiel: 'POUR UNE AUTRE EUROPE',
    teteDeListe: 'FORTANÉ Jean-Marc',
  },
  {
    panneau: 18,
    nomOfficiel: 'LA DROITE POUR FAIRE ENTENDRE LA VOIX DE LA FRANCE EN EUROPE',
    teteDeListe: 'BELLAMY François-Xavier',
  },
  {
    panneau: 19,
    nomOfficiel: 'LUTTE OUVRIERE LE CAMP DES TRAVAILLEURS',
    teteDeListe: 'ARTHAUD Nathalie',
  },
  {
    panneau: 20,
    nomOfficiel: "CHANGER L'EUROPE",
    teteDeListe: 'LARROUTUROU Pierre',
  },
  {
    panneau: 21,
    nomOfficiel: 'NOUS LE PEUPLE',
    teteDeListe: 'RENARD-KUZMANOVIC Georges',
  },
  {
    panneau: 22,
    nomOfficiel:
      'POUR UN MONDE SANS FRONTIERES NI PATRONS, URGENCE REVOLUTION !',
    teteDeListe: 'LABIB Selma',
  },
  {
    panneau: 23,
    nomOfficiel:
      '« POUR LE PAIN, LA PAIX, LA LIBERTE ! » PRESENTEE PAR LE PARTI DES TRAVAILLEURS',
    teteDeListe: 'ADOUE Camille',
  },
  {
    panneau: 24,
    nomOfficiel: "L'EUROPE ÇA SUFFIT !",
    teteDeListe: 'PHILIPPOT Florian',
  },
  {
    panneau: 25,
    nomOfficiel: 'NON ! PRENONS-NOUS EN MAINS',
    teteDeListe: 'HUSSON Edouard',
  },
  {
    panneau: 26,
    nomOfficiel: "FORTERESSE EUROPE - LISTE D'UNITE NATIONALISTE",
    teteDeListe: 'BONNEAU Pierre-Marie',
  },
  {
    panneau: 27,
    nomOfficiel: "REVEILLER L'EUROPE",
    teteDeListe: 'GLUCKSMANN Raphaël',
  },
  {
    panneau: 28,
    nomOfficiel:
      "NON A L'UE ET A L'OTAN, COMMUNISTES POUR LA PAIX ET LE PROGRES SOCIAL",
    teteDeListe: 'HOAREAU Charles',
  },
  { panneau: 29, nomOfficiel: 'ALLIANCE RURALE', teteDeListe: 'LASSALLE Jean' },
  { panneau: 30, nomOfficiel: 'FRANCE LIBRE', teteDeListe: 'LALANNE Francis' },
  {
    panneau: 31,
    nomOfficiel: 'EUROPE TERRITOIRES ÉCOLOGIE',
    teteDeListe: 'LACROIX Guillaume',
  },
  {
    panneau: 32,
    nomOfficiel: 'LA RUCHE CITOYENNE',
    teteDeListe: 'ELMAYAN Lorys',
  },
  {
    panneau: 33,
    nomOfficiel:
      'GAUCHE UNIE POUR LE MONDE DU TRAVAIL SOUTENUE PAR FABIEN ROUSSEL',
    teteDeListe: 'DEFFONTAINES Léon',
  },
  {
    panneau: 34,
    nomOfficiel: 'DEFENDRE LES ENFANTS',
    teteDeListe: 'COSTE-MEUNIER Gaël',
  },
  {
    panneau: 35,
    nomOfficiel: 'ÉCOLOGIE AU CENTRE',
    teteDeListe: 'GOVERNATORI Jean Marc',
  },
  {
    panneau: 36,
    nomOfficiel: 'DEMOCRATIE REPRESENTATIVE',
    teteDeListe: 'TRAORÉ Hamada',
  },
  {
    panneau: 37,
    nomOfficiel: 'ESPERANTO LANGUE COMMUNE',
    teteDeListe: "PATAS D'ILLIERS Laure",
  },
  {
    panneau: 38,
    nomOfficiel: 'LIBERTÉ DÉMOCRATIQUE FRANÇAISE',
    teteDeListe: 'GRUDÉ Patrice',
  },
];

/** Total national d'une liste, tel que lu dans le CSV par circonscription. */
export interface ListNationalTotal {
  panneau: number;
  /** Voix nationales de la liste (somme sur les circonscriptions). */
  voix: number;
}

export interface NationalResults {
  /** Une entrée par panneau trouvé dans le CSV. */
  lists: ListNationalTotal[];
  /** Total national des suffrages exprimés (somme de la colonne « Exprimés »). */
  exprimes: number;
}

/**
 * Découpe une ligne CSV à séparateur « ; » en tenant compte des champs
 * entre guillemets (un guillemet doublé « "" » dans un champ quoté donne
 * un guillemet). Pas de gestion des retours à la ligne dans un champ.
 */
export function splitSemicolonLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        current += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ';') {
      fields.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  fields.push(current);
  return fields;
}

/** Entier tel qu'écrit par le ministère (espaces de milliers possibles). */
function parseCount(raw: string | undefined, column: string): number {
  const value = Number((raw ?? '').replace(/\s/g, ''));
  if (!Number.isFinite(value)) {
    throw new Error(`Valeur non numérique pour « ${column} » : « ${raw} »`);
  }
  return value;
}

/**
 * Additionne les voix par liste et les exprimés sur toutes les lignes
 * (circonscriptions) du CSV. Lève si l'en-tête ne porte pas les colonnes attendues.
 */
export function aggregateNationalResults(csv: string): NationalResults {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) {
    throw new Error('CSV des résultats vide ou sans ligne de données');
  }

  const header = splitSemicolonLine(lines[0]);
  const exprimesIndex = header.indexOf('Exprimés');
  if (exprimesIndex < 0) {
    throw new Error('Colonne « Exprimés » absente du CSV des résultats');
  }

  // Positions des colonnes « Numéro de panneau N » et « Voix N ».
  const listColumns: { panneauIndex: number; voixIndex: number; n: number }[] =
    [];
  header.forEach((name, index) => {
    const match = /^Numéro de panneau (\d+)$/.exec(name);
    if (!match) return;
    const n = Number(match[1]);
    const voixIndex = header.indexOf(`Voix ${n}`);
    if (voixIndex < 0) {
      throw new Error(`Colonne « Voix ${n} » absente du CSV des résultats`);
    }
    listColumns.push({ panneauIndex: index, voixIndex, n });
  });
  if (listColumns.length === 0) {
    throw new Error('Aucune colonne « Numéro de panneau » dans le CSV');
  }

  const totals = new Map<number, number>();
  let exprimes = 0;
  for (const line of lines.slice(1)) {
    const fields = splitSemicolonLine(line);
    exprimes += parseCount(fields[exprimesIndex], 'Exprimés');
    for (const column of listColumns) {
      const panneau = parseCount(
        fields[column.panneauIndex],
        `Numéro de panneau ${column.n}`,
      );
      const voix = parseCount(fields[column.voixIndex], `Voix ${column.n}`);
      totals.set(panneau, (totals.get(panneau) ?? 0) + voix);
    }
  }

  const lists = [...totals.entries()]
    .sort(([a], [b]) => a - b)
    .map(([panneau, voix]) => ({ panneau, voix }));
  return { lists, exprimes };
}

/**
 * Télécharge le CSV par circonscription et en fait les totaux nationaux. Lève sur
 * erreur HTTP.
 */
export async function fetchNationalResults2024(
  fetchFn: typeof fetch = fetch,
): Promise<NationalResults> {
  const response = await fetchFn(RESULTS_CSV_URL);
  if (!response.ok) {
    throw new Error(
      `data.gouv.fr résultats européennes 2024 : HTTP ${response.status}`,
    );
  }
  // Le fichier est en UTF-8 (vérifié sur la publication du 13/06/2024).
  const csv = await response.text();
  return aggregateNationalResults(csv);
}
