/**
 * Tiers et consentement (#540) : aucune requête vers un tiers sans accord,
 * mesure d'audience (Vercel Analytics) et budget Bursae soumis au bandeau
 * tarteaucitron, polices et icônes auto-hébergées réellement rendues.
 *
 * Exception écrite (voir `donnees-personnelles.astro`) : les photos d'élus et
 * illustrations sont chargées sans accord, depuis les origines listées dans
 * ALLOWED_IMAGE_ORIGINS. Seules les requêtes de type `image` sont admises vers
 * ces origines ; toute autre requête tierce fait échouer le test.
 * - Stockage de photos du projet : hôte `elupedia-media-…s3…amazonaws.com`. Le
 *   site ne porte pas de constante d'origine (l'URL vient de la base) : le test
 *   compare donc sur ce motif de nom d'hôte, et non sur un identifiant de compte.
 * - Assemblée nationale, Sénat, Parlement européen (`mepphoto`, voir
 *   packages/ingest/src/upsert/meps.ts), Wikimedia Commons.
 * Non couvert : les sites des communes (origines non énumérables). Les pages
 * testées ci-dessous n'en affichent pas ; une page qui en afficherait fera
 * échouer le test, à traiter alors explicitement.
 *
 * Bursae (budget communal, site tiers) n'est admis nulle part sans accord.
 * Le test Bursae ne tourne que si E2E_BURSAE_MAIRE_SLUG est posée (slug d'une
 * fiche de maire avec budget, ex. `thomas-cazenave-1`) et si Bursae répond :
 *   E2E_BURSAE_MAIRE_SLUG=thomas-cazenave-1 yarn --cwd packages/e2e test:e2e consentement-tiers
 * Sans Bursae joignable, le test est sauté et le parcours après accord n'est
 * pas constaté.
 *
 * Commande de la CI : `npx playwright test visual consentement-tiers --grep @cle`
 * (voir `.github/workflows/ci.yml`). Les tests @cle n'ont besoin d'aucune fiche
 * précise ; le test Bursae n'est pas tagué.
 */
import { test, expect, type Page, type Request } from '@playwright/test';

const ELU_PATH = '/elus/francoise-rossignol';
const BURSAE_MAIRE_SLUG = process.env.E2E_BURSAE_MAIRE_SLUG;
// Origine exacte de la page Bursae (forme canonique, voir lib/bursae.ts).
const BURSAE_PAGE_ORIGIN = 'https://bursae.fr';

// Mesure d'audience : `/_vercel/insights/script.js` en production (même
// origine), `va.vercel-scripts.com` en développement (astro dev).
const ANALYTICS_URL = /\/_vercel\/insights\/script\.js|va\.vercel-scripts\.com/;
const PAGES_WITHOUT_CHOICE = ['/', ELU_PATH, '/elus', `${ELU_PATH}/embed`];

// Origines d'images admises (exception écrite, voir en-tête).
const ALLOWED_IMAGE_ORIGINS = new Set([
  // Assemblée nationale (photos d'élus, `officials.photo_url`).
  'https://www.assemblee-nationale.fr',
  'https://www2.assemblee-nationale.fr',
  // Sénat (photos d'élus, `officials.photo_url`).
  'https://www.senat.fr',
  // Parlement européen (photos d'eurodéputés, `mepphoto`).
  'https://www.europarl.europa.eu',
  // Wikimedia Commons (illustrations des fiches).
  'https://upload.wikimedia.org',
]);

// Stockage de photos du projet : copie de `officials.s3_photo_url`. Motif sur
// le nom d'hôte (préfixe du bucket + suffixe `.s3.<région>.amazonaws.com`).
const PROJECT_PHOTO_HOST =
  /^elupedia-media-.+\.s3\.[a-z0-9-]+\.amazonaws\.com$/;

function isAllowedImageRequest(request: Request): boolean {
  if (request.resourceType() !== 'image') return false;
  const url = new URL(request.url());
  if (ALLOWED_IMAGE_ORIGINS.has(url.origin)) return true;
  return PROJECT_PHOTO_HOST.test(url.hostname);
}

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
    const url = new URL(request.url());
    if (ANALYTICS_URL.test(request.url())) seen.analytics.push(request.url());
    if (url.origin !== siteOrigin) {
      seen.origins.add(url.origin);
      if (!isAllowedImageRequest(request)) {
        seen.foreign.push(`${request.resourceType()} ${request.url()}`);
      }
    }
  });
  return seen;
}

function siteOriginOf(baseURL: string | undefined): string {
  return new URL(baseURL ?? 'http://localhost:4321').origin;
}

// Attend que tarteaucitron ait écrit le choix (cookie `tarteaucitron`, format
// `!<service>=<true|false>`), avant toute navigation.
async function waitForChoice(
  page: Page,
  service: string,
  value: 'true' | 'false',
): Promise<void> {
  await expect
    .poll(async () => {
      const cookies = await page.context().cookies();
      return cookies.find((c) => c.name === 'tarteaucitron')?.value ?? '';
    })
    .toContain(`!${service}=${value}`);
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
      await waitForChoice(page, 'vercelanalytics', 'false');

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
      await waitForChoice(page, 'vercelanalytics', 'true');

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
      await waitForChoice(page, 'vercelanalytics', 'true');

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
      await waitForChoice(page, 'vercelanalytics', 'false');

      const after = recordRequests(page, siteOriginOf(baseURL));
      await page.goto(ELU_PATH);
      await page.waitForLoadState('networkidle');

      expect(after.analytics).toEqual([]);
    },
  );

  test(
    'le panneau liste les deux services en français, et les deux boutons globaux pèsent pareil (@cle)',
    { tag: '@cle' },
    async ({ page }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      // Boutons globaux du bandeau (page sans choix) : même poids visuel.
      const weights = await Promise.all(
        [/Tout refuser/, /Tout accepter/].map((name) =>
          page
            .getByRole('button', { name })
            .first()
            .evaluate((el) => {
              const style = getComputedStyle(el);
              return {
                weight: style.fontWeight,
                size: style.fontSize,
                background: style.backgroundColor,
              };
            }),
        ),
      );
      expect(weights[0]).toEqual(weights[1]);

      await page
        .getByRole('button', { name: /^Cookies/ })
        .first()
        .click();

      // Libellés de service : titres de ligne du panneau (la description est
      // repliée par défaut, présente dans le DOM).
      const services = page.locator('#tarteaucitronServices .tarteaucitronH3');
      await expect(
        services.filter({ hasText: 'Vercel Analytics' }),
      ).toHaveCount(1);
      await expect(
        services.filter({ hasText: 'Budget communal (Bursae)' }),
      ).toHaveCount(1);
      await expect(page.locator('#tarteaucitronServices')).toContainText(
        'Chargée seulement avec votre accord',
      );
      await expect(page.locator('#tarteaucitronServices')).toContainText(
        'Budget de la commune, fourni par Bursae',
      );
    },
  );
});

test.describe('Service Bursae dans le bandeau (#540)', () => {
  // Le bouton « Afficher le budget » de la fiche accorde ce service par
  // `respond(<élément #bursaeAllowed du panneau>, true)`. Ce test vérifie ce
  // mécanisme sans fiche ni Bursae : l'élément existe, l'accord est enregistré
  // et le refus aussi.
  test(
    "le service bursae existe dans le panneau et s'accorde ou se refuse (@cle)",
    { tag: '@cle' },
    async ({ page, context }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page
        .getByRole('button', { name: /^Cookies/ })
        .first()
        .click();

      await expect(page.locator('#bursaeAllowed')).toHaveCount(1);
      await page.evaluate(() => {
        const el = document.getElementById('bursaeAllowed');
        if (el && window.tarteaucitron)
          window.tarteaucitron.userInterface.respond(el, true);
      });
      await waitForChoice(page, 'bursae', 'true');
      const cookie = (await context.cookies()).find(
        (c) => c.name === 'tarteaucitron',
      );
      expect(cookie?.value).toContain('!bursae=true');

      await page.evaluate(() => {
        const el = document.getElementById('bursaeAllowed');
        if (el && window.tarteaucitron)
          window.tarteaucitron.userInterface.respond(el, false);
      });
      await waitForChoice(page, 'bursae', 'false');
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

// Bursae répond-il ? Sans réponse, la fiche n'affiche ni emplacement ni budget :
// le test est alors sauté, pas réussi à vide.
async function bursaeReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${BURSAE_PAGE_ORIGIN}/`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(10_000),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

test.describe('Budget Bursae derrière le consentement (#540)', () => {
  test.skip(
    !BURSAE_MAIRE_SLUG,
    'définir E2E_BURSAE_MAIRE_SLUG (fiche de maire avec budget Bursae)',
  );
  test.beforeAll(async () => {
    test.skip(
      !(await bursaeReachable()),
      'Bursae injoignable ou en panne : parcours après accord non constatable',
    );
  });

  test('sans choix : aucune requête vers Bursae, emplacement avec bouton et lien', async ({
    page,
    baseURL,
  }) => {
    const seen = recordRequests(page, siteOriginOf(baseURL));
    await page.goto(`/elus/${BURSAE_MAIRE_SLUG}`);
    await page.waitForLoadState('networkidle');

    expect(seen.foreign, 'requête vers une origine non admise').toEqual([]);
    expect(
      [...seen.origins].filter((o) => o.includes('bursae')),
      'requête vers Bursae sans accord',
    ).toEqual([]);
    await expect(page.locator('iframe[src*="bursae"]')).toHaveCount(0);

    await expect(
      page.getByRole('button', { name: 'Afficher le budget' }),
    ).toBeVisible();
    const link = page.getByRole('link', {
      name: /Voir la fiche de la commune sur/,
    });
    await expect(link).toHaveAttribute(
      'href',
      new RegExp(`^${BURSAE_PAGE_ORIGIN}`),
    );
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  });

  test("après accord (bouton) : l'iframe est présente, d'origine Bursae exacte", async ({
    page,
    baseURL,
  }) => {
    await page.goto(`/elus/${BURSAE_MAIRE_SLUG}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Afficher le budget' }).click();
    await waitForChoice(page, 'bursae', 'true');

    const iframe = page.locator('iframe[src*="bursae"]');
    await expect(iframe).toHaveCount(1);
    const src = (await iframe.getAttribute('src')) ?? '';
    expect(new URL(src).origin).toBe(BURSAE_PAGE_ORIGIN);
    expect(await iframe.getAttribute('title')).toBeTruthy();
    expect(siteOriginOf(baseURL)).not.toBe(BURSAE_PAGE_ORIGIN);
  });

  test("après refus global : pas d'iframe, pas de requête vers Bursae", async ({
    page,
    baseURL,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page
      .getByRole('button', { name: /Tout refuser/ })
      .first()
      .click();
    await waitForChoice(page, 'bursae', 'false');

    const seen = recordRequests(page, siteOriginOf(baseURL));
    await page.goto(`/elus/${BURSAE_MAIRE_SLUG}`);
    await page.waitForLoadState('networkidle');

    await expect(page.locator('iframe[src*="bursae"]')).toHaveCount(0);
    expect([...seen.origins].filter((o) => o.includes('bursae'))).toEqual([]);
    await expect(
      page.getByRole('button', { name: 'Afficher le budget' }),
    ).toBeVisible();
  });
});
