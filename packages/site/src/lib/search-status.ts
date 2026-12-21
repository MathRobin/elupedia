/**
 * Messages et libellés du champ de recherche de l'accueil (#571), en fonction
 * de l'état de la recherche. Fonctions pures, testées unitairement.
 *
 * Réponse de l'endpoint : `{ status: 'ok' | 'too_short' | 'too_broad', results,
 * minLength }` (lib/search-elus.ts). Un statut inconnu est traité comme une
 * erreur.
 *
 * Appelants : components/HeroSearch.tsx.
 */
import type { SearchHit } from './search-elus.js';

/** Réponse JSON de `/api/recherche-elus`. */
export interface SearchResponse {
  status: 'ok' | 'too_short' | 'too_broad';
  results?: SearchHit[];
  minLength?: number;
}

/**
 * Vrai si la saisie justifie une requête : assez de caractères après trim.
 * En dessous, aucune requête n'est envoyée et les résultats précédents sont
 * effacés (appelant : HeroSearch).
 */
export function shouldQuery(query: string, minLength: number): boolean {
  return query.trim().length >= minLength;
}

/** Texte annoncé et affiché sous le champ (lecteurs d'écran et visuel). */
export function searchStatusMessage(
  query: string,
  response: SearchResponse | null,
  failed: boolean,
  minLength: number,
): string {
  const typed = query.trim();
  if (typed.length === 0) return '';
  if (typed.length < minLength) return `Tapez au moins ${minLength} lettres.`;
  if (failed) return 'La recherche est indisponible pour le moment.';
  if (!response) return 'Recherche en cours…';
  if (response.status === 'too_short') {
    return `Tapez au moins ${response.minLength ?? minLength} lettres.`;
  }
  if (response.status === 'too_broad') {
    return 'Trop de résultats : ajoutez une lettre, le prénom ou le nom complet.';
  }
  const count = response.results?.length ?? 0;
  if (count === 0) return 'Aucun élu trouvé.';
  return `${count} résultat${count > 1 ? 's' : ''} trouvé${count > 1 ? 's' : ''}.`;
}

/**
 * Lignes de détail d'un résultat, toutes en texte (aucune information codée
 * par la couleur seule). Sert à distinguer les homonymes : mandat principal,
 * département, année de naissance seule.
 */
export function hitDetailLines(hit: SearchHit): string[] {
  const lines: string[] = [hit.mandateLabel];
  if (hit.politicalGroup) lines.push(hit.politicalGroup);
  if (hit.department) lines.push(hit.department);
  if (hit.birthYearLabel) lines.push(hit.birthYearLabel);
  return lines;
}
