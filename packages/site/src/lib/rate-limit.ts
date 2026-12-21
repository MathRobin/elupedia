/**
 * Limite de débit applicative par adresse IP pour les endpoints de recherche
 * d'élus (#583) : `pages/api/recherche-elus.ts` et `pages/api/annuaire-elus.ts`.
 *
 * Fenêtre fixe, en mémoire, par instance serveur : chaque instance compte ses
 * propres requêtes. Sur Vercel, plusieurs instances peuvent coexister, donc la
 * limite est un plancher, pas un plafond global ; la limite globale relève du
 * pare-feu Vercel (règle à appliquer par Mathieu : docs/ARCHITECTURE.md,
 * « Limite de débit des recherches d'élus »).
 *
 * Plafond de clés : au-delà de `maxKeys`, la plus ancienne fenêtre est évincée.
 * Les fenêtres sont rangées par date de début (la plus ancienne est la première
 * de la Map), donc l'éviction vise d'abord les fenêtres expirées, en O(1).
 *
 * Seuil : `RATE_LIMIT_PER_MINUTE` requêtes par minute et par IP. Un usage
 * normal ne l'atteint pas : la recherche attend 250 ms sans frappe (debounce)
 * et annule la requête précédente ; l'annuaire ne fait une requête qu'à chaque
 * changement de filtre ou de page. Une réponse refusée est un 429 avec
 * `Retry-After` (secondes) et un message en texte côté interface.
 *
 * Fonctions pures et état injecté (`now`) : testables sans horloge réelle.
 * Ce module n'importe aucun module serveur : il est aussi chargé par les
 * composants React (`rateLimitMessage`, `parseRetryAfter`).
 *
 * Appelants : pages/api/recherche-elus.ts, pages/api/annuaire-elus.ts,
 * components/HeroSearch.tsx, components/OfficialsList.tsx.
 * Tests : lib/rate-limit.test.ts.
 */

/** Requêtes autorisées par IP et par minute, par endpoint. */
export const RATE_LIMIT_PER_MINUTE = 60;
/** Durée de la fenêtre, en millisecondes. */
export const RATE_LIMIT_WINDOW_MS = 60_000;
/** Nombre maximal d'IP suivies par instance (au-delà, les fenêtres expirées sont purgées). */
export const RATE_LIMIT_MAX_KEYS = 10_000;

/** Résultat d'un contrôle : autorisé, ou refusé avec le délai avant la prochaine fenêtre. */
export type RateLimitDecision =
  { allowed: true } | { allowed: false; retryAfterSeconds: number };

type Window = { start: number; count: number };

/** Limiteur à fenêtre fixe. Une instance par endpoint. Taille bornée par `maxKeys`. */
export interface RateLimiter {
  check(key: string): RateLimitDecision;
}

/** Crée un limiteur à fenêtre fixe : `limit` requêtes par `windowMs` et par clé. */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}): RateLimiter {
  const { limit, windowMs } = options;
  const maxKeys = options.maxKeys ?? RATE_LIMIT_MAX_KEYS;
  const now = options.now ?? Date.now;
  // Ordre d'insertion = ordre de début de fenêtre (une clé réinsérée à chaque
  // nouvelle fenêtre) : le premier élément est toujours le plus ancien.
  const windows = new Map<string, Window>();

  return {
    check(key: string): RateLimitDecision {
      const current = now();
      let win = windows.get(key);
      if (win && current - win.start >= windowMs) {
        windows.delete(key);
        win = undefined;
      }
      if (!win) {
        if (!windows.has(key)) {
          while (windows.size >= maxKeys) {
            const oldest = windows.keys().next().value;
            if (oldest === undefined) break;
            windows.delete(oldest);
          }
        }
        win = { start: current, count: 0 };
        windows.set(key, win);
      }
      if (win.count >= limit) {
        const remainingMs = windowMs - (current - win.start);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
        };
      }
      win.count += 1;
      return { allowed: true };
    },
  };
}

/**
 * Clé d'IP d'une requête (#583). Ordre de confiance :
 * 1. `x-vercel-forwarded-for` : d'après la documentation Vercel (« Request
 *    headers »), identique à `x-forwarded-for`, qui est écrasé par Vercel pour
 *    empêcher l'usurpation d'IP. Préféré, car un proxy placé devant Vercel peut
 *    réécrire `x-forwarded-for` (la doc le signale pour `x-vercel-forwarded-for`).
 * 2. `x-forwarded-for` : même valeur chez Vercel ; repli seulement.
 * 3. `clientAddress` d'Astro : lu dans un try/catch, car Astro lève une erreur
 *    quand l'adaptateur ne fournit pas l'adresse (`getClientAddress` est une
 *    fonction pour cette raison).
 * 4. `'inconnue'` : toutes les requêtes sans IP partagent une même fenêtre
 *    (plus strict, jamais plus permissif).
 *
 * En développement uniquement (`devBypassHeader`, voir `isDevBypass`), un
 * en-tête de test permet d'exclure une requête de la limite pour les tests
 * navigateur. Hors développement, l'en-tête est ignoré.
 */
export function clientKey(
  request: Request,
  getClientAddress: () => string | null | undefined,
): string {
  for (const name of ['x-vercel-forwarded-for', 'x-forwarded-for']) {
    const first = request.headers.get(name)?.split(',')[0]?.trim();
    if (first) return first;
  }
  try {
    const address = getClientAddress()?.trim();
    if (address) return address;
  } catch {
    // Adresse indisponible dans cet adaptateur : repli sur la clé commune.
  }
  return 'inconnue';
}

/** En-tête de test : exclut la requête de la limite, en développement seulement. */
export const DEV_BYPASS_HEADER = 'x-e2e-no-rate-limit';

/**
 * Vrai si la requête demande l'exclusion de la limite ET qu'on est en
 * développement (`import.meta.env.DEV`, passé par l'appelant : hors
 * développement, la valeur est toujours fausse). Jamais en production.
 */
export function isDevBypass(request: Request, isDev: boolean): boolean {
  return isDev && request.headers.get(DEV_BYPASS_HEADER) === '1';
}

/** Lit `Retry-After` (secondes) d'une réponse ; `fallback` si absent ou invalide. */
export function parseRetryAfter(header: string | null, fallback = 60): number {
  const value = Number(header);
  return header !== null && Number.isFinite(value) && value > 0
    ? Math.ceil(value)
    : fallback;
}

/** Message affiché à l'utilisateur quand le débit est limité (texte, pas de couleur seule). */
export function rateLimitMessage(retryAfterSeconds: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  return `Trop de recherches en peu de temps. Réessayez dans ${seconds} seconde${seconds > 1 ? 's' : ''}.`;
}

/** Réponse 429 JSON avec `Retry-After`, jamais mise en cache. */
export function tooManyRequestsResponse(retryAfterSeconds: number): Response {
  return new Response(
    JSON.stringify({ error: 'rate_limited', retryAfter: retryAfterSeconds }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': String(retryAfterSeconds),
      },
    },
  );
}
