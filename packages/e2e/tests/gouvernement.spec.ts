import { test, expect } from '../fixtures/test.js';

// Page /gouvernement : membres du Gouvernement dont le mandat est en cours,
// regroupés par portefeuille (une section par portefeuille, titre h2).
// Le contenu dépend de la base (mandats en cours), donc le test accepte les
// trois états possibles : sections, aucun mandat en cours, données indisponibles.
// Il vérifie aussi les photos (ou silhouette neutre), le lien vers la fiche et le
// lien depuis la navigation principale.
//
// Une ligne par personne (#470) : une personne à deux mandats en cours n'a qu'une
// ligne, qui liste ses deux types et ses deux portefeuilles. Le test qui le
// vérifie sur une vraie personne dépend de la base : il est sauté sans
// `E2E_GOUVERNEMENT_DOUBLE_SLUG`, slug d'une personne à deux mandats gouvernementaux
// en cours (aucune n'existe sur la base de dev à la date du ticket).
// Lancement : `E2E_GOUVERNEMENT_DOUBLE_SLUG=<slug> yarn test:e2e` (site en dev sur :4321).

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

  test('chaque personne n’a qu’une ligne (#470)', async ({ page }) => {
    await page.goto('/gouvernement');
    const membres = page.locator(MEMBRES);
    const nbMembres = await membres.count();
    if (nbMembres === 0)
      test.skip(true, 'Aucun mandat gouvernemental en cours en base');

    // Chaque ligne pointe vers une fiche élu distincte.
    const fiches: string[] = [];
    for (let i = 0; i < nbMembres; i++) {
      const href = await membres
        .nth(i)
        .locator('a')
        .first()
        .getAttribute('href');
      fiches.push(href ?? '');
    }
    expect(new Set(fiches).size).toBe(nbMembres);
  });

  test('une personne à deux mandats en cours a une seule ligne avec ses deux mandats (#470)', async ({
    page,
  }) => {
    const slug = process.env.E2E_GOUVERNEMENT_DOUBLE_SLUG;
    test.skip(
      !slug,
      "Variable E2E_GOUVERNEMENT_DOUBLE_SLUG absente (slug d'une personne à deux mandats gouvernementaux en cours)",
    );

    await page.goto('/gouvernement');
    const lignes = page
      .locator(MEMBRES)
      .filter({ has: page.locator(`a[href="/elus/${slug}"]`) });
    await expect(lignes).toHaveCount(1);
    const ligne = lignes.first();
    await expect(ligne.locator('dt', { hasText: 'Type' })).toHaveCount(2);
    await expect(ligne.locator('dt', { hasText: 'Depuis le' })).toHaveCount(2);
    await expect(ligne.locator('dt', { hasText: 'Portefeuille' })).toHaveCount(
      2,
    );

    // Deux blocs nommés ; dans chacun, le libellé de type (premier dd) et le
    // portefeuille (second dd) sont du texte non vide, et distincts d'un bloc à l'autre.
    const blocs = ligne.getByRole('group');
    await expect(blocs).toHaveCount(2);
    const types = await Promise.all(
      [0, 1].map((i) => blocs.nth(i).locator('dd').nth(0).innerText()),
    );
    const portefeuilles = await Promise.all(
      [0, 1].map((i) => blocs.nth(i).locator('dd').nth(1).innerText()),
    );
    for (const valeur of [...types, ...portefeuilles]) {
      expect(valeur.trim()).not.toBe('');
    }
    expect(types[0].trim()).not.toBe(types[1].trim());
    expect(portefeuilles[0].trim()).not.toBe(portefeuilles[1].trim());

    // La ligne n'est pas une copie de la ligne voisine.
    const voisine = ligne.locator('xpath=following-sibling::li[1]');
    if ((await voisine.count()) > 0) {
      expect((await ligne.innerText()).trim()).not.toBe(
        (await voisine.innerText()).trim(),
      );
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
