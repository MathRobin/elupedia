/**
 * Consolidation des appartenances à un organe quand la source en publie
 * plusieurs pour la même période.
 *
 * Source du problème : l'open data du Sénat publie une ligne par fonction
 * (`ODSEN_COMS.json` / `ODSEN_OFFDEL.json` : un `Id_d_appartenance` et un
 * `Id_de_fonction` par ligne). Un sénateur membre et vice-président d'une
 * commission apparaît donc deux fois sur la même période — 3 203 clés
 * (matricule, organe, date de début) sont en double au 30/11/2026, pour
 * 4 150 lignes excédentaires. Côté Assemblée, un député peut avoir deux
 * mandats dans le même organe aux mêmes dates. `committees` ne porte qu'une
 * ligne par (élu, organe, période) : il faut choisir.
 *
 * Appelé par upsert/senat-committees.ts et upsert/committees.ts.
 *
 * Pièges :
 * - Les rangs ci-dessous sont un choix du projet, pas une hiérarchie publiée
 *   par les chambres. Ils servent à retenir la fonction la plus élevée et à
 *   rendre le résultat identique d'un passage à l'autre : sans cela, le rôle
 *   retenu dépendrait de l'ordre des lignes dans le fichier et chaque
 *   ingestion réécrirait la colonne.
 * - Un libellé inconnu est traité comme une fonction nommée (rang 2) : au-dessus
 *   d'une simple adhésion, sous le bureau. À rang égal, l'ordre alphabétique
 *   tranche, faute de mieux.
 */

/** Rang d'un libellé de fonction ; le plus grand gagne. */
const ROLE_RANKS: [RegExp, number][] = [
  [/^Président/i, 6], // Président, Président de droit, Président et rapporteur…
  [/^Premier Vice-Président/i, 5],
  [/^Vice-Président/i, 4],
  [/^Rapporteur/i, 3],
  [/^Membre/i, 1], // Membre, Membre titulaire, Membre suppléant, Membre du Bureau
];

/** Rang d'un rôle : 0 pour l'absence de rôle, 2 par défaut pour un libellé nommé. */
function roleRank(role: string | null): number {
  if (!role) return 0;
  for (const [pattern, rank] of ROLE_RANKS) {
    if (pattern.test(role)) return rank;
  }
  return 2;
}

/**
 * Rôle à conserver entre deux lignes de la même appartenance : la fonction la
 * plus élevée, l'ordre alphabétique départageant deux fonctions de même rang.
 */
export function pickRole(a: string | null, b: string | null): string | null {
  const rankA = roleRank(a);
  const rankB = roleRank(b);
  if (rankA !== rankB) return rankA > rankB ? a : b;
  if (a === null || b === null) return a ?? b;
  return a <= b ? a : b;
}

/**
 * Date de fin à conserver : une appartenance encore en cours (null) l'emporte
 * sur une date, sinon la plus tardive — une fonction peut s'arrêter avant
 * l'appartenance elle-même.
 */
export function pickEndDate(a: string | null, b: string | null): string | null {
  if (a === null || b === null) return null;
  return a >= b ? a : b;
}
