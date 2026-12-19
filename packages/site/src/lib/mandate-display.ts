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
