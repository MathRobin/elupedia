/**
 * Objet de la mission d'un chargé de mission (#546, lot 1 saisie) : texte
 * saisi depuis le décret JORF, stocké dans `mandate_corrections.mission_subject`.
 *
 * Contrôle pur, sans accès à la base, importable côté client (admin) comme
 * côté serveur (ingest, admin). Règles :
 * - texte seul : espaces de bord retirés ; chaîne vide = absence d'objet (null) ;
 * - 500 caractères au plus (même borne que la contrainte CHECK, migration 0055) ;
 * - pas de balises : `<` et `>` refusés ; contrôles C0/C1, séparateurs U+2028/U+2029
 *   et marques de sens d'écriture (bidi) refusés.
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

// Caractères refusés : contrôles C0 et DEL, contrôles C1 (U+0080–U+009F),
// séparateurs de ligne et de paragraphe (U+2028, U+2029) et marques de sens
// d'écriture (ALM U+061C, LRM U+200E, RLM U+200F, U+202A–U+202E, U+2066–U+2069).
// Tabulation, fin de ligne et retour chariot restent tolérés.
function hasForbiddenChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
    if (code === 0x2028 || code === 0x2029) return true;
    // Marques bidi : ALM U+061C, LRM U+200E, RLM U+200F, embeddings et
    // overrides U+202A–U+202E, isolats U+2066–U+2069.
    if (code === 0x061c || code === 0x200e || code === 0x200f) return true;
    if (
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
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
  if (hasForbiddenChar(value)) {
    return {
      value: null,
      error:
        "l'objet de la mission ne contient pas de caractères de contrôle ou de mise en forme invisible",
    };
  }
  return { value, error: null };
}
