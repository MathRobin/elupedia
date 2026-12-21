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
 * Limite de débit (#583) : 429 avec `Retry-After` au-delà de 60 requêtes par
 * minute et par IP (lib/rate-limit.ts), avant toute requête en base.
 *
 * Cache : `s-maxage=300` (5 min) côté CDN, `stale-while-revalidate` 10 min. Court,
 * pour qu'une fiche créée ou masquée apparaisse vite. Pas de prérendu : la
 * réponse dépend de la saisie.
 *
 * Filtres de mandat et d'élu : lib/search-elus.ts (garde #573 retirée en #562).
 * Tests : lib/search-elus.test.ts.
 *
 * Vie privée : la saisie est dans l'URL (requête GET). Le site ne la journalise
 * pas ; les journaux du CDN et de Vercel peuvent la garder.
 *
 * Appelants : components/HeroSearch.tsx (accueil).
 */
import type { APIRoute } from 'astro';
import { searchOfficials } from '../../lib/search-elus.js';
import { SEARCH_MIN_LENGTH } from '../../lib/search-constants.js';
import {
  clientKey,
  createRateLimiter,
  isDevBypass,
  RATE_LIMIT_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
  tooManyRequestsResponse,
} from '../../lib/rate-limit.js';

export const prerender = false;

/** Limite de débit par IP (#583) : avant toute requête en base. */
const limiter = createRateLimiter({
  limit: RATE_LIMIT_PER_MINUTE,
  windowMs: RATE_LIMIT_WINDOW_MS,
});

export const GET: APIRoute = async (context) => {
  const { request, url } = context;
  if (!isDevBypass(request, import.meta.env.DEV)) {
    const decision = limiter.check(
      clientKey(request, () => context.clientAddress),
    );
    if (!decision.allowed)
      return tooManyRequestsResponse(decision.retryAfterSeconds);
  }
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
