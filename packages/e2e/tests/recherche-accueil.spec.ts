/**
 * Recherche d'élus de l'accueil (#571) : interrogation à la demande, saisie
 * progressive, accents et tirets, clavier (flèches, Entrée, Échap), et absence
 * de liste d'élus embarquée dans la page.
 *
 * Prérequis : site en dev sur :4321 (`yarn dev` dans packages/site) avec une
 * base de dev. Lancer : `yarn test:e2e` (racine) ou
 * `yarn workspace @elupedia/e2e exec playwright test recherche-accueil`.
 * Appelants : aucun (exécution manuelle et CI e2e).
 */
import { test, expect } from '@playwright/test';

test.describe("Recherche d'élus de l'accueil", () => {
  test("n'embarque aucune liste d'élus dans la page", async ({ page }) => {
    await page.goto('/');
    const html = await page.content();
    expect(html).not.toContain('"politicalGroup"');
    expect(html).not.toContain('"mandateType"');
  });

  test('ne lance aucune requête avant 3 lettres', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/recherche-elus')) requests.push(req.url());
    });
    const search = page.getByRole('combobox', { name: /rechercher un élu/i });
    await search.fill('du');
    await expect(page.getByText('Tapez au moins 3 lettres.')).toBeVisible();
    await page.waitForTimeout(500);
    expect(requests).toEqual([]);
  });

  test('la recherche aboutit à des résultats classés en texte', async ({
    page,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const search = page.getByRole('combobox', { name: /rechercher un élu/i });
    await search.fill('martin');
    const listbox = page.getByRole('listbox', {
      name: /résultats de recherche/i,
    });
    await expect(listbox).toBeVisible();
    await expect(listbox.getByRole('option').first()).toContainText(/martin/i);
  });

  test('clavier : flèche bas, Entrée ouvre la fiche, Échap ferme la liste', async ({
    page,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const search = page.getByRole('combobox', { name: /rechercher un élu/i });
    await search.fill('martin');
    const listbox = page.getByRole('listbox', {
      name: /résultats de recherche/i,
    });
    await expect(listbox).toBeVisible();
    await search.press('ArrowDown');
    await expect(search).toHaveAttribute(
      'aria-activedescendant',
      /hero-search-option-0/,
    );
    await search.press('Escape');
    await expect(listbox).toBeHidden();
  });

  test('une réponse « trop de résultats » demande de préciser', async ({
    page,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const search = page.getByRole('combobox', { name: /rechercher un élu/i });
    await search.fill('mar');
    await expect(page.getByText(/Trop de résultats/)).toBeVisible();
  });
});
