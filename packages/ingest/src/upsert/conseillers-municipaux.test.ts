/**
 * Tests de upsertConseillersMunicipaux et dedupeConseillers sur un mock
 * Drizzle minimal : écriture par lots, dédoublonnage, idempotence,
 * réélection historisée, clôture prudente des mandats disparus (personne ET
 * commune présentes, lignes rejetées, garde-fous), réouverture d'un mandat
 * clos, alias, tri en code-unit et reprise sur checkpoint. Le checkpoint
 * fichier est RÉEL, mais dans un HOME temporaire (aucun accès au vrai HOME).
 *
 * Le mock sert les SELECT dans l'ordre où le module les émet : 1. officials,
 * 2. mandats actifs du type (la lecture des alias est servie à part). Les
 * INSERT multi-lignes sont journalisés à l'appel de `returning()` (après
 * filtrage des conflits simulés) ; les INSERT mono-ligne (utilisés dans
 * `db.batch`) le sont dès la construction.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi, afterAll } from 'vitest';
import type { RneConseillerMunicipal } from '../sources/rne-conseillers-municipaux.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// eq / gt / and renvoient des objets inspectables : le faux SELECT du test de
// pagination applique lui-même `id > curseur` et la clause `type = ...`.
vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    eq: (column: { name: string }, value: unknown) => ({
      op: 'eq',
      col: column.name,
      value,
    }),
    gt: (column: { name: string }, value: unknown) => ({
      op: 'gt',
      col: column.name,
      value,
    }),
    and: (...conds: unknown[]) => ({ op: 'and', conds }),
  };
});

// utils/checkpoint.ts fige son dossier à l'import (homedir()) : HOME doit être
// posé avant le premier import dynamique de l'upsert.
const fakeHome = mkdtempSync(join(tmpdir(), 'elupedia-cp-'));
process.env.HOME = fakeHome;
afterAll(() => rmSync(fakeHome, { recursive: true, force: true }));

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
const tableName = (table: unknown): string =>
  (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

function createMockDb(
  selectQueue: unknown[][],
  options: {
    conflict?: (row: Record<string, unknown>) => boolean;
    aliases?: Array<{ aliasKey: string; officialId: string }>;
  } = {},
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
        // Lignes servies dans l'ordre SQL (ORDER BY id), comme la vraie base.
        const rows =
          tableName(table) === 'official_aliases'
            ? (options.aliases ?? [])
            : [...(selectQueue[selectIndex++] ?? [])].sort((a, b) => {
                const ia = String((a as { id: unknown }).id);
                const ib = String((b as { id: unknown }).id);
                return ia < ib ? -1 : ia > ib ? 1 : 0;
              });
        // Chaîne drizzle minimale : where / orderBy / limit renvoient la même
        // requête, awaitable (lecture paginée ou non).
        const query: Record<string, unknown> = {
          where: () => query,
          orderBy: () => query,
          limit: () => query,
          then: (
            resolve: (v: unknown) => unknown,
            reject: (e: unknown) => unknown,
          ) => Promise.resolve(rows).then(resolve, reject),
        };
        return query;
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

  const parti = {
    id: 'official-2',
    firstName: 'Jean',
    lastName: 'PARTI',
    birthDate: '1950-01-01',
    slug: 'jean-parti',
  };
  const partiRow = (overrides: Partial<RneConseillerMunicipal> = {}) =>
    row({
      firstName: 'Jean',
      lastName: 'PARTI',
      birthDate: '1950-01-01',
      communeCode: '01002',
      communeName: 'Autre',
      ...overrides,
    });
  const partiMandate = {
    ...activeMandate,
    id: 'mandate-2',
    officialId: 'official-2',
  };

  it('closes a mandate when the person and the commune are still in the file but the pair is gone', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial, parti],
      [activeMandate, partiMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    // Jean PARTI siège toujours (commune 01002) mais plus en 01001, où
    // ARMANDO est toujours listée.
    const summary = await upsertConseillersMunicipaux(db as never, [
      row(),
      partiRow(),
    ]);

    expect(summary.ended).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0].set).toHaveProperty('endDate');
  });

  it('never closes the mandates of a person absent from the file', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial, parti],
      [activeMandate, partiMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary.ended).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('never closes a mandate in a commune absent from the file', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial, parti],
      [
        activeMandate,
        { ...partiMandate, communeCode: '01005', id: 'mandate-3' },
      ],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    // Jean est dans le fichier (01002) mais la commune 01005 n'y est pas.
    const summary = await upsertConseillersMunicipaux(db as never, [
      row(),
      partiRow(),
    ]);

    expect(summary.ended).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('does not close the mandates of a person whose file line was rejected', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial, parti],
      [activeMandate, partiMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(
      db as never,
      [row(), partiRow()],
      {
        rejected: [
          {
            reason: 'missing_field',
            communeCode: '01001',
            // graphie différente : la comparaison est normalisée
            firstName: 'jean',
            lastName: 'Parti',
          },
        ],
      },
    );

    expect(summary.ended).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it('still closes other people when an unrelated line was rejected', async () => {
    const { db } = createMockDb([
      [existingOfficial, parti],
      [activeMandate, partiMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(
      db as never,
      [row(), partiRow()],
      {
        rejected: [
          {
            reason: 'missing_field',
            communeCode: '01001',
            firstName: 'Paul',
            lastName: 'AUTRE',
          },
        ],
      },
    );

    expect(summary.ended).toBe(1);
  });

  it('suspends every closure when a rejected line cannot be attributed', async () => {
    const { db } = createMockDb([
      [existingOfficial, parti],
      [activeMandate, partiMandate],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(
      db as never,
      [row(), partiRow()],
      {
        rejected: [
          { reason: 'short', communeCode: '', firstName: '', lastName: '' },
        ],
      },
    );

    expect(summary.ended).toBe(0);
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

describe('dedupeConseillers: start date', () => {
  it('keeps the oldest mandate start date, whatever the line order', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const recent = row({
      functionLabel: 'Maire',
      mandateStartDate: '2026-03-15',
    });
    const old = row({
      functionLabel: 'Maire délégué',
      mandateStartDate: '2020-05-18',
    });

    expect(dedupeConseillers([recent, old])).toEqual([old]);
    expect(dedupeConseillers([old, recent])).toEqual([old]);
  });
});

describe('sort order and checkpoint resume', () => {
  // Même commune ; « MARTIN|ZOE » face à « MARTINEAU » : en code-unit, « | »
  // (0x7C) passe après « E », donc MARTINEAU précède MARTIN.
  const martin = row({ lastName: 'MARTIN', firstName: 'ZOE' });
  const martineau = row({
    lastName: 'MARTINEAU',
    firstName: 'ALAIN',
    birthDate: '1960-01-01',
  });
  const zed = row({
    lastName: 'ZED',
    firstName: 'ABEL',
    birthDate: '1961-01-01',
  });
  const abel = row({
    lastName: 'ABEL',
    firstName: 'ZOE',
    birthDate: '1962-01-01',
  });

  it('sorts in code-unit order, MARTINEAU before MARTIN|ZOE', async () => {
    const { dedupeConseillers } = await import('./conseillers-municipaux.js');
    const sorted = dedupeConseillers([zed, martin, abel, martineau]);
    expect(sorted.map((r) => r.lastName)).toEqual([
      'ABEL',
      'MARTINEAU',
      'MARTIN',
      'ZED',
    ]);
  });

  it('resuming after any row processes exactly the rows that follow it', async () => {
    const {
      dedupeConseillers,
      sortKey,
      fingerprintRows,
      CHECKPOINT_NAME,
      upsertConseillersMunicipaux,
    } = await import('./conseillers-municipaux.js');
    const { saveCheckpoint } = await import('../utils/checkpoint.js');
    const all = [zed, martin, abel, martineau];
    const sorted = dedupeConseillers(all);
    const source = fingerprintRows(sorted);

    for (let i = 0; i < sorted.length; i++) {
      saveCheckpoint(CHECKPOINT_NAME, sortKey(sorted[i]), source);
      const { db, store } = createMockDb([[], []]);
      await upsertConseillersMunicipaux(db as never, all);
      expect(store.officials.map((o) => o.lastName)).toEqual(
        sorted.slice(i + 1).map((r) => r.lastName),
      );
    }
  });

  it('does not skip MARTIN after MARTINEAU, nor re-run MARTINEAU after MARTIN|ZOE', async () => {
    const {
      dedupeConseillers,
      sortKey,
      fingerprintRows,
      CHECKPOINT_NAME,
      upsertConseillersMunicipaux,
    } = await import('./conseillers-municipaux.js');
    const { saveCheckpoint } = await import('../utils/checkpoint.js');
    const all = [martin, martineau];
    const source = fingerprintRows(dedupeConseillers(all));

    saveCheckpoint(CHECKPOINT_NAME, sortKey(martin), source);
    const afterMartin = createMockDb([[], []]);
    await upsertConseillersMunicipaux(afterMartin.db as never, all);
    expect(afterMartin.store.officials).toHaveLength(0);

    saveCheckpoint(CHECKPOINT_NAME, sortKey(martineau), source);
    const afterMartineau = createMockDb([[], []]);
    await upsertConseillersMunicipaux(afterMartineau.db as never, all);
    expect(afterMartineau.store.officials.map((o) => o.lastName)).toEqual([
      'MARTIN',
    ]);
  });

  it('ignores a checkpoint written for another source file and starts over', async () => {
    const { sortKey, CHECKPOINT_NAME, upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    const { saveCheckpoint, loadCheckpoint } =
      await import('../utils/checkpoint.js');

    saveCheckpoint(CHECKPOINT_NAME, sortKey(zed), 'ancien-fichier');
    const { db, store } = createMockDb([[], []]);
    await upsertConseillersMunicipaux(db as never, [martin, zed]);

    expect(store.officials).toHaveLength(2);
    expect(loadCheckpoint(CHECKPOINT_NAME)).toBeNull();
  });

  it('ignores a legacy checkpoint without source', async () => {
    const { sortKey, CHECKPOINT_NAME, upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    const { saveCheckpoint } = await import('../utils/checkpoint.js');

    saveCheckpoint(CHECKPOINT_NAME, sortKey(zed));
    const { db, store } = createMockDb([[], []]);
    await upsertConseillersMunicipaux(db as never, [martin, zed]);

    expect(store.officials).toHaveLength(2);
  });

  it('runs the closure on resume too, over the whole file', async () => {
    const {
      dedupeConseillers,
      sortKey,
      fingerprintRows,
      CHECKPOINT_NAME,
      upsertConseillersMunicipaux,
    } = await import('./conseillers-municipaux.js');
    const { saveCheckpoint } = await import('../utils/checkpoint.js');
    const all = [
      row({ lastName: 'ABEL', firstName: 'ZOE', birthDate: '1962-01-01' }),
      row({
        firstName: 'Jean',
        lastName: 'PARTI',
        birthDate: '1950-01-01',
        communeCode: '01002',
      }),
    ];
    const sorted = dedupeConseillers(all);
    saveCheckpoint(
      CHECKPOINT_NAME,
      sortKey(sorted[0]),
      fingerprintRows(sorted),
    );
    const { db, updates } = createMockDb([
      [
        {
          id: 'official-2',
          firstName: 'Jean',
          lastName: 'PARTI',
          birthDate: '1950-01-01',
          slug: 'jean-parti',
        },
        {
          id: 'official-3',
          firstName: 'Zoe',
          lastName: 'ABEL',
          birthDate: '1962-01-01',
          slug: 'zoe-abel',
        },
      ],
      [
        { ...activeMandate, id: 'm-j', officialId: 'official-2' },
        { ...activeMandate, id: 'm-z', officialId: 'official-3' },
      ],
    ]);

    const summary = await upsertConseillersMunicipaux(db as never, all);

    // Jean est listé en 01002 mais plus en 01001, où Zoe ABEL est listée.
    expect(summary.ended).toBe(1);
    expect(updates[0].set).toHaveProperty('endDate');
  });
});

describe('aliases', () => {
  const aliases = [
    { aliasKey: 'chantale|armando|1972-06-02', officialId: 'official-1' },
  ];

  it('attaches a line to the alias target instead of creating an official', async () => {
    const { db, store } = createMockDb([[existingOfficial], []], { aliases });
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [
      row({ firstName: 'Chantale' }),
    ]);

    expect(summary).toMatchObject({ officials: 0, mandates: 1 });
    expect(store.officials).toHaveLength(0);
    expect(store.mandates[0]).toMatchObject({ officialId: 'official-1' });
  });

  it('leaves the target mandate untouched when the aliased spelling is in the file', async () => {
    const { db, updates } = createMockDb(
      [[existingOfficial], [activeMandate]],
      {
        aliases,
      },
    );
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [
      row({ firstName: 'Chantale' }),
    ]);

    expect(summary).toMatchObject({ unchanged: 1, ended: 0 });
    expect(updates).toHaveLength(0);
  });
});

describe('reappearing mandate after closure', () => {
  it('reopens the closed mandate instead of hitting the unique index', async () => {
    const closed = { ...activeMandate, endDate: '2026-09-01' };
    const { db, store, updates } = createMockDb([[existingOfficial], [closed]]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({
      reopened: 1,
      mandates: 1,
      skipped: 0,
      ended: 0,
    });
    expect(store.mandates).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0].set).toMatchObject({ endDate: null });
  });

  it('opens a new mandate when the closed one has another start date', async () => {
    const closed = {
      ...activeMandate,
      startDate: '2020-05-18',
      endDate: '2026-03-14',
    };
    const { db, store, updates } = createMockDb([[existingOfficial], [closed]]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    expect(summary).toMatchObject({ reopened: 0, mandates: 1 });
    expect(updates).toHaveLength(0);
    expect(store.mandates).toHaveLength(1);
  });

  it('close then reappear across two runs ends with an active mandate', async () => {
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    const jean = {
      id: 'official-2',
      firstName: 'Jean',
      lastName: 'PARTI',
      birthDate: '1950-01-01',
      slug: 'jean-parti',
    };
    const jeanAt = (communeCode: string) =>
      row({
        firstName: 'Jean',
        lastName: 'PARTI',
        birthDate: '1950-01-01',
        communeCode,
      });
    const jeanMandate = {
      ...activeMandate,
      id: 'm-jean',
      officialId: 'official-2',
    };

    // Run 1 : Jean n'est plus listé qu'en 01002 -> son mandat 01001 est clos.
    // Mandats dans l'ordre SQL (ORDER BY id) : 'm-jean' précède 'mandate-1'.
    const run1 = createMockDb([
      [existingOfficial, jean],
      [jeanMandate, activeMandate],
    ]);
    const first = await upsertConseillersMunicipaux(run1.db as never, [
      row(),
      jeanAt('01002'),
    ]);
    expect(first.ended).toBe(1);

    // Run 2 : il est de nouveau listé en 01001 avec la même date de début.
    const run2 = createMockDb([
      [existingOfficial, jean],
      [
        activeMandate,
        { ...jeanMandate, endDate: '2026-12-09' },
        { ...jeanMandate, id: 'm-jean-2', communeCode: '01002' },
      ],
    ]);
    const second = await upsertConseillersMunicipaux(run2.db as never, [
      row(),
      jeanAt('01001'),
      jeanAt('01002'),
    ]);
    expect(second).toMatchObject({ reopened: 1, skipped: 0 });
    expect(run2.updates.some((u) => u.set.endDate === null)).toBe(true);
  });
});

describe('official without birth date', () => {
  it('is not matched by name alone: a new official is created', async () => {
    const { db, store } = createMockDb([
      [{ ...existingOfficial, birthDate: null }],
      [],
    ]);
    const { upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');

    const summary = await upsertConseillersMunicipaux(db as never, [row()]);

    // Limite documentée (docs/DOMAINS.md) : jamais de rapprochement sur le
    // nom seul ; le doublon se traite par fusion ou alias.
    expect(summary.officials).toBe(1);
    expect(store.officials[0]).toMatchObject({ slug: 'chantal-armando-1' });
  });
});

describe('selectMandatesToClose: department guard', () => {
  it('closes nothing in a department the file covers under 50%', async () => {
    const { selectMandatesToClose } =
      await import('./conseillers-municipaux.js');
    const active = [1, 2, 3, 4].map((n) => ({
      id: `m${n}`,
      officialId: `o${n}`,
      communeCode: '01001',
      department: 'Ain',
    }));
    const base = {
      active,
      // o1 est toujours à 01001 ; o2..o4 sont listés ailleurs (autre commune).
      filePairs: new Set(['o1|01001', 'o2|69001', 'o3|69001', 'o4|69001']),
      filePersons: new Set(['o1', 'o2', 'o3', 'o4']),
      fileCommunes: new Set(['01001', '69001']),
      nameOf: () => undefined,
      rejected: [],
    };

    const sparse = selectMandatesToClose({
      ...base,
      fileCountByDepartment: new Map([['Ain', 1]]),
    });
    expect(sparse.ids).toEqual([]);
    expect(sparse.keptByDepartment).toBe(3);

    const covered = selectMandatesToClose({
      ...base,
      fileCountByDepartment: new Map([['Ain', 4]]),
    });
    expect(covered.ids).toEqual(['m2', 'm3', 'm4']);
  });
});

/**
 * Faux SELECT paginé : honore `where` (gt / eq / and), `orderBy id`, `limit`.
 * `ignoreCursor` simule un `where id > curseur` oublié : chaque page repart du
 * début, ce qui doit faire échouer la pagination (garde-fou de selectAllById).
 */
function createPagedMockDb(
  tables: {
    officials: Array<Record<string, unknown>>;
    mandates: Array<Record<string, unknown>>;
  },
  options: { ignoreCursor?: boolean } = {},
) {
  const store: Record<string, Array<Record<string, unknown>>> = {
    officials: [],
    mandates: [],
  };
  const matches = (
    r: Record<string, unknown>,
    cond:
      | { op: string; col?: string; value?: unknown; conds?: unknown[] }
      | undefined,
  ): boolean => {
    if (!cond) return true;
    if (cond.op === 'and') {
      return (cond.conds as Array<typeof cond>).every((c) => matches(r, c));
    }
    if (cond.op === 'gt') {
      if (options.ignoreCursor) return true;
      return String(r[cond.col!]) > String(cond.value);
    }
    if (cond.op === 'eq') return r[cond.col!] === cond.value;
    return true;
  };

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const name = tableName(table);
        const state: { cond?: never; limit?: number } = {};
        const query = {
          where: (cond: never) => {
            state.cond = cond;
            return query;
          },
          orderBy: () => query,
          limit: (n: number) => {
            state.limit = n;
            return query;
          },
          then: (
            resolve: (v: unknown) => unknown,
            reject: (e: unknown) => unknown,
          ) => {
            const data =
              name === 'official_aliases'
                ? []
                : (tables[name as 'officials' | 'mandates'] ?? []);
            const sorted = [...data].sort((a, b) =>
              String(a.id) < String(b.id)
                ? -1
                : String(a.id) > String(b.id)
                  ? 1
                  : 0,
            );
            const filtered = sorted.filter((r) => matches(r, state.cond));
            const page = state.limit
              ? filtered.slice(0, state.limit)
              : filtered;
            return Promise.resolve(page).then(resolve, reject);
          },
        };
        return query;
      },
    }),
    insert: (table: unknown) => {
      const name = tableName(table);
      const commit = (list: Array<Record<string, unknown>>) =>
        list.map((r) => {
          const stored = { id: crypto.randomUUID(), ...r };
          store[name]?.push(stored);
          return stored;
        });
      return {
        values: (
          values: Record<string, unknown> | Record<string, unknown>[],
        ) => {
          const list = Array.isArray(values) ? values : [values];
          return {
            returning: () => Promise.resolve(commit(list)),
            onConflictDoNothing: () => ({
              returning: () => Promise.resolve(commit(list)),
            }),
          };
        },
      };
    },
    update: () => ({
      set: () => ({ where: () => Promise.resolve() }),
    }),
    batch: (queries: unknown[]) => Promise.all(queries),
  };
  return { db, store };
}

function pagedFixtures(count: number, newCount = 0) {
  const pad = (i: number) => String(i).padStart(3, '0');
  const officials: Array<Record<string, unknown>> = [];
  const mandates: Array<Record<string, unknown>> = [];
  const file: RneConseillerMunicipal[] = [];
  for (let i = 0; i < count; i++) {
    const lastName = `NOM${pad(i)}`;
    const birthDate = `1950-01-${String((i % 28) + 1).padStart(2, '0')}`;
    const rne = row({
      lastName,
      firstName: 'Prenom',
      birthDate: `${birthDate.slice(0, 4)}-${String(1 + (i % 12)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      communeName: 'Ville',
      communeCode: '01001',
      departmentName: 'Ain',
      mandateStartDate: '2026-03-15',
    });
    file.push(rne);
    if (i >= newCount) {
      officials.push({
        id: `o-${pad(i)}`,
        firstName: 'Prenom',
        lastName,
        birthDate: rne.birthDate,
        slug: `prenom-${pad(i)}`,
      });
      mandates.push({
        id: `m-${pad(i)}`,
        officialId: `o-${pad(i)}`,
        communeCode: '01001',
        startDate: '2026-03-15',
        endDate: null,
        district: 'Ville',
        department: 'Ain',
        type: 'conseiller_municipal',
      });
    }
  }
  return { file, officials, mandates };
}

describe('upsertConseillersMunicipaux: lectures paginées', () => {
  it('reads every official and mandate across pages: nothing is created or skipped', async () => {
    const { clearCheckpoint } = await import('../utils/checkpoint.js');
    const { CHECKPOINT_NAME, upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    clearCheckpoint(CHECKPOINT_NAME);
    const { file, officials, mandates } = pagedFixtures(25);
    const { db, store } = createPagedMockDb({ officials, mandates });

    const summary = await upsertConseillersMunicipaux(db as never, file, {
      pageSize: 10,
    });

    expect(summary.officials).toBe(0);
    expect(summary.mandates).toBe(0);
    expect(summary.unchanged).toBe(25);
    expect(store.officials).toHaveLength(0);
    expect(store.mandates).toHaveLength(0);
  });

  it('creates only the officials missing from the paged read', async () => {
    const { clearCheckpoint } = await import('../utils/checkpoint.js');
    const { CHECKPOINT_NAME, upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    clearCheckpoint(CHECKPOINT_NAME);
    const { file, officials, mandates } = pagedFixtures(25, 5);
    const { db, store } = createPagedMockDb({ officials, mandates });

    const summary = await upsertConseillersMunicipaux(db as never, file, {
      pageSize: 10,
    });

    expect(summary.officials).toBe(5);
    expect(summary.mandates).toBe(5);
    expect(summary.unchanged).toBe(20);
    expect(store.officials).toHaveLength(5);
  });

  it('refuses to run when the cursor is ignored (a page would restart from the top)', async () => {
    const { clearCheckpoint } = await import('../utils/checkpoint.js');
    const { CHECKPOINT_NAME, upsertConseillersMunicipaux } =
      await import('./conseillers-municipaux.js');
    clearCheckpoint(CHECKPOINT_NAME);
    const { file, officials, mandates } = pagedFixtures(25);
    const { db } = createPagedMockDb(
      { officials, mandates },
      { ignoreCursor: true },
    );

    await expect(
      upsertConseillersMunicipaux(db as never, file, { pageSize: 10 }),
    ).rejects.toThrow('ordre des ids');
  });
});

describe('upsertConseillersMunicipaux: base cible du checkpoint', () => {
  it('ignores a checkpoint written for another target, warns, and starts over', async () => {
    const { logger } = await import('../logger.js');
    const {
      sortKey,
      CHECKPOINT_NAME,
      upsertConseillersMunicipaux,
      dedupeConseillers,
      fingerprintRows,
    } = await import('./conseillers-municipaux.js');
    const { saveCheckpoint, clearCheckpoint } =
      await import('../utils/checkpoint.js');
    const martin = row({ lastName: 'MARTIN', firstName: 'ZOE' });
    const zed = row({
      lastName: 'ZED',
      firstName: 'ANNE',
      birthDate: '1960-02-02',
    });
    const sorted = dedupeConseillers([martin, zed]);
    clearCheckpoint(CHECKPOINT_NAME);
    vi.mocked(logger.warn).mockClear();

    saveCheckpoint(
      CHECKPOINT_NAME,
      sortKey(zed),
      `${fingerprintRows(sorted)}@autre-cible`,
    );
    const { db, store } = createMockDb([[], []]);
    await upsertConseillersMunicipaux(db as never, [martin, zed], {
      targetId: 'cible-a',
    });

    expect(store.officials).toHaveLength(2);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Checkpoint existant ignoré'),
    );
  });

  it('resumes from the checkpoint when the file and the target are the same', async () => {
    const { logger } = await import('../logger.js');
    const {
      sortKey,
      CHECKPOINT_NAME,
      upsertConseillersMunicipaux,
      dedupeConseillers,
      fingerprintRows,
    } = await import('./conseillers-municipaux.js');
    const { saveCheckpoint, clearCheckpoint } =
      await import('../utils/checkpoint.js');
    const martin = row({ lastName: 'MARTIN', firstName: 'ZOE' });
    const zed = row({
      lastName: 'ZED',
      firstName: 'ANNE',
      birthDate: '1960-02-02',
    });
    const sorted = dedupeConseillers([martin, zed]);
    clearCheckpoint(CHECKPOINT_NAME);
    vi.mocked(logger.warn).mockClear();

    saveCheckpoint(
      CHECKPOINT_NAME,
      sortKey(zed),
      `${fingerprintRows(sorted)}@cible-a`,
    );
    const { db, store } = createMockDb([[], []]);
    await upsertConseillersMunicipaux(db as never, [martin, zed], {
      targetId: 'cible-a',
    });

    expect(store.officials).toHaveLength(0);
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('Checkpoint existant ignoré'),
    );
    clearCheckpoint(CHECKPOINT_NAME);
  });
});
