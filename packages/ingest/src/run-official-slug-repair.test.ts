/**
 * Test de run-official-slug-repair.ts : la lecture des fiches est paginée
 * (#575). Pages de 2 lignes, pour que les 7 fiches traversent quatre pages :
 * le plan doit être identique à celui calculé sur la liste complète, sans
 * fiche sautée ni dupliquée.
 */
import { describe, it, expect, vi } from 'vitest';
import type { OfficialSlugRow } from './official-slug-repair.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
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

const { officialSlugRedirects } = await import('@elupedia/shared');
const { pagedChain } = await import('./utils/paged-chain-fake.js');
const { planSlugRepairs } = await import('./official-slug-repair.js');
const { runOfficialSlugRepair } = await import('./run-official-slug-repair.js');

// Fiches aux ids croissants ; slugs mal translittérés pour produire des corrections.
const ROWS: OfficialSlugRow[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    firstName: 'Élodie',
    lastName: 'Ärnaud',
    slug: 'elodie-arnaud-mal',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    firstName: 'Jean',
    lastName: 'Dupont',
    slug: 'jean-dupont',
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    firstName: 'Zoé',
    lastName: 'Martin',
    slug: 'zoe-martin-x',
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    firstName: 'Paul',
    lastName: 'Durand',
    slug: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000005',
    firstName: 'Léa',
    lastName: 'Petit',
    slug: 'lea-petit',
  },
  {
    id: '00000000-0000-4000-8000-000000000006',
    firstName: 'Hugo',
    lastName: 'Bernard',
    slug: 'hugo-bernard-y',
  },
  {
    id: '00000000-0000-4000-8000-000000000007',
    firstName: 'Inès',
    lastName: 'Moreau',
    slug: 'ines-moreau',
  },
];

function fakeDb(rows: OfficialSlugRow[], redirects: string[] = []) {
  const reads: number[] = [];
  return {
    db: {
      select: () => ({
        from: (table: unknown) => {
          if (table === officialSlugRedirects) {
            return Promise.resolve(redirects.map((oldSlug) => ({ oldSlug })));
          }
          const chain = pagedChain(rows);
          return {
            where: (cond?: unknown) => {
              reads.push(1);
              return chain.where(cond);
            },
            orderBy: () => chain.orderBy(),
            limit: (n: number) => chain.limit(n),
          };
        },
      }),
    },
    reads,
  };
}

describe('runOfficialSlugRepair — lecture paginée (#575)', () => {
  it('produit le même plan que sur la liste complète, toutes pages lues', async () => {
    const expected = planSlugRepairs(ROWS, new Set());
    const { db, reads } = fakeDb(ROWS);

    const result = await runOfficialSlugRepair(db as never, { apply: false });

    expect(result).toEqual({ ...expected, applied: 0 });
    // 7 lignes par pages de 2 : 4 pages, dont la dernière vide ou partielle.
    expect(reads.length).toBeGreaterThanOrEqual(4);
  });

  it('avec apply, une fiche dont le slug courant est déjà redirigé n est pas écrite (#608)', async () => {
    // ROWS[0] porte « elodie-arnaud-mal » ; ce slug courant est déjà dans
    // official_slug_redirects. Seule cette fiche est lue : fakeDb n'a pas de
    // `insert` ni de `batch`, donc toute écriture lèverait.
    const { db } = fakeDb([ROWS[0]], ['elodie-arnaud-mal']);
    const result = await runOfficialSlugRepair(db as never, { apply: true });
    expect(result.applied).toBe(0);
    expect(result.fixes).toEqual([]);
    expect(result.toDecide).toEqual([
      expect.objectContaining({
        id: ROWS[0].id,
        reason: expect.stringMatching(/clé primaire/),
      }),
    ]);
  });

  it('lit official_slug_redirects : une cible redirigée est à trancher, jamais corrigée (#608)', async () => {
    // « elodie-arnaud » est un ancien permalien : la fiche 1 ne doit pas le reprendre.
    const { db, reads } = fakeDb(ROWS, ['elodie-arnaud']);

    const result = await runOfficialSlugRepair(db as never, { apply: false });

    expect(result.fixes.map((f) => f.id)).not.toContain(ROWS[0].id);
    expect(result.toDecide).toEqual([
      expect.objectContaining({
        id: ROWS[0].id,
        expected: 'elodie-arnaud',
        reason: expect.stringMatching(/official_slug_redirects/),
      }),
    ]);
    expect(result.applied).toBe(0);
    expect(reads.length).toBeGreaterThanOrEqual(4);
  });

  it('échoue si une page ne reprend pas après le curseur (ordre non strict)', async () => {
    // Faux SELECT qui ignore le curseur : la deuxième page répète la première.
    const db = {
      select: () => ({
        from: (table: unknown) =>
          table === officialSlugRedirects
            ? Promise.resolve([])
            : {
                where: () => ({
                  orderBy: () => ({
                    limit: (n: number) => Promise.resolve(ROWS.slice(0, n)),
                  }),
                }),
              },
      }),
    };

    await expect(
      runOfficialSlugRepair(db as never, { apply: false }),
    ).rejects.toThrow(/ordre des ids/);
  });
});
