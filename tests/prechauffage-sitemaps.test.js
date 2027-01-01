/**
 * Pré-chauffage des sitemaps (#640) : fonctions pures et appels simulés. Aucun
 * appel réseau réel : fetch est remplacé par une fausse fonction.
 */
import { describe, it, expect } from 'vitest';
import {
  appeler,
  lireLocs,
  parPool,
  prechauffer,
  separerLocs,
} from '../scripts/prechauffage-sitemaps.mjs';

const BASE = 'https://site.example.test';
const INDEX = `<?xml version="1.0"?>
<sitemapindex>
  <sitemap><loc>${BASE}/sitemap-static.xml</loc></sitemap>
  <sitemap><loc>${BASE}/sitemap-elus-maires-1.xml</loc></sitemap>
  <sitemap><loc>https://autre.example.test/sitemap.xml</loc></sitemap>
  <sitemap><loc>${BASE}/sitemap-scrutins.xml?a=1&amp;b=2</loc></sitemap>
</sitemapindex>`;

function reponse(corps, { status = 200, cache = 'MISS' } = {}) {
  const headers = new Headers();
  if (cache !== null) headers.set('x-vercel-cache', cache);
  return new Response(corps, { status, headers });
}

// Fetch simulé : sert l'index, puis une réponse par URL demandée.
function fauxFetch(routes) {
  const appels = [];
  const fetchImpl = async (url) => {
    appels.push(String(url));
    const r = routes[String(url)];
    if (r instanceof Error) throw r;
    if (!r) return reponse('', { status: 404 });
    return r();
  };
  return { fetchImpl, appels };
}

describe('lireLocs', () => {
  it('extrait les <loc>, décode les entités et dédoublonne', () => {
    const locs = lireLocs(INDEX + `<loc> ${BASE}/sitemap-static.xml </loc>`);
    expect(locs).toEqual([
      `${BASE}/sitemap-static.xml`,
      `${BASE}/sitemap-elus-maires-1.xml`,
      'https://autre.example.test/sitemap.xml',
      `${BASE}/sitemap-scrutins.xml?a=1&b=2`,
    ]);
  });
});

describe('separerLocs', () => {
  it('garde le même protocole et hôte, ignore le reste', () => {
    const { aAppeler, ignorees } = separerLocs(
      [
        `${BASE}/a.xml`,
        'https://autre.example.test/b.xml',
        'http://site.example.test/c.xml',
        'pas une url',
      ],
      BASE,
    );
    expect(aAppeler).toEqual([`${BASE}/a.xml`]);
    expect(ignorees.map((i) => i.raison)).toEqual([
      'hôte autre.example.test',
      'hôte site.example.test',
      'adresse invalide',
    ]);
  });
});

describe('appeler', () => {
  it('journalise code, durée et x-vercel-cache', async () => {
    const { fetchImpl } = fauxFetch({
      [`${BASE}/a.xml`]: () => reponse('ok', { cache: 'HIT' }),
    });
    const r = await appeler(`${BASE}/a.xml`, { fetchImpl });
    expect(r.statut).toBe(200);
    expect(r.cache).toBe('HIT');
    expect(typeof r.ms).toBe('number');
    expect(r.erreur).toBeNull();
  });

  it('marque absent quand l en-tête manque', async () => {
    const { fetchImpl } = fauxFetch({
      [`${BASE}/a.xml`]: () => reponse('ok', { cache: null }),
    });
    expect((await appeler(`${BASE}/a.xml`, { fetchImpl })).cache).toBe(
      'absent',
    );
  });

  it('transforme une erreur réseau en résultat, sans lever', async () => {
    const { fetchImpl } = fauxFetch({
      [`${BASE}/a.xml`]: new Error('réseau coupé'),
    });
    const r = await appeler(`${BASE}/a.xml`, { fetchImpl });
    expect(r.statut).toBeNull();
    expect(r.erreur).toBe('réseau coupé');
  });

  it('signale le délai dépassé', async () => {
    const fetchImpl = (url, { signal }) =>
      new Promise((_, rejeter) => {
        signal.addEventListener('abort', () => {
          const e = new Error('abort');
          e.name = 'TimeoutError';
          rejeter(e);
        });
      });
    const r = await appeler(`${BASE}/lent.xml`, { fetchImpl, delaiMs: 20 });
    expect(r.erreur).toBe('délai de 20 ms dépassé');
  });

  it('marque lente une réponse au-delà du seuil', async () => {
    const { fetchImpl } = fauxFetch({ [`${BASE}/a.xml`]: () => reponse('ok') });
    const r = await appeler(`${BASE}/a.xml`, { fetchImpl, seuilLentMs: -1 });
    expect(r.lent).toBe(true);
  });
});

describe('parPool', () => {
  it('ne dépasse jamais la limite de simultanéité', async () => {
    let actifs = 0;
    let max = 0;
    const items = [1, 2, 3, 4, 5, 6];
    const res = await parPool(items, 2, async (x) => {
      actifs += 1;
      max = Math.max(max, actifs);
      await new Promise((r) => setTimeout(r, 5));
      actifs -= 1;
      return x * 10;
    });
    expect(max).toBe(2);
    expect(res).toEqual([10, 20, 30, 40, 50, 60]);
  });
});

describe('prechauffer', () => {
  function lancer(routes, extra = {}) {
    const { fetchImpl, appels } = fauxFetch({
      [`${BASE}/sitemap-index.xml`]: () => reponse(INDEX, { cache: 'MISS' }),
      ...routes,
    });
    const journal = [];
    const alertes = [];
    const promesse = prechauffer({
      base: BASE,
      attenteS: 0,
      fetchImpl,
      sleep: async () => {},
      log: (m) => journal.push(m),
      avertir: (m) => alertes.push(m),
      ...extra,
    });
    return { promesse, appels, journal, alertes };
  }

  it('appelle une fois chaque adresse du même hôte, sans toucher aux autres', async () => {
    const { promesse, appels, alertes } = lancer({
      [`${BASE}/sitemap-static.xml`]: () => reponse('x', { cache: 'HIT' }),
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(appels).toEqual([
      `${BASE}/sitemap-index.xml`,
      `${BASE}/sitemap-static.xml`,
      `${BASE}/sitemap-elus-maires-1.xml`,
      `${BASE}/sitemap-scrutins.xml?a=1&b=2`,
    ]);
    expect(bilan).toMatchObject({
      indexOk: true,
      appels: 4,
      echecs: 0,
      ignorees: 1,
    });
    expect(alertes.some((a) => a.includes('autre.example.test'))).toBe(true);
  });

  it('avertit sur un code 500 sans échouer', async () => {
    const { promesse, alertes } = lancer({
      [`${BASE}/sitemap-static.xml`]: () => reponse('', { status: 500 }),
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(bilan.echecs).toBe(1);
    expect(
      alertes.some((a) => a.includes('échec') && a.includes('sitemap-static')),
    ).toBe(true);
  });

  it('avertit et n appelle aucune adresse si l index reste illisible', async () => {
    const { promesse, appels, alertes } = lancer({
      [`${BASE}/sitemap-index.xml`]: () => reponse('', { status: 503 }),
    });
    const bilan = await promesse;
    expect(bilan.indexOk).toBe(false);
    // Deux tentatives sur l'index (5xx réessayable), rien d'autre.
    expect(appels).toEqual([
      `${BASE}/sitemap-index.xml`,
      `${BASE}/sitemap-index.xml`,
    ]);
    expect(alertes.some((a) => a.includes('index illisible'))).toBe(true);
  });

  it('réessaie l index une fois après un délai, puis pré-chauffe', async () => {
    let tentatives = 0;
    const { promesse, appels } = lancer({
      [`${BASE}/sitemap-index.xml`]: () => {
        tentatives += 1;
        if (tentatives === 1) {
          const e = new Error('abort');
          e.name = 'TimeoutError';
          throw e;
        }
        return reponse(INDEX, { cache: 'MISS' });
      },
      [`${BASE}/sitemap-static.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(bilan).toMatchObject({ indexOk: true, echecs: 0, appels: 5 });
    expect(appels.filter((u) => u.endsWith('sitemap-index.xml'))).toHaveLength(
      2,
    );
  });

  it('réessaie une fois une adresse en délai, puis la compte comme réussie', async () => {
    let statique = 0;
    const { promesse, appels, alertes } = lancer({
      [`${BASE}/sitemap-static.xml`]: () => {
        statique += 1;
        if (statique === 1) {
          const e = new Error('abort');
          e.name = 'TimeoutError';
          throw e;
        }
        return reponse('x', { cache: 'HIT' });
      },
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(appels.filter((u) => u.endsWith('sitemap-static.xml'))).toHaveLength(
      2,
    );
    expect(bilan).toMatchObject({ echecs: 0, appels: 5 });
    expect(alertes.some((a) => a.includes('sitemap-static'))).toBe(false);
  });

  it('ne suit pas une redirection vers un autre hôte et ne l appelle pas', async () => {
    const { promesse, appels, alertes } = lancer({
      [`${BASE}/sitemap-static.xml`]: () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://autre.example.test/x.xml' },
        }),
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(appels.some((u) => u.includes('autre.example.test'))).toBe(false);
    expect(bilan.echecs).toBe(1);
    expect(alertes.some((a) => a.includes('non suivie'))).toBe(true);
  });

  it('suit une redirection vers le même hôte', async () => {
    const { promesse, appels } = lancer({
      [`${BASE}/sitemap-static.xml`]: () =>
        new Response(null, {
          status: 301,
          headers: { location: '/sitemap-static-2.xml' },
        }),
      [`${BASE}/sitemap-static-2.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-elus-maires-1.xml`]: () => reponse('x'),
      [`${BASE}/sitemap-scrutins.xml?a=1&b=2`]: () => reponse('x'),
    });
    const bilan = await promesse;
    expect(appels).toContain(`${BASE}/sitemap-static-2.xml`);
    expect(bilan.echecs).toBe(0);
  });

  it('n appelle plus rien une fois le budget épuisé, et le signale', async () => {
    const { promesse, appels, alertes } = lancer({}, { budgetMs: 0 });
    const bilan = await promesse;
    expect(appels).toEqual([`${BASE}/sitemap-index.xml`]);
    expect(bilan.nonAppelees).toBe(3);
    expect(alertes.some((a) => a.includes('budget'))).toBe(true);
  });

  it('ne lève jamais si l URL de base est invalide', async () => {
    const bilan = await prechauffer({
      base: 'pas une url',
      attenteS: 0,
      fetchImpl: async () => reponse(''),
      log: () => {},
      avertir: () => {},
    });
    expect(bilan.indexOk).toBe(false);
  });
});
