/**
 * Limite de débit des endpoints de recherche d'élus (#583) : au-delà de
 * 60 requêtes par minute et par IP, `/api/recherche-elus` et `/api/annuaire-elus`
 * répondent 429 avec `Retry-After`, sans interroger la base. Une saisie normale
 * ne déclenche jamais la limite.
 *
 * Chaque test tire une IP au hasard (en-tête `x-forwarded-for`, lu en premier par
 * lib/rate-limit.ts) : les fenêtres des autres tests du même serveur restent intactes.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321), ou seul :
 * `yarn workspace @elupedia/e2e exec playwright test limite-debit`.
 */
import { test, expect } from '@playwright/test';

const LIMIT = 60;

function randomIp(): string {
  const octet = () => Math.floor(Math.random() * 250) + 1;
  return `192.0.2.${octet()}`;
}

test.describe('Limite de débit des recherches d’élus (#583)', () => {
  test('au-delà de la limite, 429 avec Retry-After et message JSON', async ({
    request,
  }) => {
    const headers = { 'x-forwarded-for': randomIp() };
    for (let i = 0; i < LIMIT; i++) {
      const response = await request.get('/api/recherche-elus?q=dupont', {
        headers,
      });
      expect(response.status()).toBe(200);
    }
    const limited = await request.get('/api/recherche-elus?q=dupont', {
      headers,
    });
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers()['cache-control']).toBe('no-store');
    expect(await limited.json()).toMatchObject({ error: 'rate_limited' });
  });

  test('l’annuaire applique la même limite, par IP', async ({ request }) => {
    const headers = { 'x-forwarded-for': randomIp() };
    for (let i = 0; i < LIMIT; i++) {
      const response = await request.get('/api/annuaire-elus', { headers });
      expect(response.status()).toBe(200);
    }
    const limited = await request.get('/api/annuaire-elus', { headers });
    expect(limited.status()).toBe(429);
    expect(limited.headers()['retry-after']).toBeTruthy();
  });

  test('une saisie normale (quelques requêtes) n’est jamais limitée', async ({
    request,
  }) => {
    const headers = { 'x-forwarded-for': randomIp() };
    for (const q of ['martin', 'dupont', 'durand', 'bernard', 'petit']) {
      const response = await request.get(`/api/recherche-elus?q=${q}`, {
        headers,
      });
      expect(response.status()).toBe(200);
    }
  });
});
