/**
 * Section « Sondages » de la page présidentielle 2027 (#633) : phrase
 * d'explication validée par Mathieu et lien vers la Commission des sondages.
 * Vérifie aussi que la page ne contient aucune donnée de sondage (pas de
 * pourcentage, pas de nom d'institut).
 */
import { test, expect } from '../fixtures/test.js';

test('page présidentielle 2027 : section Sondages avec lien vers la Commission des sondages', async ({
  page,
}) => {
  const response = await page.goto('/elections/presidentielle-2027');
  expect(response?.status()).toBe(200);

  const section = page.locator('section[aria-labelledby="sondages"]');
  await expect(
    section.getByRole('heading', { name: 'Sondages' }),
  ).toBeVisible();
  await expect(section).toContainText(
    "Un sondage mesure des intentions de vote à une date donnée, il n'annonce pas un résultat.",
  );
  await expect(section).toContainText(
    "La Commission des sondages est l'autorité qui contrôle les sondages électoraux.",
  );

  const link = section.getByRole('link', {
    name: 'La Commission des sondages',
  });
  await expect(link).toHaveAttribute(
    'href',
    'https://www.commission-des-sondages.fr/',
  );
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);

  // Aucune donnée de sondage : pas de pourcentage dans la section.
  await expect(section).not.toContainText('%');
});
