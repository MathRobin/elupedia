/**
 * Page commune (#643) : `/commune/{code-insee}-{nom}`.
 *
 * - Commune avec conseil complet et adjoints (défaut `32221`, Lussan) : 200,
 *   titre « maire et conseil municipal », tableau du conseil avec une légende.
 * - Commune sans adjoint (défaut `64447`) : 200 et le texte « Aucun adjoint ».
 * - Slug inconnu (code absent) : 404, page « Page introuvable ».
 * - Commune déléguée sans page (`01039`, commune déléguée de 2026) : 404.
 * - Grande commune (Paris) : conseil replié derrière un `details`, complet une fois ouvert.
 * - Nom mal écrit derrière un code valide : 301 vers le slug courant.
 *
 * Les codes d'exemple viennent de la base de dev (au 2027-01-01) ; ils se
 * surchargent par `E2E_COMMUNE_CODE` (code INSEE) et `E2E_COMMUNE_SANS_ADJOINT_SLUG`
 * (slug complet). Aucune donnée n'est écrite.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321, base de dev uniquement).
 */
import { test, expect } from '../fixtures/test.js';

const COMMUNE_CODE = process.env.E2E_COMMUNE_CODE ?? '32221';
const COMMUNE_SANS_ADJOINT_SLUG =
  process.env.E2E_COMMUNE_SANS_ADJOINT_SLUG ?? '64447-piets-plasence-moustrou';
const COMMUNE_DELEGUEE_CODE = '01039';

test.describe('Page commune (#643)', () => {
  test('une commune avec conseil et adjoints répond 200 avec un tableau du conseil', async ({
    page,
  }) => {
    const response = await page.goto(`/commune/${COMMUNE_CODE}-lussan`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { name: 'Maire', exact: true, level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Adjoints au maire', level: 2 }),
    ).toBeVisible();
    const council = page.getByRole('table');
    await expect(council).toBeVisible();
    await expect(
      council.getByRole('columnheader', { name: 'Fonction' }),
    ).toBeVisible();
    await expect(
      council.getByRole('columnheader', { name: 'Nom' }),
    ).toBeVisible();
  });

  test('la source et la date sont affichées, sans date de naissance', async ({
    page,
  }) => {
    await page.goto(`/commune/${COMMUNE_CODE}-lussan`);
    const footer = page.locator('main footer, div footer').last();
    await expect(
      footer.getByText(/Répertoire national des élus/),
    ).toBeVisible();
    await expect(footer.getByText(/Données mises à jour le/)).toBeVisible();
    await expect(
      page.locator('main, body').getByText(/Né(e)? en /),
    ).toHaveCount(0);
  });

  test('une commune sans adjoint répond 200 avec le texte dédié', async ({
    page,
  }) => {
    const response = await page.goto(`/commune/${COMMUNE_SANS_ADJOINT_SLUG}`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByText(
        "Aucun adjoint au maire en exercice n'est publié pour cette commune.",
      ),
    ).toBeVisible();
  });

  test('une grande commune replie le conseil sans en retirer de membre', async ({
    page,
  }) => {
    const response = await page.goto('/commune/75056-paris');
    expect(response?.status()).toBe(200);
    const summary = page.locator('details > summary', {
      hasText: 'Afficher les',
    });
    await expect(summary).toBeVisible();
    await summary.click();
    await expect(page.getByRole('table').first()).toBeVisible();
    const rows = page.getByRole('table').first().getByRole('row');
    expect(await rows.count()).toBeGreaterThan(50);
  });

  test('une commune déléguée sans page répond 404', async ({ request }) => {
    const response = await request.get(
      `/commune/${COMMUNE_DELEGUEE_CODE}-beon`,
      {
        maxRedirects: 0,
      },
    );
    expect(response.status()).toBe(404);
  });

  test('un slug inconnu répond 404 sans redirection', async ({ page }) => {
    const response = await page.goto('/commune/99999-commune-inconnue');
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { name: 'Page introuvable', level: 1 }),
    ).toBeVisible();
  });

  test('un code valide avec un nom mal écrit renvoie 301 vers le slug courant', async ({
    request,
  }) => {
    const response = await request.get(
      `/commune/${COMMUNE_CODE}-nom-mal-ecrit`,
      {
        maxRedirects: 0,
      },
    );
    expect(response.status()).toBe(301);
    expect(response.headers()['location']).toMatch(
      new RegExp(`/commune/${COMMUNE_CODE}-[a-z0-9-]+$`),
    );
  });
});

test.describe("Fil d'Ariane de la page commune (#646)", () => {
  test('Accueil > Départements > département > commune, avec lien vers le département', async ({
    page,
  }) => {
    const response = await page.goto(`/commune/${COMMUNE_CODE}-lussan`);
    expect(response?.status()).toBe(200);
    const fil = page.getByRole('navigation', { name: "Fil d'Ariane" });
    await expect(fil).toBeVisible();
    await expect(fil.getByRole('link', { name: 'Accueil' })).toHaveAttribute(
      'href',
      '/',
    );
    await expect(
      fil.getByRole('link', { name: 'Départements' }),
    ).toHaveAttribute('href', '/departements');
    await expect(fil.getByRole('link', { name: 'Gers' })).toHaveAttribute(
      'href',
      '/departement/32-gers',
    );
    await expect(fil.locator('[aria-current="page"]')).toHaveText('Lussan');
    await expect(page.getByRole('link', { name: 'Gers (32)' })).toHaveAttribute(
      'href',
      '/departement/32-gers',
    );
  });

  test('le BreadcrumbList JSON-LD reprend le fil visible', async ({ page }) => {
    await page.goto(`/commune/${COMMUNE_CODE}-lussan`);
    const blocs = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    const breadcrumb = blocs
      .map((b) => JSON.parse(b))
      .find((j) => j['@type'] === 'BreadcrumbList');
    expect(breadcrumb).toBeDefined();
    expect(
      breadcrumb.itemListElement.map((e: { name: string }) => e.name),
    ).toEqual(['Accueil', 'Départements', 'Gers', 'Lussan']);
  });

  test('le fil tient dans la largeur d’un téléphone (390 px)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/commune/${COMMUNE_CODE}-lussan`);
    const fil = page.getByRole('navigation', { name: "Fil d'Ariane" });
    await expect(fil).toBeVisible();
    const boite = await fil.boundingBox();
    expect(boite).not.toBeNull();
    expect(boite!.x + boite!.width).toBeLessThanOrEqual(390);
  });
});
