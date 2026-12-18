/**
 * Objet de la mission d'un chargé de mission (#546, lot 1 saisie) : texte
 * saisi depuis le décret JORF, stocké dans `mandate_corrections.mission_subject`.
 *
 * Contrôle pur, sans accès à la base, importable côté client (admin) comme
 * côté serveur (ingest, admin). Règles :
 * - texte seul : espaces de bord retirés ; chaîne vide = absence d'objet (null) ;
 * - 500 caractères au plus (même borne que la contrainte CHECK, migration 0055) ;
 * - pas de balises : `<` et `>` refusés, et caractères de contrôle refusés.
 *
 * Appelants : `applyMandateCorrection` et `updateMissionValideeDecision`
 * (packages/ingest/src/upsert/mandate-corrections.ts), validation du formulaire
 * et des actions de packages/admin/src/app/gouvernement.
 */

export const MISSION_SUBJECT_MAX_LENGTH = 500;

export interface MissionSubjectCheck {
  /** Objet normalisé (trim), ou null si absent. Nul quand `error` est renseigné. */
  value: string | null;
  /** Message d'erreur en français, ou null si valide. */
  error: string | null;
}

// Caractères de contrôle refusés. Tabulation, fin de ligne et retour chariot
// sont tolérés ; le reste des codes C0 et DEL est refusé.
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function normalizeMissionSubject(
  raw: string | null | undefined,
): MissionSubjectCheck {
  const value = raw?.trim() ?? '';
  if (value === '') return { value: null, error: null };
  if (value.length > MISSION_SUBJECT_MAX_LENGTH) {
    return {
      value: null,
      error: `l'objet de la mission ne dépasse pas ${MISSION_SUBJECT_MAX_LENGTH} caractères`,
    };
  }
  if (/[<>]/.test(value)) {
    return {
      value: null,
      error: "l'objet de la mission ne contient pas de chevrons < ou >",
    };
  }
  if (hasControlChar(value)) {
    return {
      value: null,
      error: "l'objet de la mission ne contient pas de caractères de contrôle",
    };
  }
  return { value, error: null };
}
