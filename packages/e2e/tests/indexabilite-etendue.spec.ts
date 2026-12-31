/**
 * Indexabilité étendue (#728) : une fiche dont les mandats publics sont tous de
 * type conseiller municipal, adjoint, conseiller communautaire ou d'arrondissement
 * (et sans HATVP, parrainage ni presse) porte `noindex, follow`, sort des
 * sitemaps et de la liste par défaut de l'annuaire, mais reste trouvée par la
 * recherche par nom. Sans données nommées : l'élu non indexable est pris dans
 * l'annuaire ; si la base n'en a aucun, le test est sauté avec son motif.
 *
 * Lancement : `yarn test:e2e` (site en dev sur :4321, base de dev uniquement).
 */
import { test, expect } from '../fixtures/test.js';

const NOINDEX_META = '<meta name="robots" content="noindex, follow">';

interface ListedOfficial {
  slug: string | null;
  firstName: string;
  lastName: string;
  indexable: boolean;
}

test.describe('Indexabilité étendue (#728)', () => {
  test('la liste par défaut de l’API ne renvoie que des fiches indexables', async ({
    request,
  }) => {
    const body = (await (await request.get('/api/annuaire-elus')).json()) as {
      officials: ListedOfficial[];
    };
    expect(body.officials.length).toBeGreaterThan(0);
    expect(body.officials.every((official) => official.indexable)).toBe(true);
  });

  test('une recherche par nom renvoie la fiche non indexable, avec son drapeau', async ({
    request,
  }) => {
    // Filtre de type seul : la liste n'est plus « par défaut », la fiche non indexable y figure.
    const listed = (await (
      await request.get('/api/annuaire-elus?type=conseiller_municipal')
    ).json()) as { officials: ListedOfficial[] };
    const hidden = listed.officials.find(
      (official) => !official.indexable && official.slug,
    );
    test.skip(
      !hidden,
      'aucun conseiller municipal non indexable dans la première page de la base',
    );
    const name = `${hidden!.lastName} ${hidden!.firstName}`;
    const found = (await (
      await request.get(`/api/annuaire-elus?q=${encodeURIComponent(name)}`)
    ).json()) as { officials: ListedOfficial[] };
    const match = found.officials.find((o) => o.slug === hidden!.slug);
    expect(match, `« ${name} » absent de la recherche`).toBeDefined();
    expect(match!.indexable).toBe(false);
  });

  test('la fiche non indexable porte noindex, et l’annuaire par défaut ne la cite pas', async ({
    request,
  }) => {
    const listed = (await (
      await request.get('/api/annuaire-elus?type=conseiller_municipal')
    ).json()) as { officials: ListedOfficial[] };
    const hidden = listed.officials.find(
      (official) => !official.indexable && official.slug,
    );
    test.skip(
      !hidden,
      'aucun conseiller municipal non indexable dans la première page de la base',
    );
    const fiche = await request.get(`/elus/${hidden!.slug}`);
    expect(fiche.status()).toBe(200);
    expect(await fiche.text()).toContain(NOINDEX_META);
    const annuaire = await (await request.get('/elus')).text();
    expect(annuaire).not.toContain(`/elus/${hidden!.slug}"`);
  });

  test('le sitemap ne liste pas la fiche non indexable', async ({
    request,
  }) => {
    // Parties à froid lentes sur la base de dev (bornes et lecture, #728) : délai élargi.
    test.setTimeout(240_000);
    const listed = (await (
      await request.get('/api/annuaire-elus?type=conseiller_municipal')
    ).json()) as { officials: ListedOfficial[] };
    const hidden = listed.officials.find(
      (official) => !official.indexable && official.slug,
    );
    test.skip(
      !hidden,
      'aucun conseiller municipal non indexable dans la première page de la base',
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
      expect(
        (await part.text()).includes(`/elus/${hidden!.slug}</loc>`),
        `fiche listée : ${loc}`,
      ).toBe(false);
    }
  });
});
