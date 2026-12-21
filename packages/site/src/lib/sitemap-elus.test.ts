/**
 * Tests de lib/sitemap-elus.ts (#570) : découpage du sitemap des élus en
 * parties de 50 000 URLs, sans base. La source en mémoire applique la même
 * règle de rang que la requête fenêtrée (`boundariesFromRows`) et la même garde
 * (`isOfficialPublic`, miroir TypeScript de `publicOfficialCondition`). La
 * requête SQL réelle est rendue sans connexion et ses conditions vérifiées.
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createDb } from '@elupedia/shared';
import { isOfficialPublic } from '../../../shared/src/public-visibility.ts';
import {
  ELUS_BOUNDARIES_TTL_MS,
  ELUS_SITEMAP_PART_SIZE,
  boundariesFromRows,
  buildElusPartXml,
  elusBoundaries,
  elusBoundariesQuery,
  elusPageQuery,
  elusPartLocs,
  elusSitemapPartCount,
  elusUrlEntry,
  readElusPart,
  sitemapIndexXml,
  type ElusBoundaries,
  type ElusSitemapSource,
  type OfficialSlugRow,
  type RankedOfficialRow,
} from './sitemap-elus.js';

interface FakeOfficial {
  id: string;
  slug: string;
  mandateTypes: string[];
}

/** Ids en ordre pseudo-aléatoire, pour ne pas coïncider avec l'ordre d'insertion. */
function fakeOfficials(count: number, publicOnly = false): FakeOfficial[] {
  const all = Array.from({ length: count }, (_, i) => {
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
  return publicOnly ? all.filter((o) => isOfficialPublic(o.mandateTypes)) : all;
}

const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Source en mémoire : fiches publiques seulement, triées par id. */
function fakeSource(all: FakeOfficial[]): ElusSitemapSource & {
  calls: number;
} {
  const publics = all
    .filter((o) => isOfficialPublic(o.mandateTypes))
    .sort(byId);
  const source = {
    calls: 0,
    async boundaries() {
      source.calls += 1;
      const n = publics.length;
      const rows: RankedOfficialRow[] = publics.map((o, i) => ({
        id: o.id,
        rn: i + 1,
        total: n,
      }));
      return boundariesFromRows(
        rows.filter(
          (row) => row.rn % ELUS_SITEMAP_PART_SIZE === 0 || row.rn === n,
        ),
      );
    },
    async page(after: string | null, upTo: string | null, limit: number) {
      const out: OfficialSlugRow[] = [];
      let i = 0;
      if (after !== null) {
        while (i < publics.length && publics[i]!.id <= after) i++;
      }
      for (; i < publics.length && out.length < limit; i++) {
        const row = publics[i]!;
        if (upTo !== null && row.id > upTo) break;
        out.push({ id: row.id, slug: row.slug });
      }
      return out;
    },
  };
  return source;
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

describe('boundariesFromRows : bornes sans OFFSET', () => {
  const row = (rn: number, total: number): RankedOfficialRow => ({
    id: `id-${String(rn).padStart(6, '0')}`,
    rn,
    total,
  });

  it('aucune ligne : aucune fiche publique', () => {
    expect(boundariesFromRows([])).toEqual({ total: 0, ids: [] });
  });

  it('pile 50 000 : une partie, la borne est la dernière fiche', () => {
    const rows = [row(50_000, 50_000)];
    expect(boundariesFromRows(rows)).toEqual({
      total: 50_000,
      ids: ['id-050000'],
    });
  });

  it('50 001 : deux parties, la borne est la fiche 50 000', () => {
    const rows = [row(50_000, 50_001), row(50_001, 50_001)];
    expect(boundariesFromRows(rows)).toEqual({
      total: 50_001,
      ids: ['id-050000'],
    });
  });
});

describe('parties du sitemap des élus', () => {
  // 200 000 fiches, toutes publiques depuis le retrait de la garde (#562) :
  // quatre parties, la dernière partielle.
  const all = fakeOfficials(200_000);
  const source = fakeSource(all);
  const expected = fakeOfficials(200_000, true)
    .sort(byId)
    .map((o) => o.slug);

  it('une URL par fiche publique, exactement une fois, dans l’ordre des ids', async () => {
    const { total } = await elusBoundaries(source);
    const parts = elusSitemapPartCount(total);
    expect(parts).toBe(4);
    const listed: string[] = [];
    for (let part = 0; part < parts; part++) {
      listed.push(...slugsOf(await buildElusPartXml(source, part)));
    }
    expect(listed.length).toBe(expected.length);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toEqual(expected);
  });

  it('aucune partie ne dépasse 50 000 URLs', async () => {
    const { total } = await elusBoundaries(source);
    for (let part = 0; part < elusSitemapPartCount(total); part++) {
      const rows = await readElusPart(source, part, 4_000);
      expect(rows.length).toBeLessThanOrEqual(ELUS_SITEMAP_PART_SIZE);
    }
  });

  it('un conseiller municipal seul et un adjoint seul figurent dans les parties (garde retirée, #562)', async () => {
    const { total } = await elusBoundaries(source);
    const listed = new Set<string>();
    for (let part = 0; part < elusSitemapPartCount(total); part++) {
      for (const slug of slugsOf(await buildElusPartXml(source, part))) {
        listed.add(slug);
      }
    }
    expect(listed.size).toBe(all.length);
    const conseiller = all.find(
      (o) => o.mandateTypes[0] === 'conseiller_municipal',
    );
    const adjoint = all.find((o) => o.mandateTypes[0] === 'adjoint_maire');
    expect(listed.has(conseiller!.slug)).toBe(true);
    expect(listed.has(adjoint!.slug)).toBe(true);
  });

  it('la taille de lot ne change pas le contenu', async () => {
    expect(await readElusPart(source, 1, 1_000)).toEqual(
      await readElusPart(source, 1, 50_000),
    );
  });

  it('une partie au-delà de la liste lève une erreur au lieu de lister toute la table', async () => {
    await expect(readElusPart(source, 5)).rejects.toThrow('hors liste');
  });
});

describe('bornes d’une partie : exactement 50 000, partie vide, n + 1', () => {
  it('50 000 fiches publiques : une partie pleine, pas de deuxième partie', async () => {
    const source = fakeSource(
      fakeOfficials(90_000, true)
        .slice(0, 50_000)
        .map((o) => ({ ...o, mandateTypes: ['maire'] })),
    );
    expect(await source.boundaries()).toMatchObject({ total: 50_000 });
    expect(elusSitemapPartCount(50_000)).toBe(1);
    expect((await readElusPart(source, 0)).length).toBe(50_000);
    await expect(readElusPart(source, 1)).rejects.toThrow('hors liste');
  });

  it('50 001 fiches publiques : une partie pleine et une partie d’une fiche', async () => {
    const source = fakeSource(
      fakeOfficials(90_000, true)
        .slice(0, 50_001)
        .map((o) => ({ ...o, mandateTypes: ['maire'] })),
    );
    expect(elusSitemapPartCount(50_001)).toBe(2);
    expect((await readElusPart(source, 0)).length).toBe(50_000);
    expect((await readElusPart(source, 1)).length).toBe(1);
  });

  it('aucune fiche : une partie vide, index valide', async () => {
    const source = fakeSource([]);
    expect(await source.boundaries()).toEqual({
      total: 0,
      ids: [],
    } satisfies ElusBoundaries);
    expect(await readElusPart(source, 0)).toEqual([]);
    expect(elusPartLocs(0)).toHaveLength(1);
  });
});

describe('cache des bornes', () => {
  it('une seule requête de bornes pendant la durée de vie, puis une nouvelle', async () => {
    const source = fakeSource(fakeOfficials(100));
    const t0 = 1_000_000;
    await elusBoundaries(source, t0);
    await elusBoundaries(source, t0 + 1_000);
    expect(source.calls).toBe(1);
    await elusBoundaries(source, t0 + ELUS_BOUNDARIES_TTL_MS + 1);
    expect(source.calls).toBe(2);
  });

  it('appels simultanés à froid : une seule requête de bornes', async () => {
    let calls = 0;
    const source: ElusSitemapSource = {
      boundaries: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { total: 1, ids: [] };
      },
      page: async () => [],
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => elusBoundaries(source, 0)),
    );
    expect(calls).toBe(1);
    expect(results.every((r) => r.total === 1)).toBe(true);
  });

  it('une erreur n’est pas gardée en cache', async () => {
    const fail = vi.fn(async () => {
      throw new Error('réseau');
    });
    const source: ElusSitemapSource = {
      boundaries: fail,
      page: async () => [],
    };
    await expect(elusBoundaries(source, 0)).rejects.toThrow('réseau');
    await expect(elusBoundaries(source, 1)).rejects.toThrow('réseau');
    expect(fail).toHaveBeenCalledTimes(2);
  });
});

describe('requêtes SQL réelles (rendues sans connexion)', () => {
  const db = createDb('postgres://user:secret@localhost:5432/elupedia');
  const dialect = new PgDialect();

  it('la requête de bornes ne filtre par aucun type et ne contient pas OFFSET', () => {
    const { sql, params } = dialect.sqlToQuery(
      elusBoundariesQuery(db).getSQL(),
    );
    expect(sql).toMatch(/row_number\(\) over \(order by "id"\)/);
    expect(sql).toMatch(/count\(\*\) over \(\)/);
    expect(sql).toMatch(/"officials"\."slug" is not null/);
    expect(sql).not.toMatch(/exists \(select 1 from "mandates"/);
    expect(sql).not.toMatch(/offset/i);
    expect(params).toContain(50000);
    expect(params).not.toContain('conseiller_municipal');
  });

  it('la requête de page borne les ids, sans filtre de type masqué', () => {
    const { sql, params } = dialect.sqlToQuery(
      elusPageQuery(db, 'a', 'z', 5000).getSQL(),
    );
    expect(sql).toMatch(/"officials"\."id" > \$\d+/);
    expect(sql).toMatch(/"officials"\."id" <= \$\d+/);
    expect(sql).toMatch(/order by "officials"\."id" asc/i);
    expect(sql).not.toMatch(/"type" not in/);
    expect(params).toEqual(expect.arrayContaining(['a', 'z', 5000]));
  });
});

describe('100 000 fiches publiques exactement', () => {
  it('donne deux parties pleines, sans troisième partie vide', async () => {
    const source = fakeSource(
      fakeOfficials(170_000, true)
        .slice(0, 100_000)
        .map((o) => ({ ...o, mandateTypes: ['maire'] })),
    );
    expect(elusSitemapPartCount(100_000)).toBe(2);
    expect(elusPartLocs(100_000)).toHaveLength(2);
    expect((await readElusPart(source, 0)).length).toBe(50_000);
    expect((await readElusPart(source, 1)).length).toBe(50_000);
    await expect(readElusPart(source, 2)).rejects.toThrow('hors liste');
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
