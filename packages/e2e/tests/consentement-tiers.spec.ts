// Tiers et consentement (#540) : aucune requête vers une autre origine sans
// choix, mesure d'audience (Vercel Analytics) soumise au bandeau tarteaucitron,
// et polices / icônes auto-hébergées réellement rendues.
//
// Liste blanche des requêtes hors origine, volontairement étroite :
// - les images (photos d'élus, illustrations Wikimedia Commons) : contenu
//   servi depuis sa source, hors périmètre de #540 (voir docs/ARCHITECTURE.md) ;
// - l'iframe Bursae (budget des communes) : recensée, à trancher par Mathieu.
// Tout le reste (scripts, feuilles de style, polices, fetch, autres iframes)
// fait échouer le test.
// Pas de fixture partagée : ces tests partent d'un contexte vierge, sans choix posé.
import { test, expect, type Page, type Request } from '@playwright/test';

const ELU_PATH = '/elus/francoise-rossignol';
// Mesure d'audience : `/_vercel/insights/script.js` en production (même
// origine), `va.vercel-scripts.com` en développement (astro dev).
const ANALYTICS_URL = /\/_vercel\/insights\/script\.js|va\.vercel-scripts\.com/;
const PAGES_WITHOUT_CHOICE = ['/', ELU_PATH, '/elus', `${ELU_PATH}/embed`];

function isAllowedCrossOrigin(request: Request): boolean {
  if (request.resourceType() === 'image') return true;
  return (
    request.resourceType() === 'document' && /bursae\.fr/.test(request.url())
  );
}

function recordRequests(
  page: Page,
  siteOrigin: string,
): { foreign: string[]; analytics: string[] } {
  const seen = { foreign: [] as string[], analytics: [] as string[] };
  page.on('request', (request) => {
    if (ANALYTICS_URL.test(request.url())) seen.analytics.push(request.url());
    if (
      new URL(request.url()).origin !== siteOrigin &&
      !isAllowedCrossOrigin(request)
    ) {
      seen.foreign.push(`${request.resourceType()} ${request.url()}`);
    }
  });
  return seen;
}

test.describe('Sans aucun choix (#540)', () => {
  for (const path of PAGES_WITHOUT_CHOICE) {
    test(`aucune requête hors origine ni mesure d'audience sur ${path}`, async ({
      page,
      baseURL,
    }) => {
      const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
      const seen = recordRequests(page, siteOrigin);

      await page.goto(path);
      await page.waitForLoadState('networkidle');

      expect(seen.foreign, 'requêtes vers une autre origine').toEqual([]);
      expect(seen.analytics, "mesure d'audience chargée sans accord").toEqual(
        [],
      );
    });
  }
});

test.describe('Parcours de consentement (#540)', () => {
  // Attend que tarteaucitron ait écrit le choix (cookie `tarteaucitron`), avant
  // toute navigation : sinon le test pourrait passer ou échouer pour de mauvaises raisons.
  async function waitForChoice(
    page: Page,
    service: 'true' | 'false',
  ): Promise<void> {
    await expect
      .poll(async () => {
        const cookies = await page.context().cookies();
        return cookies.find((c) => c.name === 'tarteaucitron')?.value ?? '';
      })
      .toContain(`!vercelanalytics=${service}`);
  }

  test("refuser : aucune mesure d'audience, y compris sur les pages suivantes", async ({
    page,
    baseURL,
  }) => {
    const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page
      .getByRole('button', { name: /Tout refuser/ })
      .first()
      .click();
    await waitForChoice(page, 'false');

    const seen = recordRequests(page, siteOrigin);
    await page.goto('/elus');
    await page.waitForLoadState('networkidle');
    await page.goto(ELU_PATH);
    await page.waitForLoadState('networkidle');

    expect(seen.analytics).toEqual([]);
  });

  test("accepter : la mesure d'audience se charge, et le choix dure un an", async ({
    page,
    context,
    baseURL,
  }) => {
    const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page
      .getByRole('button', { name: /Tout accepter/ })
      .first()
      .click();
    await waitForChoice(page, 'true');

    const seen = recordRequests(page, siteOrigin);
    await page.goto('/elus');
    await page.waitForLoadState('networkidle');

    expect(seen.analytics.length).toBeGreaterThan(0);
    // Hors mesure d'audience, rien d'autre hors origine (la mesure est, en
    // développement, servie par va.vercel-scripts.com).
    expect(seen.foreign.filter((u) => !/vercel-scripts/.test(u))).toEqual([]);

    const cookie = (await context.cookies()).find(
      (c) => c.name === 'tarteaucitron',
    );
    expect(cookie, 'cookie de choix').toBeDefined();
    const days = ((cookie?.expires ?? 0) * 1000 - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(360);
    expect(days).toBeLessThan(370);
  });

  test("retirer son accord depuis l'icône : plus de chargement à la page suivante", async ({
    page,
    baseURL,
  }) => {
    const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page
      .getByRole('button', { name: /Tout accepter/ })
      .first()
      .click();
    await waitForChoice(page, 'true');

    // Contrôle positif : avec l'accord, la mesure se charge.
    const before = recordRequests(page, siteOrigin);
    await page.goto('/elus');
    await page.waitForLoadState('networkidle');
    expect(before.analytics.length).toBeGreaterThan(0);

    // Retrait via l'icône tarteaucitron, puis « Tout refuser » dans le panneau.
    await page
      .getByRole('button', { name: /^Cookies/ })
      .first()
      .click();
    await page
      .getByRole('button', { name: /Tout refuser/ })
      .first()
      .click();
    await waitForChoice(page, 'false');

    const after = recordRequests(page, siteOrigin);
    await page.goto(ELU_PATH);
    await page.waitForLoadState('networkidle');

    expect(after.analytics).toEqual([]);
  });
});

test.describe('Polices et icônes auto-hébergées (#540)', () => {
  test("Inter est chargée depuis l'origine du site et rendue", async ({
    page,
    baseURL,
  }) => {
    const siteOrigin = new URL(baseURL ?? 'http://localhost:4321').origin;
    const fontUrls: string[] = [];
    page.on('response', (response) => {
      if (/\.woff2?($|\?)/.test(response.url())) fontUrls.push(response.url());
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const interStatus = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts]
        .filter((f) => f.family.includes('Inter'))
        .map((f) => f.status);
    });
    expect(interStatus).toContain('loaded');
    expect(fontUrls.length).toBeGreaterThan(0);
    for (const url of fontUrls) {
      expect(new URL(url).origin, url).toBe(siteOrigin);
    }
  });

  test('une icône Font Awesome est rendue avec son glyphe', async ({
    page,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const icon = page.locator('footer i.fa-solid').first();
    await expect(icon).toBeAttached();
    const rendered = await icon.evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      return {
        family: getComputedStyle(el).fontFamily,
        content: style.content,
        loaded: document.fonts.check('900 16px "Font Awesome 6 Free"'),
      };
    });
    expect(rendered.family).toContain('Font Awesome 6 Free');
    expect(rendered.content).not.toMatch(/^(none|normal|"")$/);
    expect(rendered.loaded).toBe(true);
  });
});
