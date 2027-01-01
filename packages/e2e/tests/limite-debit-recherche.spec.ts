/**
 * Limite de débit des endpoints de recherche d'élus (#583) : au-delà de
 * 60 requêtes par minute et par IP, `/api/recherche-elus` et `/api/annuaire-elus`
 * répondent 429 avec `Retry-After`, sans interroger la base. Une saisie normale
 * ne déclenche jamais la limite.
 *
 * Chaque test utilise une clé unique (en-tête `x-vercel-forwarded-for`, lu en
 * premier par lib/rate-limit.ts) : les fenêtres des autres tests restent intactes.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321), ou seul :
 * `yarn workspace @elupedia/e2e exec playwright test limite-debit`.
 */
import { test, expect } from '../fixtures/test.js';
import { randomUUID } from 'node:crypto';

const LIMIT = 60;
/**
 * La fenêtre de la limite dure 60 s, à partir de la première requête (fenêtre
 * fixe, lib/rate-limit.ts). Le remplissage envoie les 60 requêtes en parallèle
 * pour rester très en deçà de cette durée ; si, malgré tout, il l'atteint, le
 * test échoue (la 61e requête ne serait plus dans la fenêtre), il ne se saute pas.
 */
const WINDOW_MS = 60_000;

/**
 * En-têtes d'une requête de test : une clé unique (UUID, sans collision possible
 * avec les autres tests), et l'exclusion de test désactivée (`0`) pour que la
 * limite s'applique. Le réglage global de packages/e2e/playwright.config.ts
 * exclut les autres requêtes (en développement seulement).
 */
function testHeaders(): Record<string, string> {
  return {
    'x-vercel-forwarded-for': `e2e-${randomUUID()}`,
    'x-e2e-no-rate-limit': '0',
  };
}

test.describe('Limite de débit des recherches d’élus (#583)', () => {
  test('au-delà de la limite, 429 avec Retry-After et message JSON', async ({
    request,
  }) => {
    const headers = testHeaders();
    const started = Date.now();
    const filled = await Promise.all(
      Array.from({ length: LIMIT }, () =>
        request.get('/api/recherche-elus?q=dupont', { headers }),
      ),
    );
    expect(filled.map((r) => r.status())).toEqual(Array(LIMIT).fill(200));
    expect(Date.now() - started).toBeLessThan(WINDOW_MS);
    const limited = await request.get('/api/recherche-elus?q=dupont', {
      headers,
    });
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers()['cache-control']).toBe('no-store');
    expect(await limited.json()).toMatchObject({ error: 'rate_limited' });
  });

  test('l’annuaire applique la même limite, par IP', async ({ request }) => {
    const headers = testHeaders();
    const started = Date.now();
    const filled = await Promise.all(
      Array.from({ length: LIMIT }, () =>
        request.get('/api/annuaire-elus', { headers }),
      ),
    );
    expect(filled.map((r) => r.status())).toEqual(Array(LIMIT).fill(200));
    expect(Date.now() - started).toBeLessThan(WINDOW_MS);
    const limited = await request.get('/api/annuaire-elus', { headers });
    expect(limited.status()).toBe(429);
    expect(limited.headers()['retry-after']).toBeTruthy();
  });

  test('une saisie normale (quelques requêtes) n’est jamais limitée', async ({
    request,
  }) => {
    const headers = testHeaders();
    for (const q of ['martin', 'dupont', 'durand', 'bernard', 'petit']) {
      const response = await request.get(`/api/recherche-elus?q=${q}`, {
        headers,
      });
      expect(response.status()).toBe(200);
    }
  });
});
