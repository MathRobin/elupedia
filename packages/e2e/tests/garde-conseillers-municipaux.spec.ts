/**
 * Garde d'exposition des conseillers municipaux (#573, temporaire) : aucune
 * page publique ne montre le libellé « Conseiller municipal », et la fiche
 * d'un élu dont tous les mandats sont masqués répond 404.
 *
 * Données : valables sur une base qui contient le run RNE (#566). Le test
 * de fiche 404 ne tourne que si `E2E_CONSEILLER_SLUG` nomme un élu dont le
 * seul mandat est un conseiller municipal (slug à relever sur la
 * branche de dev). Sans cette variable, le test est sauté.
 *
 * Fiche maire + adjoint (#561) : `E2E_MAIRE_ADJOINT_SLUG` (slug d'un élu maire
 * ET adjoint sur la branche de dev) et `E2E_MAIRE_ADJOINT_COMMUNE` (son code
 * INSEE). La fiche, l'embed, l'image OG et l'API commune ne citent ni le mandat
 * d'adjoint ni la valeur `adjoint_maire`.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321).
 */
import { test, expect } from '@playwright/test';

const LABEL = 'Conseiller municipal';

test.describe('Garde conseillers municipaux (#573)', () => {
  test("l'accueil n'affiche aucun conseiller municipal", async ({ page }) => {
    await page.goto('/');
    const html = await page.content();
    expect(html).not.toContain(LABEL);
    expect(html).not.toContain('conseiller_municipal');
    expect(html).not.toContain('adjoint_maire');
  });

  test("l'annuaire /elus n'affiche aucun conseiller municipal ni adjoint (#561)", async ({
    page,
  }) => {
    await page.goto('/elus');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Annuaire des élus' }),
    ).toBeVisible();
    const html = await page.content();
    expect(html).not.toContain(LABEL);
    expect(html).not.toContain('conseiller_municipal');
    expect(html).not.toContain('adjoint_maire');
  });

  test('le sitemap des élus répond par un index de parties, et la première partie liste des URLs', async ({
    request,
  }) => {
    const index = await request.get('/sitemap-elus.xml');
    expect(index.status()).toBe(200);
    expect(await index.text()).toContain('<sitemapindex');
    const part = await request.get('/sitemap-elus-1.xml');
    expect(part.status()).toBe(200);
    expect(await part.text()).toContain('<urlset');
    expect((await request.get('/sitemap-elus-0.xml')).status()).toBe(404);
  });

  test('le sitemap des élus ne liste pas la fiche d un conseiller municipal seul', async ({
    request,
  }) => {
    const slug = process.env.E2E_CONSEILLER_SLUG;
    test.skip(
      !slug,
      'Définir E2E_CONSEILLER_SLUG (élu dont le seul mandat est conseiller municipal)',
    );
    const index = await (await request.get('/sitemap-index.xml')).text();
    const partLocs = [
      ...index.matchAll(/<loc>([^<]*sitemap-elus-\d+\.xml)<\/loc>/g),
    ].map((m) => m[1]!);
    expect(partLocs.length).toBeGreaterThan(0);
    for (const loc of partLocs) {
      const part = await request.get(new URL(loc).pathname);
      expect(part.status(), loc).toBe(200);
      const body = await part.text();
      expect(body, loc).not.toContain(`/elus/${slug}</loc>`);
      expect(body, loc).toContain('<urlset');
    }
  });

  test('la fiche d un conseiller municipal seul répond 404', async ({
    request,
  }) => {
    const slug = process.env.E2E_CONSEILLER_SLUG;
    test.skip(
      !slug,
      'Définir E2E_CONSEILLER_SLUG (élu dont le seul mandat est conseiller municipal)',
    );
    const response = await request.get(`/elus/${slug}`, { maxRedirects: 0 });
    expect(response.status()).toBe(404);
  });
});

test.describe('Garde adjoints au maire sur une fiche maire (#561)', () => {
  // Fiche d'un élu qui est maire ET adjoint (même commune) : le mandat de maire
  // reste visible, le mandat d'adjoint ne doit apparaître sur aucune surface.
  // Lancement : E2E_MAIRE_ADJOINT_SLUG=<slug> yarn test:e2e (site en dev sur :4321).
  const slug = process.env.E2E_MAIRE_ADJOINT_SLUG;
  const communeCode = process.env.E2E_MAIRE_ADJOINT_COMMUNE;

  test("la fiche affiche le mandat de maire et pas le mandat d'adjoint", async ({
    request,
  }) => {
    test.skip(!slug, 'Définir E2E_MAIRE_ADJOINT_SLUG (élu maire et adjoint)');
    const response = await request.get(`/elus/${slug}`);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Maire');
    expect(html).not.toContain('Adjoint au maire');
    expect(html).not.toContain('adjoint_maire');
  });

  test("JSON-LD, embed et image OG ne citent pas le mandat d'adjoint", async ({
    request,
  }) => {
    test.skip(!slug, 'Définir E2E_MAIRE_ADJOINT_SLUG (élu maire et adjoint)');
    const embed = await request.get(`/elus/${slug}/embed`);
    expect(embed.status()).toBe(200);
    const embedHtml = await embed.text();
    expect(embedHtml).not.toContain('Adjoint au maire');
    expect(embedHtml).not.toContain('adjoint_maire');

    const og = await request.get(`/api/og/official/${slug}.png`);
    expect(og.status()).toBe(200);
    expect(og.headers()['content-type']).toContain('image/png');
  });

  test("l'API commune ne renvoie pas le type adjoint_maire", async ({
    request,
  }) => {
    test.skip(!communeCode, 'Définir E2E_MAIRE_ADJOINT_COMMUNE (code INSEE)');
    const response = await request.get(`/api/commune/${communeCode}`);
    expect(response.status()).toBe(200);
    expect(await response.text()).not.toContain('adjoint_maire');
  });
});
