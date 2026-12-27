/**
 * Vraies 404 sur les fiches élu (#551).
 *
 * - Slug inconnu : statut HTTP 404 et page « Page introuvable » (pas de
 *   redirection vers /elus, soft 404 pour Google). Toujours exécuté.
 * - Ancien slug (#504) : 301 avec en-tête `location` vers le slug courant.
 * - Fiche dont tous les mandats sont erronés (#488) : 200.
 *
 * Les deux derniers cas dépendent de données absentes de la base de dev (0 ligne
 * dans `official_slug_redirects`, 0 fiche à mandats tous erronés, au 27/12/2026) :
 * sans variable, ils sont sautés. Variables :
 * - `E2E_ANCIEN_SLUG` : un ancien slug de `official_slug_redirects` (attendu 301) ;
 * - `E2E_FICHE_MANDATS_ERRONES_SLUG` : slug d'un élu dont tous les mandats sont
 *   erronés (attendu 200).
 *
 * Lancement : `E2E_ANCIEN_SLUG=... E2E_FICHE_MANDATS_ERRONES_SLUG=... yarn test:e2e`
 * (site en dev sur :4321, base de dev uniquement).
 *
 * Aucune donnée n'est écrite : la spec ne lit que la réponse HTTP.
 */
import { test, expect } from '../fixtures/test.js';

const ANCIEN_SLUG = process.env.E2E_ANCIEN_SLUG;
const FICHE_MANDATS_ERRONES_SLUG = process.env.E2E_FICHE_MANDATS_ERRONES_SLUG;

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

  test('un ancien slug de official_slug_redirects renvoie toujours 301', async ({
    request,
  }) => {
    test.skip(
      !ANCIEN_SLUG,
      'E2E_ANCIEN_SLUG absent : aucun ancien slug de test dans la base de dev',
    );
    const response = await request.get(`/elus/${ANCIEN_SLUG}`, {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toBeTruthy();
  });

  test('une fiche dont tous les mandats sont erronés reste en 200', async ({
    request,
  }) => {
    test.skip(
      !FICHE_MANDATS_ERRONES_SLUG,
      'E2E_FICHE_MANDATS_ERRONES_SLUG absent : aucun élu à mandats tous erronés dans la base de dev',
    );
    const response = await request.get(`/elus/${FICHE_MANDATS_ERRONES_SLUG}`);
    expect(response.status()).toBe(200);
  });
});
