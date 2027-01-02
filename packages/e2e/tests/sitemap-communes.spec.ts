/**
 * Sitemaps des communes et des départements (#647). Lecture HTTP seule.
 *
 * - L'index liste les parties communes (si la base a des communes), la page
 *   départements et les scrutins.
 * - La partie 1 contient des URL `/commune/…` ; parties de 25 000 URL : pour ~35 000
 *   communes, la partie 2 existe et la partie 3 répond 404.
 *   répond 404 tant que le total est sous la limite.
 * - Le sitemap des départements liste une URL par page département.
 *
 * Suppose une base de dev importée (`ingest:communes`). Lancement :
 * `yarn test:e2e` (site en dev, base de dev uniquement).
 */
import { test, expect } from '../fixtures/test.js';

test.describe('Sitemaps communes et départements (#647)', () => {
  test('l’index liste les départements et les scrutins', async ({
    request,
  }) => {
    const response = await request.get('/sitemap-index.xml');
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain('/sitemap-departements.xml');
    expect(body).toContain('/sitemap-scrutins-1.xml');
    expect(body).not.toContain('/sitemap-scrutins.xml<');
  });

  test('la partie 1 des communes liste des pages /commune/ en 200 XML', async ({
    request,
  }) => {
    const response = await request.get('/sitemap-communes-1.xml');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/xml');
    const body = await response.text();
    expect(body).toMatch(
      /<loc>[^<]*\/commune\/\d[\dAB]\d{3}-[a-z0-9-]+<\/loc>/,
    );
  });

  test('une partie au-delà du total répond 404', async ({ request }) => {
    const response = await request.get('/sitemap-communes-3.xml');
    expect(response.status()).toBe(404);
  });

  test('le sitemap des départements liste une URL par département', async ({
    request,
  }) => {
    const response = await request.get('/sitemap-departements.xml');
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toMatch(/<loc>[^<]*\/departement\/01-ain<\/loc>/);
  });

  test('une URL commune listée répond 200 sans redirection', async ({
    request,
  }) => {
    const body = await (await request.get('/sitemap-communes-1.xml')).text();
    const match = /<loc>https:\/\/[^/]+(\/commune\/[^<]+)<\/loc>/.exec(body);
    expect(match).not.toBeNull();
    const response = await request.get(match![1]!, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
  });

  test('le sitemap statique liste la page des départements', async ({
    request,
  }) => {
    const body = await (await request.get('/sitemap-static.xml')).text();
    expect(body).toContain('<loc>https://www.elupedia.fr/departements</loc>');
  });
});
