/**
 * Annuaire des élus à l'échelle (#572) : /elus est rendu à la demande, avec une
 * page de 30 élus, des filtres dans l'URL et une pagination par curseur.
 *
 * Données : base de dev avec le run RNE (#566), 527 876 élus. Les assertions
 * sont structurelles (nombre de cartes, forme de l'URL, présence des libellés),
 * pas des totaux fixes : elles tiennent aussi sur une base plus petite.
 *
 * Accessibilité : les états (« Mandat en cours uniquement », « (terminé) »)
 * sont testés par leur texte, jamais par la couleur (daltonisme).
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321), ou seul :
 * `yarn workspace @elupedia/e2e exec playwright test annuaire-echelle`.
 */
import { test, expect, type Page } from '../fixtures/test.js';

const CARD = 'a[href^="/elus/"]';

/**
 * Ouvre /elus et attend l'hydratation de l'îlot React (les filtres ne réagissent
 * qu'après `client:load`) : le réseau doit être calme, l'API de filtres chargée.
 */
async function openAnnuaire(page: Page, path = '/elus') {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#officials-sort')).toBeVisible();
}

test.describe('Annuaire des élus à l’échelle (#572)', () => {
  test('la première page affiche au plus 30 élus et le total', async ({
    page,
  }) => {
    await openAnnuaire(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Annuaire des élus' }),
    ).toBeVisible();
    const count = await page.locator(CARD).count();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(30);
    await expect(
      page.getByRole('status').filter({ hasText: 'élu' }).first(),
    ).toBeVisible();
  });

  test('la réponse HTML ne contient pas la liste complète (SSR paginé)', async ({
    request,
  }) => {
    const response = await request.get('/elus');
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html.length).toBeLessThan(2_000_000);
  });

  test("l'API renvoie une page bornée", async ({ request }) => {
    const response = await request.get('/api/annuaire-elus');
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.officials.length).toBeLessThanOrEqual(30);
    expect(typeof body.total).toBe('number');
    expect(body.counts).toHaveProperty('depute');
  });

  test('le paramètre page (ancien) est ignoré sans erreur', async ({
    request,
  }) => {
    const response = await request.get('/elus?page=3');
    expect(response.status()).toBe(200);
  });

  test('un curseur mal formé revient à la première page', async ({
    request,
  }) => {
    const response = await request.get('/elus?apres=pas-un-curseur');
    expect(response.status()).toBe(200);
  });

  test('cocher un type met à jour l’URL et les résultats', async ({ page }) => {
    await openAnnuaire(page);
    await page
      .getByLabel(/Maires/)
      .first()
      .uncheck();
    await expect(page).toHaveURL(/type=/);
    await expect(page).not.toHaveURL(/type=[^&]*maire(,|&|$)/);
    await expect(page.locator(CARD).first()).toBeVisible();
  });

  test('la recherche par nom est reportée dans l’URL', async ({ page }) => {
    await openAnnuaire(page);
    await page.getByPlaceholder('Nom ou prénom…').first().fill('dupont');
    // Délai large : la liste de 530 000 élus répond plus lentement sur dev.
    await expect(page).toHaveURL(/q=dupont/, { timeout: 15000 });
    await expect(page.locator(CARD).first()).toBeVisible();
  });

  test('le filtre « Mandat en cours uniquement » est décochable et le dit en texte', async ({
    page,
  }) => {
    // « dupont » : parmi les premiers résultats, certains mandats sont terminés
    // (la liste par défaut, triée par nom, n'en contient pas).
    await openAnnuaire(page, '/elus?q=dupont');
    const actif = page.getByLabel('Mandat en cours uniquement');
    await expect(actif).toBeChecked();
    await actif.uncheck();
    await expect(page).toHaveURL(/actif=0/, { timeout: 15000 });
    await expect(page.getByText('(terminé)').first()).toBeVisible();
  });

  test('suivants puis précédents : pages sans doublon ni saut, Précédents revient exactement à la première', async ({
    page,
  }) => {
    await openAnnuaire(page);
    const hrefs = () =>
      page
        .locator(CARD)
        .evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''));
    const first = await hrefs();
    expect(first.length).toBeGreaterThan(0);
    const seen = new Set(first);
    let current = first;
    for (let i = 0; i < 2; i++) {
      await page.getByRole('link', { name: 'Suivants' }).click();
      // La liste change après le chargement (le DOM se met à jour après la réponse).
      await expect.poll(hrefs).not.toEqual(current);
      const next = await hrefs();
      expect(next.length).toBeGreaterThan(0);
      // Aucune fiche déjà vue : ni doublon, ni recouvrement entre pages.
      for (const href of next) expect(seen.has(href)).toBe(false);
      next.forEach((href) => seen.add(href));
      current = next;
    }
    await page.getByRole('link', { name: 'Précédents' }).click();
    await expect.poll(hrefs).not.toEqual(current);
    await page.getByRole('link', { name: 'Précédents' }).click();
    await expect.poll(hrefs).toEqual(first);
  });

  test('lien direct ?apres= : Précédents revient à la première page, sans rang faux', async ({
    page,
  }) => {
    await openAnnuaire(page);
    await page.getByRole('link', { name: 'Suivants' }).click();
    await expect(page).toHaveURL(/apres=/);
    const direct = page.url();
    await openAnnuaire(page, new URL(direct).pathname + new URL(direct).search);
    await expect(page.getByText('rang de cette page inconnu')).toBeVisible();
    // Sans pile, le lien arrière dit « Première page » (il mène à la première page).
    await page.getByRole('link', { name: 'Première page' }).click();
    await page.waitForLoadState('networkidle');
    await expect(page).not.toHaveURL(/apres=/);
    await expect(page.getByText('rang de cette page inconnu')).toHaveCount(0);
  });

  test('le tri par département fonctionne sans erreur', async ({ page }) => {
    await openAnnuaire(page);
    await page.locator('#officials-sort').selectOption('department');
    // Délai large : le tri par département agrège les mandats (plusieurs secondes sur dev).
    await expect(page).toHaveURL(/tri=department/, { timeout: 15000 });
    await expect(page.locator(CARD).first()).toBeVisible();
  });

  test('les fiches restent accessibles depuis l’annuaire (aucune URL cassée)', async ({
    page,
  }) => {
    await openAnnuaire(page);
    const href = await page.locator(CARD).first().getAttribute('href');
    expect(href).toMatch(/^\/elus\/.+/);
    const response = await page.request.get(href ?? '/elus');
    expect(response.status()).toBeLessThan(400);
  });
});
