/**
 * Tests de lib/sitemap-elus.ts (#570, #552) : familles, découpage en parties de
 * 50 000 URLs, exclusion des fiches sans mandat, lastmod, index, cache, et SQL
 * rendu sans connexion. La source en mémoire applique la règle de famille
 * (`elusFamilyOf`) et le rang par famille (`boundariesFromRows`) ; la requête
 * réelle est rendue en SQL et ses conditions sont vérifiées.
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  ELUS_BOUNDARIES_TTL_MS,
  ELUS_FAMILIES,
  ELUS_SITEMAP_PART_SIZE,
  boundariesFromRows,
  buildElusPartXml,
  elusBoundaries,
  elusBoundariesSql,
  elusFamilyOf,
  elusFamilyPartLocs,
  elusPageSql,
  elusPartLocs,
  elusPartLoc,
  elusSitemapPartCount,
  elusUrlEntry,
  familyOfType,
  readElusPart,
  sitemapIndexXml,
  type ElusBoundaries,
  type ElusFamily,
  type ElusSitemapRow,
  type ElusSitemapSource,
  type MandateForFamily,
  type RankedElusRow,
} from './sitemap-elus.js';

const mandate = (
  mandateType: string,
  startDate: string,
  endDate: string | null = null,
  erroneous = false,
): MandateForFamily => ({ mandateType, startDate, endDate, erroneous });

interface FakeOfficial {
  id: string;
  slug: string;
  updatedAt: Date;
  mandates: MandateForFamily[];
}

/** Ids en ordre pseudo-aléatoire, pour ne pas coïncider avec l'ordre d'insertion. */
function fakeOfficials(
  count: number,
  mandatesOf: (i: number) => MandateForFamily[],
): FakeOfficial[] {
  return Array.from({ length: count }, (_, i) => {
    const hash = ((i * 2654435761) % 4294967296).toString(16).padStart(8, '0');
    return {
      id: `${hash}-${String(i).padStart(7, '0')}`,
      slug: `elu-${i}`,
      updatedAt: new Date(Date.UTC(2026, 0, 1 + (i % 300), 12)),
      mandates: mandatesOf(i),
    };
  });
}

/** Mandats d'exemple : répartition 3 / 40 / 57 % entre familles, et quelques fiches sans mandat. */
function mixedMandates(i: number): MandateForFamily[] {
  if (i % 5000 === 4999) return [];
  if (i % 30 === 0) return [mandate('depute', '2022-06-19')];
  if (i % 3 === 0) return [mandate('maire', '2020-03-15')];
  if (i % 7 === 0) return [mandate('conseiller_municipal', '2020-03-15')];
  return [mandate('adjoint_maire', '2020-03-15', '2026-03-01')];
}

const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Source en mémoire : fiches avec slug et au moins un mandat, famille calculée
 * par `elusFamilyOf`, rang par famille comme la requête fenêtrée.
 */
function fakeSource(all: FakeOfficial[]): ElusSitemapSource & {
  calls: number;
} {
  const rows: ElusSitemapRow[] = all
    .filter((o) => o.mandates.length > 0)
    .sort(byId)
    .map((o) => ({
      id: o.id,
      slug: o.slug,
      updatedAt: o.updatedAt,
      family: elusFamilyOf(o.mandates),
    }));
  const source = {
    calls: 0,
    async boundaries(): Promise<ElusBoundaries> {
      source.calls += 1;
      const ranked: RankedElusRow[] = [];
      for (const family of ELUS_FAMILIES) {
        const own = rows.filter((r) => r.family === family);
        own.forEach((r, i) =>
          ranked.push({ id: r.id, family, rn: i + 1, total: own.length }),
        );
      }
      return boundariesFromRows(
        ranked.filter(
          (r) => r.rn % ELUS_SITEMAP_PART_SIZE === 0 || r.rn === r.total,
        ),
      );
    },
    async page(
      family: ElusFamily,
      after: string | null,
      upTo: string | null,
      limit: number,
    ) {
      const out: ElusSitemapRow[] = [];
      for (const row of rows) {
        if (row.family !== family) continue;
        if (after !== null && row.id <= after) continue;
        if (upTo !== null && row.id > upTo) break;
        out.push(row);
        if (out.length === limit) break;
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

describe('familles : mandat principal (pickPrimaryMandate) et famille', () => {
  it("un député en cours passe avant un maire en cours (parlementaire d'abord)", () => {
    expect(
      elusFamilyOf([
        mandate('maire', '2020-03-15'),
        mandate('depute', '2024-07-07'),
      ]),
    ).toBe('parlementaires');
  });

  it('un maire en cours passe avant un conseiller municipal en cours', () => {
    expect(
      elusFamilyOf([
        mandate('conseiller_municipal', '2014-03-30'),
        mandate('maire', '2020-03-15'),
      ]),
    ).toBe('maires');
  });

  it('un adjoint au maire seul est dans autres, pas dans maires', () => {
    expect(elusFamilyOf([mandate('adjoint_maire', '2020-07-01')])).toBe(
      'autres',
    );
  });

  it('un mandat en cours passe avant un mandat échu, même parlementaire', () => {
    expect(
      elusFamilyOf([
        mandate('depute', '2017-06-21', '2022-06-20'),
        mandate('conseiller_municipal', '2020-03-15'),
      ]),
    ).toBe('autres');
  });

  it('un ancien député sans mandat en cours reste parlementaire si son dernier mandat est parlementaire', () => {
    expect(
      elusFamilyOf([
        mandate('depute', '2017-06-21', '2022-06-20'),
        mandate('conseiller_municipal', '2008-03-09', '2014-03-30'),
      ]),
    ).toBe('parlementaires');
  });

  it('un ancien élu sans mandat en cours suit son mandat le plus récemment terminé', () => {
    expect(
      elusFamilyOf([
        mandate('maire', '2008-03-09', '2014-03-30'),
        mandate('conseiller_municipal', '2014-03-30', '2020-06-28'),
      ]),
    ).toBe('autres');
  });

  it('un mandat erroné ne classe pas la fiche quand un mandat public existe', () => {
    expect(
      elusFamilyOf([
        mandate('depute', '2024-07-07', null, true),
        mandate('maire', '2020-03-15'),
      ]),
    ).toBe('maires');
  });

  it('une fiche dont tous les mandats sont erronés reste dans autres (aucun mandat affiché)', () => {
    expect(elusFamilyOf([mandate('maire', '2020-03-15', null, true)])).toBe(
      'autres',
    );
  });

  it('un ministre en cours passe avant un maire en cours (ordre MANDATE_TYPE_PRIORITY), donc autres', () => {
    expect(
      elusFamilyOf([
        mandate('maire', '2020-03-15'),
        mandate('ministre', '2025-05-21'),
      ]),
    ).toBe('autres');
  });

  it('familyOfType : parlementaires, maires, autres', () => {
    expect(familyOfType('eurodepute')).toBe('parlementaires');
    expect(familyOfType('senateur')).toBe('parlementaires');
    expect(familyOfType('maire')).toBe('maires');
    expect(familyOfType('conseiller_municipal')).toBe('autres');
    expect(familyOfType('type_inconnu')).toBe('autres');
  });
});

describe('elusSitemapPartCount', () => {
  it('une partie au moins, même sans fiche', () => {
    expect(elusSitemapPartCount(0)).toBe(1);
  });

  it('50 000 URLs tiennent dans une partie, la 50 001e en ouvre une autre', () => {
    expect(elusSitemapPartCount(50_000)).toBe(1);
    expect(elusSitemapPartCount(50_001)).toBe(2);
    expect(elusSitemapPartCount(100_000)).toBe(2);
    expect(elusSitemapPartCount(478_550)).toBe(10);
  });
});

describe('boundariesFromRows : bornes par famille, sans OFFSET', () => {
  const row = (
    family: ElusFamily,
    rn: number,
    total: number,
  ): RankedElusRow => ({
    id: `${family}-${String(rn).padStart(6, '0')}`,
    family,
    rn,
    total,
  });

  it('aucune ligne : toutes les familles à 0, pas de borne', () => {
    expect(boundariesFromRows([])).toEqual({
      totals: { parlementaires: 0, maires: 0, autres: 0 },
      ids: { parlementaires: [], maires: [], autres: [] },
    });
  });

  it('pile 50 000 : une borne, la dernière fiche de la famille', () => {
    const b = boundariesFromRows([row('maires', 50_000, 50_000)]);
    expect(b.totals.maires).toBe(50_000);
    expect(b.ids.maires).toEqual(['maires-050000']);
  });

  it('50 001 : deux bornes, la fiche 50 000 puis la dernière', () => {
    const b = boundariesFromRows([
      row('autres', 50_000, 50_001),
      row('autres', 50_001, 50_001),
    ]);
    expect(b.totals.autres).toBe(50_001);
    expect(b.ids.autres).toEqual(['autres-050000', 'autres-050001']);
  });
});

describe('parties du sitemap des élus, par famille', () => {
  // 120 000 fiches, dont 5 % sans mandat : elles sont exclues.
  const all = fakeOfficials(120_000, mixedMandates);
  const source = fakeSource(all);
  const visible = all.filter((o) => o.mandates.length > 0);

  it('chaque fiche avec mandat figure exactement une fois, dans une seule famille', async () => {
    const { totals } = await elusBoundaries(source);
    const listed: string[] = [];
    for (const family of ELUS_FAMILIES) {
      for (let part = 0; part < elusSitemapPartCount(totals[family]); part++) {
        listed.push(...slugsOf(await buildElusPartXml(source, family, part)));
      }
    }
    const expected = visible.map((o) => o.slug).sort();
    expect(listed.length).toBe(expected.length);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(expected);
  });

  it('une fiche sans mandat n’est dans aucun sitemap (la page répond 404, #551)', async () => {
    const sansMandat = all.filter((o) => o.mandates.length === 0);
    expect(sansMandat.length).toBeGreaterThan(0);
    const { totals } = await elusBoundaries(source);
    const listed = new Set<string>();
    for (const family of ELUS_FAMILIES) {
      for (let part = 0; part < elusSitemapPartCount(totals[family]); part++) {
        for (const slug of slugsOf(
          await buildElusPartXml(source, family, part),
        )) {
          listed.add(slug);
        }
      }
    }
    for (const o of sansMandat) expect(listed.has(o.slug)).toBe(false);
  });

  it('aucune partie ne dépasse 50 000 URLs', async () => {
    const { totals } = await elusBoundaries(source);
    for (const family of ELUS_FAMILIES) {
      for (let part = 0; part < elusSitemapPartCount(totals[family]); part++) {
        const rows = await readElusPart(source, family, part, 4_000);
        expect(rows.length).toBeLessThanOrEqual(ELUS_SITEMAP_PART_SIZE);
      }
    }
  });

  it('la taille de lot ne change pas le contenu', async () => {
    expect(await readElusPart(source, 'autres', 1, 1_000)).toEqual(
      await readElusPart(source, 'autres', 1, 50_000),
    );
  });

  it('une partie au-delà de la liste lève une erreur', async () => {
    await expect(readElusPart(source, 'maires', 5)).rejects.toThrow(
      'hors liste',
    );
  });
});

describe('bornes d’une famille : exactement 50 000, partie vide, n + 1', () => {
  it('50 000 fiches dans une famille : une partie pleine, pas de deuxième', async () => {
    const source = fakeSource(
      fakeOfficials(50_000, () => [mandate('maire', '2020-03-15')]),
    );
    expect(await source.boundaries()).toMatchObject({
      totals: { maires: 50_000 },
    });
    expect((await readElusPart(source, 'maires', 0)).length).toBe(50_000);
    await expect(readElusPart(source, 'maires', 1)).rejects.toThrow(
      'hors liste',
    );
  });

  it('50 001 fiches dans une famille : une partie pleine et une partie d’une fiche', async () => {
    const source = fakeSource(
      fakeOfficials(50_001, () => [mandate('maire', '2020-03-15')]),
    );
    expect((await readElusPart(source, 'maires', 0)).length).toBe(50_000);
    expect((await readElusPart(source, 'maires', 1)).length).toBe(1);
  });

  it('famille vide : une partie vide, index valide', async () => {
    const source = fakeSource([]);
    expect(await readElusPart(source, 'parlementaires', 0)).toEqual([]);
    expect(elusFamilyPartLocs('parlementaires', 0)).toHaveLength(1);
  });
});

describe('cache des bornes', () => {
  it('une seule requête de bornes pendant la durée de vie, puis une nouvelle', async () => {
    const source = fakeSource(
      fakeOfficials(100, () => [mandate('maire', '2020-03-15')]),
    );
    const t0 = 1_000_000;
    await elusBoundaries(source, t0);
    await elusBoundaries(source, t0 + 1_000);
    expect(source.calls).toBe(1);
    await elusBoundaries(source, t0 + ELUS_BOUNDARIES_TTL_MS + 1);
    expect(source.calls).toBe(2);
  });

  it('appels simultanés à froid : une seule requête de bornes', async () => {
    let calls = 0;
    const empty: ElusBoundaries = {
      totals: { parlementaires: 0, maires: 0, autres: 0 },
      ids: { parlementaires: [], maires: [], autres: [] },
    };
    const source: ElusSitemapSource = {
      boundaries: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return empty;
      },
      page: async () => [],
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, () => elusBoundaries(source, 0)),
    );
    expect(calls).toBe(1);
    expect(results.every((r) => r === empty)).toBe(true);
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
  const dialect = new PgDialect();

  it('la requête de bornes classe par famille, sans OFFSET ni EXISTS corrélé', () => {
    const { sql, params } = dialect.sqlToQuery(elusBoundariesSql());
    expect(sql).toMatch(
      /row_number\(\) over \(partition by family order by id\)/,
    );
    expect(sql).toMatch(/count\(\*\) over \(partition by family\)/);
    expect(sql).toMatch(/o\.slug is not null/);
    expect(sql).toMatch(/inner join lateral/i);
    expect(sql).toMatch(
      /order by m\.erroneous asc, \(m\.end_date is null\) desc/,
    );
    expect(sql).not.toMatch(/exists \(select 1 from "mandates"/i);
    expect(sql).toMatch(/then \$\d+::int/);
    expect(sql).not.toMatch(/offset/i);
    expect(params).toContain(ELUS_SITEMAP_PART_SIZE);
    expect(params).toContain('depute');
    expect(params).toContain('maire');
  });

  it('la requête de page filtre la famille et les ids, sans OFFSET', () => {
    const { sql, params } = dialect.sqlToQuery(
      elusPageSql('maires', 'a', 'z', 5000),
    );
    expect(sql).toMatch(/where family = \$\d+/);
    expect(sql).toMatch(/and id > \$\d+/);
    expect(sql).toMatch(/and id <= \$\d+/);
    expect(sql).toMatch(/order by id asc limit \$\d+/i);
    expect(sql).not.toMatch(/offset/i);
    expect(params).toEqual(expect.arrayContaining(['maires', 'a', 'z', 5000]));
  });

  it('la requête de page sans bornes n’ajoute pas de condition d’id', () => {
    const { sql } = dialect.sqlToQuery(elusPageSql('autres', null, null, 10));
    expect(sql).not.toMatch(/and id/);
  });
});

describe('100 000 fiches dans une famille exactement', () => {
  it('donne deux parties pleines, sans troisième partie vide', async () => {
    const source = fakeSource(
      fakeOfficials(100_000, () => [
        mandate('conseiller_municipal', '2020-03-15'),
      ]),
    );
    expect(elusSitemapPartCount(100_000)).toBe(2);
    expect((await readElusPart(source, 'autres', 0)).length).toBe(50_000);
    expect((await readElusPart(source, 'autres', 1)).length).toBe(50_000);
    await expect(readElusPart(source, 'autres', 2)).rejects.toThrow(
      'hors liste',
    );
  });
});

describe('XML', () => {
  it('une entrée par fiche, sous /elus/, avec lastmod W3C', () => {
    const entry = elusUrlEntry('jean-dupont', new Date('2026-12-27T08:30:00Z'));
    expect(entry).toContain(
      '<loc>https://www.elupedia.fr/elus/jean-dupont</loc>',
    );
    expect(entry).toContain('<lastmod>2026-12-27T08:30:00.000Z</lastmod>');
  });

  it('une partie est un XML urlset valide : déclaration, espace de noms, lastmod sur chaque URL', async () => {
    const source = fakeSource(
      fakeOfficials(3, () => [mandate('depute', '2024-07-07')]),
    );
    const xml = await buildElusPartXml(source, 'parlementaires', 0);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    );
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true);
    const urls = (xml.match(/<url>/g) ?? []).length;
    expect(urls).toBe(3);
    expect((xml.match(/<lastmod>/g) ?? []).length).toBe(urls);
  });

  it('l’index liste les parties par famille sous leur adresse publique', () => {
    const totals = { parlementaires: 1, maires: 60_000, autres: 0 };
    const xml = sitemapIndexXml(elusPartLocs(totals));
    expect(xml).toContain('<sitemapindex');
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-parlementaires-1.xml</loc>',
    );
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-maires-1.xml</loc>',
    );
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-maires-2.xml</loc>',
    );
    expect(xml).toContain(
      '<loc>https://www.elupedia.fr/sitemap-elus-autres-1.xml</loc>',
    );
    expect(xml).not.toContain('sitemap-elus-maires-3.xml');
    expect(xml).not.toContain('sitemap-elus-1.xml');
  });

  it('adresse d’une partie : famille puis numéro à partir de 1', () => {
    expect(elusPartLoc('autres', 0)).toBe(
      'https://www.elupedia.fr/sitemap-elus-autres-1.xml',
    );
  });
});
