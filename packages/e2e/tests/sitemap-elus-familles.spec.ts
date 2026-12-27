/**
 * Sitemaps des élus par famille (#552) : l'index liste les parties de chaque
 * famille (parlementaires, maires, autres), une partie de chaque famille est un
 * XML de sitemap valide (50 000 URLs au plus, `lastmod` sur chaque URL), la
 * fiche de Paul Midy (`paul-midy-1`, député en cours) figure parmi les
 * parlementaires, un échantillon d'URLs répond 200 (aucune fiche sans mandat
 * n'est listée). L'ancienne adresse `sitemap-elus.xml` répond par un index et
 * l'ancienne `sitemap-elus-1.xml` ne répond plus.
 *
 * Données : base de dev (site en dev sur :4321, `yarn test:e2e`). La génération
 * d'une partie lit la base : compter quelques secondes par partie à froid.
 */
import { test, expect } from '../fixtures/test.js';

const FAMILIES = ['parlementaires', 'maires', 'autres'] as const;
const PARLEMENTAIRE_SLUG = 'paul-midy-1';
const MAX_URLS = 50_000;
const W3C_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

test.describe('Sitemaps des élus par famille (#552)', () => {
  test.setTimeout(120_000);

  test("l'index liste au moins une partie par famille", async ({ request }) => {
    const response = await request.get('/sitemap-index.xml');
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain('<sitemapindex');
    for (const family of FAMILIES) {
      expect(body, `famille ${family}`).toMatch(
        new RegExp(`sitemap-elus-${family}-1\\.xml</loc>`),
      );
    }
  });

  test('une partie de chaque famille : XML valide, plafond, lastmod', async ({
    request,
  }) => {
    for (const family of FAMILIES) {
      const response = await request.get(`/sitemap-elus-${family}-1.xml`);
      expect(response.status(), family).toBe(200);
      const body = await response.text();
      expect(body.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(
        true,
      );
      expect(body).toContain(
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      );
      expect(body.trimEnd().endsWith('</urlset>')).toBe(true);
      const urls = body.match(/<url>/g)?.length ?? 0;
      expect(urls, family).toBeLessThanOrEqual(MAX_URLS);
      const lastmods = [...body.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map(
        (m) => m[1]!,
      );
      expect(lastmods.length, family).toBe(urls);
      for (const value of lastmods.slice(0, 50)) {
        expect(value).toMatch(W3C_DATETIME);
      }
    }
  });

  test('la fiche de Paul Midy figure parmi les parlementaires', async ({
    request,
  }) => {
    const body = await (
      await request.get('/sitemap-elus-parlementaires-1.xml')
    ).text();
    expect(body).toContain(
      `<loc>https://www.elupedia.fr/elus/${PARLEMENTAIRE_SLUG}</loc>`,
    );
    const response = await request.get(`/elus/${PARLEMENTAIRE_SLUG}`);
    expect(response.status()).toBe(200);
  });

  test('un échantillon d’URLs de chaque famille répond 200', async ({
    request,
  }) => {
    for (const family of FAMILIES) {
      const body = await (
        await request.get(`/sitemap-elus-${family}-1.xml`)
      ).text();
      const locs = [
        ...body.matchAll(
          /<loc>https:\/\/www\.elupedia\.fr(\/elus\/[^<]+)<\/loc>/g,
        ),
      ].map((m) => m[1]!);
      const step = Math.max(1, Math.floor(locs.length / 5));
      for (let i = 0; i < locs.length; i += step) {
        const response = await request.get(locs[i]!);
        expect(response.status(), `${family} ${locs[i]}`).toBe(200);
      }
    }
  });

  test('ancienne adresse : index ; ancienne partie et adresses hors liste : 404', async ({
    request,
  }) => {
    const legacy = await request.get('/sitemap-elus.xml');
    expect(legacy.status()).toBe(200);
    expect(await legacy.text()).toContain('<sitemapindex');
    expect((await request.get('/sitemap-elus-1.xml')).status()).toBe(404);
    expect((await request.get('/sitemap-elus-maires-0.xml')).status()).toBe(
      404,
    );
    expect(
      (await request.get('/sitemap-elus-maires-999999.xml')).status(),
    ).toBe(404);
  });
});
