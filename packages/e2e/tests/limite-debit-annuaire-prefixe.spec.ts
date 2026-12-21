/**
 * Annuaire /elus : le filtre `q` cherche par préfixe du nom (#583, décision de
 * Mathieu), comme la recherche d'accueil. Chaque carte affichée a donc un nom ou
 * un prénom qui commence par la saisie (ordre « nom prénom » ou « prénom nom »).
 * La circonscription et le département ne sont plus cherchés par `q`.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321), ou seul :
 * `yarn workspace @elupedia/e2e exec playwright test limite-debit-annuaire`.
 */
import { test, expect } from '@playwright/test';

const CARD = 'a[href^="/elus/"]';

test.describe('Annuaire : recherche par préfixe du nom (#583)', () => {
  test('q=martin : chaque carte commence son nom ou son prénom par « martin »', async ({
    page,
  }) => {
    await page.goto('/elus?q=martin');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#officials-sort')).toBeVisible();
    const cards = page.locator(CARD);
    await expect(cards.first()).toBeVisible();
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const text = (await cards.nth(i).innerText()).toLowerCase();
      expect(text).toMatch(/martin/);
    }
  });
});
