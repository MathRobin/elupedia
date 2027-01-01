import { test, expect } from '../fixtures/test.js';
import type { Page } from '@playwright/test';

// Débordement horizontal et texte coupé à 320 et 375 px sur la page d'un scrutin
// et sur une page d'élection (correctifs site : grilles sans `grid-cols-1`,
// champ de recherche sans `min-w-0`, intitulés en `truncate` remplacés par un
// retour à la ligne). Deux mesures : la largeur du document ne dépasse pas la
// fenêtre, et aucun texte visible n'est coupé par un ancêtre en
// `overflow` non visible (sauf texte de lecteur d'écran).
// Le test prend le premier scrutin et la première élection listés sur /votes
// et /elections : il ne dépend pas de données précises.
// Lancement : `yarn test:e2e` (site en dev sur :4321).

async function mesurer(
  page: Page,
): Promise<{ debordement: boolean; coupes: number }> {
  return page.evaluate(() => {
    const debordement =
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth;
    const coupes = Array.from(document.querySelectorAll('main *')).filter(
      (el) => {
        const cs = getComputedStyle(el);
        return (
          cs.overflowX !== 'visible' &&
          el.scrollWidth > el.clientWidth + 1 &&
          !el.classList.contains('sr-only') &&
          (el.textContent ?? '').trim() !== ''
        );
      },
    ).length;
    return { debordement, coupes };
  });
}

async function premierLien(
  page: Page,
  chemin: string,
  selecteur: string,
): Promise<string | null> {
  await page.goto(chemin);
  return page.locator(selecteur).first().getAttribute('href');
}

for (const largeur of [320, 375]) {
  test.describe(`Débordement horizontal à ${largeur} px`, () => {
    test.use({ viewport: { width: largeur, height: 812 } });

    test('la page d un scrutin ne déborde pas et ne coupe aucun texte', async ({
      page,
    }) => {
      const href = await premierLien(page, '/votes', 'a[href^="/scrutins/"]');
      test.skip(!href, 'aucun scrutin listé sur la base de dev');
      await page.goto(href as string);
      expect(await mesurer(page)).toEqual({ debordement: false, coupes: 0 });
    });

    test('la page d une élection ne déborde pas et ne coupe aucun texte', async ({
      page,
    }) => {
      const href = await premierLien(
        page,
        '/elections',
        'a[href^="/elections/senatoriale/"]',
      );
      test.skip(!href, 'aucune élection sénatoriale listée sur la base de dev');
      await page.goto(href as string);
      expect(await mesurer(page)).toEqual({ debordement: false, coupes: 0 });
    });
  });
}
