/**
 * Fil d'Ariane et maillage des fiches élu (#646), sur deux fiches de la base de
 * dev : un maire (lien vers la commune et le département) et une sénatrice
 * (lien vers le département seul). Les tests vérifient la forme des liens, pas
 * leur nombre. Le JSON-LD BreadcrumbList suit le même chemin que le fil visible.
 */
import { test, expect } from '../fixtures/test.js';

test.describe('Fil d’Ariane de la fiche maire', () => {
  test('affiche Accueil > Département > Commune > élu, avec liens vers la commune et le département', async ({
    page,
  }) => {
    await page.goto('/elus/francoise-rossignol');
    const fil = page.getByRole('navigation', { name: "Fil d'Ariane" });
    await expect(fil).toBeVisible();
    await expect(
      fil.locator('a[href="/departement/62-pas-de-calais"]'),
    ).toBeVisible();
    await expect(fil.locator('a[href^="/commune/"]')).toBeVisible();
    await expect(fil.locator('[aria-current="page"]')).toContainText(
      /rossignol/i,
    );
  });

  test('le JSON-LD BreadcrumbList suit la même chaîne que le fil visible', async ({
    page,
  }) => {
    await page.goto('/elus/francoise-rossignol');
    const bloc = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) =>
        els
          .map((el) => JSON.parse(el.textContent ?? 'null'))
          .find((o) => o && o['@type'] === 'BreadcrumbList'),
      );
    const noms = (
      bloc.itemListElement as Array<{ name: string; item: string }>
    ).map((i) => i.name);
    expect(noms.slice(0, 2)).toEqual(['Accueil', 'Pas-de-Calais']);
    expect(noms.length).toBe(4);
    for (const item of bloc.itemListElement as Array<{ item: string }>) {
      expect(item.item.startsWith('https://www.elupedia.fr')).toBe(true);
    }
  });
});

test.describe('Fil d’Ariane de la fiche parlementaire', () => {
  test('affiche Accueil > Département > élu, sans lien vers une commune', async ({
    page,
  }) => {
    await page.goto('/elus/anne-marie-nedelec-1');
    const fil = page.getByRole('navigation', { name: "Fil d'Ariane" });
    await expect(
      fil.locator('a[href="/departement/52-haute-marne"]'),
    ).toBeVisible();
    await expect(fil.locator('a[href^="/commune/"]')).toHaveCount(0);
  });
});
