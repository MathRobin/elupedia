/**
 * Constantes de la recherche d'élus (#571), sans dépendance serveur : partagées
 * entre l'endpoint (lib/search-elus.ts) et le composant client HeroSearch.
 *
 * Appelants : lib/search-elus.ts, components/HeroSearch.tsx, lib/search-status.ts.
 */

/** Longueur minimale (après normalisation) : en dessous, pas de requête. */
export const SEARCH_MIN_LENGTH = 3;
/** Longueur maximale de la saisie. */
export const SEARCH_MAX_LENGTH = 80;
/** Nombre de résultats renvoyés. */
export const SEARCH_RESULT_LIMIT = 8;
/**
 * Au-delà de ce nombre de fiches qui matchent le préfixe (avant garde), la
 * recherche demande de préciser : le classement de tous les candidats ne tient
 * pas sous 500 ms (mesures du ticket #571, journal).
 */
export const SEARCH_MAX_CANDIDATES = 2000;
