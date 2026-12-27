import { test, expect, type Page } from '../fixtures/test.js';

// Pages /deputes, /senateurs, /eurodeputes (#554) : une liste de liens HTML
// rendus côté serveur, un lien par élu en mandat, et des liens d'entrée depuis
// l'accueil et le pied de page. Pagination de /elus suivie sans JavaScript.
//
// Le nombre d'élus dépend de la base. Le test ne fige donc pas 577 : il exige un
// plancher documenté (sièges vacants et base de dev compris) et il vérifie que le
// nombre de liens distincts vers une fiche est égal au total annoncé par la page.
// Plancher : 500 députés (577 attendus en production, 565 sur la base de dev au
// moment du ticket), 300 sénateurs (348 attendus), 70 eurodéputés (81 attendus).

const FLOORS = { deputes: 500, senateurs: 300, eurodeputes: 70 } as const;

/** Liens vers fiches distincts de la page, hors doublons (un élu, une fois). */
async function fichesDistinctes(page: Page): Promise<string[]> {
  const hrefs = await page
    .locator('section[aria-labelledby] a[href^="/elus/"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  return [...new Set(hrefs)];
}

/** Total annoncé par la page (« 565 députés en mandat. »). */
async function totalAnnonce(page: Page): Promise<number> {
  const texte = await page
    .getByText(/en mandat\.$/)
    .first()
    .innerText();
  // Chiffres groupés par espaces (y compris insécables) : on retire tout blanc.
  const chiffres = texte.match(/^\d[\d\s]*/)?.[0] ?? '';
  return Number(chiffres.replace(/\s/g, ''));
}

for (const [slug, title, plancher] of [
  ['deputes', 'Députés', FLOORS.deputes],
  ['senateurs', 'Sénateurs', FLOORS.senateurs],
  ['eurodeputes', 'Eurodéputés', FLOORS.eurodeputes],
] as const) {
  test.describe(`Page /${slug}`, () => {
    test(`contient un lien distinct vers chaque élu en mandat (plancher ${plancher})`, async ({
      page,
    }) => {
      const response = await page.goto(`/${slug}`);
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { level: 1, name: title }),
      ).toBeVisible();

      const liens = await fichesDistinctes(page);
      expect(liens.length).toBeGreaterThanOrEqual(plancher);
      // Le total annoncé par la page est celui des fiches distinctes : aucun élu
      // oublié, aucun élu en double (un lien par élu, une seule fois).
      expect(await totalAnnonce(page)).toBe(liens.length);
    });

    test("a un titre et une meta description propres, une URL canonique et un fil d'Ariane", async ({
      page,
    }) => {
      await page.goto(`/${slug}`);
      await expect(page).toHaveTitle(new RegExp(`^${title} — Elupedia`));
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        'content',
        /.+/,
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        `https://www.elupedia.fr/${slug}`,
      );
      await expect(
        page.getByRole('navigation', { name: "Fil d'Ariane" }),
      ).toBeVisible();
    });
  });
}

test.describe('Entrées vers les pages parlementaires', () => {
  test("la page d'accueil et le pied de page mènent aux trois pages", async ({
    page,
  }) => {
    await page.goto('/');
    for (const href of ['/deputes', '/senateurs', '/eurodeputes']) {
      await expect(page.locator(`a[href="${href}"]`).first()).toBeAttached();
    }
    const pied = page.locator('footer');
    for (const href of ['/deputes', '/senateurs', '/eurodeputes']) {
      await expect(pied.locator(`a[href="${href}"]`)).toBeVisible();
    }
  });
});

test.describe('Pagination de /elus sans JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('page 1 vers page 2 puis retour, filtre conservé', async ({ page }) => {
    // Filtre « députés seulement » : il doit survivre aux liens de pagination.
    await page.goto('/elus?type=depute');
    const premiere = await page
      .locator('a[href^="/elus/"]')
      .first()
      .getAttribute('href');

    const suivants = page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', {
        name: /Suivants/,
      });
    await expect(suivants).toBeVisible();
    const hrefSuivant = await suivants.getAttribute('href');
    expect(hrefSuivant).toContain('type=depute');
    expect(hrefSuivant).toContain('apres=');

    await suivants.click();
    await expect(page).toHaveURL(/type=depute.*apres=|apres=.*type=depute/);
    const deuxieme = await page
      .locator('a[href^="/elus/"]')
      .first()
      .getAttribute('href');
    expect(deuxieme).not.toBe(premiere);

    // La page 2 garde le filtre dans ses liens, et « Précédents » ramène à la page 1.
    const precedents = page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', {
        name: /Précédents/,
      });
    await expect(precedents).toBeVisible();
    await precedents.click();
    await expect(page).toHaveURL(/\/elus\?type=depute$/);
    expect(
      await page.locator('a[href^="/elus/"]').first().getAttribute('href'),
    ).toBe(premiere);
  });

  test('la page 2 déclare sa propre canonique (curseur conservé, filtres absents)', async ({
    page,
  }) => {
    await page.goto('/elus');
    const suivants = page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', {
        name: /Suivants/,
      });
    await suivants.click();
    await expect(page).toHaveURL(/apres=/);
    const canonique = await page
      .locator('link[rel="canonical"]')
      .getAttribute('href');
    expect(canonique).toMatch(/^https:\/\/www\.elupedia\.fr\/elus\?apres=/);
  });
});
