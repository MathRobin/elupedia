/**
 * Section « Liens extérieurs » de la fiche élu (#534) : le lien `official_page`
 * d'un élu non maire s'affiche en carte « Site web », jamais en pastille
 * « Fiche officielle » ; pour un maire, il reste la carte « Mairie », sans doublon.
 *
 * Données : la base de dev n'a aucun élu non maire avec un `official_page`
 * http(s) (ces liens viennent de la mairie). Variables (sans elles, le test
 * concerné est sauté) :
 * - `E2E_SITE_WEB_SLUG` : slug d'un élu dont un lien `official_page` http(s)
 *   est publié et dont la fiche n'a pas de carte « Mairie » (un élu cumulant
 *   maire et député affiche « Site web ») ;
 * - `E2E_MAIRE_SITE_SLUG` : slug d'un maire dont un lien `official_page`
 *   http(s) est publié.
 *
 * Lancement : `E2E_MAIRE_SITE_SLUG=<slug> yarn test:e2e` (site en dev sur :4321,
 * base de dev uniquement).
 */
import { test, expect } from '../fixtures/test.js';

const SITE_WEB_SLUG = process.env.E2E_SITE_WEB_SLUG;
const MAIRE_SITE_SLUG = process.env.E2E_MAIRE_SITE_SLUG;

test.describe('Fiche élu — lien official_page (#534)', () => {
  test('un élu non maire voit une carte « Site web », sans pastille « Fiche officielle »', async ({
    page,
  }) => {
    test.skip(
      !SITE_WEB_SLUG,
      'Définir E2E_SITE_WEB_SLUG (élu non maire avec un lien official_page http(s))',
    );
    await page.goto(`/elus/${SITE_WEB_SLUG}`);
    const liens = page.locator('#liens');
    const card = liens.getByRole('link', { name: 'Site web, lien externe' });
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute('href', /^https?:\/\//);
    await expect(card).toHaveAttribute('target', '_blank');
    // Une pastille est un lien nommé « Fiche officielle » ; les cartes
    // institutionnelles portent ce mot en sous-titre, pas en nom de lien.
    await expect(
      liens.getByRole('link', { name: /^Fiche officielle$/ }),
    ).toHaveCount(0);
  });

  test('un maire garde une seule carte « Mairie », sans carte « Site web » en doublon', async ({
    page,
  }) => {
    test.skip(
      !MAIRE_SITE_SLUG,
      'Définir E2E_MAIRE_SITE_SLUG (maire avec un lien official_page http(s))',
    );
    await page.goto(`/elus/${MAIRE_SITE_SLUG}`);
    const liens = page.locator('#liens');
    await expect(
      liens.getByRole('link', { name: 'Mairie, lien externe' }),
    ).toHaveCount(1);
    await expect(
      liens.getByRole('link', { name: 'Site web, lien externe' }),
    ).toHaveCount(0);
  });
});
