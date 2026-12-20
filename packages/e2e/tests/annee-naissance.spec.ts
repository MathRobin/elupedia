import { test, expect } from '@playwright/test';

// Année de naissance seule sur la fiche élu (#563, #436). Fiche d'Anne-Marie
// Nédélec (slug existant, comme elu-page.spec.ts). Vérifie que le libellé, s'il
// existe, ne porte que l'année, et qu'aucune date complète de naissance ne sort
// dans le HTML (pas de `birthDate` dans le JSON-LD). Le test ne suppose pas que
// la fiche ait une date de naissance connue : si elle n'en a pas, rien n'est
// affiché et le test reste vert.

test.describe('Année de naissance sur la fiche élu (#563)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/elus/anne-marie-nedelec-1');
  });

  test('le libellé de naissance ne montre que l’année', async ({ page }) => {
    const birth = page.getByTestId('birth-year');
    if ((await birth.count()) === 0) {
      test
        .info()
        .annotations.push({
          type: 'info',
          description: 'pas de date de naissance connue pour cette fiche',
        });
      return;
    }
    await expect(birth).toHaveText(
      /^(Né en|Née en|Année de naissance :) \d{4}$/,
    );
  });

  test('aucune date complète de naissance dans le HTML', async ({ page }) => {
    const html = await page.content();
    expect(html).not.toMatch(/"birthDate"/);
    expect(html).not.toMatch(/birth_date|birthDate/);
  });
});
