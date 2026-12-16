/**
 * Contenu éditorial du glossaire (`/glossaire` et `/glossaire/[slug]`), rédigé
 * en dur ici plutôt qu'en base : quelques entrées, mises à jour par commit.
 * Consommé par `pages/glossaire/*.astro`, `GlossaryExampleCard.astro`,
 * `sitemap-static.xml.ts` (une URL par entrée) et les fiches élus / commissions
 * (lien depuis le type d'organe, voir `committeeTypeGlossarySlug`).
 *
 * Trois familles d'entrées :
 * - termes électoraux : exactement deux exemples réels et sourcés (`examples`),
 *   ce que le type impose via un tuple ;
 * - organes parlementaires (catégorie « Organes parlementaires ») : pas
 *   d'exemples chiffrés, `examples` absent, et `sources` (textes officiels) ;
 * - statuts de financement de campagne (catégorie « Financement de campagne ») :
 *   pas d'exemples, une section par statut avec une `id` (ancre) reprise par
 *   `lib/campaign-decisions.ts`, et `sources` (CNCCFP, Code électoral).
 *
 * `related` référence d'autres `slug` du glossaire : à maintenir à la main,
 * rien ne vérifie leur existence (sauf le test `glossary.test.ts`).
 */

/** Chiffre clé affiché en tête d'un exemple (ex. « Population » → « ≈ 1 670 hab. »). */
export interface GlossaryStat {
  label: string;
  value: string;
}

/** Ligne d'un tableau de résultats dans un exemple ; `pct` alimente une barre de proportion. */
export interface GlossaryRow {
  label: string;
  detail?: string;
  value: string;
  pct?: number;
}

/** Cas concret illustrant une entrée, avec sa source primaire. */
export interface GlossaryExample {
  title: string;
  subtitle: string;
  stats: GlossaryStat[];
  rows?: GlossaryRow[];
  note?: string;
  sourceName: string;
  sourceUrl: string;
}

/**
 * Sous-partie de l'explication longue d'une entrée. `id` optionnel : ancre
 * stable (`#id`) pour un lien direct depuis une autre page (ex. statuts de
 * financement de campagne, voir `campaign-decisions.ts`).
 */
export interface GlossarySection {
  id?: string;
  heading: string;
  paragraphs: string[];
  /** Sources propres à la section, affichées sous ses paragraphes. */
  sources?: GlossarySource[];
}

/** Texte officiel cité en bas de page (Constitution, règlement, ordonnance). */
export interface GlossarySource {
  name: string;
  url: string;
}

export interface GlossaryEntry {
  /** Segment d'URL : `/glossaire/[slug]`. */
  slug: string;
  term: string;
  /** Regroupement affiché sur l'index (ex. « Municipales », « Sénatoriales »). */
  category: string;
  /** Une phrase, affichée dans l'index et en meta description. */
  shortDefinition: string;
  intro: string;
  sections: GlossarySection[];
  /** Deux exemples chiffrés, affichés côte à côte (termes électoraux seulement). */
  examples?: [GlossaryExample, GlossaryExample];
  /** Sources officielles, affichées en bas de page (organes parlementaires). */
  sources?: GlossarySource[];
  /** Slugs d'autres entrées proposées en « voir aussi ». */
  related?: string[];
}

/**
 * Type d'organe (`committees.type`) → slug de sa fiche glossaire. Couvre les
 * sept valeurs de `committeeTypeEnum` (packages/shared). Les fiches élus et
 * commissions affichent le libellé du type en lien vers cette entrée.
 */
export const committeeTypeGlossarySlug: Record<string, string> = {
  standing_committee: 'commission-permanente',
  special_committee: 'commission-speciale',
  information_mission: 'mission-information',
  inquiry_committee: 'commission-enquete',
  delegation: 'delegation-parlementaire',
  study_group: 'groupe-etudes',
  friendship_group: 'groupe-amitie',
};

/** Paragraphes communs à toutes les fiches d'organes : où trouver les membres sur Élupedia. */
const ORGANE_OU_TROUVER_MEMBRES: string[] = [
  "Sur la fiche d'un parlementaire, la section « Commissions & groupes » liste ses adhésions, avec le type d'organe, son rôle et ses dates. Le nom de chaque organe mène à sa page, qui affiche ses membres actuels et passés.",
  "Élupedia ne propose pas de liste par type d'organe : on passe par la fiche d'un élu ou par le nom de l'organe. Les données viennent de l'open data de l'Assemblée nationale et du Sénat ; elles peuvent être incomplètes ou en retard.",
];

/** Sources officielles récurrentes, reprises d'une fiche à l'autre. */
const SOURCE_CONSTITUTION = {
  name: 'Constitution du 4 octobre 1958',
  url: 'https://www.conseil-constitutionnel.fr/le-bloc-de-constitutionnalite/texte-integral-de-la-constitution-du-4-octobre-1958-en-vigueur',
};
const SOURCE_ORDONNANCE = {
  name: 'Ordonnance n° 58-1100 du 17 novembre 1958 relative au fonctionnement des assemblées parlementaires (texte reproduit sur senat.fr)',
  url: 'https://www.senat.fr/reglement/reglement145.html',
};
const SOURCE_AN_ORGANES = {
  name: 'Assemblée nationale : types de commissions et autres organes',
  url: 'https://www.assemblee-nationale.fr/dyn/commissions-et-autres-organes',
};
const SOURCE_REGLEMENT_AN = {
  name: "Règlement de l'Assemblée nationale",
  url: 'https://www.assemblee-nationale.fr/connaissance/reglement.pdf',
};
const SOURCE_REGLEMENT_SENAT = {
  name: 'Règlement du Sénat et Instruction générale du Bureau',
  url: 'https://www.senat.fr/reglement/reglement.pdf',
};
/** Rapport d'activité 2023 de la CNCCFP (texte relu sur le PDF). */
const RA2023_URL = 'https://www.vie-publique.fr/files/rapport/pdf/294652.pdf';
/** Rapport d'activité 2021 de la CNCCFP. */
const RA2021_URL =
  'https://cnccfp.fr/wp-content/uploads/2022/06/cnccfp-rapport_d_activite_2021.pdf';
const RA2023_LEGENDE = {
  name: "CNCCFP, rapport d'activité 2023, p. 64 : légende des codes de décision",
  url: RA2023_URL,
};
const RA2023_SAISINES = {
  name: "CNCCFP, rapport d'activité 2023 : section « Les saisines du juge de l'élection par la Commission »",
  url: RA2023_URL,
};
const RA2023_REMBOURSEMENT = {
  name: "CNCCFP, rapport d'activité 2023 : section « La diminution du montant du remboursement »",
  url: RA2023_URL,
};
const RA2023_DEPOT = {
  name: "CNCCFP, rapport d'activité 2023 : section « a. Les comptes déposés » (sénatoriales 2023) et tableau des élections partielles, p. 64",
  url: RA2023_URL,
};
const RA2023_CONCLUSION = {
  name: "CNCCFP, rapport d'activité 2023, conclusion, p. 130 : réduction du remboursement",
  url: RA2023_URL,
};
const RA2021_INTRO = {
  name: "CNCCFP, rapport d'activité 2021, introduction, p. 14 (article L. 52-15 cité)",
  url: RA2021_URL,
};
const SOURCE_CODE_ELECTORAL = {
  name: 'Code électoral (Légifrance) : articles L. 52-11-1, L. 52-15 et L.O. 136-1',
  url: 'https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006070239/',
};

export const glossaryEntries: GlossaryEntry[] = [
  {
    slug: 'panachage',
    term: 'Panachage',
    category: 'Municipales',
    shortDefinition:
      'Mode de scrutin des communes de moins de 1 000 habitants : les électeurs votent pour des candidats individuels, pas pour une liste bloquée.',
    intro:
      "Dans les communes de moins de 1 000 habitants, les élections municipales ne se déroulent pas selon un scrutin de liste comme dans les grandes villes. Elles utilisent un scrutin plurinominal majoritaire à deux tours avec panachage : chaque électeur peut voter pour des candidats pris individuellement, sur une ou plusieurs listes, jusqu'à concurrence du nombre de sièges à pourvoir au conseil municipal.",
    sections: [
      {
        heading: 'Comment ça marche',
        paragraphs: [
          "Un électeur peut cocher jusqu'à N noms (N étant le nombre de sièges du conseil municipal, généralement entre 7 et 15 pour les petites communes), en choisissant librement des candidats de différentes listes ou même en ajoutant des noms qui ne figuraient sur aucun bulletin (le panachage proprement dit).",
          "Chaque candidat reçoit donc un nombre de voix qui lui est propre, indépendant des autres candidats — y compris ceux de la même liste. Ce nombre n'a pas vocation à s'additionner à 100 % des suffrages exprimés : ce n'est pas un système où chaque électeur ne fait qu'un seul choix.",
          "Sont élus les candidats ayant obtenu le plus de voix, jusqu'à combler tous les sièges du conseil — et non les candidats d'une même « liste gagnante » comme dans un scrutin proportionnel.",
        ],
      },
      {
        heading: 'Pourquoi ça peut ressembler à une erreur',
        paragraphs: [
          "Voir dix ou vingt candidats afficher chacun un score compris entre 40 % et 60 % des exprimés peut surprendre si l'on s'attend à des pourcentages qui se répartissent 100 % entre tous les candidats, comme dans une élection à candidat unique. C'est pourtant parfaitement normal : dans une petite commune où une seule liste est en lice (ou deux listes très proches, votées « en bloc » par la majorité des électeurs), il est courant que la plupart des candidats affichent des scores proches et élevés.",
          "L'absence de champ « liste » associé aux candidats dans les données officielles (data.gouv.fr) est le signal fiable que le scrutin s'est déroulé en panachage plutôt qu'en liste bloquée.",
        ],
      },
    ],
    examples: [
      {
        title: 'Moissannes (Haute-Vienne)',
        subtitle: 'Municipales 2014 — Tour 1 · 23 mars 2014',
        stats: [
          { label: 'Inscrits', value: '305' },
          { label: 'Votants', value: '264' },
          { label: 'Exprimés', value: '256' },
        ],
        rows: [
          { label: 'Roland MALAGUISE', value: '147 voix', pct: 57.42 },
          { label: 'Jérôme LASSENE', value: '146 voix', pct: 57.03 },
          { label: 'Vincent MOURIER', value: '143 voix', pct: 55.86 },
          { label: 'Anthony SMITH', value: '136 voix', pct: 53.13 },
          { label: 'Jean-Michel VIZIERES', value: '93 voix', pct: 36.33 },
        ],
        note: "22 candidats au total, de 93 à 147 voix — les scores se chevauchent largement sans s'additionner à 100 %.",
        sourceName: 'Municipales 2014 · data.gouv.fr',
        sourceUrl:
          'https://www.data.gouv.fr/fr/datasets/elections-municipales-2014-1er-et-2e-tour/',
      },
      {
        title: 'Saussay (Seine-Maritime)',
        subtitle: 'Municipales 2020 — Tour 1 · 15 mars 2020',
        stats: [
          { label: 'Inscrits', value: '294' },
          { label: 'Votants', value: '186' },
          { label: 'Exprimés', value: '179' },
        ],
        rows: [
          { label: 'Sabrina VIGER', value: '175 voix', pct: 97.77 },
          { label: 'Olivier RAULIN', value: '173 voix', pct: 96.65 },
          { label: 'Hélène BOONE', value: '172 voix', pct: 96.09 },
          { label: 'Benoît REYDANT', value: '172 voix', pct: 96.09 },
          { label: 'Rémy BONAMY', value: '162 voix', pct: 90.5 },
        ],
        note: 'Ici, les 11 candidats forment une liste quasi consensuelle : tous dépassent 90 % des exprimés, un schéma fréquent quand une seule équipe se présente.',
        sourceName: 'Municipales 2020 · data.gouv.fr',
        sourceUrl:
          'https://www.data.gouv.fr/fr/datasets/elections-municipales-des-15-et-22-mars-2020-resultats-des-communes-de-moins-de-1-000-habitants-1er-tour/',
      },
    ],
    related: ['triangulaire-quadrangulaire', 'prime-majoritaire'],
  },
  {
    slug: 'senat-scrutin-mixte',
    term: 'Scrutin sénatorial mixte',
    category: 'Sénatoriales',
    shortDefinition:
      'Le mode de scrutin des sénatoriales change selon le nombre de sièges du département : majoritaire à deux tours dans les petits départements, proportionnel de liste dans les grands.',
    intro:
      "Contrairement aux autres élections nationales, les sénatoriales n'ont pas un mode de scrutin unique : il dépend du nombre de sénateurs à élire dans chaque département. Un département élisant 1 ou 2 sénateurs vote au scrutin majoritaire à deux tours, comme une élection législative classique. Un département élisant 3 sénateurs ou plus vote à la proportionnelle de liste, en un seul tour.",
    sections: [
      {
        heading: 'Deux logiques bien différentes',
        paragraphs: [
          "Au scrutin majoritaire (1 ou 2 sièges), chaque candidat se présente individuellement. Il est élu dès le premier tour s'il obtient la majorité absolue des suffrages exprimés et un nombre de voix au moins égal au quart des inscrits ; à défaut, un second tour a lieu où la majorité relative suffit.",
          "Au scrutin proportionnel (3 sièges ou plus), les candidats se présentent en listes complètes, en un seul tour. Les sièges sont répartis à la représentation proportionnelle (plus forte moyenne) entre les listes ayant obtenu au moins 5 % des exprimés. Tous les candidats d'une même liste — en tête comme en dernière position — reçoivent alors le même nombre de voix : celui de leur liste, pas un score individuel.",
        ],
      },
      {
        heading: 'Un corps électoral restreint',
        paragraphs: [
          "Autre singularité du Sénat : les sénateurs ne sont pas élus au suffrage universel direct, mais par un collège de « grands électeurs » (député·e·s, conseiller·ère·s régionaux et départementaux, délégués des conseils municipaux) — de quelques centaines à quelques milliers de personnes selon le département. Les chiffres d'inscrits et de votants sont donc sans rapport avec la population du département : rien d'anormal à voir un scrutin avec seulement 350 ou 1 000 votants pour élire le ou les sénateurs d'un territoire entier.",
        ],
      },
    ],
    examples: [
      {
        title: 'Lozère — scrutin majoritaire (1 siège)',
        subtitle: 'Sénatoriales 2023 — Tour 1 · 24 septembre 2023',
        stats: [
          { label: 'Grands électeurs', value: '358' },
          { label: 'Votants', value: '354' },
          { label: 'Exprimés', value: '348' },
        ],
        rows: [
          { label: 'Guylène PANTEL', value: '187 voix', pct: 53.74 },
          { label: 'Alain ASTRUC', value: '133 voix', pct: 38.22 },
          { label: 'Serge GAYSSOT', value: '22 voix', pct: 6.32 },
          { label: 'Michelle JACQUES', value: '6 voix', pct: 1.72 },
        ],
        note: 'Guylène Pantel dépasse la majorité absolue dès le premier tour et est élue directement — un scrutin candidat contre candidat, comme une législative.',
        sourceName: 'Sénatoriales 2023 · Sénat (senatoriales2023.senat.fr)',
        sourceUrl: 'https://www.senat.fr/',
      },
      {
        title: 'Manche — scrutin proportionnel (3 sièges)',
        subtitle: 'Sénatoriales 2023 — Tour unique · 24 septembre 2023',
        stats: [
          { label: 'Sièges à pourvoir', value: '3' },
          { label: 'Listes en présence', value: '8' },
          { label: 'Sièges à la liste 1', value: '2' },
        ],
        rows: [
          {
            label: 'Liste Union de la Droite',
            detail: '772 voix',
            value: '47,25 % — 2 élus',
          },
          {
            label: 'Liste Union de la Gauche',
            detail: '359 voix',
            value: '21,97 % — 1 élu',
          },
        ],
        note: "Sur la liste Union de la Droite, Philippe Bas ET Philippe Gosselin sont tous deux crédités des mêmes 772 voix : ce n'est pas une erreur de saisie, c'est le score de la liste entière.",
        sourceName: 'Sénatoriales 2023 · Sénat',
        sourceUrl: 'https://senatoriales2023.senat.fr/departement/50-manche',
      },
    ],
    related: ['prime-majoritaire'],
  },
  {
    slug: 'secteurs-plm',
    term: 'Secteurs électoraux (loi PLM)',
    category: 'Municipales',
    shortDefinition:
      'À Paris, Lyon et Marseille, les municipales se jouent par secteur regroupant plusieurs arrondissements, chacun avec ses propres inscrits, votants et résultats.',
    intro:
      "Depuis la loi du 31 décembre 1982 dite « loi PLM », Paris, Lyon et Marseille ne votent pas comme les autres communes de plus de 1 000 habitants. Chaque ville est découpée en secteurs regroupant un ou plusieurs arrondissements, et chaque secteur élit ses propres conseillers d'arrondissement lors d'un scrutin de liste à deux tours qui lui est propre — avec ses propres inscrits, votants et résultats, distincts du reste de la ville.",
    sections: [
      {
        heading: 'Un scrutin par secteur, pas par ville',
        paragraphs: [
          "À Paris, les 17 arrondissements sont regroupés en 17 secteurs électoraux distincts (le 1er secteur regroupe les 1er, 2e, 3e et 4e arrondissements). À Marseille, 8 secteurs regroupent les 16 arrondissements. À Lyon, chacun des 9 arrondissements forme son propre secteur. Chaque secteur a son propre corps électoral, son propre nombre d'inscrits/votants/exprimés, et élit à la fois des conseillers d'arrondissement et une partie des conseillers municipaux de la ville entière.",
          "Conséquence directe pour la lecture des données : un « maire » d'arrondissement ou de secteur (maire du 1er secteur de Paris, par exemple) n'est pas le maire de la ville entière, et ses chiffres électoraux (inscrits, votants, scores) ne portent que sur son secteur — pas sur l'ensemble de la commune.",
        ],
      },
      {
        heading: 'Une source de données à part',
        paragraphs: [
          "Le Répertoire National des Élus (RNE), qui répertorie les maires des ~34 800 communes françaises, ne recense que les maires des trois villes entières (Paris, Lyon, Marseille) — pas les maires d'arrondissement ou de secteur, qui relèvent d'un statut à part. Leurs résultats électoraux détaillés, en revanche, figurent bien dans les fichiers de résultats communaux de data.gouv.fr, secteur par secteur.",
        ],
      },
    ],
    examples: [
      {
        title: 'Paris — 1er secteur (1er, 2e, 3e, 4e arr.)',
        subtitle: 'Municipales 2020 — Tour 2 · 28 juin 2020',
        stats: [
          { label: 'Inscrits', value: '65 557' },
          { label: 'Votants', value: '26 495' },
          { label: 'Exprimés', value: '25 904' },
        ],
        rows: [
          {
            label: 'Liste Ariel WEIL',
            detail: 'liste menée par le maire sortant',
            value: '53,32 % — 12 sièges',
          },
        ],
        note: 'Ce secteur, qui pèse à peine plus que le 1/20e de la population parisienne, élit néanmoins son propre maire de secteur et une partie du conseil de Paris.',
        sourceName:
          "Municipales 2020 · Ministère de l'Intérieur (archives-resultats-elections.interieur.gouv.fr)",
        sourceUrl:
          'https://www.archives-resultats-elections.interieur.gouv.fr/resultats/municipales-2020/075/075056SR01.php',
      },
      {
        title: 'Marseille — secteur 4 (6e, 7e, 8e arr.)',
        subtitle: 'Municipales 2020 — Tour 2 · 28 juin 2020',
        stats: [
          { label: 'Inscrits', value: '80 199' },
          { label: 'Votants', value: '35 223' },
          { label: 'Exprimés', value: '34 647' },
        ],
        rows: [
          {
            label: 'Liste Bruno FORTIN',
            detail: 'liste arrivée en tête du secteur',
            value: '41,78 % — 22 sièges',
          },
        ],
        note: 'Sur les 8 secteurs marseillais, chacun a son propre calendrier de dépouillement et ses propres résultats — la « ville de Marseille » au sens électoral, ce sont 8 scrutins simultanés.',
        sourceName:
          "Municipales 2020 · Ministère de l'Intérieur (archives-resultats-elections.interieur.gouv.fr)",
        sourceUrl:
          'https://www.archives-resultats-elections.interieur.gouv.fr/resultats/municipales-2020/013/013055SR04.php',
      },
    ],
    related: ['commune-nouvelle'],
  },
  {
    slug: 'triangulaire-quadrangulaire',
    term: 'Triangulaire / quadrangulaire',
    category: 'Législatives',
    shortDefinition:
      'Un second tour avec plus de deux candidats ou listes en lice, quand plusieurs ont franchi le seuil de qualification — normal, pas un raté du dépouillement.',
    intro:
      "Aux élections législatives et aux municipales des communes de plus de 1 000 habitants, le second tour n'oppose pas systématiquement deux candidats ou deux listes. Dès lors que plus de deux d'entre eux franchissent le seuil légal de qualification, ils sont tous en lice au second tour : on parle de « triangulaire » à trois, de « quadrangulaire » à quatre, plus rarement au-delà.",
    sections: [
      {
        heading: 'Le seuil de qualification',
        paragraphs: [
          "Pour se maintenir au second tour d'une législative, un candidat doit avoir obtenu au premier tour un nombre de voix au moins égal à 12,5 % des électeurs inscrits (pas des seuls exprimés). Avec une abstention élevée, ce seuil peut représenter une part très importante des exprimés, ce qui limite le nombre de qualifiés ; à l'inverse, avec une forte participation et une offre politique éclatée, trois ou quatre candidats peuvent facilement le franchir.",
          "Le phénomène s'est nettement accru lors des législatives 2024, où la recomposition du paysage politique (Nouveau Front populaire, Ensemble, Rassemblement national, Les Républicains) a produit plusieurs centaines de triangulaires — du jamais vu depuis les débuts de la Ve République.",
        ],
      },
      {
        heading: 'Le cas du maintien symbolique',
        paragraphs: [
          "Il arrive qu'un candidat qualifié pour une triangulaire ou une quadrangulaire annonce publiquement son retrait et appelle à voter pour un autre, sans que son nom disparaisse du bulletin officiel (les délais légaux de retrait sont très courts). Il peut alors recueillir quelques dizaines de voix seulement au second tour, largement décorrélées de son score du premier tour — ce qui peut ressembler à une anomalie mais reflète simplement un retrait de dernière minute non reflété sur le bulletin.",
        ],
      },
    ],
    examples: [
      {
        title: "3e circonscription de l'Allier — Montluçon",
        subtitle: 'Législatives 2024 — Tour 2 · 7 juillet 2024',
        stats: [
          { label: 'Inscrits', value: '20 930' },
          { label: 'Votants', value: '13 579' },
          { label: 'Exprimés', value: '13 119' },
        ],
        rows: [
          {
            label: 'Jorys BOVET',
            detail: 'RN',
            value: '4 932 voix',
            pct: 37.59,
          },
          {
            label: 'Louise HERITIER',
            detail: 'Union de la Gauche',
            value: '4 410 voix',
            pct: 33.62,
          },
          {
            label: 'Romain LEFEBVRE',
            detail: 'LR',
            value: '3 777 voix',
            pct: 28.79,
          },
        ],
        note: 'Trois candidats en lice, aucun ne dépassant 38 % — une vraie triangulaire à trois camps distincts.',
        sourceName:
          "Législatives 2024 · Ministère de l'Intérieur (data.gouv.fr)",
        sourceUrl:
          'https://www.data.gouv.fr/fr/datasets/resultats-des-elections-legislatives-2024/',
      },
      {
        title: "14e circonscription du Rhône — Val d'Oingt",
        subtitle: 'Législatives 2024 — Tour 2 · 7 juillet 2024',
        stats: [
          { label: 'Inscrits', value: '3 326' },
          { label: 'Votants', value: '2 523' },
          { label: 'Exprimés', value: '2 445' },
        ],
        rows: [
          {
            label: 'Anne REYMBAUT',
            detail: 'Union de la Gauche',
            value: '877 voix',
            pct: 35.87,
          },
          {
            label: 'Jonathan GERY',
            detail: 'RN',
            value: '858 voix',
            pct: 35.09,
          },
          {
            label: 'Nathalie SERRE',
            detail: 'LR',
            value: '703 voix',
            pct: 28.75,
          },
          {
            label: 'Dominique DESPRAS',
            detail: 'Ensemble',
            value: '7 voix',
            pct: 0.29,
          },
        ],
        note: "Quadrangulaire : le 4e candidat qualifié ne recueille que 7 voix (0,29 %) au second tour, signe d'un maintien resté purement formel.",
        sourceName:
          "Législatives 2024 · Ministère de l'Intérieur (data.gouv.fr)",
        sourceUrl:
          'https://www.data.gouv.fr/fr/datasets/resultats-des-elections-legislatives-2024/',
      },
    ],
    related: ['fusion-de-listes', 'panachage'],
  },
  {
    slug: 'fusion-de-listes',
    term: 'Fusion de listes entre les deux tours',
    category: 'Municipales',
    shortDefinition:
      "Entre les deux tours d'une élection de liste, une liste peut disparaître pour fusionner avec une autre — ses candidats et une partie de ses voix rejoignent alors la liste fusionnée.",
    intro:
      "Aux municipales des communes de plus de 1 000 habitants comme aux régionales, une liste ayant obtenu entre 5 % et 10 % des exprimés au premier tour ne peut pas se maintenir seule au second tour, mais elle peut fusionner avec une liste ayant obtenu au moins 10 % (le seuil pour se maintenir de plein droit). Ses candidats intègrent alors la liste d'accueil pour le second tour, et la liste d'origine disparaît des bulletins.",
    sections: [
      {
        heading: 'Pourquoi les listes changent entre les deux tours',
        paragraphs: [
          "Une fusion se négocie dans les 3 jours suivant le premier tour, généralement pour additionner les voix de deux sensibilités proches face à une liste concurrente. Le nom de la liste change parfois (fusion des deux têtes de liste), et sa composition intègre des candidats des deux listes d'origine — ce qui peut dérouter si l'on compare directement les listes du tour 1 et du tour 2 sans connaître cet accord.",
          "Le score de la liste fusionnée au second tour n'est pas non plus une simple addition mécanique des scores du premier tour : une partie des électeurs de la liste absorbée peut s'abstenir, voter blanc ou se reporter sur une autre liste malgré l'accord officiel entre états-majors.",
        ],
      },
    ],
    examples: [
      {
        title: 'Nancy (Meurthe-et-Moselle)',
        subtitle: 'Municipales 2020 · 15 mars et 28 juin 2020',
        stats: [
          { label: 'Liste Klein (T1)', value: '37,88 %' },
          { label: 'Liste Watrin (T1)', value: '10,24 %' },
          { label: 'Liste fusionnée (T2)', value: '54,53 %' },
        ],
        rows: [
          {
            label: 'Liste Mathieu Klein',
            detail: 'fusion avec la liste EELV de Watrin · 54,53 % des voix',
            value: '43/55 sièges',
          },
        ],
        note: "La liste écologiste, arrivée 3e avec 10,24 % au premier tour, a fusionné avec la liste de tête (Klein, 37,88 %) : les deux scores ne s'additionnent pas exactement au second tour, mais la dynamique de la fusion porte la liste à la majorité absolue des sièges.",
        sourceName: "Municipales 2020 · Ministère de l'Intérieur",
        sourceUrl:
          'https://www.archives-resultats-elections.interieur.gouv.fr/resultats/municipales-2020/054/054395.php',
      },
      {
        title: 'Bourgogne-Franche-Comté',
        subtitle: 'Régionales 2021 · 20 et 27 juin 2021',
        stats: [
          { label: 'Liste Dufay (T1)', value: '26,52 %' },
          { label: 'Liste Modde (T1)', value: '10,34 %' },
          { label: 'Liste fusionnée (T2)', value: '42,2 %' },
        ],
        rows: [
          {
            label: 'Liste Marie-Guite Dufay',
            detail:
              'fusion avec la liste EELV de Stéphanie Modde · 42,2 % des voix',
            value: '57/100 sièges',
          },
        ],
        note: "Une fusion classique de listes de gauche et écologistes entre les deux tours d'une régionale, où la prime majoritaire (voir cette entrée du glossaire) transforme 42,2 % des voix en majorité absolue des sièges.",
        sourceName: 'Régionales 2021 · France Bleu',
        sourceUrl:
          'https://www.francebleu.fr/infos/politique/regionales-2021-marie-guite-dufay-reelue-a-la-tete-de-la-region-bourgogne-franche-comte-1624821600',
      },
    ],
    related: ['prime-majoritaire', 'triangulaire-quadrangulaire'],
  },
  {
    slug: 'prime-majoritaire',
    term: 'Prime majoritaire',
    category: 'Municipales',
    shortDefinition:
      'Dans les scrutins de liste (municipales de plus de 1000 hab., régionales), la liste arrivée en tête obtient automatiquement la moitié des sièges, quel que soit son score.',
    intro:
      "Aux municipales des communes de plus de 1 000 habitants et aux régionales, le mode de répartition des sièges n'est pas strictement proportionnel au nombre de voix. La liste arrivée en tête au second tour (ou au premier si elle obtient la majorité absolue) se voit attribuer automatiquement la moitié des sièges du conseil — la « prime majoritaire » — le reste étant réparti à la proportionnelle entre toutes les listes ayant obtenu au moins 5 % des exprimés, prime comprise.",
    sections: [
      {
        heading: 'Un mécanisme voulu pour donner une majorité stable',
        paragraphs: [
          'Ce système a été conçu pour éviter les conseils municipaux ou régionaux ingouvernables, émiettés entre de nombreuses petites listes sans majorité claire. En pratique, il peut transformer un score de 35 à 45 % des voix en 60 à 70 % des sièges : la liste gagnante repart avec la moitié du conseil rien que pour sa victoire, puis complète son score avec sa part proportionnelle.',
          'Ce décalage entre part des voix et part des sièges est parfaitement légal et documenté, mais peut sembler disproportionné à qui compare directement un pourcentage de voix à un nombre de sièges sans connaître la règle.',
        ],
      },
    ],
    examples: [
      {
        title: 'Lille (Nord)',
        subtitle: 'Municipales 2020 — Tour 2 · 28 juin 2020',
        stats: [
          { label: 'Score de la liste gagnante', value: '40,00 %' },
          { label: 'Sièges obtenus', value: '43' },
          { label: 'Sièges au conseil', value: '61' },
        ],
        rows: [
          {
            label: 'Liste Martine Aubry',
            detail: '40,00 % des voix',
            value: '43/61 sièges',
          },
        ],
        note: 'Avec seulement 40 % des suffrages exprimés, la liste arrivée en tête obtient plus des deux tiers des sièges du conseil municipal — la prime majoritaire (la moitié des sièges) plus sa part proportionnelle du reste.',
        sourceName: "Municipales 2020 · Ministère de l'Intérieur",
        sourceUrl:
          'https://www.archives-resultats-elections.interieur.gouv.fr/resultats/municipales-2020/059/059350.php',
      },
      {
        title: 'Nouvelle-Aquitaine',
        subtitle: 'Régionales 2021 — Tour 2 · 27 juin 2021',
        stats: [
          { label: 'Score de la liste gagnante', value: '39,51 %' },
          { label: 'Sièges obtenus', value: '101' },
          { label: 'Sièges au conseil', value: '183' },
        ],
        rows: [
          {
            label: 'Liste Alain Rousset',
            detail: '39,51 % des voix',
            value: '101/183 sièges',
          },
        ],
        note: 'Même mécanisme au niveau régional : un score inférieur à 40 % suffit à obtenir la majorité absolue des sièges du conseil régional grâce à la prime.',
        sourceName:
          'Régionales 2021 · Wikipédia (données de synthèse des résultats officiels)',
        sourceUrl:
          'https://fr.wikipedia.org/wiki/%C3%89lections_r%C3%A9gionales_de_2021_en_Nouvelle-Aquitaine',
      },
    ],
    related: ['fusion-de-listes', 'panachage'],
  },
  {
    slug: 'commune-nouvelle',
    term: 'Commune nouvelle et maire délégué',
    category: 'Communes',
    shortDefinition:
      "Une commune nouvelle naît de la fusion de plusieurs communes ; chaque ancienne commune devient une commune déléguée avec son propre maire délégué, sous l'autorité d'un maire unique.",
    intro:
      "Depuis la loi du 16 mars 2015, des communes voisines peuvent fusionner volontairement pour former une « commune nouvelle », dotée d'un conseil municipal et d'un maire uniques. Chaque ancienne commune conserve toutefois une existence symbolique sous la forme d'une « commune déléguée », avec son propre maire délégué — généralement désigné par le conseil municipal de la commune nouvelle parmi ses membres, et non élu séparément au suffrage universel.",
    sections: [
      {
        heading: 'Un maire, plusieurs maires délégués',
        paragraphs: [
          "Une commune nouvelle peut ainsi compter, à un instant donné, un maire pour l'ensemble du territoire fusionné et plusieurs maires délégués — un par ancienne commune — qui conservent des attributions limitées (état civil, cérémonies locales). Vu de l'extérieur, deux personnes différentes peuvent donc porter un titre de « maire » sur un même territoire élargi sans que ce soit une incohérence : l'un dirige la commune nouvelle, les autres leur ancienne commune respective.",
          'Le Répertoire National des Élus (RNE), qui alimente la plupart des bases de données sur les maires français, ne recense en principe que le maire de la commune nouvelle — pas les maires délégués, dont le statut et la source de désignation diffèrent.',
        ],
      },
    ],
    examples: [
      {
        title: 'Tourneville-sur-Mer (Manche)',
        subtitle:
          'Création au 1er janvier 2023 · arrêté préfectoral du 20 septembre 2022',
        stats: [
          { label: 'Communes fusionnées', value: '2' },
          { label: 'Population', value: '≈ 1 670 hab.' },
          { label: 'Maires délégués', value: '2' },
        ],
        rows: [
          {
            label: 'Maire délégué de Lingreville',
            value: 'Xavier de Woillemont',
          },
        ],
        note: "Fusion des anciennes communes d'Annoville et de Lingreville — chacune conserve son maire délégué au sein de la nouvelle commune.",
        sourceName: 'Commune de Tourneville-sur-Mer (site officiel)',
        sourceUrl: 'https://tournevillesurmer.fr/les-elus/',
      },
      {
        title: 'Culoz-Béon (Ain)',
        subtitle:
          'Création au 1er janvier 2023 · arrêté préfectoral du 12 décembre 2022',
        stats: [
          { label: 'Communes fusionnées', value: '2' },
          { label: 'Population', value: '≈ 3 447 hab.' },
          { label: 'Maires délégués', value: '2' },
        ],
        rows: [{ label: 'Maire délégué de Béon', value: 'Jean-Marc Dupont' }],
        note: 'Fusion des anciennes communes de Culoz et de Béon, actée lors du conseil municipal du 9 janvier 2023.',
        sourceName: 'Commune de Culoz-Béon (site officiel)',
        sourceUrl: 'https://www.culoz-beon.fr/',
      },
    ],
    related: ['secteurs-plm'],
  },
  {
    slug: 'commission-permanente',
    term: 'Commission permanente',
    category: 'Organes parlementaires',
    shortDefinition:
      "Commission spécialisée par domaine d'action publique, qui examine en premier les projets et propositions de loi et contrôle l'action du Gouvernement.",
    intro:
      "Les commissions permanentes sont les organes de travail principaux de chaque assemblée. Leur nombre est limité par la Constitution, et chacune couvre un domaine de l'action publique. Un projet ou une proposition de loi leur est en principe envoyé avant d'être débattu en séance publique.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "Une commission permanente examine les textes inscrits à l'ordre du jour, les amende et désigne un rapporteur qui présente ses conclusions en séance publique.",
          "Elle contrôle aussi l'action du Gouvernement, par des auditions et des missions d'information, et participe à l'évaluation des politiques publiques de son domaine.",
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "À l'Assemblée nationale, tout député siège dans une commission permanente. Chaque commission est dirigée par un bureau qui reflète la configuration politique de l'Assemblée.",
          'Au Sénat, les sénateurs siègent également dans une commission permanente, selon les règles du Règlement du Sénat.',
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "Ce sont des organes permanents : ils ne disparaissent pas à la fin de l'examen d'un texte. À l'Assemblée nationale, les membres sont nommés au début de la législature, puis chaque année suivante, sauf l'année qui précède le renouvellement (article 37, alinéa 1, du Règlement) ; un député ne siège que dans une commission permanente (article 38). Au Sénat, les membres sont nommés après chaque renouvellement partiel (article 7 du Règlement) ; le Sénat se renouvelle par moitié tous les trois ans.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [...ORGANE_OU_TROUVER_MEMBRES],
      },
    ],
    sources: [
      SOURCE_CONSTITUTION,
      SOURCE_AN_ORGANES,
      SOURCE_REGLEMENT_AN,
      SOURCE_REGLEMENT_SENAT,
    ],
    related: [
      'commission-speciale',
      'mission-information',
      'delegation-parlementaire',
    ],
  },
  {
    slug: 'commission-speciale',
    term: 'Commission spéciale',
    category: 'Organes parlementaires',
    shortDefinition:
      'Commission créée pour examiner un texte précis, à la place de la commission permanente qui le recevrait en principe.',
    intro:
      "Une commission spéciale examine un projet ou une proposition de loi donné, à la place de la commission permanente qui le recevrait en principe. La Constitution prévoit cette possibilité à la demande du Gouvernement ou de l'assemblée saisie. En pratique, elle est peu fréquente.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          'Une commission spéciale examine le texte pour lequel elle a été désignée, puis en rapporte les conclusions en séance publique. Sa mission est liée à ce texte.',
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "Ses membres sont désignés par leur assemblée pour l'examen de ce texte. Au Sénat, leur désignation relève du chapitre IV du Règlement, qui traite aussi des commissions d'enquête et des commissions mixtes paritaires. À l'Assemblée nationale, les règles figurent dans le Règlement de l'Assemblée.",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "Une commission spéciale n'a pas de durée propre : elle existe le temps de l'examen du texte qui motive sa création et prend fin avec lui.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Une commission spéciale apparaît sur la fiche d'un élu avec le type « Commission spéciale » et son nom.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_CONSTITUTION,
      SOURCE_AN_ORGANES,
      SOURCE_REGLEMENT_AN,
      SOURCE_REGLEMENT_SENAT,
    ],
    related: ['commission-permanente'],
  },
  {
    slug: 'commission-enquete',
    term: "Commission d'enquête",
    category: 'Organes parlementaires',
    shortDefinition:
      "Organe temporaire créé pour enquêter sur des faits précis, avec des pouvoirs d'investigation : citation directe, examen de pièces, visites sur place.",
    intro:
      "Une commission d'enquête recueille des éléments d'information sur des faits précis ou sur la gestion de services publics ou d'entreprises publiques. Elle se distingue des autres organes par ses pouvoirs d'investigation et par sa durée très limitée.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "La Constitution prévoit que des commissions d'enquête peuvent être créées au sein de chaque assemblée, dans le cadre des missions de contrôle et d'évaluation, pour recueillir des éléments d'information. La loi fixe leurs règles d'organisation et de fonctionnement ; le règlement de chaque assemblée précise leurs conditions de création.",
          "Une commission d'enquête porte sur des faits précis ou sur la gestion de services ou d'entreprises publics. Elle ne peut pas porter sur des faits ayant donné lieu à des poursuites judiciaires tant que celles-ci sont en cours (article 6, I de l'ordonnance n° 58-1100 ; article 139, alinéa 2, du Règlement de l'Assemblée nationale).",
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "À l'Assemblée nationale, les membres sont désignés à la proportionnelle des groupes politiques. Les groupes d'opposition ou minoritaires disposent d'un droit de tirage, qui leur permet d'obtenir la création d'une commission. Le président et le rapporteur reviennent de droit à un membre d'un groupe d'opposition ; par dérogation, pour une commission créée sur droit de tirage, le groupe d'origine désigne le président ou le rapporteur (article 143, alinéa 3, du Règlement de l'Assemblée nationale).",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "La mission d'une commission d'enquête est limitée à six mois au maximum, à compter de l'adoption de la résolution qui la crée. Elle prend fin au dépôt de son rapport.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Une commission d'enquête apparaît sur la fiche d'un élu avec le type « Commission d'enquête » et ses dates, la durée de sa mission étant limitée.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_CONSTITUTION,
      SOURCE_ORDONNANCE,
      SOURCE_AN_ORGANES,
      SOURCE_REGLEMENT_AN,
      SOURCE_REGLEMENT_SENAT,
    ],
    related: ['mission-information', 'commission-permanente'],
  },
  {
    slug: 'mission-information',
    term: "Mission d'information",
    category: 'Organes parlementaires',
    shortDefinition:
      "Étude temporaire d'un sujet confiée à un ou plusieurs parlementaires, qui aboutit à un rapport d'information.",
    intro:
      "Une mission d'information permet à une assemblée d'étudier un sujet précis, de préparer l'examen d'un texte ou de contrôler l'application d'une loi. Elle est temporaire et se termine par la remise d'un rapport d'information.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "À l'Assemblée nationale, une mission d'information peut être confiée par une commission permanente, être commune à plusieurs commissions, ou être créée par la Conférence des présidents à l'initiative de sa présidence. Au Sénat, on parle de mission commune d'information.",
          "Une commission permanente, une commission spéciale ou une autre instance permanente peut demander, pour une mission déterminée et au plus six mois, que cette mission reçoive les prérogatives d'une commission d'enquête (article 5 ter, I, de l'ordonnance n° 58-1100 ; article 145-1 du Règlement de l'Assemblée nationale). La mission d'information est alors le bénéficiaire de ces prérogatives, non l'organe qui les accorde.",
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "À l'Assemblée nationale, une mission d'information compte un ou plusieurs députés. Au Sénat, ses membres sont des sénateurs.",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "La mission est temporaire et se termine avec la remise de son rapport. Lorsqu'elle reçoit les prérogatives d'une commission d'enquête, sa durée ne peut excéder six mois.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Une mission d'information apparaît sur la fiche d'un élu avec le type « Mission d'information » et le nom de la mission.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_CONSTITUTION,
      SOURCE_ORDONNANCE,
      SOURCE_AN_ORGANES,
      SOURCE_REGLEMENT_AN,
      SOURCE_REGLEMENT_SENAT,
    ],
    related: ['commission-enquete', 'commission-permanente'],
  },
  {
    slug: 'groupe-etudes',
    term: "Groupe d'études",
    category: 'Organes parlementaires',
    shortDefinition:
      "Groupe de parlementaires réunis autour d'un sujet spécialisé, à l'Assemblée nationale constitué avec l'agrément du Bureau.",
    intro:
      "Un groupe d'études rassemble des parlementaires sur un sujet trop spécialisé pour une commission permanente. Il sert d'espace d'échanges et de veille juridique. Il ne remplace ni une commission ni un groupe politique.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "À l'Assemblée nationale, un groupe d'études est un lieu d'échanges entre députés et de veille juridique sur un sujet donné.",
          'Sur Élupedia, ce type regroupe aussi, pour le Sénat, les groupes de travail : des structures créées par décision du Bureau sur un objet précis, avec un délai fixé pour leurs conclusions.',
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "À l'Assemblée nationale, les groupes d'études sont constitués à la demande de députés, après agrément du Bureau. Un député peut appartenir à plusieurs groupes. L'article 23 du Règlement de l'Assemblée nationale interdit à tout groupe de défendre des intérêts particuliers, locaux ou professionnels.",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "À l'Assemblée nationale, les groupes d'études sont constitués sans durée fixée : leur existence dépend de l'agrément du Bureau. Au Sénat, les groupes d'études sont dissous de plein droit à chaque renouvellement partiel, sauf décision expresse du Bureau, et le Bureau peut les dissoudre après trois ans sans activité (Instruction générale du Bureau, chapitre XVII quater). Pour les groupes de travail du Sénat, le délai est fixé pour leurs conclusions.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Un groupe d'études apparaît sur la fiche d'un élu avec le type « Groupe d'études » et son nom.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_AN_ORGANES,
      SOURCE_REGLEMENT_AN,
      {
        name: "Instruction générale du Bureau du Sénat, chapitre XVII quater (groupes d'études)",
        url: 'https://www.senat.fr/reglement/reglement.pdf',
      },
    ],
    related: ['groupe-amitie'],
  },
  {
    slug: 'groupe-amitie',
    term: "Groupe d'amitié",
    category: 'Organes parlementaires',
    shortDefinition:
      "Groupe parlementaire qui entretient les relations avec les parlements d'un pays ou d'un groupe de pays, agréé par le Bureau de l'assemblée.",
    intro:
      "Un groupe d'amitié développe les échanges entre le Parlement français et les parlements d'un pays donné. Il complète l'activité des commissions permanentes sans leur faire concurrence, et donne une dimension parlementaire aux relations diplomatiques.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "À l'Assemblée nationale, un groupe d'amitié informe les députés sur un pays ou un groupe de pays et développe les échanges avec les parlements concernés, par des auditions, des missions et des réceptions. Les groupes d'études à vocation internationale suivent le même régime, pour des pays qui ne remplissent pas les critères d'un groupe d'amitié.",
          "Au Sénat, on parle de groupes interparlementaires d'amitié. Ils développent les relations avec les assemblées de pays liés à la France par des relations officielles.",
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "À l'Assemblée nationale, aucun groupe ne peut se constituer avant son agrément par le Bureau. Les membres sont des députés : les parlementaires étrangers, diplomates, chercheurs ou responsables d'associations sont des personnalités invitées, et non des membres. Un député ne peut présider qu'un seul groupe.",
          "Au Sénat, un ou plusieurs sénateurs sont à l'origine d'un groupe, qui n'existe qu'après sa reconnaissance par le Bureau. L'Instruction générale du Bureau ne précise pas explicitement qui peut y adhérer.",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "À l'Assemblée nationale, les groupes sont constitués à chaque législature : le Bureau reprend la liste des groupes agréés de la législature précédente, puis la confirme ou la modifie. Au Sénat, les groupes et leur bureau sont reconstitués après chaque renouvellement triennal. Le Bureau du Sénat peut dissoudre un groupe en cas de manquement ou d'inactivité prolongée.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Un groupe d'amitié apparaît sur la fiche d'un parlementaire avec le type « Groupe d'amitié » et son nom.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_AN_ORGANES,
      {
        name: "Assemblée nationale : charte des groupes d'amitié et groupes d'études à vocation internationale",
        url: 'https://www.assemblee-nationale.fr/dyn/17/organes/europe-international/les-groupes-d-amitie-parlementaires/charte-des-groupes-d-amitie-et-groupes-d-etudes-a-vocation-internationale',
      },
      {
        name: "Assemblée nationale : rôle et fonctionnement des groupes d'amitié (constitution par législature, présidences)",
        url: 'https://www.assemblee-nationale.fr/dyn/17/organes/europe-international/les-groupes-d-amitie-parlementaires/role-et-fonctionnement-des-groupes-d-amitie',
      },
      {
        name: "Instruction générale du Bureau du Sénat, chapitre XXII (groupes interparlementaires d'amitié)",
        url: 'https://www.senat.fr/reglement/reglement.pdf',
      },
    ],
    related: ['groupe-etudes'],
  },
  {
    slug: 'delegation-parlementaire',
    term: 'Délégation parlementaire',
    category: 'Organes parlementaires',
    shortDefinition:
      "Organe permanent d'une assemblée qui suit un thème transversal, comme les droits des femmes, les outre-mer ou le renseignement, par des auditions et des rapports.",
    intro:
      "Une délégation réunit des parlementaires autour d'un thème qui traverse plusieurs politiques publiques. Elle informe l'assemblée et contrôle l'action publique sur ce thème, sans être une commission permanente.",
    sections: [
      {
        heading: 'Rôle',
        paragraphs: [
          "Une délégation exerce une mission d'information et de contrôle sur son thème, par des auditions et des rapports. Elle peut présenter des recommandations en séance publique.",
          "La délégation parlementaire au renseignement relève d'un régime particulier, prévu par l'ordonnance n° 58-1100.",
        ],
      },
      {
        heading: 'Qui peut en être membre',
        paragraphs: [
          "Une délégation réunit des parlementaires de l'assemblée qui la crée : des députés à l'Assemblée nationale, des sénateurs au Sénat. Les règles de désignation de ses membres figurent dans le Règlement de chaque assemblée.",
        ],
      },
      {
        heading: 'Durée',
        paragraphs: [
          "À l'Assemblée nationale, les délégations sont classées parmi les organes permanents, à la différence des missions d'information et des commissions d'enquête, qui sont temporaires.",
        ],
      },
      {
        heading: 'Où trouver ses membres sur Élupedia',
        paragraphs: [
          "Une délégation apparaît sur la fiche d'un élu avec le type « Délégation » et son nom.",
          "Sur Élupedia, le type « Délégation » regroupe aussi des organes du Sénat dont le libellé n'est pas reconnu à l'import, comme l'Office parlementaire, le Comité de suivi ou le Comité de contrôle : une fiche classée ici peut donc relever d'une autre nature. Vérifier le nom de l'organe.",
          ...ORGANE_OU_TROUVER_MEMBRES,
        ],
      },
    ],
    sources: [
      SOURCE_AN_ORGANES,
      SOURCE_ORDONNANCE,
      SOURCE_REGLEMENT_AN,
      SOURCE_REGLEMENT_SENAT,
    ],
    related: ['commission-permanente'],
  },
  {
    slug: 'statuts-financement-campagne',
    term: 'Statuts des comptes de campagne',
    category: 'Financement de campagne',
    shortDefinition:
      'Ce que signifie chaque code de décision de la CNCCFP sur un compte de campagne : approbation, réformation, rejet, dépôt hors délai, absence de dépôt, modulation et réduction du remboursement.',
    intro:
      "En application de l'article L. 52-12 du code électoral, les candidats établissent un compte de campagne. La CNCCFP l'examine et rend une décision. Élupedia affiche le code de cette décision sur la fiche de l'élu. Cette page donne la signification de chaque code, d'après la légende publiée par la CNCCFP.",
    sections: [
      {
        id: 'approuve',
        heading: 'Approuvé (A)',
        paragraphs: [
          'Code A : approbation. La CNCCFP a approuvé le compte de campagne.',
        ],
        sources: [RA2023_LEGENDE],
      },
      {
        id: 'approuve-apres-reformation',
        heading: 'Approuvé après réformation (AR)',
        paragraphs: [
          'Code AR : approbation après réformation.',
          "L'article L. 52-15 du code électoral prévoit que la Commission « approuve et, après procédure contradictoire, rejette ou réforme les comptes de campagne ».",
        ],
        sources: [RA2023_LEGENDE, RA2021_INTRO],
      },
      {
        id: 'rejete',
        heading: 'Rejeté (R)',
        paragraphs: [
          'Code R : rejet. La CNCCFP a rejeté le compte de campagne.',
          "Lorsque la Commission rejette un compte de campagne, elle est tenue de saisir le juge de l'élection. Pour les élections législatives, ce juge est le Conseil constitutionnel, en application des articles L. 52-15 et L.O. 136-1 du code électoral.",
        ],
        sources: [RA2023_LEGENDE, RA2023_SAISINES, SOURCE_CODE_ELECTORAL],
      },
      {
        id: 'depot-hors-delai',
        heading: 'Dépôt hors délai (HD)',
        paragraphs: [
          'Code HD : dépôt hors délai. Le compte a été déposé après le délai prescrit.',
          "Lorsque la Commission constate un dépôt hors délai, elle est tenue de saisir le juge de l'élection.",
        ],
        sources: [RA2023_LEGENDE, RA2023_SAISINES, SOURCE_CODE_ELECTORAL],
      },
      {
        id: 'absence-de-depot',
        heading: 'Absence de dépôt (AD)',
        paragraphs: [
          "Code AD : absence de dépôt. Le compte de campagne n'a pas été déposé auprès de la CNCCFP.",
          "Le rapport distingue ce code des candidats dispensés de dépôt, qui figurent dans une colonne distincte de la légende (élections partielles 2023, p. 64). Selon le rapport 2023, les candidats ayant recueilli moins de 1 % des suffrages exprimés et n'ayant pas perçu de don étaient dispensés de dépôt (sénatoriales 2023).",
          "Pour un candidat tenu de déposer, le constat d'absence de dépôt oblige la Commission à saisir le juge de l'élection.",
        ],
        sources: [
          RA2023_LEGENDE,
          RA2023_DEPOT,
          RA2023_SAISINES,
          SOURCE_CODE_ELECTORAL,
        ],
      },
      {
        id: 'approuve-avec-modulation',
        heading: 'Approuvé avec modulation (AM)',
        paragraphs: [
          "Code AM : approbation avec modulation. La CNCCFP a approuvé le compte et modulé le remboursement de l'État.",
          "La modulation réduit le remboursement forfaitaire de l'État. Elle repose sur l'article L. 52-11-1 du code électoral. Le rapport 2023 indique que, lorsqu'un manquement pourrait justifier le rejet du compte, la Commission peut se limiter à réduire le remboursement si l'irrégularité n'est pas significative.",
        ],
        sources: [RA2023_LEGENDE, RA2023_REMBOURSEMENT],
      },
      {
        id: 'approuve-apres-reformation-avec-modulation',
        heading: 'Approuvé après réformation avec modulation (ARM)',
        paragraphs: [
          "Code ARM : approbation après réformation avec modulation. La CNCCFP a réformé le compte, puis l'a approuvé avec modulation du remboursement de l'État.",
          "La modulation repose sur l'article L. 52-11-1 du code électoral (voir le statut Approuvé avec modulation).",
        ],
        sources: [RA2023_LEGENDE, RA2023_REMBOURSEMENT],
      },
      {
        id: 'approuve-avec-reduction-remboursement',
        heading: 'Approuvé avec réduction du remboursement (ARR)',
        paragraphs: [
          "Code ARR : approbation avec réduction du remboursement. Le compte est approuvé et le remboursement de l'État est réduit.",
          "Le rapport 2023 indique que, lorsque les irrégularités ne conduisent pas au rejet du compte, l'article L. 52-11-1 du code électoral permet à la Commission de réduire le montant du remboursement forfaitaire, en fonction de leur nombre et de leur gravité.",
        ],
        sources: [RA2023_LEGENDE, RA2023_CONCLUSION],
      },
      {
        id: 'approuve-apres-reformation-reduction-remboursement',
        heading:
          'Approuvé après réformation avec réduction du remboursement (ARRR)',
        paragraphs: [
          "Code ARRR : approbation après réformation avec réduction du remboursement. Le compte a été réformé puis approuvé, et le remboursement de l'État est réduit.",
          "Le rapport 2023 indique que, lorsque les irrégularités ne conduisent pas au rejet du compte, l'article L. 52-11-1 du code électoral permet à la Commission de réduire le montant du remboursement forfaitaire, en fonction de leur nombre et de leur gravité.",
        ],
        sources: [RA2023_LEGENDE, RA2023_CONCLUSION],
      },
    ],
    sources: [
      RA2023_LEGENDE,
      RA2023_SAISINES,
      RA2023_REMBOURSEMENT,
      RA2023_DEPOT,
      RA2023_CONCLUSION,
      RA2021_INTRO,
      SOURCE_CODE_ELECTORAL,
    ],
  },
];

/** Entrée du glossaire par slug d'URL, `undefined` si inconnue (→ 404 côté page). */
export function getGlossaryEntry(slug: string): GlossaryEntry | undefined {
  return glossaryEntries.find((entry) => entry.slug === slug);
}
