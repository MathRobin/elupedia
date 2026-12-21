/**
 * Recherche d'élus de l'accueil (#571) : interrogation à la demande, seuil de
 * saisie, clavier (flèches, Entrée, Échap), option active marquée par la forme
 * et le texte (pas la couleur seule), absence de liste d'élus embarquée.
 *
 * Prérequis : site en dev sur :4321 (`yarn dev` dans packages/site) avec la base
 * de dev. Lancer : `yarn workspace @elupedia/e2e exec playwright test recherche-accueil`.
 *
 * Test « conseiller municipal simple » : activé par ELUPEDIA_E2E_CM_SIMPLE
 * (#562, garde retirée). Définir cette variable au nom d'un conseiller
 * municipal sans autre mandat (« NOM Prénom »).
 *
 * Appelants : aucun (exécution manuelle et CI e2e).
 */
import { test, expect, type Page } from '../fixtures/test.js';

async function search(page: Page, text: string) {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const field = page.getByRole('combobox', { name: /rechercher un élu/i });
  await field.fill(text);
  return field;
}

test.describe("Recherche d'élus de l'accueil", () => {
  test("n'embarque aucune liste d'élus dans la page", async ({ page }) => {
    await page.goto('/');
    const html = await page.content();
    expect(html).not.toContain('"politicalGroup"');
    expect(html).not.toContain('"mandateType"');
  });

  test('ne lance aucune requête sous 3 lettres', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/recherche-elus')) requests.push(req.url());
    });
    const field = page.getByRole('combobox', { name: /rechercher un élu/i });
    await field.fill('du');
    await expect(page.getByText('Tapez au moins 3 lettres.')).toBeVisible();
    await page.waitForTimeout(500);
    expect(requests).toEqual([]);
  });

  test('un conseiller départemental est trouvé avec son mandat en texte', async ({
    page,
  }) => {
    const field = await search(page, 'lurin');
    const listbox = page.getByRole('listbox', {
      name: /résultats de recherche/i,
    });
    await expect(listbox).toBeVisible();
    // « lurin » remonte aussi un adjoint et des conseillers municipaux (#562) :
    // on cherche l'option du conseiller départemental, pas la première.
    await expect(
      listbox
        .getByRole('option')
        .filter({ hasText: 'Conseiller départemental' }),
    ).toBeVisible();
    await expect(field).toHaveAttribute('aria-expanded', 'true');
  });

  // Activé seulement si ELUPEDIA_E2E_CM_SIMPLE est défini (voir l'en-tête).
  const cmSimpleTest = process.env.ELUPEDIA_E2E_CM_SIMPLE ? test : test.skip;
  cmSimpleTest(
    'conseiller municipal simple trouvé (après retrait de la garde #562)',
    async ({ page }) => {
      await search(page, process.env.ELUPEDIA_E2E_CM_SIMPLE ?? '');
      const listbox = page.getByRole('listbox', {
        name: /résultats de recherche/i,
      });
      await expect(listbox.getByRole('option').first()).toContainText(
        'Conseiller municipal',
      );
    },
  );

  test('clavier : flèche bas marque l’option, Échap ferme la liste', async ({
    page,
  }) => {
    const field = await search(page, 'dupont');
    const listbox = page.getByRole('listbox', {
      name: /résultats de recherche/i,
    });
    await expect(listbox).toBeVisible();
    await field.press('ArrowDown');
    await expect(field).toHaveAttribute(
      'aria-activedescendant',
      /hero-search-option-0/,
    );
    await expect(listbox.getByRole('option').first()).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await field.press('Escape');
    await expect(listbox).toBeHidden();
  });

  test('Entrée ouvre la fiche de l’option active', async ({ page }) => {
    const field = await search(page, 'dupont');
    await expect(
      page.getByRole('listbox', { name: /résultats de recherche/i }),
    ).toBeVisible();
    await field.press('ArrowDown');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/elus\/[^/?#]+$/);
  });

  test('trop de résultats : la recherche demande de préciser', async ({
    page,
  }) => {
    await search(page, 'jean');
    await expect(page.getByText(/Trop de résultats/)).toBeVisible();
  });
});
