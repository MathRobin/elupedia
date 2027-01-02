/**
 * Sitemaps des élus par famille (#552) : l'index liste les parties de chaque
 * famille (parlementaires, maires, autres), une partie de chaque famille est un
 * XML de sitemap valide (25 000 URLs au plus, #640, `lastmod` sur chaque URL), la
 * fiche de Paul Midy (`paul-midy`, député en cours) figure parmi les
 * parlementaires, un échantillon d'URLs répond 200 (aucune fiche sans mandat
 * n'est listée), la famille `maires` est de taille réelle (garde contre la
 * régression du tri des rangs). L'ancienne adresse `sitemap-elus.xml` répond par un index et
 * l'ancienne `sitemap-elus-1.xml` ne répond plus.
 *
 * Données : base de dev (site en dev sur :4321, `yarn test:e2e`). La génération
 * d'une partie lit la base : compter quelques secondes par partie à froid.
 */
import { test, expect } from '../fixtures/test.js';

const FAMILIES = ['parlementaires', 'maires', 'autres'] as const;
/**
 * Slug de la fiche de Paul Midy dans le sitemap : `paul-midy`, slug courant
 * depuis la correction du suffixe orphelin (#553, appliquée en prod le
 * 2027-01-01). Le sitemap liste le slug courant ; l'ancien `paul-midy-1` reste
 * servi en 301 (non listé). Le test accepte encore les deux formes, sans les
 * confondre avec une autre fiche.
 */
const PARLEMENTAIRE_SLUG_RE = /^paul-midy(?:-1)?$/;
const MAX_URLS = 25_000;
const W3C_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Régression du tri de priorité (rangs castés en entier, #552) : sans le cast,
 * Postgres trie « 10 » avant « 2 ». Les fiches maire (`maire` 7) et adjoint
 * ou conseiller ont alors un mandat principal faux, et la famille `maires`
 * perd la plupart de ses fiches (dev : 10 945 au lieu de 45 775). Seuils
 * prudents : la famille `maires` doit dépasser MAIRES_MIN_URLS, et le maire
 * de référence (E2E_MAIRE_SLUG, défaut `jerome-loubet`, maire en cours et
 * adjoint, son mandat principal est « maire ») doit y figurer.
 */
const MAIRES_MIN_URLS = 30_000; // total des deux premières parties : la famille dépasse une partie
const MAIRE_SLUG = process.env.E2E_MAIRE_SLUG ?? 'jerome-loubet';

test.describe('Sitemaps des élus par famille (#552)', () => {
  test.setTimeout(120_000);

  test('famille maires : taille et mandat principal réels (garde contre le tri textuel)', async ({
    request,
  }) => {
    // Parties de 25 000 (ELUS_SITEMAP_PART_SIZE) : la famille tient sur plusieurs
    // parties. La partie 1 est pleine et la famille dépasse MAIRES_MIN_URLS
    // au total, partie 2 comprise.
    const part1 = await (
      await request.get('/sitemap-elus-maires-1.xml')
    ).text();
    const part2Response = await request.get('/sitemap-elus-maires-2.xml');
    expect(part2Response.status()).toBe(200);
    const part2 = await part2Response.text();
    const count = (body: string) => body.match(/<url>/g)?.length ?? 0;
    expect(count(part1), 'partie 1 maires non pleine').toBe(25_000);
    expect(
      count(part1) + count(part2),
      'famille maires trop petite',
    ).toBeGreaterThan(MAIRES_MIN_URLS);
    expect(part1 + part2).toContain(
      `<loc>https://www.elupedia.fr/elus/${MAIRE_SLUG}</loc>`,
    );
  });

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
    const slug = [
      ...body.matchAll(
        /<loc>https:\/\/www\.elupedia\.fr\/elus\/([^<]+)<\/loc>/g,
      ),
    ]
      .map((m) => m[1]!)
      .find((s) => PARLEMENTAIRE_SLUG_RE.test(s));
    expect(
      slug,
      'fiche Paul Midy absente du sitemap parlementaires',
    ).toBeDefined();
    const response = await request.get(`/elus/${slug}`);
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
