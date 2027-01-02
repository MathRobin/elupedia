/**
 * Blocs de la page commune (#644) : élections municipales, député(s),
 * transparence MaDada. Finances communales (Bursae, #644) : aucune requête
 * navigateur vers bursae.fr avant le clic ; l'iframe se crée au clic seulement.
 *
 * - Ambérieu-en-Bugey (`01004`) : scrutins municipaux avec lien vers le panorama,
 *   député(s) et transparence affichés.
 * - Paris (`75056`) : pas de bloc transparence (aucune demande suivie) ; le titre
 *   n'apparaît pas, ni cadre vide.
 * Codes d'exemple de la base de dev (au 2027-01-02) ; surchargeable par
 * `E2E_COMMUNE_BLOCS_CODE` (slug complet). Aucune donnée n'est écrite.
 */
import { test, expect } from '../fixtures/test.js';

const BLOCS_SLUG =
  process.env.E2E_COMMUNE_BLOCS_SLUG ?? '01004-amberieu-en-bugey';

test.describe('Blocs de la page commune (#644)', () => {
  test('élections municipales, député(s) et transparence sont affichés avec liens', async ({
    page,
  }) => {
    const response = await page.goto(`/commune/${BLOCS_SLUG}`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: 'Élections municipales', level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: /candidats du 1er tour/ }).first(),
    ).toHaveAttribute('href', /\/elections\/municipale\//);
    await expect(
      page.getByRole('heading', { name: 'Député(s)', level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Transparence', level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Voir les demandes sur MaDada.fr' }),
    ).toBeVisible();
  });

  test('aucune requête navigateur vers Bursae avant le clic, iframe créée au clic', async ({
    page,
  }) => {
    const bursaeCalls: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('bursae')) bursaeCalls.push(request.url());
    });
    await page.goto(`/commune/${BLOCS_SLUG}`);
    expect(bursaeCalls).toEqual([]);
    const section = page.locator('[data-bursae]');
    if ((await section.count()) === 0) {
      // Bursae indisponible au moment du test : le bloc est absent, rien à vérifier.
      return;
    }
    await expect(page.locator('[data-bursae-frame] iframe')).toHaveCount(0);
    await section
      .getByRole('button', { name: 'Afficher la fiche budgétaire (Bursae)' })
      .click();
    const iframe = page.locator('[data-bursae-frame] iframe');
    await expect(iframe).toHaveCount(1);
    expect(new URL((await iframe.getAttribute('src')) ?? '').hostname).toMatch(
      /^(www\.)?bursae\.fr$/,
    );
    await expect(iframe).toHaveAttribute(
      'sandbox',
      'allow-scripts allow-same-origin allow-popups',
    );
    await expect(page.locator('[data-bursae-frame]')).toBeFocused();
  });

  test('sans transparence suivie, le bloc est absent (pas de titre vide)', async ({
    page,
  }) => {
    const response = await page.goto('/commune/75056-paris');
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: 'Transparence', level: 2 }),
    ).toHaveCount(0);
  });
});
