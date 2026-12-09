/**
 * Référentiel de thèmes partagé (milestone M23) : clé de jointure entre les
 * propositions de programme (`proposals`) et les scrutins (`ballots`), via
 * `ballot_themes`.
 *
 * Dimensionné sur les rubriques AN déjà ingérées (`parliamentary_activity.rubrique`,
 * ~2 080 valeurs distinctes, dont les plus fréquentes sont santé, agriculture,
 * environnement, collectivités, fiscalité, éducation, justice, logement,
 * transports, énergie, emploi, outre-mer) et sur le constat M23T1 : les
 * intitulés de scrutins AN sont presque tous des amendements ou articles qui
 * citent le texte, donc un mot-clé du texte suffit à le classer.
 *
 * Règles (`matchThemes`) : appariement par préfixe de mot, insensible à la
 * casse et aux accents. Un scrutin peut relever de plusieurs thèmes, ou d'aucun
 * (état valide). Les mots-clés sont volontairement larges : la précision n'est
 * pas mesurée à la main, voir la mesure de M23T4 dans docs/DOMAINS.md.
 *
 * Consommateurs : `packages/ingest/src/main-ballot-themes.ts` (classification
 * et seed), `packages/admin` (rattachement manuel), `packages/site` (pages M23).
 */

export interface ThemeDefinition {
  slug: string;
  label: string;
  description: string;
  /** Mots-clés (préfixes de mot, sans accent, en minuscules). */
  keywords: readonly string[];
}

export const THEME_REFERENTIAL: readonly ThemeDefinition[] = [
  {
    slug: 'sante',
    label: 'Santé',
    description:
      'Soins, hôpital, médicaments, assurance maladie, aide à mourir.',
    keywords: [
      'sante',
      'hopital',
      'medicament',
      'soins',
      'aide a mourir',
      'assurance maladie',
      'epidemi',
      'pharmac',
      'medecin',
      'infirmi',
      'ehpad',
    ],
  },
  {
    slug: 'education',
    label: 'Éducation et recherche',
    description: 'Écoles, collèges, lycées, enseignement supérieur, recherche.',
    keywords: [
      'education',
      'enseignant',
      'ecole',
      'lycee',
      'college',
      'universite',
      'enseignement',
      'recherche scientifique',
    ],
  },
  {
    slug: 'economie-fiscalite',
    label: 'Économie, entreprises et fiscalité',
    description:
      'Entreprises, industrie, commerce, impôts, taxes, budget de l’État.',
    keywords: [
      'economie',
      'entreprise',
      'fiscal',
      'impot',
      'taxe',
      'tva',
      'budget',
      'finances',
      'commerce',
      'artisan',
      'industri',
      'nationalisation',
    ],
  },
  {
    slug: 'travail-emploi',
    label: 'Travail et emploi',
    description:
      'Emploi, chômage, droit du travail, formation professionnelle.',
    keywords: [
      'emploi',
      'travail',
      'chomage',
      'salarie',
      'formation professionnelle',
      'apprentissage',
    ],
  },
  {
    slug: 'protection-sociale',
    label: 'Protection sociale',
    description: 'Sécurité sociale, retraites, prestations, handicap, famille.',
    keywords: [
      'securite sociale',
      'retraite',
      'prestation',
      'pension',
      'famille',
      'allocation',
      'handicap',
      'dependance',
    ],
  },
  {
    slug: 'logement',
    label: 'Logement et urbanisme',
    description: 'Logement, habitat, urbanisme, hébergement.',
    keywords: ['logement', 'habitat', 'urbanisme', 'locataire', 'hebergement'],
  },
  {
    slug: 'environnement-energie',
    label: 'Environnement et énergie',
    description: 'Climat, énergie, eau, déchets, biodiversité, nucléaire.',
    keywords: [
      'environnement',
      'climat',
      'energie',
      'ecologie',
      'eau',
      'dechet',
      'biodiversite',
      'pollution',
      'nucleaire',
      'carbone',
      'foret',
    ],
  },
  {
    slug: 'agriculture-alimentation',
    label: 'Agriculture et alimentation',
    description:
      'Exploitations agricoles, élevage, pêche, viticulture, agroalimentaire.',
    keywords: [
      'agricole',
      'agriculture',
      'elevage',
      'peche',
      'viticulture',
      'alimentaire',
      'agroalimentaire',
      'exploitant',
    ],
  },
  {
    slug: 'transports-mobilites',
    label: 'Transports et mobilités',
    description:
      'Transports ferroviaires, routiers et aériens, sécurité routière.',
    keywords: [
      'transport',
      'mobilite',
      'ferroviaire',
      'routier',
      'aerien',
      'vehicule',
      'cheminot',
    ],
  },
  {
    slug: 'securite-justice',
    label: 'Sécurité et justice',
    description:
      'Police, justice pénale, délinquance, sécurité des biens et des personnes.',
    keywords: [
      'securite des',
      'police',
      'gendarmerie',
      'justice',
      'penal',
      'delinquance',
      'criminel',
      'penitentiaire',
      'mineurs',
    ],
  },
  {
    slug: 'immigration-asile',
    label: 'Immigration et asile',
    description: 'Immigration, droit d’asile, nationalité, titres de séjour.',
    keywords: [
      'immigration',
      'asile',
      'nationalite',
      'titre de sejour',
      'sejour',
      'expulsion',
      'frontiere',
      'reconduite',
    ],
  },
  {
    slug: 'defense-anciens-combattants',
    label: 'Défense et anciens combattants',
    description:
      'Armées, programmation militaire, renseignement, anciens combattants.',
    keywords: [
      'defense',
      'armee',
      'militaire',
      'anciens combattants',
      'victimes de guerre',
      'renseignement',
      'terrorisme',
    ],
  },
  {
    slug: 'collectivites-territoires',
    label: 'Collectivités et territoires',
    description:
      'Communes, départements, régions, décentralisation, outre-mer.',
    keywords: [
      'collectivite',
      'commune',
      'departement',
      'region',
      'metropole',
      'intercommunal',
      'decentralisation',
      'outre-mer',
      'outre mer',
      'territoire',
      'fonction publique territoriale',
    ],
  },
  {
    slug: 'institutions-democratie',
    label: 'Institutions et démocratie',
    description:
      'Constitution, fonction publique, élections, transparence, déontologie.',
    keywords: [
      'constitution',
      'institution',
      'democratie',
      'election',
      'referendum',
      'scrutin',
      'parlement',
      'electoral',
      'transparence',
      'deontologie',
      'lobbying',
      'fonction publique',
    ],
  },
  {
    slug: 'europe-international',
    label: 'Europe et affaires étrangères',
    description: 'Union européenne, diplomatie, relations internationales.',
    keywords: [
      'union europeenne',
      'europe',
      'europeen',
      'affaires etrangeres',
      'international',
      'diplomat',
      'ukraine',
      'otan',
      'onu',
    ],
  },
  {
    slug: 'culture-medias-sport',
    label: 'Culture, médias et sport',
    description:
      'Patrimoine, audiovisuel, presse, cinéma, sport, vie associative.',
    keywords: [
      'culture',
      'patrimoine',
      'audiovisuel',
      'radiodiffusion',
      'television',
      'medias',
      'presse',
      'sport',
      'cinema',
      'bibliotheque',
    ],
  },
  {
    slug: 'numerique',
    label: 'Numérique',
    description:
      'Données personnelles, internet, intelligence artificielle, cybersécurité.',
    keywords: [
      'numerique',
      'internet',
      'donnees personnelles',
      'intelligence artificielle',
      'cybersecurite',
      'telecom',
    ],
  },
];

/** Normalise pour comparer : minuscules, sans accents, espaces simples. */
export function normalizeForThemes(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9- ]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Thèmes dont au moins un mot-clé apparaît au début d'un mot de `title`.
 * Renvoie les slugs dans l'ordre du référentiel ; tableau vide = aucun thème.
 */
export function matchThemes(title: string): string[] {
  const haystack = ` ${normalizeForThemes(title)}`;
  const matched: string[] = [];
  for (const theme of THEME_REFERENTIAL) {
    const hit = theme.keywords.some((kw) => haystack.includes(` ${kw}`));
    if (hit) matched.push(theme.slug);
  }
  return matched;
}
