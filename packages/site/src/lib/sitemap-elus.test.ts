/**
 * Tests de lib/sitemap-elus.ts (#570, #552) : familles, découpage en parties de
 * 25 000 URLs, exclusion des fiches sans mandat et des fiches non indexables
 * (#637, exceptions #728), lastmod, index, cache, et SQL rendu sans connexion. La source en
 * mémoire applique la règle (`elusSitemapFamilyOf`) et le rang par famille
 * (`boundariesFromRows`) ; la requête réelle est rendue en SQL et ses
 * conditions sont vérifiées.
 *
 * Comparaison SQL / référence sur une vraie base (sautée sans
 * `ELUS_SQL_TEST_DATABASE_URL`) : la requête est exécutée sur des cas fictifs,
 * les tables étant masquées par des CTE `values` (aucune table lue ni écrite).
 */
import { describe, it, expect, vi } from 'vitest';
import { sql as sqlTag } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  createDb,
  NON_INDEXABLE_ONLY_TYPES,
  type IndexabilityExceptions,
} from '@elupedia/shared';
import {
  ELUS_BOUNDARIES_TTL_MS,
  ELUS_FAMILIES,
  ELUS_SITEMAP_PART_SIZE,
  boundariesFromRows,
  buildElusPartXml,
  elusBoundaries,
  elusBoundariesSql,
  ElusPartOverflowError,
  forgetElusBoundaries,
  xmlEscape,
  elusFamilyOf,
  elusSitemapFamilyOf,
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
import {
  caseExceptions,
  caseMandates,
  INDEXABILITY_CASES,
} from './indexability-cases.fixture.js';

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
  /** Exceptions HATVP, parrainage, presse (#728) ; absentes = aucune. */
  exceptions?: IndexabilityExceptions;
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

/**
 * Mandats d'exemple des trois familles, avec quelques fiches sans mandat et des
 * conseillers municipaux seuls (non indexables).
 */
function mixedMandates(i: number): MandateForFamily[] {
  if (i % 5000 === 4999) return [];
  if (i % 30 === 0) return [mandate('depute', '2022-06-19')];
  if (i % 3 === 0) return [mandate('maire', '2020-03-15')];
  if (i % 7 === 0) return [mandate('conseiller_municipal', '2020-03-15')];
  return [mandate('conseiller_departemental', '2020-03-15', '2026-03-01')];
}

const byId = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Source en mémoire : fiches listées d'après `elusSitemapFamilyOf`, rang par
 * famille comme la requête fenêtrée.
 */
function fakeSource(all: FakeOfficial[]): ElusSitemapSource & {
  calls: number;
} {
  const rows: ElusSitemapRow[] = [...all].sort(byId).flatMap((o) => {
    const family = elusSitemapFamilyOf(o.mandates, o.exceptions);
    return family === null
      ? []
      : [{ id: o.id, slug: o.slug, updatedAt: o.updatedAt, family }];
  });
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

/** Lignes d'une partie, avec les bornes courantes (une lecture par appel). */
async function partRows(
  source: ElusSitemapSource,
  family: ElusFamily,
  part: number,
  batchSize?: number,
): Promise<ElusSitemapRow[]> {
  return readElusPart(
    source,
    family,
    part,
    await elusBoundaries(source),
    batchSize,
  );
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

  it('un sénateur en cours passe avant un conseiller municipal en cours : parlementaires', () => {
    expect(
      elusFamilyOf([
        mandate('conseiller_municipal', '2014-03-30'),
        mandate('senateur', '2023-10-01'),
      ]),
    ).toBe('parlementaires');
  });

  it('un eurodéputé en cours passe avant un maire en cours : parlementaires', () => {
    expect(
      elusFamilyOf([
        mandate('maire', '2020-03-15'),
        mandate('eurodepute', '2024-07-16'),
      ]),
    ).toBe('parlementaires');
  });

  it('un ancien sénateur dont le dernier mandat terminé est un conseil municipal : autres', () => {
    expect(
      elusFamilyOf([
        mandate('senateur', '2011-10-01', '2023-09-30'),
        mandate('conseiller_municipal', '2020-03-15', '2026-03-01'),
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

describe('fiches listées : indexabilité (#637, #728)', () => {
  it.each(INDEXABILITY_CASES)('%s', (_name, rows, expected, exceptions) => {
    expect(
      elusSitemapFamilyOf(caseMandates(rows), caseExceptions(exceptions)),
    ).toBe(expected);
  });
});

const sqlTestUrl = process.env.ELUS_SQL_TEST_DATABASE_URL;

describe.skipIf(!sqlTestUrl)('SQL exécuté et référence (#637)', () => {
  it('donne les mêmes fiches et familles que elusSitemapFamilyOf', async () => {
    const idOf = (i: number) => `id-${String(i).padStart(2, '0')}`;
    const officials = INDEXABILITY_CASES.map(
      (_case, i) => sqlTag`(${idOf(i)}::text, ${`elu-${i}`}::text, now())`,
    );
    const mandates = INDEXABILITY_CASES.flatMap(([, rows], i) =>
      caseMandates(rows).map(
        (m) =>
          sqlTag`(${idOf(i)}::text, ${m.mandateType}::text, ${m.startDate}::date, ${m.endDate}::date, ${m.erroneous}::boolean)`,
      ),
    );
    // Exceptions (#728) : une ligne par fiche et par table, sans doublon.
    const exceptionRows = (key: 'hatvp' | 'sponsorship' | 'press') =>
      INDEXABILITY_CASES.flatMap(([, , , exceptions], i) =>
        caseExceptions(exceptions)[key] ? [sqlTag`(${idOf(i)}::text)`] : [],
      );
    // Une table ne peut pas être un `values` vide : une ligne sans fiche la remplace.
    const rowsOrNone = (rows: ReturnType<typeof sqlTag>[]) =>
      sqlTag.join(
        rows.length > 0 ? rows : [sqlTag`('aucune-fiche'::text)`],
        sqlTag`, `,
      );
    const query = sqlTag`with officials(id, slug, updated_at) as (values ${sqlTag.join(officials, sqlTag`, `)}), mandates(official_id, type, start_date, end_date, erroneous) as (values ${sqlTag.join(mandates, sqlTag`, `)}), interests(official_id) as (values ${rowsOrNone(exceptionRows('hatvp'))}), declaration_snapshots(official_id) as (select null::text where false), sponsorships(official_id) as (values ${rowsOrNone(exceptionRows('sponsorship'))}), press_mentions(official_id) as (values ${rowsOrNone(exceptionRows('press'))}) `;
    const listed: [string, string][] = [];
    for (const family of ELUS_FAMILIES) {
      const result = await createDb(sqlTestUrl!).execute(
        sqlTag`${query}${elusPageSql(family, null, null, 100)}`,
      );
      for (const row of result.rows) {
        listed.push([String(row.slug), String(row.family)]);
      }
    }
    const expected = INDEXABILITY_CASES.flatMap(([, , family], i) =>
      family === null ? [] : [[`elu-${i}`, family]],
    );
    expect(listed.sort()).toEqual(expected.sort());
  });
});

describe('elusSitemapPartCount', () => {
  it('une partie au moins, même sans fiche', () => {
    expect(elusSitemapPartCount(0)).toBe(1);
  });

  it('25 000 URLs tiennent dans une partie, la 25 001e en ouvre une autre', () => {
    expect(elusSitemapPartCount(25_000)).toBe(1);
    expect(elusSitemapPartCount(25_001)).toBe(2);
    expect(elusSitemapPartCount(50_000)).toBe(2);
    expect(elusSitemapPartCount(478_550)).toBe(20);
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

  it('pile 25 000 : une borne, la dernière fiche de la famille', () => {
    const b = boundariesFromRows([row('maires', 25_000, 25_000)]);
    expect(b.totals.maires).toBe(25_000);
    expect(b.ids.maires).toEqual(['maires-025000']);
  });

  it('25 001 : deux bornes, la fiche 25 000 puis la dernière', () => {
    const b = boundariesFromRows([
      row('autres', 25_000, 25_001),
      row('autres', 25_001, 25_001),
    ]);
    expect(b.totals.autres).toBe(25_001);
    expect(b.ids.autres).toEqual(['autres-025000', 'autres-025001']);
  });
});

describe('parties du sitemap des élus, par famille', () => {
  // 120 000 fiches, dont des fiches sans mandat et des conseillers municipaux
  // seuls : elles sont exclues.
  const all = fakeOfficials(120_000, mixedMandates);
  const source = fakeSource(all);
  const visible = all.filter(
    (o) => elusSitemapFamilyOf(o.mandates, o.exceptions) !== null,
  );

  it('chaque fiche indexable avec mandat figure exactement une fois, dans une seule famille', async () => {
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

  it('un conseiller municipal seul n’est dans aucun sitemap (#637)', async () => {
    const seuls = all.filter(
      (o) => o.mandates[0]?.mandateType === 'conseiller_municipal',
    );
    expect(seuls.length).toBeGreaterThan(0);
    const listed = new Set(
      (await partRows(source, 'autres', 0))
        .concat(await partRows(source, 'autres', 1))
        .map((row) => row.slug),
    );
    for (const o of seuls) expect(listed.has(o.slug)).toBe(false);
  });

  it('aucune partie ne dépasse la taille de partie (25 000 URLs)', async () => {
    const { totals } = await elusBoundaries(source);
    for (const family of ELUS_FAMILIES) {
      for (let part = 0; part < elusSitemapPartCount(totals[family]); part++) {
        const rows = await partRows(source, family, part, 4_000);
        expect(rows.length).toBeLessThanOrEqual(ELUS_SITEMAP_PART_SIZE);
      }
    }
  });

  it('la taille de lot ne change pas le contenu', async () => {
    expect(await partRows(source, 'autres', 1, 1_000)).toEqual(
      await partRows(source, 'autres', 1, 50_000),
    );
  });

  it('une partie au-delà de la liste lève une erreur', async () => {
    await expect(partRows(source, 'maires', 5)).rejects.toThrow('hors liste');
  });
});

describe('bornes d’une famille : exactement 25 000, partie vide, n + 1', () => {
  it('25 000 fiches dans une famille : une partie pleine, pas de deuxième', async () => {
    const source = fakeSource(
      fakeOfficials(25_000, () => [mandate('maire', '2020-03-15')]),
    );
    expect(await source.boundaries()).toMatchObject({
      totals: { maires: 25_000 },
    });
    expect((await partRows(source, 'maires', 0)).length).toBe(25_000);
    await expect(partRows(source, 'maires', 1)).rejects.toThrow('hors liste');
  });

  it('25 001 fiches dans une famille : une partie pleine et une partie d’une fiche', async () => {
    const source = fakeSource(
      fakeOfficials(25_001, () => [mandate('maire', '2020-03-15')]),
    );
    expect((await partRows(source, 'maires', 0)).length).toBe(25_000);
    expect((await partRows(source, 'maires', 1)).length).toBe(1);
  });

  it('famille vide : une partie vide, index valide', async () => {
    const source = fakeSource([]);
    expect(await partRows(source, 'parlementaires', 0)).toEqual([]);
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

  it('les requêtes écartent les fiches non indexables, sur tous les mandats de la latérale (#637)', () => {
    const bounds = elusBoundariesSql();
    for (const query of [bounds, elusPageSql('autres', null, null, 10)]) {
      const { sql, params } = dialect.sqlToQuery(query);
      expect(sql).toMatch(
        /bool_or\(m\.erroneous = false and m\.type not in \(\$\d+(, \$\d+)*\)\) over \(\) as indexable_type/,
      );
      expect(sql).toContain('and (p.erroneous or p.indexable_type or ');
      expect(sql).toMatch(/hi\.official_id from interests hi/);
      // Presse (#728) : forme `set` dans les bornes, `probe` dans les pages.
      if (query === bounds) {
        expect(sql).toMatch(/o\.id in \(with recursive press_ids/);
        expect(sql).not.toMatch(
          /from press_mentions hp where hp\.official_id = o\.id/,
        );
      } else {
        expect(sql).toMatch(
          /from press_mentions hp where hp\.official_id = o\.id/,
        );
        expect(sql).not.toMatch(/press_ids/);
      }
      expect(params).toEqual(
        expect.arrayContaining([...NON_INDEXABLE_ONLY_TYPES]),
      );
    }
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

describe('50 000 fiches dans une famille exactement', () => {
  it('donne deux parties pleines, sans troisième partie vide', async () => {
    const source = fakeSource(
      fakeOfficials(50_000, () => [
        mandate('conseiller_departemental', '2020-03-15'),
      ]),
    );
    expect(elusSitemapPartCount(50_000)).toBe(2);
    expect((await partRows(source, 'autres', 0)).length).toBe(25_000);
    expect((await partRows(source, 'autres', 1)).length).toBe(25_000);
    await expect(partRows(source, 'autres', 2)).rejects.toThrow('hors liste');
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
    const totals = { parlementaires: 1, maires: 50_000, autres: 0 };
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

describe('taille d’une partie (#640)', () => {
  // Limite du CDN Vercel pour une réponse mise en cache : 10 Mo. Marge exigée :
  // une partie pleine dont tous les slugs ont la longueur maximale mesurée sur
  // dev (64 caractères) reste sous 7,5 Mo. Les slugs réels (moyenne 15,5
  // caractères) donnent environ 4,8 Mo pour la partie 1 de `autres`.
  const SLUG_MAX_MESURE = 64;
  const MARGE_ELUS_OCTETS = 7_500_000;

  it('une partie pleine de 25 000 fiches, slugs de 64 caractères, reste sous 7,5 Mo', async () => {
    const longs = fakeOfficials(ELUS_SITEMAP_PART_SIZE, () => [
      mandate('maire', '2020-03-15'),
    ]).map((o, i) => ({
      ...o,
      slug: `${String(i).padStart(6, '0')}-${'a'.repeat(SLUG_MAX_MESURE - 7)}`,
    }));
    expect(longs[0]!.slug).toHaveLength(SLUG_MAX_MESURE);
    const source = fakeSource(longs);
    const xml = await buildElusPartXml(source, 'maires', 0);
    expect(slugsOf(xml)).toHaveLength(ELUS_SITEMAP_PART_SIZE);
    expect(Buffer.byteLength(xml, 'utf8')).toBeLessThan(MARGE_ELUS_OCTETS);
  });
});

describe('échappement XML et encodage du slug', () => {
  it('xmlEscape échappe les cinq caractères spéciaux et laisse le reste intact', () => {
    expect(xmlEscape(`a&b<c>d"e'f`)).toBe('a&amp;b&lt;c&gt;d&quot;e&apos;f');
    expect(xmlEscape('jean-dupont-2')).toBe('jean-dupont-2');
  });

  it('un slug normal reste identique dans <loc>', () => {
    expect(elusUrlEntry('jean-dupont-2', new Date(0))).toContain(
      '<loc>https://www.elupedia.fr/elus/jean-dupont-2</loc>',
    );
  });

  it('un slug avec caractères spéciaux est encodé puis échappé : pas de XML cassé', () => {
    const entry = elusUrlEntry('a&b<c>', new Date(0));
    expect(entry).toContain(
      '<loc>https://www.elupedia.fr/elus/a%26b%3Cc%3E</loc>',
    );
    expect(entry).not.toContain('a&b');
  });
});

describe('partie qui dépasse 25 000 : rattrapage et erreur', () => {
  /** Fiches « maires » en nombre donné, avec bornes lues par `boundaries()`. */
  function staleSource(
    count: number,
    boundaries: () => ElusBoundaries,
  ): ElusSitemapSource & { calls: number } {
    const rows: ElusSitemapRow[] = Array.from({ length: count }, (_, i) => ({
      id: `id-${String(i).padStart(6, '0')}`,
      slug: `maire-${i}`,
      updatedAt: new Date(0),
      family: 'maires' as const,
    }));
    const source = {
      calls: 0,
      async boundaries() {
        source.calls += 1;
        return boundaries();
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

  const emptyOthers = {
    parlementaires: [] as string[],
    autres: [] as string[],
  };

  it('bornes périmées : la partie est relue une fois après recalcul, XML de 25 000 URL', async () => {
    // Bornes lues d'abord : une seule partie, sans borne haute (elle prend tout).
    const stale: ElusBoundaries = {
      totals: { parlementaires: 0, autres: 0, maires: 1_000 },
      ids: { ...emptyOthers, maires: [] },
    };
    // Bornes recalculées : 25 002 fiches, deux parties.
    const fresh: ElusBoundaries = {
      totals: { parlementaires: 0, autres: 0, maires: 25_002 },
      ids: {
        ...emptyOthers,
        maires: ['id-024999', 'id-025001'],
      },
    };
    let call = 0;
    const source = staleSource(25_002, () => (call++ === 0 ? stale : fresh));
    const xml = await buildElusPartXml(source, 'maires', 0);
    expect(slugsOf(xml)).toHaveLength(25_000);
    expect(source.calls).toBe(2);
  });

  it('dépassement persistant après recalcul : erreur, jamais de XML trop long', async () => {
    const bounds: ElusBoundaries = {
      totals: { parlementaires: 0, autres: 0, maires: 1_000 },
      ids: { ...emptyOthers, maires: [] },
    };
    const source = staleSource(25_002, () => bounds);
    await expect(buildElusPartXml(source, 'maires', 0)).rejects.toThrow(
      ElusPartOverflowError,
    );
    expect(source.calls).toBe(2);
  });

  it('forgetElusBoundaries force une nouvelle lecture des bornes', async () => {
    const source = staleSource(1, () => ({
      totals: { parlementaires: 0, autres: 0, maires: 1 },
      ids: { ...emptyOthers, maires: ['id-000000'] },
    }));
    await elusBoundaries(source);
    await elusBoundaries(source);
    expect(source.calls).toBe(1);
    forgetElusBoundaries(source);
    await elusBoundaries(source);
    expect(source.calls).toBe(2);
  });
});
