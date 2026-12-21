/**
 * Endpoint JSON de l'annuaire des élus (#572) : `GET /api/annuaire-elus?<filtres>&apres=<curseur>`.
 *
 * Même query string que la page /elus (q, type, actif, photo, dep, groupe,
 * tri, apres) ; réponse `AnnuairePayload` (lib/annuaire-filters.ts) : une page
 * de 30 élus au plus, le total, les compteurs par type, les listes de groupes
 * et de départements, et le curseur de la page suivante.
 *
 * Appelant : components/OfficialsList.tsx, à chaque changement de filtre ou de
 * page. La page SSR (pages/elus/index.astro) appelle la même fonction, sans HTTP.
 *
 * Cache : `s-maxage=300` (5 min) côté CDN. Erreur de base : 500 `{ error }`,
 * jamais mis en cache.
 *
 * Garde #573 retirée en #562 : conseillers municipaux et adjoints publics, sans filtre.
 *
 * Limite de débit (#583) : 429 avec `Retry-After` au-delà de 60 requêtes par
 * minute et par IP (lib/rate-limit.ts), avant toute requête en base. Le 429
 * n'est jamais mis en cache.
 */
import type { APIRoute } from 'astro';
import { loadAnnuairePayload } from '../../lib/annuaire-elus.js';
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
  try {
    const payload = await loadAnnuairePayload(url.searchParams);
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('annuaire-elus: échec de la requête', error);
    return new Response(JSON.stringify({ error: 'annuaire_unavailable' }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
};
