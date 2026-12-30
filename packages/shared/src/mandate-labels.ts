/**
 * Libellés français des types de mandat (`mandates.type`).
 *
 * `mandates.type` est un varchar libre (pas d'enum Postgres) : les valeurs
 * sont celles écrites par les upserts de l'ingest (AN, Sénat, Parlement
 * européen, fichiers RNE). Ce mapping est la seule source des libellés
 * affichés par le site (fiche élu, embed, oEmbed, image OG) et sert aussi
 * à valider le flag `--type` de `ingest:press:maires`.
 *
 * Piège : `president` n'est produit par aucune ingestion ; il n'existe ici
 * que pour être exclu explicitement par `main-press-maires.ts`.
 *
 * Le fichier porte aussi l'ordre de priorité entre mandats cumulés
 * (pickPrimaryMandate) et une description courte des mandats peu connus
 * (MANDATE_TYPE_DESCRIPTIONS, affichée en infobulle).
 *
 * Et la règle d'indexabilité d'une fiche élu (#636) : `isIndexableOfficial`,
 * `NON_INDEXABLE_ONLY_TYPES`. Elle dit si la fiche est proposée aux moteurs de
 * recherche (sitemaps #637, balise robots #638), pas si elle est publique : une
 * fiche non indexable reste consultable, dans l'annuaire, la recherche et l'API
 * commune. Décision de Mathieu du 2026-12-29.
 *
 * Énoncé exact (à reproduire à l'identique en SQL) : une fiche est NON
 * indexable si et seulement si les deux conditions sont vraies :
 *   1. elle a au moins un mandat public (`mandates.erroneous = false`) ;
 *   2. aucun de ses mandats publics n'a un type hors de
 *      `NON_INDEXABLE_ONLY_TYPES`.
 * Les mandats en cours et échus comptent pareil (`end_date` n'est pas lu), les
 * mandats erronés ne comptent pas. Sans mandat public (tous erronés, #488, ou
 * aucun mandat, 404 #551), la règle répond « indexable » : traitement inchangé.
 * Un type inconnu rend la fiche indexable.
 *
 * Colonnes SQL : `mandateType` est `mandates.type` ; `erroneous` est
 * `mandates.erroneous` ; les mandats d'une fiche sont ceux dont
 * `mandates.official_id` = `officials.id` ; le permalien de la fiche est
 * `officials.slug`. Traduction : `lib/sitemap-elus.ts` du site.
 *
 * Piège : le mandat principal (`pickPrimaryMandate`) ne suffit pas à décider.
 * Un mandat en cours passe devant un mandat échu : un conseiller municipal en
 * cours, ancien maire, a `conseiller_municipal` pour mandat principal et reste
 * indexable. Il faut regarder tous les mandats publics.
 */
export const MANDATE_TYPE_LABELS: Record<string, string> = {
  premier_ministre: 'Premier ministre',
  ministre: 'Ministre',
  secretaire_etat: "Secrétaire d'État",
  charge_de_mission: 'Chargé de mission',
  depute: 'Député',
  senateur: 'Sénateur',
  maire: 'Maire',
  adjoint_maire: 'Adjoint au maire',
  eurodepute: 'Député·e européen·ne',
  conseiller_departemental: 'Conseiller départemental',
  conseiller_communautaire: 'Conseiller communautaire',
  conseiller_regional: 'Conseiller régional',
  conseiller_arrondissement: "Conseiller d'arrondissement",
  conseiller_municipal: 'Conseiller municipal',
  membre_assemblee_statut_particulier: "Membre d'assemblée territoriale",
  conseiller_francais_etranger: "Conseiller des Français de l'étranger",
  membre_afe: "Membre de l'Assemblée des Français de l'étranger",
  president: 'Président',
};

/**
 * Libellé d'un type de mandat ; renvoie le type brut s'il est inconnu, pour
 * qu'une valeur imprévue en base reste visible plutôt que masquée.
 */
export function mandateTypeLabel(type: string): string {
  return MANDATE_TYPE_LABELS[type] ?? type;
}

/**
 * Explication en une phrase des mandats dont l'intitulé ne parle pas de
 * lui-même, pour une infobulle. Les mandats nationaux évidents n'en ont pas.
 */
export const MANDATE_TYPE_DESCRIPTIONS: Record<string, string> = {
  premier_ministre:
    "Chef du Gouvernement, nommé par le président de la République ; le portefeuille et les dates viennent de l'open data de l'Assemblée nationale.",
  ministre:
    "Membre du Gouvernement (ministre, ministre d'État, ministre délégué) ; l'intitulé du portefeuille est celui publié par l'Assemblée nationale.",
  secretaire_etat:
    "Membre du Gouvernement placé auprès d'un ministre ; l'intitulé est celui publié par l'Assemblée nationale.",
  charge_de_mission:
    "Mission confiée par le Premier ministre à une personne non membre du Gouvernement (qualité « en mission » de l'open data AN). Validée à la main (#487) ; hors de la liste du Gouvernement.",
  adjoint_maire:
    "Membre du conseil municipal à qui le maire confie une partie de ses fonctions ; le rang d'adjoint et la date de début viennent des données publiques sur les élus municipaux.",
  conseiller_communautaire:
    "Élu siégeant au conseil de l'intercommunalité (métropole, communauté urbaine, d'agglomération ou de communes) dont dépend sa commune ; désigné lors des élections municipales.",
  conseiller_arrondissement:
    "Élu d'un conseil d'arrondissement de Paris, Lyon ou Marseille, instance de proximité de la commune.",
  conseiller_municipal:
    'Élu du conseil municipal de sa commune, désigné lors des élections municipales ; le maire et ses adjoints sont issus de ce conseil.',
  membre_assemblee_statut_particulier:
    "Membre d'une assemblée de collectivité à statut particulier (Corse, Guyane, Martinique, Métropole de Lyon, collectivités d'outre-mer).",
  conseiller_francais_etranger:
    "Élu d'un conseil consulaire, représentant les Français établis dans une circonscription à l'étranger.",
  membre_afe:
    "Membre de l'Assemblée des Français de l'étranger, élu par les conseillers des Français de l'étranger.",
};

/**
 * Types de mandat issus de l'open data AN pour les membres du Gouvernement
 * (mandats `MINISTERE`). Pas de circonscription ni de groupe : `district`
 * porte l'intitulé du portefeuille, `department` et `political_group` sont
 * vides.
 */
export const GOVERNMENT_MANDATE_TYPES: ReadonlySet<string> = new Set([
  'premier_ministre',
  'ministre',
  'secretaire_etat',
]);

/**
 * Ordre dans lequel un mandat est retenu comme « principal » quand un élu en
 * cumule plusieurs en cours : les mandats parlementaires d'abord (ils portent
 * votes, activité, commissions, collaborateurs : les masquer parce qu'un
 * mandat local plus récent existe serait un contresens), puis exécutifs et
 * assemblées, puis les mandats dérivés d'une autre élection (communautaire,
 * arrondissement). Un type inconnu passe en dernier.
 */
export const MANDATE_TYPE_PRIORITY: readonly string[] = [
  'premier_ministre',
  'depute',
  'senateur',
  'eurodepute',
  'ministre',
  'secretaire_etat',
  'president',
  'maire',
  'adjoint_maire',
  'conseiller_regional',
  'conseiller_departemental',
  'membre_assemblee_statut_particulier',
  'membre_afe',
  'conseiller_francais_etranger',
  'conseiller_communautaire',
  'conseiller_arrondissement',
  'conseiller_municipal',
];

/**
 * Mandat « principal » d'un élu : parmi les mandats en cours, celui de type
 * le plus prioritaire (MANDATE_TYPE_PRIORITY), à type égal le plus récent ;
 * sans mandat en cours, le dernier échu. `null` si la liste est vide. Les
 * lignes doivent au moins porter `mandateType`, `startDate` et `endDate`.
 */
export function pickPrimaryMandate<
  T extends {
    mandateType: string;
    startDate?: string | null;
    endDate: string | null;
  },
>(rows: readonly T[]): T | null {
  if (rows.length === 0) return null;
  const rank = (type: string) => {
    const index = MANDATE_TYPE_PRIORITY.indexOf(type);
    return index === -1 ? MANDATE_TYPE_PRIORITY.length : index;
  };
  const byPriority = (a: T, b: T) =>
    rank(a.mandateType) - rank(b.mandateType) ||
    (b.startDate ?? '').localeCompare(a.startDate ?? '');
  const active = rows.filter((row) => !row.endDate);
  if (active.length > 0) return [...active].sort(byPriority)[0];
  return [...rows].sort(
    (a, b) =>
      (b.endDate ?? '').localeCompare(a.endDate ?? '') || byPriority(a, b),
  )[0];
}

/**
 * Types de mandat qui, à eux seuls, ne font pas proposer une fiche aux moteurs
 * de recherche (#636). Étendre la liste est une décision de Mathieu.
 */
export const NON_INDEXABLE_ONLY_TYPES: readonly string[] = [
  'conseiller_municipal',
];

/**
 * Vrai si la fiche est proposée aux moteurs de recherche (règle détaillée en
 * tête de fichier). Faux seulement quand la fiche a au moins un mandat public et
 * qu'ils sont tous d'un type de `NON_INDEXABLE_ONLY_TYPES`. `erroneous` absent
 * vaut `false` : on peut passer des lignes déjà filtrées sur les mandats publics.
 */
export function isIndexableOfficial(
  mandates: readonly { mandateType: string; erroneous?: boolean }[],
): boolean {
  const published = mandates.filter((mandate) => !mandate.erroneous);
  if (published.length === 0) return true;
  return published.some(
    (mandate) => !NON_INDEXABLE_ONLY_TYPES.includes(mandate.mandateType),
  );
}
