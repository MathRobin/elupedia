/**
 * Endpoint de recherche d'élus (#571) : `GET /api/recherche-elus?q=<nom ou prénom>`.
 *
 * Réponse JSON `{ status, results, minLength }` :
 * - `status: 'ok'` : `results` classés (lib/search-elus.ts), éventuellement vide ;
 * - `status: 'too_short'` : saisie sous `minLength` caractères, pas de requête
 *   en base ;
 * - `status: 'too_broad'` : trop de fiches matchent le préfixe, l'interface
 *   demande de préciser.
 * Erreur de base : 500 avec `{ error }`, jamais mis en cache.
 *
 * Cache : `s-maxage=300` (5 min) côté CDN, `stale-while-revalidate` 10 min. Court,
 * pour qu'une fiche créée ou masquée apparaisse vite. Pas de prérendu : la
 * réponse dépend de la saisie.
 *
 * Garde #573 : la requête passe par `publicOfficialCondition` et
 * `publicMandateCondition` (lib/search-elus.ts). Tests : lib/search-elus.test.ts,
 * tests/public-visibility-guard.test.ts (racine).
 *
 * Vie privée : la saisie est dans l'URL (requête GET). Le site ne la journalise
 * pas ; les journaux du CDN et de Vercel peuvent la garder.
 *
 * Appelants : components/HeroSearch.tsx (accueil).
 */
import type { APIRoute } from 'astro';
import { searchOfficials } from '../../lib/search-elus.js';
import { SEARCH_MIN_LENGTH } from '../../lib/search-constants.js';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const q = url.searchParams.get('q') ?? '';
  try {
    const outcome = await searchOfficials(q);
    const body =
      outcome.status === 'ok'
        ? {
            status: 'ok',
            results: outcome.results,
            minLength: SEARCH_MIN_LENGTH,
          }
        : { status: outcome.status, results: [], minLength: SEARCH_MIN_LENGTH };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('recherche-elus: échec de la requête', error);
    return new Response(JSON.stringify({ error: 'search_unavailable' }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
};
