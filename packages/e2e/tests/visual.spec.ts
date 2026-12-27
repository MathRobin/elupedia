import { test, expect, type Page } from '@playwright/test';

// Choix de consentement déjà posé (refus de la mesure d'audience, #540) : le
// bandeau tarteaucitron ne s'affiche pas, donc il ne peut pas tomber dans une
// capture selon le temps de chargement. Même principe que la fixture partagée.
test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([
    {
      name: 'tarteaucitron',
      value: '!vercelanalytics=false',
      url: new URL(baseURL ?? 'http://localhost:4321').origin,
    },
  ]);
});

// Régression visuelle façon Percy/Chromatic : capture d'écran comparée à une
// baseline committée dans tests/*-snapshots/. Un écart de pixels au-delà du
// seuil (voir playwright.config.ts) fait échouer le test — et donc le check
// CI de la PR. Voir packages/e2e/README.md pour générer/mettre à jour les
// baselines dans le même environnement que la CI (sinon des différences de
// rendu de police entre systèmes produisent de faux positifs).
//
// Les tests tagués @cle forment le sous-ensemble que la CI GitHub relance sur
// chaque PR (`--grep @cle`) ; la suite complète tourne chaque jour sur Dagu.
//
// Deux sources de faux échecs à traiter séparément :
//
// 1. Le contenu qui change au fil de l'ingestion (dates de mise à jour,
//    compteurs, flux de presse). Un `mask` suffit quand la zone garde une
//    taille fixe ; sinon il faut aussi figer sa hauteur ou la sortir du flux,
//    parce qu'un masque recouvre une zone mais ne fige pas ses dimensions.
// 2. Les éléments injectés hors du flux (barre d'outils d'`astro dev`,
//    bandeau de consentement), qui tombent dans la capture ou non selon le
//    temps qu'a mis la page : `hideFloatingChrome` les neutralise.

/**
 * Neutralise les éléments flottants injectés par l'environnement de test,
 * indépendants du contenu de la page :
 *
 * - la barre d'outils d'`astro dev` (`astro-dev-toolbar`), que le serveur de
 *   développement monte après le chargement, en position fixe en bas de la
 *   fenêtre — plusieurs bases committées la contenaient (KNOWN-ISSUES.md) ;
 * - le bandeau tarteaucitron, chargé en `defer` par `BaseLayout.astro`, qui
 *   pose une icône flottante en position fixe, donc à une hauteur qui dépend
 *   du défilement dans une capture `fullPage`.
 *
 * À appeler après `goto`, sur chaque test : c'est du CSS, donc les règles
 * valent aussi pour les éléments qui n'existent pas encore au moment de
 * l'injection. Utile même pour la capture d'un seul élément, qu'un élément en
 * position fixe peut recouvrir.
 */
async function hideFloatingChrome(page: Page): Promise<void> {
  await page.addStyleTag({
    content: [
      'astro-dev-toolbar { display: none !important; }',
      [
        '#tarteaucitronRoot',
        '#tarteaucitronAlertBig',
        '#tarteaucitronAlertSmall',
        '#tarteaucitronIcon',
        '#tarteaucitronBack',
      ].join(', ') + ' { display: none !important; }',
    ].join('\n'),
  });
}

test.describe('Régression visuelle', () => {
  test('page d’accueil', { tag: '@cle' }, async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await hideFloatingChrome(page);

    // Les compteurs d'élus et de scrutins sont au milieu d'un paragraphe :
    // les masquer ne suffirait pas, un chiffre plus long peut déplacer un
    // retour à la ligne et changer la hauteur de toute la page. On les sort
    // du rendu — ce test vérifie la mise en page, pas les chiffres.
    await page.addStyleTag({
      content: '[data-live-counter] { display: none !important; }',
    });

    await expect(page).toHaveScreenshot('home.png', {
      fullPage: true,
      mask: [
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
      await hideFloatingChrome(page);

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
    await hideFloatingChrome(page);
    await expect(page).toHaveScreenshot('a-propos.png', { fullPage: true });
  });

  test('page données personnelles', async ({ page }) => {
    await page.goto('/donnees-personnelles');
    await hideFloatingChrome(page);
    await expect(page).toHaveScreenshot('donnees-personnelles.png', {
      fullPage: true,
    });
  });

  // Seul test encore sensible à l'ingestion : les lignes affichées (groupe
  // politique, circonscription, code INSEE…) dépendent de ce que le RNE
  // publie pour cette élue, et une ligne qui apparaît change la hauteur du
  // bloc. Suivi dans docs/KNOWN-ISSUES.md.
  test(
    'bloc "Mandat en cours" d’une fiche élu',
    { tag: '@cle' },
    async ({ page }) => {
      await page.goto('/elus/francoise-rossignol');
      await hideFloatingChrome(page);
      const mandat = page.locator('#mandat');
      await expect(mandat).toHaveScreenshot('elu-mandat-en-cours.png', {
        mask: [mandat.getByText(/dernière récupération le/)],
      });
    },
  );

  // Intérêt fictif : le tiroir affiche la déclaration HATVP sur laquelle on
  // clique, donc capturer la première de la fiche revenait à committer une
  // base qu'une ingestion pouvait invalider. On ouvre le tiroir en émettant
  // nous-mêmes l'événement que les lignes du tableau émettent (voir
  // `InterestDetailDrawer.tsx`), avec un contenu figé qui remplit toutes les
  // sections optionnelles du composant.
  const INTEREST_FIXTURE = {
    entityName: 'Société Exemple SA',
    type: 'DI',
    category: 'financial_participation',
    roleDescription: 'Associée minoritaire, sans fonction opérationnelle',
    declaredDate: '2024-05-17',
    declarantComment:
      'Participation reçue par succession en 2019.\nAucune rémunération perçue.',
    sourceDocumentUrl: 'https://www.hatvp.fr/exemple-declaration',
    ownershipDetail: '120 parts sur 10 000',
    annualAmount: '12000',
    amountYear: 2024,
    amountIsNet: true,
    updatedAt: '2026-09-04',
    declarationSnapshots: [
      { declarationDate: '2024-05-17', declarationType: 'initial' },
      { declarationDate: '2026-09-04', declarationType: 'modification' },
    ],
  };

  test(
    'tiroir de détail d’un intérêt déclaré',
    { tag: '@cle' },
    async ({ page }) => {
      await page.goto('/elus/anne-marie-nedelec-1');
      await hideFloatingChrome(page);

      const drawer = page.getByRole('dialog', {
        name: /détail de l.intérêt déclaré/i,
      });

      // Le tiroir est monté en `client:idle` : tant que l'île React n'est pas
      // hydratée, personne n'écoute l'événement et il est perdu sans erreur.
      // On réémet jusqu'à ce que le tiroir s'ouvre plutôt que d'attendre un
      // délai arbitraire.
      await expect(async () => {
        await page.evaluate((detail) => {
          window.dispatchEvent(
            new CustomEvent('open-interest-detail', { detail }),
          );
        }, INTEREST_FIXTURE);
        await expect(drawer).toBeVisible({ timeout: 500 });
      }).toPass({ timeout: 15_000 });

      await expect(drawer).toHaveScreenshot('interest-detail-drawer.png');
    },
  );
});
