// Tests de l'upsert des commissions sénatoriales : consolidation des lignes
// que la source publie par fonction, insertion et mise à jour idempotentes.
import { describe, it, expect, vi } from 'vitest';
import { upsertSenatCommittees } from './senat-committees.js';
import type { SenateurCommittees } from '../sources/senat-commissions.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function getTableName(table: unknown): string {
  return (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
}

function makeThenable(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  return Object.assign(promise, { where: () => makeThenable(rows) });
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

const OFFICIAL_ID = '11111111-1111-1111-1111-111111111111';

function senateur(committees: SenateurCommittees['committees']) {
  return [{ matricule: '11072N', committees }];
}

describe('upsertSenatCommittees', () => {
  it("n'insère qu'une ligne quand la source publie une ligne par fonction", async () => {
    const { db, store } = createMockDb({
      officials: [{ id: OFFICIAL_ID, senatId: '11072N ' }],
    });

    const summary = await upsertSenatCommittees(
      db as never,
      senateur([
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
        },
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
          role: 'Vice-Président',
        },
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
          role: 'Membre',
        },
      ]),
    );

    expect(summary).toEqual({ created: 1, updated: 0, skipped: 0 });
    expect(store.committees).toHaveLength(1);
    expect(store.committees[0]).toMatchObject({
      officialId: OFFICIAL_ID,
      name: 'commission des lois',
      role: 'Vice-Président',
      endDate: null,
    });
  });

  it('garde la date de fin la plus tardive de l’appartenance', async () => {
    const { db, store } = createMockDb({
      officials: [{ id: OFFICIAL_ID, senatId: '11072N' }],
    });

    await upsertSenatCommittees(
      db as never,
      senateur([
        {
          name: 'CE Concessions autoroutières',
          type: 'inquiry_committee',
          start_date: '2020-02-04',
          end_date: '2020-02-04',
        },
        {
          name: 'CE Concessions autoroutières',
          type: 'inquiry_committee',
          start_date: '2020-02-04',
          end_date: '2020-09-16',
          role: 'Rapporteur',
        },
      ]),
    );

    expect(store.committees).toHaveLength(1);
    expect(store.committees[0]).toMatchObject({
      endDate: '2020-09-16',
      role: 'Rapporteur',
    });
  });

  it('ne met à jour une ligne connue qu’une fois, avec le rôle le plus élevé', async () => {
    const { db, updates } = createMockDb({
      officials: [{ id: OFFICIAL_ID, senatId: '11072N' }],
      committees: [
        {
          id: 'c1',
          officialId: OFFICIAL_ID,
          name: 'commission des lois',
          type: 'special_committee',
          role: null,
          anUid: null,
          startDate: '2020-10-01',
          endDate: null,
        },
      ],
    });

    const summary = await upsertSenatCommittees(
      db as never,
      senateur([
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
          role: 'Membre',
        },
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
          role: 'Président',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 1, skipped: 0 });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      type: 'standing_committee',
      role: 'Président',
      endDate: null,
    });
  });

  it('ne réécrit rien quand la base est déjà à jour', async () => {
    const { db, updates, store } = createMockDb({
      officials: [{ id: OFFICIAL_ID, senatId: '11072N' }],
      committees: [
        {
          id: 'c1',
          officialId: OFFICIAL_ID,
          name: 'commission des lois',
          type: 'standing_committee',
          role: 'Président',
          anUid: null,
          startDate: '2020-10-01',
          endDate: null,
        },
      ],
    });

    const summary = await upsertSenatCommittees(
      db as never,
      senateur([
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
          role: 'Président',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 0, skipped: 0 });
    expect(updates).toHaveLength(0);
    expect(store.committees).toHaveLength(1);
  });

  it('compte en skipped les sénateurs sans fiche', async () => {
    const { db, store } = createMockDb({ officials: [] });

    const summary = await upsertSenatCommittees(
      db as never,
      senateur([
        {
          name: 'commission des lois',
          type: 'standing_committee',
          start_date: '2020-10-01',
        },
        {
          name: 'commission des finances',
          type: 'standing_committee',
          start_date: '2020-10-01',
        },
      ]),
    );

    expect(summary).toEqual({ created: 0, updated: 0, skipped: 2 });
    expect(store.committees).toHaveLength(0);
  });
});
