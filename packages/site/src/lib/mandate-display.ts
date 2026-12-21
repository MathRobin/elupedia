/**
 * Libellés de détail d'un mandat sur la fiche élu (#546, lot 3).
 *
 * Rôle : une seule règle pour la ligne « lieu · groupe » d'un mandat (section
 * « Tous les mandats » de `pages/elus/[slug]/index.astro`). Un détail vide ne
 * laisse plus de séparateur orphelin : « Chargé de mission · En cours ·
 * Ministère de l'intérieur — » devient « Ministère de l'intérieur ».
 *
 * Source : les colonnes `mandates.district`, `mandates.department` et
 * `mandates.politicalGroup` lues par la page. Aucune lecture de base ici.
 *
 * Testé par `lib/mandate-display.test.ts`.
 *
 * Libellé d'un adjoint (#562) : « 2e adjoint au maire de X » (`adjointTitle`),
 * rang au format court (1er, 2e, 3e…), féminin « Adjointe au maire ».
 *
 * Pièges :
 * - Un champ vide ou blanc est ignoré, jamais affiché comme « — » ou « · ».
 * - Le séparateur entre circonscription et département reste « — », celui du
 *   groupe reste « · » : format inchangé quand les trois champs sont remplis.
 */

/** Champs d'un mandat utiles à la ligne de détail. */
export interface MandateDetailFields {
  district?: string | null;
  department?: string | null;
  politicalGroup?: string | null;
}

/** Garde seulement les morceaux non vides, sans espaces en bord. */
function present(parts: readonly (string | null | undefined)[]): string[] {
  return parts
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0);
}

/**
 * Ligne de détail d'un mandat : « circonscription — département · groupe ».
 * Renvoie une chaîne vide quand rien n'est renseigné (la page n'affiche alors
 * pas de paragraphe).
 */
export function mandateDetailText(fields: MandateDetailFields): string {
  const place = present([fields.district, fields.department]).join(' — ');
  return present([place, fields.politicalGroup]).join(' · ');
}

/** Rang maximal affiché pour un adjoint : au-delà, le libellé est sans rang (#562). */
export const ADJOINT_MAX_DISPLAY_RANK = 36;

/**
 * Rang court d'un adjoint : 1er / 1re (féminin), puis 2e, 3e… ; `null` si le
 * rang est absent ou hors 1 à `ADJOINT_MAX_DISPLAY_RANK`.
 */
export function adjointRankShort(
  rank: number | null | undefined,
  isFemale = false,
): string | null {
  if (rank == null || !Number.isInteger(rank)) return null;
  if (rank < 1 || rank > ADJOINT_MAX_DISPLAY_RANK) return null;
  if (rank === 1) return isFemale ? '1re' : '1er';
  return `${rank}e`;
}

/**
 * Libellé d'un mandat d'adjoint : « 2e adjoint au maire de X » (ou « adjointe »
 * au féminin). Sans rang lisible : « Adjoint au maire de X », jamais un rang
 * inventé. Sans commune : le libellé seul.
 */
export function adjointTitle(
  rank: number | null | undefined,
  commune: string | null | undefined,
  isFemale = false,
): string {
  const noun = isFemale ? 'Adjointe' : 'Adjoint';
  const short = adjointRankShort(rank, isFemale);
  const head = short
    ? `${short} ${noun.toLowerCase()} au maire`
    : `${noun} au maire`;
  const place = commune?.trim();
  return place ? `${head} de ${place}` : head;
}
