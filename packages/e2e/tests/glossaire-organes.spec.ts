/**
 * Fiches glossaire des organes parlementaires (commissions, missions, délégations,
 * groupes) : accessibles depuis l'index /glossaire, et chacune affiche ses
 * quatre sections et ses sources officielles. Pages statiques, sans base.
 */
import { test, expect } from '../fixtures/test.js';

const ORGANE_SLUGS = [
  'commission-permanente',
  'commission-speciale',
  'commission-enquete',
  'mission-information',
  'groupe-etudes',
  'groupe-amitie',
  'delegation-parlementaire',
];

const SECTION_HEADINGS = [
  'Rôle',
  'Qui peut en être membre',
  'Durée',
  'Où trouver ses membres sur Élupedia',
];

test("/glossaire liste chaque fiche d'organe", async ({ page }) => {
  const response = await page.goto('/glossaire');
  expect(response?.status()).toBe(200);
  for (const slug of ORGANE_SLUGS) {
    await expect(
      page.locator(`a[href="/glossaire/${slug}"]`).first(),
    ).toBeVisible();
  }
});

for (const slug of ORGANE_SLUGS) {
  test(`/glossaire/${slug} affiche les sections et les sources officielles`, async ({
    page,
  }) => {
    const response = await page.goto(`/glossaire/${slug}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('main h1')).toBeVisible();
    for (const heading of SECTION_HEADINGS) {
      await expect(
        page.getByRole('heading', { name: heading, exact: true }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole('heading', { name: 'Sources officielles' }),
    ).toBeVisible();
    await expect(page.locator('main a[target="_blank"]').first()).toBeVisible();
  });
}
