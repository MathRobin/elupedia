import { test, expect } from '@playwright/test';

// Régression visuelle façon Percy/Chromatic : capture d'écran comparée à une
// baseline committée dans tests/*-snapshots/. Un écart de pixels au-delà du
// seuil (voir playwright.config.ts) fait échouer le test — et donc le check
// CI de la PR. Voir packages/e2e/README.md pour générer/mettre à jour les
// baselines dans le même environnement que la CI (sinon des différences de
// rendu de police entre systèmes produisent de faux positifs).
//
// Les zones dont le contenu change au fil de l'ingestion (dates de mise à
// jour, compteurs, flux de presse) sont masquées : ce test vérifie la mise en
// page et le style, pas le contenu.

test.describe('Régression visuelle', () => {
  test('page d’accueil', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    await expect(page).toHaveScreenshot('home.png', {
      fullPage: true,
      mask: [
        page.locator('main p').filter({ hasText: 'Élupedia consolide' }),
        // Badge qui bascule d'« à venir » à « récente » à la date du scrutin.
        page
          .locator('main span')
          .filter({ hasText: /^Élection (à venir|récente)/ }),
      ],
    });
  });

  // Deux zones de cette page viennent de l'ingestion, pas de l'éditorial : la
  // couverture des votes et la photo de chaque candidat. Le reste (calendrier,
  // règles, noms et partis des candidatures déclarées) est écrit à la main.
  for (const [name, viewport] of [
    ['presidentielle-2027.png', { width: 1280, height: 900 }],
    ['presidentielle-2027-mobile.png', { width: 390, height: 844 }],
  ] as const) {
    test(`page présidentielle 2027 (${viewport.width}px)`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/elections/presidentielle-2027');

      // Un masque recouvre une zone mais ne fige pas sa hauteur. La couverture
      // des votes rend une ligne par chambre où Élupedia a des votes : le jour
      // où une ingestion a ajouté les votes du Parlement européen, les cartes
      // des eurodéputés ont gagné une ligne, la page a pris 96 px et la
      // comparaison a échoué sur la hauteur de l'image entière. On sort donc
      // ces lignes du flux et on donne au bloc une hauteur constante, exprimée
      // en rem pour ne pas dépendre du rendu des polices.
      await page.addStyleTag({
        content: [
          '[data-vote-coverage] > * { display: none !important; }',
          '[data-vote-coverage] { height: 2.5rem !important; overflow: hidden !important; }',
          // Le site est servi par `astro dev` (voir webServer dans
          // playwright.config.ts), qui injecte sa barre d'outils flottante.
          // Elle se monte après le chargement, donc elle tombe dans la capture
          // ou non selon le temps qu'a mis la page : les bases committées des
          // autres tests la contiennent par endroits. Masquée ici pour que ces
          // deux captures ne dépendent pas de ce hasard — la règle s'applique
          // même si l'élément n'existe pas encore.
          'astro-dev-toolbar { display: none !important; }',
          // Même histoire pour le bandeau de consentement tarteaucitron : il
          // est chargé en `defer` par BaseLayout et pose une icône flottante
          // en position fixe, donc à une hauteur qui dépend du défilement
          // dans une capture `fullPage`. Observé en CI : l'icône était dans
          // la capture obtenue et pas dans la base, pour 446 pixels d'écart.
          [
            '#tarteaucitronRoot',
            '#tarteaucitronAlertBig',
            '#tarteaucitronAlertSmall',
            '#tarteaucitronIcon',
            '#tarteaucitronBack',
          ].join(', ') + ' { display: none !important; }',
        ].join('\n'),
      });

      await expect(page).toHaveScreenshot(name, {
        fullPage: true,
        mask: [
          page.locator('[data-vote-coverage]'),
          // La photo vient de la fiche de l'élu : ses pixels changent à chaque
          // ingestion de photos, et une fiche qui en gagne ou en perd une
          // bascule entre l'image et le placeholder. Sa taille est fixe
          // (h-16 w-16), donc le masque suffit ici, sans toucher à la hauteur.
          page.locator('[data-candidate-photo]'),
        ],
      });
    });
  }

  test('page à propos', async ({ page }) => {
    await page.goto('/a-propos');
    await expect(page).toHaveScreenshot('a-propos.png', { fullPage: true });
  });

  test('page données personnelles', async ({ page }) => {
    await page.goto('/donnees-personnelles');
    await expect(page).toHaveScreenshot('donnees-personnelles.png', {
      fullPage: true,
    });
  });

  test('bloc "Mandat en cours" d’une fiche élu', async ({ page }) => {
    await page.goto('/elus/francoise-rossignol');
    const mandat = page.locator('#mandat');
    await expect(mandat).toHaveScreenshot('elu-mandat-en-cours.png', {
      mask: [mandat.getByText(/dernière récupération le/)],
    });
  });

  test('tiroir de détail d’un intérêt déclaré', async ({ page }) => {
    await page.goto('/elus/anne-marie-nedelec-1');
    await page.locator('[data-interest-detail]').first().click();
    const drawer = page.getByRole('dialog', {
      name: /détail de l.intérêt déclaré/i,
    });
    await expect(drawer).toBeVisible();
    await expect(drawer).toHaveScreenshot('interest-detail-drawer.png');
  });
});
