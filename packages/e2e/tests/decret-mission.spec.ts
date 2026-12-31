import { test, expect } from '../fixtures/test.js';

// Décret de mission (#536) : sur la fiche d'un élu « Chargé de mission » dont la
// correction `mission_validee` porte un `source_url` http(s), un lien « Décret de
// mission » ouvre la source (JORF), libellé « (Légifrance) » depuis #538 (lot 3).
// Jérôme Guedj en a au moins un (prod et dev), mais le nombre dépend des données :
// le test ne compte pas des liens globaux, il vérifie chaque lien trouvé et, par
// ligne de mandat, qu'il n'y en a pas plus d'un. Aucune note corrective pour une
// mission validée (#488). Un élu sans source n'a pas de lien.

test.describe('Décret de mission : Jérôme Guedj (#536)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/elus/jerome-guedj-1');
  });

  test('lien « Décret de mission » vers la source, ouvert dans un nouvel onglet', async ({
    page,
  }) => {
    const liens = page
      .locator('#tous-mandats')
      .getByRole('link', { name: /Décret de mission/ });
    // Au moins un lien ; chaque lien trouvé respecte le même contrat.
    expect(await liens.count()).toBeGreaterThanOrEqual(1);
    for (const lien of await liens.all()) {
      await expect(lien).toHaveAttribute('target', '_blank');
      await expect(lien).toHaveAttribute('rel', /noopener/);
      await expect(lien).toHaveAttribute(
        'href',
        /^https:\/\/www\.legifrance\.gouv\.fr\/jorf\/id\//,
      );
      await expect(lien).toContainText(/Décret de mission \(Légifrance\)/);
    }
    // Un lien au plus par ligne de mandat (chaque ligne porte ses propres liens).
    const lignes = page
      .locator('#tous-mandats div.relative')
      .filter({ has: page.getByRole('link', { name: /Décret de mission/ }) });
    for (const ligne of await lignes.all()) {
      await expect(
        ligne.getByRole('link', { name: /Décret de mission/ }),
      ).toHaveCount(1);
    }
  });

  test('aucune note corrective pour une mission validée (#488 inchangé)', async ({
    page,
  }) => {
    await expect(page.locator('#note-corrective')).toHaveCount(0);
  });
});

test.describe('Décret de mission : sans source, aucun lien (#536)', () => {
  test('une fiche sans mission validée sourcée n’affiche pas le lien', async ({
    page,
  }) => {
    await page.goto('/elus/francoise-rossignol');
    await expect(
      page.getByRole('link', { name: /Décret de mission/ }),
    ).toHaveCount(0);
  });
});
