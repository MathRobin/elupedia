/**
 * Page des parrainages 2027 (#661), état vide : c'est ce qui est en ligne tant
 * que le Conseil constitutionnel n'a rien publié. Vérifie le libellé d'état
 * vide, l'absence de carte candidat, la règle affichée, l'indexation (pas de
 * balise noindex) et le lien depuis la page présidentielle. L'état rempli est
 * couvert par `lib/parrainages-2027.test.ts` (données fictives).
 */
import { test, expect } from '../fixtures/test.js';

test('page des parrainages 2027 : état vide clair et sans carte candidat', async ({
  page,
}) => {
  const response = await page.goto(
    '/elections/presidentielle-2027/parrainages',
  );
  expect(response?.status()).toBe(200);

  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Parrainages pour la présidentielle 2027',
    }),
  ).toBeVisible();

  const etatVide = page.locator('[data-etat-vide]');
  await expect(etatVide).toContainText(
    'Aucun parrainage n’est publié à ce jour.',
  );
  await expect(page.locator('[data-candidat]')).toHaveCount(0);
  await expect(page.locator('[data-derniere-publication]')).toHaveText(
    'Aucune publication à ce jour.',
  );
});

test('page des parrainages 2027 : règle affichée avec la mention de la liste officielle', async ({
  page,
}) => {
  await page.goto('/elections/presidentielle-2027/parrainages');
  const regle = page.locator('section[aria-labelledby="regle"]');
  await expect(regle).toContainText('500 parrainages');
  await expect(regle).toContainText('30 départements');
  await expect(regle).toContainText('Au plus 50 parrainages');
  await expect(regle).toContainText(
    'Seule la liste officielle du Conseil constitutionnel fait foi.',
  );
});

test('page des parrainages 2027 : indexable, sans champ d’inscription e-mail', async ({
  page,
}) => {
  await page.goto('/elections/presidentielle-2027/parrainages');
  await expect(
    page.locator('meta[name="robots"][content*="noindex"]'),
  ).toHaveCount(0);
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
});

test('page présidentielle 2027 : lien vers la page des parrainages', async ({
  page,
}) => {
  await page.goto('/elections/presidentielle-2027');
  const lien = page.getByRole('link', {
    name: 'Voir la page des parrainages 2027',
  });
  await expect(lien).toHaveAttribute(
    'href',
    '/elections/presidentielle-2027/parrainages',
  );
  await lien.click();
  await expect(page).toHaveURL(
    /\/elections\/presidentielle-2027\/parrainages$/,
  );
});
