/**
 * Tests de run-official-slug-suffix.ts (#553) : garde-fous d'application,
 * journal avant écriture, échec en cours de lot, pagination. Faux client DB,
 * données fictives ; `applySlugFix` est remplacé par un espion. La restauration
 * est testée dans run-official-slug-restore.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { OfficialSlugRow } from './official-slug-repair.js';
import { planHash } from './official-slug-apply.js';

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
const { runOfficialSuffixRepair } =
  await import('./run-official-slug-suffix.js');
const { SlugApplyError } = await import('./official-slug-apply.js');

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
    expect(error).toBeInstanceOf(SlugApplyError);
    expect((error as InstanceType<typeof SlugApplyError>).applied).toBe(1);
    expect((error as Error).message).toMatch(/connexion perdue/);
    expect(applySlugFixMock).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(['apply:alba-premier']);
  });
});
