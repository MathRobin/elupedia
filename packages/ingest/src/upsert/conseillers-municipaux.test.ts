/**
 * Tests de upsertConseillersMunicipaux et dedupeConseillers sur un mock
 * Drizzle minimal : écriture par lots, dédoublonnage, idempotence,
 * réélection historisée, clôture des mandats disparus et garde-fou
 * « fichier tronqué ». Le checkpoint fichier est neutralisé par mock.
 *
 * Le mock sert les SELECT dans l'ordre où le module les émet : 1. officials,
 * 2. mandats actifs du type (la lecture des alias est servie à part). Les
 * INSERT multi-lignes sont journalisés à l'appel de `returning()` (après
 * filtrage des conflits simulés) ; les INSERT mono-ligne (utilisés dans
 * `db.batch`) le sont dès la construction.
 */
import { describe, it, expect, vi } from 'vitest';
import type { RneConseillerMunicipal } from '../sources/rne-conseillers-municipaux.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../utils/checkpoint.js', () => ({
  loadCheckpoint: vi.fn(() => null),
  saveCheckpoint: vi.fn(),
  clearCheckpoint: vi.fn(),
}));

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
const tableName = (table: unknown): string =>
  (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

function createMockDb(
  selectQueue: unknown[][],
  options: { conflict?: (row: Record<string, unknown>) => boolean } = {},
) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
  };
  const updates: Array<{
    table: string;
    set: Record<string, unknown>;
  }> = [];
  const insertCalls: Array<{ table: string; size: number }> = [];
  let selectIndex = 0;

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          tableName(table) === 'official_aliases'
            ? []
            : (selectQueue[selectIndex++] ?? []);
        const promise = Promise.resolve(rows);
        return Object.assign(promise, { where: () => Promise.resolve(rows) });
      },
    }),
    insert: (table: unknown) => {
      const name = tableName(table);
      return {
        values: (
          values: Record<string, unknown> | Record<string, unknown>[],
        ) => {
          const list = Array.isArray(values) ? values : [values];
          insertCalls.push({ table: name, size: list.length });
          const commit = (rows: Record<string, unknown>[]) =>
            rows.map((row) => {
              const stored = { id: crypto.randomUUID(), ...row };
              store[name]?.push(stored);
              return stored;
            });
          if (!Array.isArray(values)) {
            // Chemin db.batch : effet immédiat, comme dans l'autre suite.
            const stored = commit(list);
            return { returning: () => Promise.resolve(stored) };
          }
          return {
            returning: () => Promise.resolve(commit(list)),
            onConflictDoNothing: () => ({
              returning: () =>
                Promise.resolve(
                  commit(list.filter((row) => !options.conflict?.(row))),
                ),
            }),
          };
        },
      };
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          updates.push({ table: tableName(table), set: values });
          return Promise.resolve();
        },
      }),
    }),
    batch: (queries: unknown[]) => Promise.all(queries),
  };

  return { db, store, updates, insertCalls };
}

function row(
  overrides: Partial<RneConseillerMunicipal> = {},
): RneConseillerMunicipal {
  return {
    departmentCode: '01',
    departmentName: 'Ain',
    communeCode: '01001',
    communeName: "L'Abergement-Clémenciat",
    lastName: 'ARMANDO',
    firstName: 'Chantal',
    gender: 'F',
    birthDate: '1972-06-02',
    mandateStartDate: '2026-03-15',
    functionLabel: '',
    functionStartDate: '',
    ...overrides,
  };
}

const existingOfficial = {
  id: 'official-1',
  firstName: 'Chantal',
  lastName: 'ARMANDO',
  birthDate: '1972-06-02',
  slug: 'chantal-armando',
};

const activeMandate = {
  id: 'mandate-1',
  officialId: 'official-1',
  communeCode: '01001',
  startDate: '2026-03-15',
  district: "L'Abergement-Clémenciat",
  department: 'Ain',
};

describe('dedupeConseillers', () => {
  it('merges the Maire and Maire délégué lines of the same person', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const rows = [
      row({ functionLabel: 'Maire' }),
      row({ functionLabel: 'Maire délégué' }),
    ];
    expect(dedupeConseillers(rows)).toHaveLength(1);
  });

  it('keeps the same person in two different communes', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const rows = [row(), row({ communeCode: '01002' })];
    expect(dedupeConseillers(rows)).toHaveLength(2);
  });

  it('keeps homonyms with different birth dates apart', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const rows = [row(), row({ birthDate: '1980-01-01' })];
    expect(dedupeConseillers(rows)).toHaveLength(2);
  });

  it('sorts by commune then name for a stable checkpoint cursor', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const rows = [
      row({ communeCode: '01002', lastName: 'ZED' }),
      row({ communeCode: '01001', lastName: 'BETA' }),
      row({ communeCode: '01001', lastName: 'ALPHA' }),
    ];
    expect(dedupeConseillers(rows).map((r) => r.lastName)).toEqual([
      'ALPHA',
      'BETA',
      'ZED',
    ]);
  });
});

describe('upsertConseillersMunicipaux', () => {
  it('creates officials and mandates with one bulk insert each per batch', async () => {
    const { db, store, insertCalls } = createMockDb([[], []]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [
      row(),
      row({
        lastName: 'BEAUDET',
        firstName: 'Sylvie',
        birthDate: '1967-03-25',
      }),
      row({ lastName: 'CASSAN', firstName: 'Pierre', birthDate: '1976-04-08' }),
    ]);

    expect(summary).toMatchObject({ officials: 3, mandates: 3, skipped: 0 });
    expect(insertCalls).toEqual([
      { table: 'officials', size: 3 },
      { table: 'mandates', size: 3 },
    ]);
    expect(store.mandates[0]).toMatchObject({
      type: 'conseiller_municipal',
      district: "L'Abergement-Clémenciat",
      department: 'Ain',
      communeCode: '01001',
      startDate: '2026-03-15',
    });
    expect(store.officials.map((o) => o.slug)).toEqual([
      'chantal-armando',
      'sylvie-beaudet',
      'pierre-cassan',
    ]);
  });

  it('gives distinct slugs to homonyms and avoids slugs already in use', async () => {
    const { db, store } = createMockDb([
      [{ ...existingOfficial, id: 'x', birthDate: '1950-01-01' }],
      [],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    await upsertConseillersMunicipaux(db as never, [
      row({ communeCode: '01001' }),
      row({ communeCode: '01002', birthDate: '1990-01-01' }),
    ]);

    expect(store.officials.map((o) => o.slug)).toEqual([
      'chantal-armando-1',
      'chantal-armando-2',
    ]);
  });

  it('creates one official for a person who sits in two communes', async () => {
    const { db, store } = createMockDb([[], []]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [
      row(),
      row({ communeCode: '01002', communeName: 'Autre' }),
    ]);

    expect(summary).toMatchObject({ officials: 1, mandates: 2 });
    expect(store.officials).toHaveLength(1);
    expect(store.mandates).toHaveLength(2);
  });

  it('reuses an existing official and only inserts the mandate', async () => {
    const { db, store } = createMockDb([[existingOfficial], []]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({ officials: 0, mandates: 1 });
    expect(store.officials).toHaveLength(0);
    expect(store.mandates[0]).toMatchObject({ officialId: 'official-1' });
  });

  it('is idempotent: an unchanged active mandate triggers no write', async () => {
    const { db, store, updates, insertCalls } = createMockDb([
      [existingOfficial],
      [activeMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({
      officials: 0,
      mandates: 0,
      unchanged: 1,
      ended: 0,
    });
    expect(insertCalls).toHaveLength(0);
    expect(updates).toHaveLength(0);
    expect(store.mandates).toHaveLength(0);
  });

  it('updates in place when the commune label changed', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial],
      [{ ...activeMandate, district: 'Ancien nom' }],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary.mandates).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0].set).toMatchObject({
      district: "L'Abergement-Clémenciat",
      endDate: null,
    });
  });

  it('historizes a re-election: closes the old mandate and opens a new one', async () => {
    const { db, store, updates } = createMockDb([
      [existingOfficial],
      [{ ...activeMandate, startDate: '2020-05-18' }],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({ reelected: 1, mandates: 1 });
    expect(updates).toHaveLength(1);
    expect(updates[0].set).toMatchObject({ endDate: '2026-03-15' });
    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({ startDate: '2026-03-15' });
  });

  it('closes active mandates whose holder left the RNE file', async () => {
    const departed = {
      ...activeMandate,
      id: 'mandate-2',
      officialId: 'official-2',
    };
    const { db, updates } = createMockDb([
      [
        existingOfficial,
        {
          id: 'official-2',
          firstName: 'Jean',
          lastName: 'PARTI',
          birthDate: '1950-01-01',
          slug: 'jean-parti',
        },
      ],
      [activeMandate, departed],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary.ended).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0].set).toHaveProperty('endDate');
  });

  it('closes nothing when the file looks truncated', async () => {
    const stale = Array.from({ length: 10 }, (_, i) => ({
      ...activeMandate,
      id: `m-${i}`,
      officialId: `o-${i}`,
    }));
    const { db, updates } = createMockDb([[existingOfficial], stale]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary.ended).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('counts unique-index conflicts as skipped', async () => {
    const { db, store } = createMockDb([[existingOfficial], []], {
      conflict: () => true,
    });
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({ mandates: 0, skipped: 1 });
    expect(store.mandates).toHaveLength(0);
  });
});
