/**
 * Fiche glossaire des statuts de financement de campagne
 * (`/glossaire/statuts-financement-campagne`) : une section ancrée par code
 * expliqué, listée dans l'index, et ancre atteinte par l'URL. Pages statiques,
 * sans base. Le lien de la carte « Financement de campagne » est testé au niveau
 * du composant (`CampaignAccountCard.test.ts`) ; il n'est pas testé ici faute de
 * fiche élu avec compte en base.
 */
import { test, expect } from '../fixtures/test.js';

const SLUG = 'statuts-financement-campagne';

const STATUS_SECTIONS = [
  { anchor: 'approuve', heading: 'Approuvé (A)' },
  {
    anchor: 'approuve-apres-reformation',
    heading: 'Approuvé après réformation (AR)',
  },
  { anchor: 'rejete', heading: 'Rejeté (R)' },
  { anchor: 'depot-hors-delai', heading: 'Dépôt hors délai (HD)' },
  { anchor: 'absence-de-depot', heading: 'Absence de dépôt (AD)' },
  {
    anchor: 'approuve-avec-modulation',
    heading: 'Approuvé avec modulation (AM)',
  },
  {
    anchor: 'approuve-apres-reformation-avec-modulation',
    heading: 'Approuvé après réformation avec modulation (ARM)',
  },
  {
    anchor: 'approuve-avec-reduction-remboursement',
    heading: 'Approuvé avec réduction du remboursement (ARR)',
  },
  {
    anchor: 'approuve-apres-reformation-reduction-remboursement',
    heading:
      'Approuvé après réformation avec réduction du remboursement (ARRR)',
  },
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

test(`/glossaire/${SLUG} affiche une section ancrée par code`, async ({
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

test("un lien d'ancre amène à la section du code", async ({ page }) => {
  await page.goto(`/glossaire/${SLUG}#rejete`);
  await expect(page).toHaveURL(new RegExp(`/glossaire/${SLUG}#rejete$`));
  const section = page.locator('main section#rejete');
  // La section doit être dans le haut de la fenêtre (scroll-mt-20), pas seulement visible.
  await expect
    .poll(async () => (await section.boundingBox())?.y ?? -1)
    .toBeGreaterThanOrEqual(0);
  await expect
    .poll(async () => (await section.boundingBox())?.y ?? 9999)
    .toBeLessThan(200);
});
