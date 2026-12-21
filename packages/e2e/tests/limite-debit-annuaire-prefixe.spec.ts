/**
 * Annuaire /elus : le filtre `q` cherche par préfixe du nom (#583, décision de
 * Mathieu), comme la recherche d'accueil. Chaque carte affichée a donc un nom ou
 * un prénom qui commence par la saisie (ordre « nom prénom » ou « prénom nom »).
 * La circonscription et le département ne sont plus cherchés par `q`.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321), ou seul :
 * `yarn workspace @elupedia/e2e exec playwright test limite-debit-annuaire`.
 */
import { test, expect } from '../fixtures/test.js';

const CARD = 'a[href^="/elus/"]';

test.describe('Annuaire : recherche par préfixe du nom (#583)', () => {
  test('q=martin : tous les élus renvoyés ont un nom ou un prénom qui commence par « martin »', async ({
    request,
  }) => {
    const response = await request.get('/api/annuaire-elus?q=martin', {
      headers: { 'x-e2e-no-rate-limit': '1' },
    });
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      officials: { firstName: string; lastName: string }[];
    };
    expect(body.officials.length).toBeGreaterThan(0);
    const norm = (text: string) =>
      text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[-'’]/g, ' ');
    for (const official of body.officials) {
      const last = norm(official.lastName);
      const first = norm(official.firstName);
      const matches =
        `${last} ${first}`.startsWith('martin') ||
        `${first} ${last}`.startsWith('martin');
      expect(matches, `${official.firstName} ${official.lastName}`).toBe(true);
    }
  });

  test('la page /elus?q=martin affiche des cartes', async ({ page }) => {
    await page.goto('/elus?q=martin');
    await page.waitForLoadState('networkidle');
    await expect(page.locator(CARD).first()).toBeVisible();
  });
});
