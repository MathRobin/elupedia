/**
 * Tiers et consentement (#540) : aucune requête vers une origine tierce sans
 * choix, mesure d'audience (Vercel Analytics) soumise au bandeau tarteaucitron,
 * et polices / icônes auto-hébergées réellement rendues.
 *
 * Liste blanche des origines hors site, nommées ci-dessous. Toute autre origine
 * fait échouer le test, image comprise. Elle couvre seulement les contenus
 * décrits dans `donnees-personnelles.astro` :
 * - photos d'élus servies par le bucket S3 du projet (copie de `s3_photo_url`) ;
 * - photos d'élus restées chez leur source : Assemblée nationale, Sénat ;
 * - illustrations des adresses : Wikimedia Commons (`upload.wikimedia.org`).
 * Bursae (budget des communes) n'est PAS dans la liste : son iframe est
 * testée à part (describe « Bursae »), avec sa décision en attente.
 *
 * Commande de la CI : `npx playwright test visual consentement-tiers --grep @cle`
 * (voir `.github/workflows/ci.yml`). Les tests tagués `@cle` n'ont besoin que
 * de la page d'accueil, des pages du site et de la base de la CI.
 *
 * Test Bursae (décision en attente sur #540, retrait / consentement / exception
 * à trancher par Mathieu) : lancé seulement si la variable d'environnement
 * `E2E_BURSAE_MAIRE_SLUG` est posée, avec le slug d'une fiche de maire dont la
 * commune a un budget Bursae affiché (ex. `thomas-cazenave-1`, Bordeaux) :
 *   E2E_BURSAE_MAIRE_SLUG=thomas-cazenave-1 yarn --cwd packages/e2e test:e2e consentement-tiers
 */
import { test, expect, type Page, type Request } from '@playwright/test';

const ELU_PATH = '/elus/francoise-rossignol';
const BURSAE_MAIRE_SLUG = process.env.E2E_BURSAE_MAIRE_SLUG;

// Mesure d'audience : `/_vercel/insights/script.js` en production (même
// origine), `va.vercel-scripts.com` en développement (astro dev).
const ANALYTICS_URL = /\/_vercel\/insights\/script\.js|va\.vercel-scripts\.com/;
const PAGES_WITHOUT_CHOICE = ['/', ELU_PATH, '/elus', `${ELU_PATH}/embed`];

// Origines tierces admises, nommées. Ajouter ici exige une raison écrite dans
// `donnees-personnelles.astro` (la liste des tiers du site).
const ALLOWED_THIRD_PARTY_ORIGINS = new Set([
  // Bucket S3 du projet : copie des photos d'élus (`officials.s3_photo_url`).
  'https://elupedia-media-244924578897-eu-west-3-an.s3.eu-west-3.amazonaws.com',
  // Photos d'élus restées chez leur source (`officials.photo_url`).
  'https://www.assemblee-nationale.fr',
  'https://www2.assemblee-nationale.fr',
  'https://www.senat.fr',
  // Illustrations des adresses (Wikimedia Commons).
  'https://upload.wikimedia.org',
  // Domaine propre du projet : favicon en URL absolue de l'intégration
  // (`embed.astro`, affichée dans un iframe chez des tiers). Ce n'est pas un
  // tiers, mais ce n'est pas l'origine du site servi pendant le test.
  'https://www.elupedia.fr',
]);

function recordRequests(
  page: Page,
  siteOrigin: string,
): { foreign: string[]; analytics: string[]; origins: Set<string> } {
  const seen = {
    foreign: [] as string[],
    analytics: [] as string[],
    origins: new Set<string>(),
  };
  page.on('request', (request: Request) => {
    const origin = new URL(request.url()).origin;
    if (ANALYTICS_URL.test(request.url())) seen.analytics.push(request.url());
    if (origin !== siteOrigin) {
      seen.origins.add(origin);
      if (!ALLOWED_THIRD_PARTY_ORIGINS.has(origin)) {
        seen.foreign.push(`${request.resourceType()} ${request.url()}`);
      }
    }
  });
  return seen;
}

function siteOriginOf(baseURL: string | undefined): string {
  return new URL(baseURL ?? 'http://localhost:4321').origin;
}

test.describe('Sans aucun choix (#540)', () => {
  for (const path of PAGES_WITHOUT_CHOICE) {
    test(`aucune origine tierce non admise ni mesure d'audience sur ${path}`, async ({
      page,
      baseURL,
    }) => {
      const seen = recordRequests(page, siteOriginOf(baseURL));

      await page.goto(path);
      await page.waitForLoadState('networkidle');

      expect(seen.foreign, 'requêtes vers une origine non admise').toEqual([]);
      expect(seen.analytics, "mesure d'audience chargée sans accord").toEqual(
        [],
      );
    });
  }

  test(
    "accueil : aucune origine tierce, mesure d'audience absente (@cle)",
    { tag: '@cle' },
    async ({ page, baseURL }) => {
      const seen = recordRequests(page, siteOriginOf(baseURL));

      await page.goto('/');
      await page.waitForLoadState('networkidle');

      expect(seen.foreign).toEqual([]);
      expect(seen.analytics).toEqual([]);
    },
  );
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

  test(
    "refuser : aucune mesure d'audience, y compris sur les pages suivantes (@cle)",
    { tag: '@cle' },
    async ({ page, baseURL }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page
        .getByRole('button', { name: /Tout refuser/ })
        .first()
        .click();
      await waitForChoice(page, 'false');

      const seen = recordRequests(page, siteOriginOf(baseURL));
      await page.goto('/elus');
      await page.waitForLoadState('networkidle');
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      expect(seen.analytics).toEqual([]);
    },
  );

  test(
    "accepter : la mesure d'audience se charge, et le choix dure un an (@cle)",
    { tag: '@cle' },
    async ({ page, context, baseURL }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page
        .getByRole('button', { name: /Tout accepter/ })
        .first()
        .click();
      await waitForChoice(page, 'true');

      const seen = recordRequests(page, siteOriginOf(baseURL));
      await page.goto('/elus');
      await page.waitForLoadState('networkidle');

      expect(seen.analytics.length).toBeGreaterThan(0);
      // En développement, la mesure est servie par va.vercel-scripts.com : seule
      // exception hors liste, et seulement après accord.
      expect(seen.foreign.filter((u) => !/vercel-scripts/.test(u))).toEqual([]);

      const cookie = (await context.cookies()).find(
        (c) => c.name === 'tarteaucitron',
      );
      expect(cookie, 'cookie de choix').toBeDefined();
      const days = ((cookie?.expires ?? 0) * 1000 - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(360);
      expect(days).toBeLessThan(370);
    },
  );

  test(
    "retirer son accord depuis l'icône : plus de chargement à la page suivante (@cle)",
    { tag: '@cle' },
    async ({ page, baseURL }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page
        .getByRole('button', { name: /Tout accepter/ })
        .first()
        .click();
      await waitForChoice(page, 'true');

      // Contrôle positif : avec l'accord, la mesure se charge.
      const before = recordRequests(page, siteOriginOf(baseURL));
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

      const after = recordRequests(page, siteOriginOf(baseURL));
      await page.goto(ELU_PATH);
      await page.waitForLoadState('networkidle');

      expect(after.analytics).toEqual([]);
    },
  );
});

test.describe('Polices et icônes auto-hébergées (#540)', () => {
  test(
    "Inter est chargée depuis l'origine du site et rendue (@cle)",
    { tag: '@cle' },
    async ({ page, baseURL }) => {
      const siteOrigin = siteOriginOf(baseURL);
      const fontUrls: string[] = [];
      page.on('response', (response) => {
        if (/\.woff2?($|\?)/.test(response.url()))
          fontUrls.push(response.url());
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
    },
  );

  test(
    'une icône Font Awesome est rendue avec son glyphe (@cle)',
    { tag: '@cle' },
    async ({ page }) => {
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
    },
  );
});

// Bursae répond-il ? Sans réponse, la fiche n'affiche pas d'iframe : l'état
// ne peut pas être constaté, le test est alors sauté (et non réussi à vide).
async function bursaeReachable(): Promise<boolean> {
  try {
    const res = await fetch('https://www.bursae.fr/', {
      method: 'HEAD',
      signal: AbortSignal.timeout(10_000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

test.describe('Bursae : état actuel, décision en attente (#540)', () => {
  // Décision (retrait, consentement ou exception) à trancher par Mathieu : ce
  // test constate l'état actuel. Quand la décision sera prise, mettre à jour ce
  // test avec elle (il ne doit pas rester une tolérance générale).
  test.skip(
    !BURSAE_MAIRE_SLUG,
    'définir E2E_BURSAE_MAIRE_SLUG (fiche de maire avec budget Bursae)',
  );
  test.beforeAll(async () => {
    test.skip(
      !(await bursaeReachable()),
      'Bursae injoignable ou en panne : iframe non constatable',
    );
  });

  test("l'iframe Bursae est la seule origine hors images et hors liste", async ({
    page,
    baseURL,
  }) => {
    const seen = recordRequests(page, siteOriginOf(baseURL));
    await page.goto(`/elus/${BURSAE_MAIRE_SLUG}`);
    await page.waitForLoadState('networkidle');

    const iframe = page.locator('iframe[src*="bursae"]');
    await expect(iframe).toHaveCount(1);
    const src = await iframe.getAttribute('src');
    expect(new URL(src ?? '').origin).toMatch(/^https:\/\/(www\.)?bursae\.fr$/);

    // Seule exception hors liste : l'origine Bursae de l'iframe.
    const bursaeOrigins = [...seen.origins].filter((o) => o.includes('bursae'));
    expect(bursaeOrigins.length).toBe(1);
    expect(seen.foreign.filter((u) => !u.includes('bursae'))).toEqual([]);
  });
});
