import { test, expect } from '../fixtures/test.js';

// Débordement horizontal à 375 px sur la page d'un scrutin et sur une page
// d'élection (correctif site : grilles sans `grid-cols-1`, champ de recherche
// sans `min-w-0`). Le test vérifie que la largeur du document ne dépasse pas la
// fenêtre : c'est le symptôme visible d'un défilement horizontal sur le corps de
// page. Il ne dépend pas de données précises : il prend le premier scrutin et la
// première élection listés sur /votes et /elections.
// Lancement : `yarn test:e2e` (site en dev sur :4321).

test.use({ viewport: { width: 375, height: 812 } });

async function largeurDocumentDepasse(
  page: import('@playwright/test').Page,
): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
}

test.describe('Débordement horizontal à 375 px', () => {
  test('la page d un scrutin ne déborde pas', async ({ page }) => {
    await page.goto('/votes');
    const lien = page.locator('a[href^="/scrutins/"]').first();
    const href = await lien.getAttribute('href');
    test.skip(!href, 'aucun scrutin listé sur la base de dev');
    await page.goto(href as string);
    expect(await largeurDocumentDepasse(page)).toBe(false);
  });

  test('la page d une élection ne déborde pas', async ({ page }) => {
    await page.goto('/elections');
    const lien = page.locator('a[href^="/elections/senatoriale/"]').first();
    const href = await lien.getAttribute('href');
    test.skip(!href, 'aucune élection sénatoriale listée sur la base de dev');
    await page.goto(href as string);
    expect(await largeurDocumentDepasse(page)).toBe(false);
  });
});
