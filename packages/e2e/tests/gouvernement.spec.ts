import { test, expect } from '../fixtures/test.js';

// Page /gouvernement : membres du Gouvernement dont le mandat est en cours,
// regroupés par portefeuille (une section par portefeuille, titre h2).
// Le contenu dépend de la base (mandats en cours), donc le test accepte les
// trois états possibles : sections, aucun mandat en cours, données indisponibles.
// Il vérifie aussi les photos (ou silhouette neutre), le lien vers la fiche et le
// lien depuis la navigation principale.

const MEMBRES = 'section[aria-labelledby] li';

test.describe('Page Gouvernement', () => {
  test('se charge et affiche un des trois états attendus', async ({ page }) => {
    const response = await page.goto('/gouvernement');
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gouvernement' }),
    ).toBeVisible();

    const portefeuilles = page.locator('section[aria-labelledby]');
    const vide = page.getByText(
      "Aucun membre du Gouvernement n'a de mandat en cours",
    );
    const indisponible = page.getByText(
      'ne sont pas disponibles pour le moment',
    );
    await expect(portefeuilles.first().or(vide).or(indisponible)).toBeVisible();
  });

  test("l'introduction annonce l'ordre alphabétique et le Premier ministre en premier", async ({
    page,
  }) => {
    await page.goto('/gouvernement');
    await expect(
      page.getByText(
        'Les ministères sont classés par ordre alphabétique, le Premier ministre faisant exception : il figure en premier.',
      ),
    ).toBeVisible();
  });

  test('chaque membre a une photo avec texte alternatif, ou une silhouette neutre (#542)', async ({
    page,
  }) => {
    await page.goto('/gouvernement');
    const membres = page.locator(MEMBRES);
    const nbMembres = await membres.count();
    if (nbMembres === 0)
      test.skip(true, 'Aucun mandat gouvernemental en cours en base');

    // Sans photo : une silhouette SVG décorative (aria-hidden), jamais un cercle vide.
    const photos = page.locator(`${MEMBRES} img`);
    const silhouettes = page.locator(`${MEMBRES} span[aria-hidden="true"] svg`);
    expect((await photos.count()) + (await silhouettes.count())).toBe(
      nbMembres,
    );

    for (let i = 0; i < (await photos.count()); i++) {
      await expect(photos.nth(i)).toHaveAttribute('alt', /\S/);
    }
  });

  test('chaque membre renvoie vers sa fiche élu', async ({ page }) => {
    await page.goto('/gouvernement');
    const membres = page.locator(MEMBRES);
    if ((await membres.count()) === 0)
      test.skip(true, 'Aucun mandat gouvernemental en cours en base');

    const premierLien = membres.first().locator('a').first();
    await expect(premierLien).toHaveAttribute('href', /^\/elus\/.+/);
  });

  test('la note corrective, quand elle existe, nomme le jeu de données et ne repose pas sur la couleur', async ({
    page,
  }) => {
    // La note (#488) n'existe que si une décision de mandate_corrections vise un
    // type gouvernemental : le test est sans objet sur une base sans correction.
    await page.goto('/gouvernement');
    const note = page.locator('#note-corrective');
    if ((await note.count()) === 0)
      test.skip(true, 'Aucune correction de mandat gouvernemental en base');

    await expect(
      note.getByRole('heading', { name: 'Note corrective' }),
    ).toBeVisible();
    await expect(note).toContainText(
      /Le jeu de données « .+ », récupéré le (1er|\d{1,2}) \p{L}+ \d{4}/u,
    );
    await expect(note.locator('i[aria-hidden="true"]').first()).toBeAttached();
    // Liste des mandats corrigés (#519) : nom avec lien vers la fiche, mandat
    // publié et correction écrite en toutes lettres (jamais la couleur seule).
    // Absente si la lecture de la liste a échoué : la note garde son décompte.
    const lignes = note
      .getByRole('list', { name: 'Mandats corrigés' })
      .first()
      .locator('li');
    if ((await lignes.count()) > 0) {
      await expect(lignes.first().locator('a').first()).toHaveAttribute(
        'href',
        /^\/elus\/.+/,
      );
      await expect(lignes.first()).toContainText(
        /mandat publié par la source « .+ », correction : (information fausse|fin sourcée)\./,
      );
    }
    // Liens de source (externes) : les liens vers les fiches élus (/elus/...) sont vérifiés plus haut.
    for (const lien of await note.locator('a[target="_blank"]').all()) {
      await expect(lien).toHaveAttribute('href', /^https?:\/\//);
    }
  });

  test('est accessible depuis la navigation principale', async ({ page }) => {
    // Page statique (sans base) : la navigation doit s'y afficher même sans données.
    await page.goto('/a-propos');
    const nav = page.getByRole('navigation', { name: 'Navigation principale' });
    await nav.getByRole('link', { name: 'Gouvernement' }).click();
    await expect(page).toHaveURL(/\/gouvernement$/);
  });
});
