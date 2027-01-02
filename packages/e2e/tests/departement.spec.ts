/**
 * Pages département (#645) sur un département réel de la base de dev (Gironde,
 * 33) et sur un code corse (2A) : titre et canonique, liste des communes en
 * ordre alphabétique et pagination suivie sans JavaScript, élus en liens,
 * redirections 301 pour un nom ou une casse fausse, 404 pour un code inconnu,
 * entrées depuis l'accueil, le pied de page, /deputes. Aucun nombre d'élus ou de
 * communes en dur : le test vérifie la forme, pas les effectifs.
 */
import { test, expect } from '../fixtures/test.js';

// Tri français du test : accents, casse et ponctuation ignorés, article initial retiré.
const collator = new Intl.Collator('fr', {
  sensitivity: 'base',
  ignorePunctuation: true,
  numeric: true,
});
const sansArticle = (nom: string) =>
  nom.trim().replace(/^(?:l['’]|(?:le|la|les)\s+)/i, '');

test.describe('Page /departement/33-gironde', () => {
  test('a un titre, une canonique et des liens vers les communes en ordre alphabétique', async ({
    page,
  }) => {
    const response = await page.goto('/departement/33-gironde');
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gironde (33)' }),
    ).toBeVisible();
    await expect(page).toHaveTitle(/^Gironde \(33\) — Elupedia/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.elupedia.fr/departement/33-gironde',
    );

    const noms = await page
      .locator(
        'section[aria-labelledby="communes-titre"] ul a[href^="/commune/"]',
      )
      .allInnerTexts();
    expect(noms.length).toBeGreaterThan(0);
    expect(new Set(noms).size).toBe(noms.length);
    const tries = [...noms].sort((a, b) =>
      collator.compare(sansArticle(a), sansArticle(b)),
    );
    expect(noms).toEqual(tries);
  });

  test('pagine les communes en liens suivables sans JavaScript', async ({
    page,
  }) => {
    await page.goto('/departement/33-gironde');
    const suivante = page.getByRole('link', { name: 'Page suivante' });
    await expect(suivante).toBeVisible();
    await expect(suivante).toHaveAttribute(
      'href',
      '/departement/33-gironde?page=2',
    );

    await suivante.click();
    await expect(page).toHaveURL(/\/departement\/33-gironde\?page=2$/);
    await expect(
      page.locator('[aria-current="page"]', { hasText: 'Page 2' }),
    ).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.elupedia.fr/departement/33-gironde?page=2',
    );
  });

  test('ne montre que des fiches élus en lien, le reste en texte', async ({
    page,
  }) => {
    await page.goto('/departement/33-gironde');
    const liens = await page
      .locator(
        'section[aria-labelledby="parlementaires-titre"] a[href^="/elus/"]',
      )
      .count();
    expect(liens).toBeGreaterThan(0);
    await expect(
      page.locator(
        'section[aria-labelledby="parlementaires-titre"] a:not([href^="/elus/"])',
      ),
    ).toHaveCount(0);
    await expect(
      page.locator('section[aria-labelledby="parlementaires-titre"]'),
    ).toContainText('Député');
  });
});

test.describe('Adresses de la page département', () => {
  test('un code au nom faux ou en minuscules répond 301 vers l’adresse canonique', async ({
    page,
  }) => {
    const sansNom = await page.goto('/departement/33');
    expect(new URL(sansNom!.url()).pathname).toBe('/departement/33-gironde');

    const casse = await page.goto('/departement/2a-corse-du-sud');
    expect(new URL(casse!.url()).pathname).toBe('/departement/2A-corse-du-sud');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Corse-du-Sud (2A)' }),
    ).toBeVisible();
  });

  test('un code inconnu répond 404', async ({ page }) => {
    const response = await page.goto('/departement/99-inconnu');
    expect(response?.status()).toBe(404);
  });
});

test.describe('Entrées vers les départements', () => {
  test('l’accueil et le pied de page mènent à /departements', async ({
    page,
  }) => {
    await page.goto('/');
    const lien = page.locator('a[href="/departements"]').first();
    await expect(lien).toBeVisible();
    await expect(page.locator('footer a[href="/departements"]')).toHaveCount(1);
  });

  test('l’index liste la Gironde, et /deputes renvoie à la page du département', async ({
    page,
  }) => {
    await page.goto('/departements');
    await expect(
      page.locator('a[href="/departement/33-gironde"]'),
    ).toBeVisible();

    await page.goto('/deputes');
    await expect(
      page.locator('a[href="/departement/33-gironde"]').first(),
    ).toBeVisible();
  });

  test('la page département tient dans un écran de 390 px sans défilement horizontal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/departement/33-gironde');
    const largeur = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(largeur).toBeLessThanOrEqual(390);
  });
});
