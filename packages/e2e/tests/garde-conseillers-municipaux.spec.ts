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

  test('le sitemap des élus répond avec des URLs', async ({ request }) => {
    const response = await request.get('/sitemap-elus.xml');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('<urlset');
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
