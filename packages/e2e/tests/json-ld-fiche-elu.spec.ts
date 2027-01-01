import { test, expect } from '../fixtures/test.js';

// Données structurées de la fiche d'un député (#555). Le test extrait chaque
// bloc `application/ld+json` de la page, le parse et vérifie les types attendus
// par schema.org pour Person et BreadcrumbList. Il ne remplace pas le test des
// résultats enrichis de Google, qui se fait à la main après déploiement
// (https://search.google.com/test/rich-results, URL d'une fiche de député).
// Le député est choisi dans l'annuaire filtré sur le type « depute » : le test
// ne dépend d'aucun slug fixe. Site en dev sur :4321, base de dev (voir README).

function parseJsonLdBlocks(raw: string[]): Record<string, unknown>[] {
  return raw.map((text) => JSON.parse(text) as Record<string, unknown>);
}

test.describe('Données structurées de la fiche député (#555)', () => {
  test('les blocs ld+json de la fiche se parsent et respectent Person et BreadcrumbList', async ({
    page,
  }) => {
    await page.goto('/elus?type=depute');
    const deputyLink = page.locator('a[href^="/elus/"]').first();
    await expect(deputyLink).toBeVisible();
    const href = await deputyLink.getAttribute('href');
    expect(href).toMatch(/^\/elus\/[a-z0-9-]+$/);

    await page.goto(href!);

    const raw = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    expect(raw.length).toBeGreaterThanOrEqual(2);
    const blocks = parseJsonLdBlocks(raw);

    const person = blocks.find((b) => b['@type'] === 'Person');
    expect(person, 'un bloc Person').toBeDefined();
    expect(person!['@context']).toBe('https://schema.org');
    expect(typeof person!.name).toBe('string');
    expect((person!.name as string).trim()).not.toBe('');
    expect(person!.url).toBe(`https://www.elupedia.fr${href}`);
    expect(person!['@id']).toBe(person!.url);
    expect(String(person!.jobTitle ?? '')).toMatch(/Dépu/);
    expect(person!.nationality).toEqual({ '@type': 'Country', name: 'France' });
    // Pas de date de naissance, ni complète ni annuelle (#563).
    expect(person).not.toHaveProperty('birthDate');
    expect(person).not.toHaveProperty('birthPlace');
    // Les dates de début et de fin de mandat (hasOccupation) sont affichées sur la fiche ;
    // toute autre date complète serait suspecte.
    const restOfPerson = { ...person, hasOccupation: undefined };
    expect(JSON.stringify(restOfPerson)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // sameAs : la fiche officielle de l'Assemblée nationale doit figurer (assertion ferme).
    expect(Array.isArray(person!.sameAs), 'sameAs est un tableau').toBe(true);
    const sameAs = person!.sameAs as string[];
    for (const url of sameAs) {
      expect(url).toMatch(/^https?:\/\//);
    }
    expect(
      sameAs.some((url) =>
        /^https:\/\/www\.assemblee-nationale\.fr\/dyn\/deputes\/[A-Za-z0-9]+$/.test(
          url,
        ),
      ),
      'une URL de la fiche officielle AN dans sameAs',
    ).toBe(true);

    const breadcrumb = blocks.find((b) => b['@type'] === 'BreadcrumbList');
    expect(breadcrumb, 'un bloc BreadcrumbList').toBeDefined();
    const items = breadcrumb!.itemListElement as Array<Record<string, unknown>>;
    expect(items.length).toBe(3);
    items.forEach((item, index) => {
      expect(item['@type']).toBe('ListItem');
      expect(item.position).toBe(index + 1);
      expect(typeof item.name).toBe('string');
      expect((item.name as string).trim()).not.toBe('');
      expect(String(item.item)).toMatch(/^https:\/\/www\.elupedia\.fr\//);
    });
    expect(items[0].name).toBe('Accueil');
    // #646 : le second échelon est le département du député (lien vers sa page),
    // « Élus » ne sert plus que lorsqu'aucun échelon n'existe.
    expect(String(items[1].item)).toMatch(/\/departement\//);
    expect(items[2].item).toBe(person!.url);
  });
});
