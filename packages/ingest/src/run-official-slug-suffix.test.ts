/**
 * Tests de run-official-slug-suffix.ts (#553) : garde-fous d'application,
 * journal avant écriture, échec en cours de lot, pagination, restauration.
 * Faux client DB, données fictives ; `applySlugFix` est remplacé par un espion.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { OfficialSlugRow } from './official-slug-repair.js';
import { planHash } from './official-slug-suffix.js';

const calls: string[] = [];

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./official-slug-repair.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('./official-slug-repair.js')>();
  return {
    ...mod,
    applySlugFix: vi.fn(async (_db: unknown, fix: { newSlug: string }) => {
      calls.push(`apply:${fix.newSlug}`);
    }),
  };
});
vi.mock('drizzle-orm', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  gt: (_column: unknown, cursor: unknown) => ({ cursor }),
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

const { officials, officialSlugRedirects, mandates } =
  await import('@elupedia/shared');
const { pagedChain } = await import('./utils/paged-chain-fake.js');
const { applySlugFix } = await import('./official-slug-repair.js');
const { runOfficialSuffixRepair, runOfficialSuffixRestore, SuffixApplyError } =
  await import('./run-official-slug-suffix.js');

const { applySlugFix: applySlugFixMock } = { applySlugFix } as {
  applySlugFix: ReturnType<typeof vi.fn>;
};

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const ROWS: OfficialSlugRow[] = [
  { id: ID(1), firstName: 'Alba', lastName: 'Premier', slug: 'alba-premier-1' },
  { id: ID(2), firstName: 'Yanis', lastName: 'Exemple', slug: 'yanis-exemple' },
  { id: ID(3), firstName: 'Lou', lastName: 'Demo', slug: 'lou-demo-1' },
  { id: ID(4), firstName: 'Lou', lastName: 'Demo', slug: 'lou-demo' },
  { id: ID(5), firstName: 'Brune', lastName: 'Second', slug: 'brune-second-1' },
  {
    id: ID(6),
    firstName: 'Cyrille',
    lastName: 'Troisieme',
    slug: 'cyrille-troisieme-2',
  },
];

const MANDATES = [
  {
    officialId: ID(1),
    type: 'maire',
    startDate: '2001-03-01',
    endDate: '2008-03-01',
  },
  { officialId: ID(1), type: 'depute', startDate: '2012-06-20', endDate: null },
];

function fakeDb(rows: OfficialSlugRow[] = ROWS, redirects: string[] = []) {
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === officials) {
          const chain = pagedChain(rows);
          return {
            where: (cond?: unknown) => chain.where(cond),
            orderBy: () => chain.orderBy(),
            limit: (n: number) => chain.limit(n),
          };
        }
        if (table === officialSlugRedirects) {
          return Promise.resolve(redirects.map((oldSlug) => ({ oldSlug })));
        }
        if (table === mandates) {
          return { where: () => Promise.resolve(MANDATES) };
        }
        throw new Error('table inattendue');
      },
    }),
  };
}

beforeEach(() => {
  calls.length = 0;
  applySlugFixMock.mockClear();
  applySlugFixMock.mockImplementation(
    async (_db: unknown, fix: { newSlug: string }) => {
      calls.push(`apply:${fix.newSlug}`);
    },
  );
});

const EXPECTED_FIXES = [
  { oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
  { oldSlug: 'brune-second-1', newSlug: 'brune-second' },
  { oldSlug: 'cyrille-troisieme-2', newSlug: 'cyrille-troisieme' },
];
const EXPECTED_HASH = planHash(EXPECTED_FIXES);

describe('runOfficialSuffixRepair — dry-run et lecture', () => {
  it('sans apply : ni journal, ni écriture', async () => {
    const beforeApply = vi.fn();
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: false,
      beforeApply,
    });
    expect(beforeApply).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(result.applied).toBe(0);
    expect(result.hash).toBe(EXPECTED_HASH);
    expect(result.fixes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          oldSlug: 'alba-premier-1',
          newSlug: 'alba-premier',
          principalType: 'depute',
        }),
      ]),
    );
  });

  it('ne corrige pas « lou-demo-1 » : la base est prise par « lou-demo »', async () => {
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: false,
    });
    expect(result.fixes.map((f) => f.oldSlug)).not.toContain('lou-demo-1');
    expect(result.skipped.find((s) => s.slug === 'lou-demo-1')?.category).toBe(
      'homonymes',
    );
  });

  it('lit toutes les pages (pagination de 2 lignes) et produit le même plan', async () => {
    const full = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: false,
    });
    const withPages = await runOfficialSuffixRepair(fakeDb(ROWS) as never, {
      apply: false,
    });
    expect(withPages.fixes.map((f) => f.oldSlug).sort()).toEqual(
      full.fixes.map((f) => f.oldSlug).sort(),
    );
    expect(withPages.fixes.length).toBe(3);
  });

  it("une base déjà redirigée n'est pas corrigée", async () => {
    const result = await runOfficialSuffixRepair(
      fakeDb(ROWS, ['alba-premier']) as never,
      { apply: false },
    );
    expect(result.fixes.map((f) => f.oldSlug)).not.toContain('alba-premier-1');
    expect(
      result.skipped.find((s) => s.slug === 'alba-premier-1')?.category,
    ).toBe('dejaRedirige');
  });
});

describe("runOfficialSuffixRepair — garde-fous d'application", () => {
  it('apply sans garde-fous : refus', async () => {
    await expect(
      runOfficialSuffixRepair(fakeDb() as never, { apply: true }),
    ).rejects.toThrow(/exige --expect et --expect-hash/);
    expect(calls).toEqual([]);
  });

  it('nombre de corrections différent de --expect : refus avant tout, journal compris', async () => {
    const beforeApply = vi.fn();
    await expect(
      runOfficialSuffixRepair(fakeDb() as never, {
        apply: true,
        guards: { expect: 2, expectHash: EXPECTED_HASH },
        beforeApply,
      }),
    ).rejects.toThrow(/compte 3 corrections, --expect vaut 2/);
    expect(beforeApply).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('empreinte différente de --expect-hash : refus', async () => {
    await expect(
      runOfficialSuffixRepair(fakeDb() as never, {
        apply: true,
        guards: { expect: 3, expectHash: 'b'.repeat(64) },
      }),
    ).rejects.toThrow(/empreinte du plan .* différente de --expect-hash/);
    expect(calls).toEqual([]);
  });

  it('garde-fous exacts : écrit toutes les corrections, journal avant la première', async () => {
    const beforeApply = vi.fn(async () => {
      calls.push('journal');
    });
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: true,
      guards: { expect: 3, expectHash: EXPECTED_HASH },
      beforeApply,
    });
    expect(calls).toEqual([
      'journal',
      'apply:alba-premier',
      'apply:brune-second',
      'apply:cyrille-troisieme',
    ]);
    expect(result.applied).toBe(3);
    expect(beforeApply).toHaveBeenCalledWith(
      expect.objectContaining({ hash: EXPECTED_HASH }),
    );
  });

  it("si le journal ne s'écrit pas, aucune correction n'est écrite", async () => {
    await expect(
      runOfficialSuffixRepair(fakeDb() as never, {
        apply: true,
        guards: { expect: 3, expectHash: EXPECTED_HASH },
        beforeApply: () => {
          throw new Error('fichier déjà présent');
        },
      }),
    ).rejects.toThrow(/fichier déjà présent/);
    expect(calls).toEqual([]);
  });
});

describe("runOfficialSuffixRepair — échec en cours d'écriture", () => {
  it('arrêt au deuxième lot : état cohérent (un lot validé), erreur avec le compte, pas de troisième', async () => {
    applySlugFixMock
      .mockImplementationOnce(async () => {
        calls.push('apply:alba-premier');
      })
      .mockImplementationOnce(async () => {
        throw new Error('connexion perdue');
      });
    const error = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: true,
      guards: { expect: 3, expectHash: EXPECTED_HASH },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SuffixApplyError);
    expect((error as InstanceType<typeof SuffixApplyError>).applied).toBe(1);
    expect((error as Error).message).toMatch(/connexion perdue/);
    expect(applySlugFixMock).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(['apply:alba-premier']);
  });
});

describe('runOfficialSuffixRestore', () => {
  const dialect = new PgDialect();
  const entries = [
    { id: ID(1), oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
  ];

  /** Client DB qui lit les détenteurs courants des slugs et enregistre les écritures. */
  function restoreDb(holders: { id: string; slug: string }[]) {
    const batches: unknown[][] = [];
    const db = {
      select: () => ({
        from: () => ({
          where: () => Promise.resolve(holders),
        }),
      }),
      update: (table: unknown) => ({
        set: (values: unknown) => ({
          where: (cond: unknown) => ({
            kind: 'update',
            table,
            values,
            where: cond,
          }),
        }),
      }),
      delete: (table: unknown) => ({
        where: (cond: unknown) => ({ kind: 'delete', table, where: cond }),
      }),
      batch: vi.fn(async (ops: unknown[]) => {
        batches.push(ops);
      }),
    };
    return { db, batches };
  }

  it("dry-run par défaut : liste, n'écrit rien", async () => {
    const { db, batches } = restoreDb([{ id: ID(1), slug: 'alba-premier' }]);
    const result = await runOfficialSuffixRestore(db as never, {
      entries,
      apply: false,
    });
    expect(result.plan).toEqual([
      expect.objectContaining({ action: 'restore' }),
    ]);
    expect(result.restored).toBe(0);
    expect(batches).toEqual([]);
  });

  it("avec apply : remet l'ancien slug et supprime l'alias, dans un même lot, avec les bonnes valeurs", async () => {
    const { db, batches } = restoreDb([{ id: ID(1), slug: 'alba-premier' }]);
    const result = await runOfficialSuffixRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.restored).toBe(1);
    expect(batches).toHaveLength(1);
    const [update, remove] = batches[0] as {
      kind: string;
      table: unknown;
      values?: { slug: string };
      where: unknown;
    }[];
    expect(update.kind).toBe('update');
    expect(update.table).toBe(officials);
    expect(update.values?.slug).toBe('alba-premier-1');
    const updateQuery = dialect.sqlToQuery(update.where as never);
    expect(updateQuery.params).toEqual([ID(1), 'alba-premier']);
    expect(updateQuery.sql).toMatch(
      /"officials"\."id" = \$1 and "officials"\."slug" = \$2/,
    );
    expect(remove.kind).toBe('delete');
    expect(remove.table).toBe(officialSlugRedirects);
    expect(dialect.sqlToQuery(remove.where as never).params).toEqual([
      'alba-premier-1',
      ID(1),
    ]);
  });

  it('ancien slug repris par une autre fiche : arrêt, aucune écriture', async () => {
    const { db, batches } = restoreDb([
      { id: ID(1), slug: 'alba-premier' },
      { id: ID(2), slug: 'alba-premier-1' },
    ]);
    await expect(
      runOfficialSuffixRestore(db as never, { entries, apply: true }),
    ).rejects.toThrow(
      /restauration refusée, aucune écriture.*repris par la fiche/,
    );
    expect(batches).toEqual([]);
  });

  it("fiche déjà restaurée : supprime seulement l'alias (idempotent)", async () => {
    const { db, batches } = restoreDb([{ id: ID(1), slug: 'alba-premier-1' }]);
    const result = await runOfficialSuffixRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.plan).toEqual([expect.objectContaining({ action: 'alias' })]);
    expect(result.restored).toBe(0);
    expect(batches).toHaveLength(1);
    expect((batches[0] as { kind: string }[]).map((op) => op.kind)).toEqual([
      'delete',
    ]);
  });

  it('état inattendu (aucun slug ne désigne la fiche) : arrêt sans écriture', async () => {
    const { db, batches } = restoreDb([]);
    await expect(
      runOfficialSuffixRestore(db as never, { entries, apply: true }),
    ).rejects.toThrow(/ni le nouveau ni l'ancien slug/);
    expect(batches).toEqual([]);
  });
});

describe('runOfficialSuffixRestore — redirection supprimée à la main', () => {
  it("le slug est remis, la suppression d'alias (déjà absent) ne fait pas échouer la restauration", async () => {
    const batches: unknown[][] = [];
    const db = {
      select: () => ({
        from: () => ({
          where: () => Promise.resolve([{ id: ID(1), slug: 'alba-premier' }]),
        }),
      }),
      update: (table: unknown) => ({
        set: (values: unknown) => ({
          where: (cond: unknown) => ({
            kind: 'update',
            table,
            values,
            where: cond,
          }),
        }),
      }),
      delete: (table: unknown) => ({
        where: (cond: unknown) => ({ kind: 'delete', table, where: cond }),
      }),
      batch: vi.fn(async (ops: unknown[]) => {
        batches.push(ops);
      }),
    };
    const result = await runOfficialSuffixRestore(db as never, {
      entries: [
        { id: ID(1), oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
      ],
      apply: true,
    });
    expect(result.restored).toBe(1);
    expect(batches).toHaveLength(1);
    expect((batches[0] as { kind: string }[]).map((op) => op.kind)).toEqual([
      'update',
      'delete',
    ]);
  });
});
