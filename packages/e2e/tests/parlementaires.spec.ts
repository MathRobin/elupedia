import { test, expect, type Page } from '../fixtures/test.js';

// Pages /deputes, /senateurs, /eurodeputes (#554) : une liste de liens HTML
// rendus côté serveur, un lien par élu en mandat, et des liens d'entrée depuis
// l'accueil et le pied de page. Pagination de /elus suivie sans JavaScript,
// canoniques de l'annuaire, et présence des pages publiques dans le sitemap.
//
// Pourquoi pas 577 en dur : le nombre d'élus dépend des données. La base compte
// les mandats en cours sans sièges vides : 565 députés en production, 565
// circonscriptions distinctes ; l'écart avec 577 vient des sièges sans député en
// base, pas de la requête. Le test exige donc un plancher documenté, et il
// vérifie la cohérence : liens bruts = liens distincts = total annoncé.
// Plancher : 500 députés, 300 sénateurs (348 attendus, 350 en base), 70
// eurodéputés (81 attendus et en base).

const FLOORS = { deputes: 500, senateurs: 300, eurodeputes: 70 } as const;

/** Ancres brutes vers une fiche, dans les sections de la liste (un lien par élu attendu). */
async function ancresDeLaListe(page: Page): Promise<string[]> {
  return page
    .locator('section[aria-labelledby] a[href^="/elus/"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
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
    test(`contient un lien par élu en mandat, sans doublon (plancher ${plancher})`, async ({
      page,
    }) => {
      const response = await page.goto(`/${slug}`);
      expect(response?.status()).toBe(200);
      await expect(
        page.getByRole('heading', { level: 1, name: title }),
      ).toBeVisible();

      const brutes = await ancresDeLaListe(page);
      const distinctes = new Set(brutes).size;
      // Un élu rendu deux fois ferait écart entre liens bruts et liens distincts.
      expect(brutes.length).toBe(distinctes);
      expect(brutes.length).toBeGreaterThanOrEqual(plancher);
      // Le total annoncé est celui des liens : aucun élu oublié.
      expect(await totalAnnonce(page)).toBe(brutes.length);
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

test.describe('Sitemap statique', () => {
  test('liste les pages de liste publiques, dont /gouvernement', async ({
    page,
  }) => {
    const response = await page.request.get('/sitemap-static.xml');
    expect(response.status()).toBe(200);
    const xml = await response.text();
    for (const path of [
      '/gouvernement',
      '/deputes',
      '/senateurs',
      '/eurodeputes',
    ]) {
      expect(xml).toContain(`<loc>https://www.elupedia.fr${path}</loc>`);
    }
  });

  test('/gouvernement répond 200', async ({ page }) => {
    const response = await page.goto('/gouvernement');
    expect(response?.status()).toBe(200);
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
      .getByRole('link', { name: 'Suivants' });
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

    // Sans pile, le lien arrière s'appelle « Première page » et mène à la première page.
    const retour = page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', { name: 'Première page' });
    await expect(retour).toBeVisible();
    await retour.click();
    await expect(page).toHaveURL(/\/elus\?type=depute$/);
    expect(
      await page.locator('a[href^="/elus/"]').first().getAttribute('href'),
    ).toBe(premiere);
  });

  test('page 2 sans filtre : canonique sur elle-même', async ({ page }) => {
    await page.goto('/elus');
    await page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', { name: 'Suivants' })
      .click();
    await expect(page).toHaveURL(/apres=/);
    const canonique = await page
      .locator('link[rel="canonical"]')
      .getAttribute('href');
    expect(canonique).toMatch(/^https:\/\/www\.elupedia\.fr\/elus\?apres=/);
  });

  test('page filtrée : canonique sur /elus', async ({ page }) => {
    await page.goto('/elus?type=depute');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.elupedia.fr/elus',
    );
  });

  test('page 2 filtrée : canonique sur /elus', async ({ page }) => {
    await page.goto('/elus?type=depute');
    await page
      .getByRole('navigation', { name: 'Pagination' })
      .getByRole('link', { name: 'Suivants' })
      .click();
    await expect(page).toHaveURL(/apres=/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.elupedia.fr/elus',
    );
  });
});
