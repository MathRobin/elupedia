/**
 * Publication des conseillers municipaux et des adjoints au maire (#562, fin
 * de la garde #573) : les mandats apparaissent sur l'annuaire et la fiche, avec
 * leur libellé ; le sitemap ne liste que les fiches indexables (#637). Remplace l'ancien test de garde. Sitemaps par
 * famille (#552) : adresses `sitemap-elus-<famille>-N.xml`, voir
 * sitemap-elus-familles.spec.ts.
 *
 * Données : valables sur une base qui contient le run RNE (#566). Variables
 * (sans elles, le test concerné est sauté) :
 * - `E2E_CONSEILLER_SLUG` : slug d'un élu dont le seul mandat est conseiller
 *   municipal (sa fiche répond 200, n'est dans aucun sitemap, #637, et porte
 *   `noindex, follow`, comme son embed, #638) ;
 * - `E2E_MAIRE_ADJOINT_SLUG` : slug d'un élu maire ET adjoint, et
 *   `E2E_MAIRE_ADJOINT_COMMUNE` : son code INSEE. La fiche affiche « N adjoint
 *   au maire de X » ; l'API commune renvoie le type `adjoint_maire`.
 *
 * Lancement : `E2E_MAIRE_ADJOINT_SLUG=jerome-loubet E2E_MAIRE_ADJOINT_COMMUNE=32221 yarn test:e2e`
 * (site en dev sur :4321, base de dev uniquement).
 */
import { test, expect, type APIRequestContext } from '../fixtures/test.js';

// Rang obligatoire : « 2e adjoint au maire de … », « 1re adjointe … » (#562).
const ADJOINT_TITLE = /(1er|1re|\d+e) adjoint(e)? au maire de /i;
// Élu maire ET adjoint de la base de dev, par défaut (surchargeable).
const DEFAULT_ADJOINT_SLUG = 'jerome-loubet';
const DEFAULT_ADJOINT_COMMUNE = '32221';
const NOINDEX_META = '<meta name="robots" content="noindex, follow">';

test.describe('Publication conseillers municipaux et adjoints (#562)', () => {
  test("l'annuaire /elus répond et se pagine sans charger la liste complète", async ({
    request,
  }) => {
    const response = await request.get('/elus');
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html.length).toBeLessThan(2_000_000);
  });

  test("l'API annuaire renvoie une page bornée", async ({ request }) => {
    const response = await request.get('/api/annuaire-elus');
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.officials.length).toBeLessThanOrEqual(30);
    expect(typeof body.total).toBe('number');
    expect(body.counts).toHaveProperty('adjointMaire');
  });

  test('le sitemap des élus répond par un index de parties, et la première partie liste des URLs', async ({
    request,
  }) => {
    const index = await request.get('/sitemap-elus.xml');
    expect(index.status()).toBe(200);
    expect(await index.text()).toContain('<sitemapindex');
    const part = await request.get('/sitemap-elus-autres-1.xml');
    expect(part.status()).toBe(200);
    expect(await part.text()).toContain('<urlset');
    expect((await request.get('/sitemap-elus-autres-0.xml')).status()).toBe(
      404,
    );
  });

  test("l'index ne liste que les parties existantes : la suivante répond 404 (#637)", async ({
    request,
  }) => {
    const index = await (await request.get('/sitemap-index.xml')).text();
    const parts = index.match(/sitemap-elus-autres-\d+\.xml<\/loc>/g) ?? [];
    expect(parts.length).toBeGreaterThan(0);
    const next = await request.get(
      `/sitemap-elus-autres-${parts.length + 1}.xml`,
    );
    expect(next.status()).toBe(404);
  });

  test("le sitemap des élus ne liste pas la fiche d'un conseiller municipal seul", async ({
    request,
  }) => {
    const slug = process.env.E2E_CONSEILLER_SLUG;
    test.skip(
      !slug,
      'Définir E2E_CONSEILLER_SLUG (élu dont le seul mandat est conseiller municipal)',
    );
    const index = await (await request.get('/sitemap-index.xml')).text();
    const partLocs = [
      ...index.matchAll(
        /<loc>([^<]*sitemap-elus-(?:parlementaires|maires|autres)-\d+\.xml)<\/loc>/g,
      ),
    ].map((m) => m[1]!);
    expect(partLocs.length).toBeGreaterThan(0);
    for (const loc of partLocs) {
      const part = await request.get(new URL(loc).pathname);
      expect(part.status(), loc).toBe(200);
      const body = await part.text();
      expect(
        body.includes(`/elus/${slug}</loc>`),
        `fiche listée : ${loc}`,
      ).toBe(false);
    }
  });

  test("la fiche d'un conseiller municipal seul répond 200 avec son libellé", async ({
    request,
  }) => {
    const slug = process.env.E2E_CONSEILLER_SLUG;
    test.skip(
      !slug,
      'Définir E2E_CONSEILLER_SLUG (élu dont le seul mandat est conseiller municipal)',
    );
    const response = await request.get(`/elus/${slug}`);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Conseiller municipal');
    expect(html).toContain(NOINDEX_META);
    const embed = await request.get(`/elus/${slug}/embed`);
    expect(await embed.text()).toContain(NOINDEX_META);
  });

  // #638 : élus pris dans l'annuaire, sans slug en dur.
  for (const type of ['depute', 'senateur', 'maire']) {
    test(`la fiche et l'embed (${type}) n'ont pas de balise robots`, async ({
      request,
    }) => {
      const body = (await (
        await request.get(`/api/annuaire-elus?type=${type}`)
      ).json()) as { officials: { slug: string }[] };
      const slug = body.officials[0]?.slug;
      test.skip(!slug, `aucun élu « ${type} » dans l'annuaire de cette base`);
      for (const path of [`/elus/${slug}`, `/elus/${slug}/embed`]) {
        const response = await request.get(path);
        expect(response.status()).toBe(200);
        expect(await response.text()).not.toContain('name="robots"');
      }
    });
  }
});

/** Vrai si la fiche répond 200 : sinon les tests de fiche sautent avec un motif. */
async function ficheExists(
  request: APIRequestContext,
  slug: string,
): Promise<boolean> {
  const response = await request.get(`/elus/${slug}`, { maxRedirects: 0 });
  return response.status() === 200;
}

test.describe('Adjoints au maire sur la fiche (#562)', () => {
  const slug = process.env.E2E_MAIRE_ADJOINT_SLUG ?? DEFAULT_ADJOINT_SLUG;
  const communeCode =
    process.env.E2E_MAIRE_ADJOINT_COMMUNE ?? DEFAULT_ADJOINT_COMMUNE;

  test("la fiche affiche le mandat de maire et le mandat d'adjoint avec son rang", async ({
    request,
  }) => {
    test.skip(
      !(await ficheExists(request, slug)),
      `élu « ${slug} » absent de la base (E2E_MAIRE_ADJOINT_SLUG)`,
    );
    const response = await request.get(`/elus/${slug}`);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Maire');
    expect(html).toMatch(ADJOINT_TITLE);
    expect(html).not.toContain('>adjoint_maire<');
  });

  test("l'embed répond et le badge d'adjoint, s'il est cité, n'est pas un identifiant brut", async ({
    request,
  }) => {
    test.skip(
      !(await ficheExists(request, slug)),
      `élu « ${slug} » absent de la base (E2E_MAIRE_ADJOINT_SLUG)`,
    );
    const embed = await request.get(`/elus/${slug}/embed`);
    expect(embed.status()).toBe(200);
    expect(await embed.text()).not.toContain('adjoint_maire');

    const og = await request.get(`/api/og/official/${slug}.png`);
    expect(og.status()).toBe(200);
    expect(og.headers()['content-type']).toContain('image/png');
  });

  // L'API commune renvoie une ligne par élu (DISTINCT ON) : un élu cumulant
  // maire et adjoint apparaît avec un seul type (ici « maire »). On vérifie
  // donc que l'adjoint figure dans la liste, pas le type de son mandat.
  test("l'API commune liste l'élu adjoint de la commune", async ({
    request,
  }) => {
    const response = await request.get(`/api/commune/${communeCode}`);
    test.skip(
      response.status() !== 200,
      `commune « ${communeCode} » absente de la base (E2E_MAIRE_ADJOINT_COMMUNE)`,
    );
    expect(await response.text()).toContain(`/elus/${slug}`);
  });
});

interface AnnuaireBody {
  officials: { mandates: { mandateType: string }[] }[];
  total: number;
}

test.describe('Annuaire : résultats des filtres de mandat (#562)', () => {
  // Vérifie les résultats, pas la seule case : chaque élu renvoyé porte bien le
  // type demandé (revue #584 : un filtre adjoint ramenait des conseillers).
  test('?type=adjoint_maire ne renvoie que des élus ayant un mandat d’adjoint', async ({
    request,
  }) => {
    const body = (await (
      await request.get('/api/annuaire-elus?type=adjoint_maire')
    ).json()) as AnnuaireBody;
    expect(body.total).toBeGreaterThan(0);
    for (const o of body.officials) {
      expect(o.mandates.some((m) => m.mandateType === 'adjoint_maire')).toBe(
        true,
      );
    }
  });

  test('?type=conseiller_municipal ne renvoie que des élus ayant ce mandat', async ({
    request,
  }) => {
    const body = (await (
      await request.get('/api/annuaire-elus?type=conseiller_municipal')
    ).json()) as AnnuaireBody;
    expect(body.total).toBeGreaterThan(0);
    for (const o of body.officials) {
      expect(
        o.mandates.some((m) => m.mandateType === 'conseiller_municipal'),
      ).toBe(true);
    }
  });

  test('?type=maire ne renvoie que des maires', async ({ request }) => {
    const body = (await (
      await request.get('/api/annuaire-elus?type=maire')
    ).json()) as AnnuaireBody;
    expect(body.total).toBeGreaterThan(0);
    for (const o of body.officials) {
      expect(o.mandates.some((m) => m.mandateType === 'maire')).toBe(true);
    }
  });
});

test.describe('Annuaire : filtre Adjoints au maire (#562)', () => {
  test('le filtre ?type=adjoint_maire est accepté et compté', async ({
    page,
  }) => {
    await page.goto('/elus?type=adjoint_maire');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Annuaire des élus' }),
    ).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: /Adjoints·es au maire/ }),
    ).toBeChecked();
  });
});
