/**
 * Chambre d'origine d'un scrutin et périmètre des votes de la comparaison
 * M23 (présidentielle 2027 : propositions de programme et votes, juxtaposés
 * sans score ni classement, voir docs/DOMAINS.md, « Programmes présidentielle
 * 2027 »).
 *
 * La table `ballots` mélange les trois assemblées. La chambre se lit sur le
 * préfixe de `ballots.an_id`, posé par chaque ingestion (voir le commentaire
 * de la colonne dans schema/ballots.ts) :
 * - AN : `scrutin-{uid}` (upsert/an-votes.ts, upsert/votes.ts) ;
 * - Sénat : `senat-scrutin-{session}-{numéro}` (upsert/senat-votes.ts) ;
 * - Parlement européen : `europarl-vote-{id}` (upsert/europe-votes.ts).
 * Le préfixe prime sur `ballots.type`, qui est un libellé source (« ordinaire »
 * existe à l'AN comme au Sénat). Le type ne sert qu'en repli quand `an_id`
 * est vide : seul `europarl` est alors sans ambiguïté.
 *
 * Périmètre M23 : votes AN, Sénat et Parlement européen (décisions du board
 * du 08/12/2026 d'ouvrir la comparaison au Sénat et au PE, législatures
 * européennes 8, 9 et 10). Ajouter ou retirer une chambre du périmètre se fait
 * dans M23_COMPARISON_CHAMBERS. Les scrutins PE des législatures 8 et 9
 * gardent le préfixe `europarl-vote-` : ils y entrent sans autre changement.
 *
 * Appelants : aucun pour l'instant (la page de comparaison M23T6 n'existe
 * pas encore). Pur, sans accès base.
 */

export type BallotChamber =
  'assemblee_nationale' | 'senat' | 'parlement_europeen';

/** Préfixe de `ballots.an_id` par chambre, utilisable dans un `LIKE 'prefixe%'`. */
export const BALLOT_AN_ID_PREFIXES: Readonly<Record<BallotChamber, string>> = {
  assemblee_nationale: 'scrutin-',
  senat: 'senat-scrutin-',
  parlement_europeen: 'europarl-vote-',
};

export const BALLOT_CHAMBER_LABELS: Readonly<Record<BallotChamber, string>> = {
  assemblee_nationale: 'Assemblée nationale',
  senat: 'Sénat',
  parlement_europeen: 'Parlement européen',
};

/**
 * Chambres dont les votes entrent dans la comparaison M23. Ordre fixe, sans
 * valeur de hiérarchie : il sert seulement à afficher les chambres toujours
 * dans le même ordre pour tous les candidats.
 */
export const M23_COMPARISON_CHAMBERS: readonly BallotChamber[] = [
  'assemblee_nationale',
  'senat',
  'parlement_europeen',
];

/** Chambre d'un scrutin, ou null si son identifiant n'est pas reconnu. */
export function ballotChamber(ballot: {
  anId: string | null;
  type?: string | null;
}): BallotChamber | null {
  const anId = ballot.anId ?? '';
  // Sénat testé avant l'AN par lisibilité : « senat-scrutin- » ne commence
  // pas par « scrutin- », les deux préfixes ne se recouvrent pas.
  if (anId.startsWith(BALLOT_AN_ID_PREFIXES.senat)) return 'senat';
  if (anId.startsWith(BALLOT_AN_ID_PREFIXES.parlement_europeen)) {
    return 'parlement_europeen';
  }
  if (anId.startsWith(BALLOT_AN_ID_PREFIXES.assemblee_nationale)) {
    return 'assemblee_nationale';
  }
  if (!anId && ballot.type === 'europarl') return 'parlement_europeen';
  return null;
}

/** Vrai si le scrutin relève d'une chambre du périmètre de comparaison M23. */
export function isInM23ComparisonPerimeter(ballot: {
  anId: string | null;
  type?: string | null;
}): boolean {
  const chamber = ballotChamber(ballot);
  return chamber !== null && M23_COMPARISON_CHAMBERS.includes(chamber);
}
