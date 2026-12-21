import { test, expect } from '../fixtures/test.js';

test.describe('Page d’accueil', () => {
  test('affiche le titre et le champ de recherche', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Elupedia/);
    await expect(
      page.getByRole('combobox', { name: /rechercher un élu/i }),
    ).toBeVisible();
  });

  test('la recherche filtre les élus et mène à leur fiche', async ({
    page,
  }) => {
    await page.goto('/');
    // HeroSearch est un composant React hydraté côté client (client:load) :
    // attendre la fin des requêtes réseau laisse le temps au bundle de
    // s'exécuter avant d'interagir, sinon la frappe arrive avant que React
    // n'ait attaché ses écouteurs et l'état de recherche ne se met pas à jour.
    await page.waitForLoadState('networkidle');

    const search = page.getByRole('combobox', { name: /rechercher un élu/i });
    // La recherche ne s'active qu'à partir de 3 caractères (cf.
    // lib/search-constants.ts) et l'interroge à la demande (#571).
    // « martin » dépasse le plafond de candidats depuis la publication des
    // conseillers municipaux (#562, réponse « too_broad ») : « dupont » reste sous
    // le plafond et remonte des résultats.
    await search.fill('dupont');

    const listbox = page.getByRole('listbox', {
      name: /résultats de recherche/i,
    });
    await expect(listbox).toBeVisible();

    const firstOption = listbox.getByRole('option').first();
    await expect(firstOption).toBeVisible();
    await firstOption.click();
    await expect(page).toHaveURL(/\/elus\/[^/?#]+$/);
  });
});
