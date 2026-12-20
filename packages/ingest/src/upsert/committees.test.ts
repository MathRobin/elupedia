// Tests de l'upsert des commissions de l'Assemblée : consolidation des
// mandats d'un même député dans un même organe, insertion et mise à jour.
import { describe, it, expect, vi } from 'vitest';
import { upsertCommittees } from './committees.js';
import type { DeputeCommittees } from '../sources/an-commissions.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Lecture paginée des fiches (#575) : curseur honoré, pages de 1 ligne.
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  gt: (_column: unknown, cursor: unknown) => ({ cursor }),
}));
vi.mock('../utils/paged-select.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../utils/paged-select.js')>();
  return {
    ...mod,
    selectAllById: <T extends { id: string }>(
      fetchPage: (afterId: string | null, limit: number) => Promise<T[]>,
    ) => mod.selectAllById(fetchPage, 1),
  };
});
import { pagedChain } from '../utils/paged-chain-fake.js';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function getTableName(table: unknown): string {
  return (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
}

function makeThenable(rows: unknown[]) {
  return pagedChain(rows);
}

/** Mock DB minimal : un store par table, INSERT et UPDATE enregistrés. */
function createMockDb(seed: Partial<Record<string, unknown[]>> = {}) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    committees: [],
    ...(seed as Record<string, Record<string, unknown>[]>),
  };
  const updates: Record<string, unknown>[] = [];

  const db = {
    select: (columns?: unknown) => ({
      from: (table: unknown) => {
        void columns;
        return makeThenable(store[getTableName(table)] ?? []);
      },
    }),
    insert: (table: unknown) => ({
      values: (rows: Record<string, unknown>[]) => {
        for (const row of rows) {
          store[getTableName(table)]?.push({ id: crypto.randomUUID(), ...row });
        }
        return Promise.resolve();
      },
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          updates.push(values);
          return Promise.resolve();
        },
      }),
    }),
  };

  return { db, store, updates };
}

const OFFICIAL_ID = '22222222-2222-2222-2222-222222222222';

function depute(committees: DeputeCommittees['committees']) {
  return [{ id_an: 'PA721964', committees }];
}

describe('upsertCommittees', () => {
  it("n'insère qu'une ligne pour deux mandats dans le même organe", async () => {
    const { db, store } = createMockDb({
      officials: [{ id: OFFICIAL_ID, anId: 'PA721964' }],
    });

    const summary = await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
          an_uid: 'PO420120',
        },
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
          role: 'Rapporteur général',
        },
      ]),
    );

    expect(summary).toEqual({ created: 1, updated: 0 });
    expect(store.committees).toHaveLength(1);
    expect(store.committees[0]).toMatchObject({
      name: 'Commission des finances',
      role: 'Rapporteur général',
      anUid: 'PO420120',
      endDate: null,
    });
  });

  it('garde les périodes distinctes du même organe', async () => {
    const { db, store } = createMockDb({
      officials: [{ id: OFFICIAL_ID, anId: 'PA721964' }],
    });

    const summary = await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des lois',
          type: 'standing_committee',
          start_date: '2022-07-01',
          end_date: '2024-06-09',
        },
        {
          name: 'Commission des lois',
          type: 'standing_committee',
          start_date: '2024-07-18',
        },
      ]),
    );

    expect(summary).toEqual({ created: 2, updated: 0 });
    expect(store.committees).toHaveLength(2);
  });

  it('met à jour rôle et an_uid d’une ligne connue, une seule fois', async () => {
    const { db, updates } = createMockDb({
      officials: [{ id: OFFICIAL_ID, anId: 'PA721964' }],
      committees: [
        {
          id: 'c1',
          officialId: OFFICIAL_ID,
          name: 'Commission des finances',
          type: 'standing_committee',
          role: null,
          anUid: null,
          startDate: '2024-07-18',
          endDate: null,
        },
      ],
    });

    const summary = await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
          role: 'Membre',
          an_uid: 'PO420120',
        },
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
          role: 'Président',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 1 });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      role: 'Président',
      anUid: 'PO420120',
    });
  });

  it('n’efface pas un an_uid ni un rôle déjà en base', async () => {
    const { db, updates } = createMockDb({
      officials: [{ id: OFFICIAL_ID, anId: 'PA721964' }],
      committees: [
        {
          id: 'c1',
          officialId: OFFICIAL_ID,
          name: 'Commission des finances',
          type: 'standing_committee',
          role: 'Président',
          anUid: 'PO420120',
          startDate: '2024-07-18',
          endDate: null,
        },
      ],
    });

    const summary = await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 0 });
    expect(updates).toHaveLength(0);
  });

  it('ignore un député sans fiche', async () => {
    const { db, store } = createMockDb({ officials: [] });

    const summary = await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 0 });
    expect(store.committees).toHaveLength(0);
  });
});

describe('upsertCommittees — clés de fiche en double (#575)', () => {
  it('la fiche d’id le plus petit gagne quand deux fiches ont le même anId', async () => {
    const { db, store } = createMockDb({
      officials: [
        { id: 'zz-9', anId: 'PA721964' },
        { id: 'aa-1', anId: 'PA721964' },
      ],
    });
    await upsertCommittees(
      db as never,
      depute([
        {
          name: 'Commission des finances',
          type: 'standing_committee',
          start_date: '2024-07-18',
        },
      ]),
    );
    expect(store.committees).toHaveLength(1);
    expect(store.committees[0]).toMatchObject({ officialId: 'aa-1' });
  });
});
