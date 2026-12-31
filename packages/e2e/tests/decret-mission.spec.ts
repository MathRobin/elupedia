import { test, expect } from '../fixtures/test.js';

// Décret de mission (#536) : sur la fiche d'un élu « Chargé de mission » dont la
// correction `mission_validee` porte un `source_url` http(s), un lien « Décret de
// mission » ouvre la source (JORF) ; libellé « (Légifrance) » depuis #538 (lot 3). Jérôme Guedj en a un (prod et dev). Aucune
// note corrective pour une mission validée (#488). Un élu sans source n'a pas de lien.

test.describe('Décret de mission : Jérôme Guedj (#536)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/elus/jerome-guedj-1');
  });

  test('lien « Décret de mission » vers la source, ouvert dans un nouvel onglet', async ({
    page,
  }) => {
    const lien = page
      .locator('#tous-mandats')
      .getByRole('link', { name: /Décret de mission \(Légifrance\)/ });
    await expect(lien).toHaveCount(1);
    await expect(lien).toHaveAttribute('target', '_blank');
    await expect(lien).toHaveAttribute('rel', /noopener/);
    await expect(lien).toHaveAttribute(
      'href',
      /^https:\/\/www\.legifrance\.gouv\.fr\/jorf\/id\//,
    );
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
