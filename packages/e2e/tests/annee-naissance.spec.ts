import { test, expect } from '../fixtures/test.js';

// Année de naissance seule sur la fiche élu (#563, #436). Fiche d'Anne-Marie
// Nédélec (`anne-marie-nedelec-1`), dont la date de naissance est connue en
// base de dev (vérifié le 20/12/2026). Le test échoue si le libellé manque :
// il ne passe pas à vide. La valeur doit être une année seule, dans les bornes
// de lib/birth-year.ts (1850 à année courante - 18), et le HTML ne doit contenir
// ni `birthDate` ni date complète AAAA-MM-JJ dans le libellé.
// La CI ne lance pas ce fichier (seuls les tests visuels @cle y tournent) :
// à lancer en local avec `yarn test:e2e`, site en dev sur :4321.

const LABEL =
  /^(Né en|Née en|Année de naissance :) (1[89]\d{2}|20[01]\d|2008)$/;

test.describe('Année de naissance sur la fiche élu (#563)', () => {
  test('le libellé de naissance ne montre que l’année, dans les bornes', async ({
    page,
  }) => {
    await page.goto('/elus/anne-marie-nedelec-1');
    const birth = page.getByTestId('birth-year');
    await expect(birth).toHaveCount(1);
    const value = (await birth.textContent())?.trim() ?? '';
    expect(value).toMatch(LABEL);
    expect(value).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  test('aucune date complète de naissance dans le HTML', async ({ page }) => {
    await page.goto('/elus/anne-marie-nedelec-1');
    const html = await page.content();
    expect(html).not.toMatch(/"birthDate"/);
    expect(html).not.toMatch(/birth_date|birthDate/);
  });
});
