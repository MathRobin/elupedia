/**
 * Test des lectures paginées de official-reads.ts (#575). Pages de 2 lignes :
 * chaque lecture traverse plusieurs pages. Le faux SELECT honore `limit`, le
 * curseur `id > x` et `end_date IS NULL` ; `and()` combine les deux, ce qui
 * couvre la branche « deuxième page » de readActiveMandateOfficialIds.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  gt: (_column: unknown, cursor: unknown) => ({ cursor }),
  isNull: () => ({ endDateIsNull: true }),
  and: (...conds: object[]) => Object.assign({}, ...conds),
}));
vi.mock('./utils/paged-select.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./utils/paged-select.js')>();
  return {
    ...mod,
    selectAllById: <T extends { id: string }>(
      fetchPage: (afterId: string | null, limit: number) => Promise<T[]>,
    ) => mod.selectAllById(fetchPage, 2),
  };
});

const { officials } = await import('@elupedia/shared');
const {
  readOfficialsForLookup,
  readOfficialsForMayorHistory,
  readActiveMandateOfficialIds,
  readOfficialsForNameMatch,
} = await import('./official-reads.js');

type Row = Record<string, unknown> & { id: string };

const OFFICIALS: Row[] = [
  {
    id: 'o-05',
    firstName: 'Anne',
    lastName: 'A',
    birthDate: '1970-01-01',
    slug: 's5',
  },
  { id: 'o-01', firstName: 'Jean', lastName: 'B', birthDate: null, slug: 's1' },
  {
    id: 'o-04',
    firstName: 'Léa',
    lastName: 'C',
    birthDate: '1980-02-02',
    slug: 's4',
  },
  { id: 'o-02', firstName: 'Marc', lastName: 'D', birthDate: null, slug: null },
  {
    id: 'o-03',
    firstName: 'Zoé',
    lastName: 'E',
    birthDate: '1990-03-03',
    slug: 's3',
  },
];

// Mandats : sept lignes, trois actives (endDate null), quatre closes.
const MANDATES: Row[] = [
  { id: 'm-1', officialId: 'o-01', endDate: null },
  { id: 'm-2', officialId: 'o-02', endDate: '2020-01-01' },
  { id: 'm-3', officialId: 'o-03', endDate: null },
  { id: 'm-4', officialId: 'o-04', endDate: '2019-06-01' },
  { id: 'm-5', officialId: 'o-05', endDate: null },
  { id: 'm-6', officialId: 'o-01', endDate: '2018-01-01' },
  { id: 'm-7', officialId: 'o-02', endDate: null },
];

/** Faux SELECT : filtre par curseur et par fin nulle, trie par id, applique limit. */
function fakeDb() {
  const calls: { table: unknown; limit: number }[] = [];
  return {
    calls,
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: (cond?: Record<string, unknown>) => ({
            orderBy: () => ({
              limit: (n: number) => {
                calls.push({ table, limit: n });
                const source = table === officials ? OFFICIALS : MANDATES;
                let rows = [...source].sort((a, b) => (a.id < b.id ? -1 : 1));
                if (cond && 'cursor' in cond) {
                  const cursor = String(cond.cursor);
                  rows = rows.filter((r) => r.id > cursor);
                }
                if (cond && 'endDateIsNull' in cond) {
                  rows = rows.filter((r) => r.endDate === null);
                }
                return Promise.resolve(
                  rows
                    .slice(0, n)
                    .map((r) =>
                      table === officials
                        ? r
                        : { id: r.id, officialId: r.officialId },
                    ),
                );
              },
            }),
          }),
        }),
      }),
    },
  };
}

describe('official-reads — lectures paginées (#575)', () => {
  it('readOfficialsForLookup lit toutes les fiches sur plusieurs pages, dans l’ordre d’id', async () => {
    const { db, calls } = fakeDb();
    const rows = await readOfficialsForLookup(db as never);
    expect(rows.map((r) => r.id)).toEqual([
      'o-01',
      'o-02',
      'o-03',
      'o-04',
      'o-05',
    ]);
    // 5 fiches, pages de 2 : trois pages pleines ou partielles, arrêt sur la partielle.
    expect(calls.length).toBe(3);
  });

  it('readOfficialsForMayorHistory garde le slug et lit toutes les pages', async () => {
    const { db } = fakeDb();
    const rows = await readOfficialsForMayorHistory(db as never);
    expect(rows).toHaveLength(5);
    expect(rows[3]).toMatchObject({ id: 'o-04', slug: 's4' });
  });

  it('readActiveMandateOfficialIds combine curseur et fin nulle (and) sur plusieurs pages', async () => {
    const { db, calls } = fakeDb();
    const ids = await readActiveMandateOfficialIds(db as never);
    // Mandats actifs : m-1 (o-01), m-3 (o-03), m-5 (o-05), m-7 (o-02).
    expect([...ids].sort()).toEqual(['o-01', 'o-02', 'o-03', 'o-05']);
    // Quatre mandats actifs, pages de 2 : la deuxième page passe par and().
    expect(calls.length).toBeGreaterThanOrEqual(3);
  });
});

describe('readOfficialsForNameMatch — lecture paginée (#575)', () => {
  it('lit toutes les fiches (id, prénom, nom) sur plusieurs pages, dans l’ordre d’id', async () => {
    const { db, calls } = fakeDb();
    const rows = await readOfficialsForNameMatch(db as never);
    expect(rows.map((r) => r.id)).toEqual([
      'o-01',
      'o-02',
      'o-03',
      'o-04',
      'o-05',
    ]);
    expect(rows[0]).toMatchObject({
      id: 'o-01',
      firstName: 'Jean',
      lastName: 'B',
    });
    expect(calls.length).toBe(3);
  });
});
