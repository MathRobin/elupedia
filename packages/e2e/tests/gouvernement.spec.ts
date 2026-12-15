import { test, expect } from '@playwright/test';

// Page /gouvernement : membres du Gouvernement dont le mandat est en cours.
// Le contenu dépend de la base (mandats en cours), donc le test accepte les
// trois états possibles : liste, aucun mandat en cours, données indisponibles.
// Il vérifie aussi le lien depuis la navigation principale.

test.describe('Page Gouvernement', () => {
  test('se charge et affiche un des trois états attendus', async ({ page }) => {
    const response = await page.goto('/gouvernement');
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gouvernement' }),
    ).toBeVisible();

    const liste = page.getByRole('list', {
      name: 'Membres du Gouvernement en mandat',
    });
    const vide = page.getByText(
      "Aucun membre du Gouvernement n'a de mandat en cours",
    );
    const indisponible = page.getByText(
      'ne sont pas disponibles pour le moment',
    );
    await expect(liste.or(vide).or(indisponible)).toBeVisible();
  });

  test('chaque membre renvoie vers sa fiche élu', async ({ page }) => {
    await page.goto('/gouvernement');
    const liste = page.getByRole('list', {
      name: 'Membres du Gouvernement en mandat',
    });
    if ((await liste.count()) === 0)
      test.skip(true, 'Aucun mandat gouvernemental en cours en base');

    const premierLien = liste.locator('li a').first();
    await expect(premierLien).toHaveAttribute('href', /^\/elus\/.+/);
  });

  test('est accessible depuis la navigation principale', async ({ page }) => {
    // Page statique (sans base) : la navigation doit s'y afficher même sans données.
    await page.goto('/a-propos');
    const nav = page.getByRole('navigation', { name: 'Navigation principale' });
    await nav.getByRole('link', { name: 'Gouvernement' }).click();
    await expect(page).toHaveURL(/\/gouvernement$/);
  });
});
