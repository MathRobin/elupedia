/**
 * Fiche glossaire des statuts de financement de campagne
 * (`/glossaire/statuts-financement-campagne`) : une section par statut avec son
 * ancre, listée dans l'index. Pages statiques, sans base. Le lien depuis la
 * carte « Financement de campagne » de la fiche élu n'est pas testé ici (il
 * dépend d'une fiche élu avec compte de campagne en base).
 */
import { test, expect } from '@playwright/test';

const SLUG = 'statuts-financement-campagne';

const STATUS_SECTIONS = [
  { anchor: 'approuve', heading: 'Approuvé' },
  {
    anchor: 'approuve-apres-reformation',
    heading: 'Approuvé après réformation',
  },
  { anchor: 'rejete', heading: 'Rejeté' },
  { anchor: 'non-depose', heading: 'Non déposé' },
];

test('/glossaire liste la fiche des statuts de financement', async ({
  page,
}) => {
  const response = await page.goto('/glossaire');
  expect(response?.status()).toBe(200);
  await expect(
    page.locator(`a[href="/glossaire/${SLUG}"]`).first(),
  ).toBeVisible();
});

test(`/glossaire/${SLUG} affiche une section ancrée par statut`, async ({
  page,
}) => {
  const response = await page.goto(`/glossaire/${SLUG}`);
  expect(response?.status()).toBe(200);
  await expect(page.locator('main h1')).toBeVisible();

  for (const { anchor, heading } of STATUS_SECTIONS) {
    await expect(
      page.getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.locator(`main section#${anchor}`)).toHaveCount(1);
  }
});

test("un lien d'ancre amène à la section du statut", async ({ page }) => {
  await page.goto(`/glossaire/${SLUG}#rejete`);
  const section = page.locator('main section#rejete');
  await expect(section).toBeInViewport();
});
