/**
 * Tests de upsertConseillersArr : historisation des remplacements (clôture + nouveau
 * mandat vs mise à jour en place) sur un mock Drizzle minimal.
 *
 * Le mock sert les SELECT dans l'ordre exact où le module les émet :
 * 1. officials (bulk), 2. mandats actifs du type (bulk), 3. pour chaque
 * conseiller, le mandat actif de cet official. Les INSERT alimentent
 * `store`, les UPDATE sont journalisés dans `updates` ; `batch` résout
 * simplement les requêtes déjà construites (leurs effets de bord ont eu
 * lieu de façon synchrone à la construction).
 */
import { describe, it, expect, vi } from 'vitest';
import { pagedChain } from '../utils/paged-chain-fake.js';
import type { RneConseillerArr } from '../sources/rne-conseillers-arr.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Lecture paginée (#575) : curseur honoré par la chaîne factice, pages de 2
// lignes pour que les fixtures traversent plusieurs pages.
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
    ) => mod.selectAllById(fetchPage, 2),
  };
});

function chain(rows: unknown[]) {
  return pagedChain(rows);
}

function createMockDb(selectQueue: unknown[][]) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
  };
  const DRIZZLE_NAME = Symbol.for('drizzle:Name');
  const getTableName = (table: unknown): string =>
    (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

  let selectCallIndex = 0;
  const updates: { table: string; set: Record<string, unknown> }[] = [];
  const db = {
    select: () => ({
      from: (t: unknown) =>
        ['official_aliases', 'official_slug_redirects'].includes(
          (t as Record<symbol, string>)[Symbol.for('drizzle:Name')] as string,
        )
          ? chain([])
          : chain(selectQueue[selectCallIndex++] ?? []),
    }),
    insert: (table: unknown) => {
      const name = getTableName(table);
      return {
        values: (values: Record<string, unknown>) => {
          const row = { id: crypto.randomUUID(), ...values };
          store[name]?.push(row);
          return { returning: () => Promise.resolve([row]) };
        },
      };
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        updates.push({ table: getTableName(table), set: values });
        return { where: () => Promise.resolve() };
      },
    }),
    batch: (queries: unknown[]) => Promise.all(queries),
  };

  return { db, store, updates };
}

const existingOfficial = {
  id: 'official-1',
  firstName: 'Jean',
  lastName: 'Dupont',
  birthDate: '1960-01-01',
  slug: 'jean-dupont',
};

const conseiller: RneConseillerArr = {
  departmentCode: '75',
  departmentName: 'Paris',
  communeCode: '75056',
  communeName: 'Paris',
  sectorLabel: 'Secteur Paris 1-2-3-4',
  lastName: 'Dupont',
  firstName: 'Jean',
  gender: 'M',
  birthDate: '1960-01-01',
  mandateStartDate: '2020-05-28',
  functionLabel: "Conseiller d'arrondissement",
  functionStartDate: '2020-05-28',
};

describe('upsertConseillersArr — historisation des remplacements', () => {
  it('clôt le mandat existant et en ouvre un nouveau (atomique) quand la date change', async () => {
    const { db, store, updates } = createMockDb([
      [existingOfficial],
      [
        {
          id: 'mandate-1',
          officialId: 'official-1',
          district: 'Secteur Paris 1-2-3-4',
          communeCode: '75056',
        },
      ],
      [{ id: 'mandate-1', startDate: '2014-04-05' }],
    ]);
    const { upsertConseillersArr } = await import('./conseillers-arr.js');

    const summary = await upsertConseillersArr(db as never, [conseiller]);

    expect(summary.replaced).toBe(1);
    expect(summary.mandates).toBe(1);
    expect(summary.mandatesUpdated).toBe(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      table: 'mandates',
      set: { endDate: '2020-05-28' },
    });
    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({
      officialId: 'official-1',
      type: 'conseiller_arrondissement',
      startDate: '2020-05-28',
    });
  });

  it("insère un nouveau mandat quand aucun mandat actif n'existe", async () => {
    const { db, store } = createMockDb([[existingOfficial], [], []]);
    const { upsertConseillersArr } = await import('./conseillers-arr.js');

    const summary = await upsertConseillersArr(db as never, [conseiller]);

    expect(summary.replaced).toBe(0);
    expect(summary.mandates).toBe(1);
    expect(store.mandates).toHaveLength(1);
  });
});
