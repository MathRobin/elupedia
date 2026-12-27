/**
 * Vraies 404 sur les fiches élu (#551).
 *
 * - Slug inconnu : statut HTTP 404 et page « Page introuvable » (pas de
 *   redirection vers /elus, soft 404 pour Google).
 * - Ancien slug (#504) : 301 vers le slug courant. Les tests `skip` ci-dessous
 *   attendent une fiche de référence : la branche Neon de dev n'en contient
 *   aucune (table official_slug_redirects vide, aucun élu à mandats tous
 *   erronés, au 27/12/2026). Ils seront activés quand un jeu de test existera.
 *
 * Aucune donnée n'est écrite : la spec ne lit que la réponse HTTP.
 */
import { test, expect } from '../fixtures/test.js';

test.describe('Fiche élu inconnue (#551)', () => {
  test('un slug inexistant renvoie 404 et la page « Page introuvable »', async ({
    page,
  }) => {
    const response = await page.goto('/elus/slug-inexistant-m27t2-404');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { name: 'Page introuvable', level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: "Voir l'annuaire des élus" }),
    ).toBeVisible();
  });

  test('la page 404 propose une recherche d’élu vers l’annuaire', async ({
    page,
  }) => {
    await page.goto('/elus/slug-inexistant-m27t2-404');
    await page.getByLabel('Rechercher un élu').fill('Dupont');
    await page.getByRole('button', { name: 'Rechercher' }).click();
    await expect(page).toHaveURL(/\/elus\?q=Dupont$/);
  });

  test.skip('un ancien slug de official_slug_redirects renvoie toujours 301', async ({
    request,
  }) => {
    // Activer avec un ancien slug réel de la base de dev.
    const response = await request.get('/elus/ancien-slug-a-renseigner', {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(301);
  });

  test.skip('une fiche dont tous les mandats sont erronés reste en 200', async ({
    request,
  }) => {
    // Activer avec un élu dont tous les mandats sont erronés dans la base de dev.
    const response = await request.get(
      '/elus/elu-mandats-tous-erronés-a-renseigner',
    );
    expect(response.status()).toBe(200);
  });
});
