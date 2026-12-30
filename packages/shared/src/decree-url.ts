/**
 * Lien du décret JORF d'un mandat gouvernemental (#538), stocké dans
 * `mandates.decree_url`. Saisie manuelle uniquement (aucun accès automatisé à
 * Légifrance).
 *
 * Contrôle pur, sans accès à la base, importable côté client comme serveur.
 * Règles :
 * - espaces de bord retirés ; saisie vide = null (jamais '') ;
 * - ASCII imprimable seulement (U+0021 à U+007E) : la contrainte CHECK
 *   `mandates_decree_url_check` (migration 0059) utilise `\S`, que Postgres et
 *   JavaScript n'interprètent pas de la même façon (U+FEFF, U+0085) ;
 * - http ou https, `legifrance.gouv.fr` ou un sous-domaine, sans identifiants
 *   ni port (même règle que la contrainte).
 *
 * La valeur n'est pas réécrite (hors espaces de bord). Elle peut contenir `"`,
 * `<` ou `>` après le domaine : à échapper à l'affichage (jamais de `set:html`).
 *
 * Appelant : packages/admin/src/app/gouvernement (saisie et action serveur).
 */

const DECREE_URL =
  /^https?:\/\/([a-z0-9-]+\.)*legifrance\.gouv\.fr([/?#][\x21-\x7e]*)?$/i;

export interface DecreeUrlCheck {
  /** Lien à enregistrer, ou null si la saisie est vide. Null quand `error` est renseigné. */
  value: string | null;
  /** Message d'erreur en français, ou null si la saisie est valide. */
  error: string | null;
}

export function normalizeDecreeUrl(
  raw: string | null | undefined,
): DecreeUrlCheck {
  const value = raw?.trim() ?? '';
  if (value === '') return { value: null, error: null };
  if (!/^[\x21-\x7e]+$/.test(value)) {
    return {
      value: null,
      error:
        'le lien du décret ne contient ni espace ni caractère accentué ou invisible : le recopier depuis la barre d’adresse de Légifrance',
    };
  }
  if (!DECREE_URL.test(value)) {
    return {
      value: null,
      error:
        'le lien du décret doit être une adresse http(s) du domaine legifrance.gouv.fr (sans identifiant ni port)',
    };
  }
  return { value, error: null };
}
