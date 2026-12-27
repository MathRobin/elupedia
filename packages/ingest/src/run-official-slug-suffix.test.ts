/**
 * Test de run-official-slug-suffix.ts (#553) : ordre d'écriture et journal.
 * Faux client DB, données fictives. `applySlugFix` est remplacé par un espion.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { OfficialSlugRow } from './official-slug-repair.js';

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

const { officials, officialSlugRedirects, mandates } =
  await import('@elupedia/shared');
const { pagedChain } = await import('./utils/paged-chain-fake.js');
const { runOfficialSuffixRepair } =
  await import('./run-official-slug-suffix.js');

const ROWS: OfficialSlugRow[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    firstName: 'Camille',
    lastName: 'Fixture',
    slug: 'camille-fixture-1',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    firstName: 'Yanis',
    lastName: 'Exemple',
    slug: 'yanis-exemple',
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    firstName: 'Lou',
    lastName: 'Demo',
    slug: 'lou-demo-1',
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    firstName: 'Lou',
    lastName: 'Demo',
    slug: 'lou-demo',
  },
];

const MANDATES = [
  {
    officialId: '00000000-0000-4000-8000-000000000001',
    type: 'maire',
    startDate: '2001-03-01',
    endDate: '2008-03-01',
  },
  {
    officialId: '00000000-0000-4000-8000-000000000001',
    type: 'depute',
    startDate: '2012-06-20',
    endDate: null,
  },
];

function fakeDb() {
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === officials) {
          const chain = pagedChain(ROWS);
          return {
            where: (cond?: unknown) => chain.where(cond),
            orderBy: () => chain.orderBy(),
            limit: (n: number) => chain.limit(n),
          };
        }
        if (table === officialSlugRedirects) {
          return Promise.resolve([{ oldSlug: 'ancien-lien-deja-utilise' }]);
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
});

describe('runOfficialSuffixRepair', () => {
  it("sans apply : ne journalise pas et n'écrit rien", async () => {
    const beforeApply = vi.fn();
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: false,
      beforeApply,
    });
    expect(beforeApply).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(result.applied).toBe(0);
    expect(result.fixes).toEqual([
      expect.objectContaining({
        oldSlug: 'camille-fixture-1',
        newSlug: 'camille-fixture',
        principalType: 'depute',
      }),
    ]);
  });

  it('avec apply : le journal est écrit avant la première correction', async () => {
    const beforeApply = vi.fn(async () => {
      calls.push('journal');
    });
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: true,
      beforeApply,
    });
    expect(calls).toEqual(['journal', 'apply:camille-fixture']);
    expect(result.applied).toBe(1);
    expect(beforeApply).toHaveBeenCalledWith(
      expect.objectContaining({ fixes: expect.any(Array) }),
    );
  });

  it('ne corrige pas la fiche « lou-demo-1 » : la base est prise par « lou-demo »', async () => {
    const result = await runOfficialSuffixRepair(fakeDb() as never, {
      apply: false,
    });
    expect(result.fixes.map((f) => f.oldSlug)).not.toContain('lou-demo-1');
    expect(result.skipped.find((s) => s.slug === 'lou-demo-1')?.category).toBe(
      'homonymes',
    );
  });
});
