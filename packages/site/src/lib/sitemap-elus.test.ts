/**
 * Tests de lib/sitemap-elus.ts (#570) : découpage du sitemap des élus en
 * parties de 50 000 URLs, sans base. La source est une liste en mémoire qui
 * applique la même garde (`isOfficialPublic`, miroir TypeScript de
 * `publicOfficialCondition`) que la requête SQL.
 */
import { describe, it, expect } from 'vitest';
import { isOfficialPublic } from '../../../shared/src/public-visibility.ts';
import {
  ELUS_SITEMAP_PART_SIZE,
  buildElusPartXml,
  elusPartLocs,
  elusSitemapPartCount,
  elusUrlEntry,
  readElusPart,
  sitemapIndexXml,
  type ElusSitemapSource,
} from './sitemap-elus.js';

interface FakeOfficial {
  id: string;
  slug: string;
  mandateTypes: string[];
}

/** Ids en ordre pseudo-aléatoire, pour ne pas coïncider avec l'ordre d'insertion. */
function fakeOfficials(count: number): FakeOfficial[] {
  return Array.from({ length: count }, (_, i) => {
    const hash = ((i * 2654435761) % 4294967296).toString(16).padStart(8, '0');
    const mandateTypes =
      i % 3 === 0
        ? ['conseiller_municipal']
        : i % 11 === 0
          ? ['adjoint_maire']
          : i % 7 === 0
            ? ['maire', 'adjoint_maire']
            : ['maire'];
    return {
      id: `${hash}-${String(i).padStart(7, '0')}`,
      slug: `elu-${i}`,
      mandateTypes,
    };
  });
}

/** Source en mémoire : fiches publiques seulement, triées par id. */
function fakeSource(all: FakeOfficial[]): ElusSitemapSource {
  const publics = all
    .filter((o) => isOfficialPublic(o.mandateTypes))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const firstAfter = (id: string) => {
    let lo = 0;
    let hi = publics.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (publics[mid]!.id > id) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  return {
    async count() {
      return publics.length;
    },
    async idAt(position) {
      return publics[position]?.id ?? null;
    },
    async page(after, upTo, limit) {
      const out: { id: string; slug: string }[] = [];
      for (
        let i = after === null ? 0 : firstAfter(after);
        i < publics.length && out.length < limit;
        i++
      ) {
        const row = publics[i]!;
        if (upTo !== null && row.id > upTo) break;
        out.push({ id: row.id, slug: row.slug });
      }
      return out;
    },
  };
}

const LOC_RE = /<loc>https:\/\/www\.elupedia\.fr\/elus\/([^<]+)<\/loc>/g;

function slugsOf(xml: string): string[] {
  return [...xml.matchAll(LOC_RE)].map((m) => m[1]!);
}

describe('elusSitemapPartCount', () => {
  it('une partie au moins, même sans fiche', () => {
    expect(elusSitemapPartCount(0)).toBe(1);
  });

  it('50 000 URLs tiennent dans une partie, la 50 001e en ouvre une autre', () => {
    expect(elusSitemapPartCount(50_000)).toBe(1);
    expect(elusSitemapPartCount(50_001)).toBe(2);
    expect(elusSitemapPartCount(100_000)).toBe(2);
    expect(elusSitemapPartCount(527_876)).toBe(11);
  });
});

describe('parties du sitemap des élus', () => {
  // 200 000 fiches, dont environ 40 % masquées par la garde : environ 120 000
  // publiques, soit deux parties pleines et une troisième partielle.
  const all = fakeOfficials(200_000);
  const source = fakeSource(all);
  const expected = all
    .filter((o) => isOfficialPublic(o.mandateTypes))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((o) => o.slug);

  it('une URL par fiche publique, exactement une fois, dans l’ordre des ids', async () => {
    const count = await source.count();
    const parts = elusSitemapPartCount(count);
    const listed: string[] = [];
    for (let part = 0; part < parts; part++) {
      listed.push(...slugsOf(await buildElusPartXml(source, part)));
    }
    expect(listed.length).toBe(expected.length);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toEqual(expected);
  });

  it('aucune partie ne dépasse 50 000 URLs', async () => {
    const parts = elusSitemapPartCount(await source.count());
    for (let part = 0; part < parts; part++) {
      const rows = await readElusPart(source, part, 4_000);
      expect(rows.length).toBeLessThanOrEqual(ELUS_SITEMAP_PART_SIZE);
    }
  });

  it('une fiche masquée (conseiller municipal seul, adjoint seul) n’apparaît dans aucune partie', async () => {
    const parts = elusSitemapPartCount(await source.count());
    const hidden = new Set(
      all.filter((o) => !isOfficialPublic(o.mandateTypes)).map((o) => o.slug),
    );
    expect(hidden.size).toBeGreaterThan(0);
    for (let part = 0; part < parts; part++) {
      const xml = await buildElusPartXml(source, part);
      for (const slug of slugsOf(xml)) expect(hidden.has(slug)).toBe(false);
    }
  });

  it('la taille de lot ne change pas le contenu (lot de 1 000 contre lot par défaut)', async () => {
    const small = await readElusPart(source, 1, 1_000);
    const big = await readElusPart(source, 1, 50_000);
    expect(small).toEqual(big);
  });

  it('une partie au-delà de la liste lève une erreur au lieu de lister toute la table', async () => {
    await expect(readElusPart(source, 5)).rejects.toThrow('hors liste');
  });
});

describe('100 000 fiches publiques exactement', () => {
  it('donne deux parties pleines, sans troisième partie vide', async () => {
    const all = fakeOfficials(170_000);
    // Garde 100 000 fiches publiques exactement (environ 60 % des fiches
    // fabriquées sont publiques).
    const publicOnly = all.filter((o) => isOfficialPublic(o.mandateTypes));
    const trimmed = publicOnly.slice(0, 100_000);
    const source = fakeSource(
      trimmed.map((o) => ({ ...o, mandateTypes: ['maire'] })),
    );
    expect(await source.count()).toBe(100_000);
    expect(elusSitemapPartCount(100_000)).toBe(2);
    expect(elusPartLocs(100_000)).toHaveLength(2);
    expect((await readElusPart(source, 0)).length).toBe(50_000);
    expect((await readElusPart(source, 1)).length).toBe(50_000);
  });
});

describe('XML', () => {
  it('une entrée par fiche, sous /elus/', () => {
    expect(elusUrlEntry('jean-dupont')).toContain(
      '<loc>https://www.elupedia.fr/elus/jean-dupont</loc>',
    );
  });

  it('l’index liste les parties sous leur adresse publique', () => {
    const xml = sitemapIndexXml(elusPartLocs(60_000));
    expect(xml).toContain('<sitemapindex');
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-1.xml</loc>',
    );
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-2.xml</loc>',
    );
    expect(xml).not.toContain('sitemap-elus-3.xml');
  });
});
