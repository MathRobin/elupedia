/**
 * Test de reconcile-elections.ts avec un faux `db` : vérifie que la
 * pagination par curseur parcourt toutes les pages et ne rattache que les
 * candidats dont le nom correspond à une fiche, et que l'UPDATE qui pose les
 * verdicts protège le constat humain `no_official`.
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { pagedChain } from './utils/paged-chain-fake.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Lectures paginées (#575) : curseur honoré par pagedChain, pages de 2 lignes
// pour que officials (4 fiches) et mandates (3 lignes) traversent plusieurs pages.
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

describe('reconcileTable (via reconcileElections) — pagination par curseur', () => {
  it('parcourt plusieurs pages jusqu’à une page vide et cumule updated/total', async () => {
    const { reconcileElections } = await import('./reconcile-elections.js');
    const {
      municipalCandidates,
      legislativeCandidates,
      senatorialCandidates,
      officials,
      mandates,
    } = await import('@elupedia/shared');

    // officials : une seule fiche, "Jean Dupont", pour matcher un candidat
    // réparti sur deux pages de municipales — les autres tables ne renvoient
    // qu'une page vide (aucun candidat).
    // Quatre fiches (deux pages de 2) : seule « Jean Dupont » a un candidat.
    const officialsRows = [
      { id: 'official-3', firstName: 'Zoé', lastName: 'Lefèvre' },
      { id: 'official-1', firstName: 'Jean', lastName: 'Dupont' },
      { id: 'official-4', firstName: 'Hugo', lastName: 'Roux' },
      { id: 'official-2', firstName: 'Inès', lastName: 'Bernard' },
    ];
    // Trois mandats (deux pages) : territoires, sans effet sur le verdict.
    const mandateRows = [
      {
        id: 'mandate-1',
        officialId: 'official-1',
        department: '75',
        district: null,
      },
      {
        id: 'mandate-2',
        officialId: 'official-2',
        department: '13',
        district: null,
      },
      {
        id: 'mandate-3',
        officialId: 'official-3',
        department: null,
        district: 'Lyon',
      },
    ];
    const municipalPage1 = [
      { id: 'cand-1', nom: 'Dupont', prenom: 'Jean' },
      { id: 'cand-2', nom: 'Martin', prenom: 'Alice' },
    ];
    const municipalPage2 = [{ id: 'cand-3', nom: 'Durand', prenom: 'Paul' }];

    const pagesByTable = new Map<unknown, unknown[][]>([
      [municipalCandidates, [municipalPage1, municipalPage2, []]],
      [legislativeCandidates, [[]]],
      [senatorialCandidates, [[]]],
    ]);
    const pageIndexByTable = new Map<unknown, number>();
    const updates: { table: unknown; officialId: string }[] = [];
    let selectCallCount = 0;

    const db = {
      select: () => ({
        from: (table: unknown) => {
          // officials et mandates sont lus par pages (#575) : par table.
          if (table === officials) return pagedChain(officialsRows);
          if (table === mandates) return pagedChain(mandateRows);
          selectCallCount++;
          if (selectCallCount === 1) {
            // Scrutins sénatoriaux : vides.
            return Object.assign(Promise.resolve([]), {
              where: () => Promise.resolve([]),
            });
          }
          return {
            where: () => ({
              orderBy: () => ({
                limit: () => {
                  const idx = pageIndexByTable.get(table) ?? 0;
                  pageIndexByTable.set(table, idx + 1);
                  const page = pagesByTable.get(table)?.[idx] ?? [];
                  return Promise.resolve(page);
                },
              }),
            }),
          };
        },
      }),
      update: (table: unknown) => ({
        set: (values: { officialId: string }) => ({
          where: () => {
            updates.push({ table, officialId: values.officialId });
            return Promise.resolve();
          },
        }),
      }),
      execute: () =>
        Promise.resolve({
          rows: [
            {
              muni_linked: 1,
              muni_total: 3,
              legi_linked: 0,
              legi_total: 0,
              sena_linked: 0,
              sena_total: 0,
              spons_linked: 0,
              spons_total: 0,
            },
          ],
        }),
    };

    const result = await reconcileElections(db as never);

    // 2 pages consommées pour municipal_candidates (2 + 1, puis page vide
    // implicite via la longueur < BATCH_SIZE) : les 3 candidats sont bien
    // tous vus malgré la pagination, et seul "Jean Dupont" est rattaché.
    expect(result.muni).toMatchObject({ updated: 1, total: 3 });
    expect(result.legi).toMatchObject({ updated: 0, total: 0 });
    expect(result.sena).toMatchObject({ updated: 0, total: 0 });
    expect(result.sponsorships).toMatchObject({ updated: 0, total: 0 });
    expect(updates).toEqual([
      { table: municipalCandidates, officialId: 'official-1' },
    ]);
  });
});

/** SQL d'une condition Drizzle, pour inspecter un `where` capturé. */
function renderSql(condition: unknown) {
  return new PgDialect().sqlToQuery(condition as never);
}

describe('keepsManualDismissal', () => {
  it('laisse passer une ligne jamais examinée et n’exclut que no_official', async () => {
    const { keepsManualDismissal } = await import('./reconcile-elections.js');
    const { sponsorships } = await import('@elupedia/shared');

    const { sql, params } = renderSql(
      keepsManualDismissal(sponsorships.resolution),
    );

    // Le membre `is null` est la raison d'être de la condition : seul
    // `resolution <> 'no_official'` vaudrait NULL — donc faux — sur une ligne
    // neuve, et aucune ligne jamais examinée ne recevrait plus son verdict.
    expect(sql).toContain('"resolution" is null');
    expect(sql).toContain('or');
    expect(sql).toContain('"resolution" <> ');
    expect(params).toEqual(['no_official']);
  });
});

describe('reconcileSponsorships — verdicts', () => {
  it('pose le verdict sans écraser un no_official posé à la main', async () => {
    const { reconcileElections } = await import('./reconcile-elections.js');
    const {
      municipalCandidates,
      legislativeCandidates,
      senatorialCandidates,
      sponsorships,
      officials,
      mandates,
    } = await import('@elupedia/shared');

    // Aucune fiche en base : le parrainage tombe en `no_match`, donc le run
    // passe par l'UPDATE qui pose les verdicts — celui qu'on veut inspecter.
    const pagesByTable = new Map<unknown, unknown[][]>([
      [municipalCandidates, [[]]],
      [legislativeCandidates, [[]]],
      [senatorialCandidates, [[]]],
      [
        sponsorships,
        [
          [
            {
              id: 'sp-1',
              rawElectedName: 'DUPONT Jean',
              rawDepartment: 'Doubs',
              rawCircumscription: 'Varennes',
            },
          ],
          [],
        ],
      ],
    ]);
    const pageIndexByTable = new Map<unknown, number>();
    const updates: { table: unknown; values: unknown; where: unknown }[] = [];
    let selectCallCount = 0;

    const db = {
      select: () => ({
        from: (table: unknown) => {
          if (table === officials || table === mandates) {
            return pagedChain([]);
          }
          selectCallCount++;
          if (selectCallCount === 1) {
            return Object.assign(Promise.resolve([]), {
              where: () => Promise.resolve([]),
            });
          }
          return {
            where: () => ({
              orderBy: () => ({
                limit: () => {
                  const idx = pageIndexByTable.get(table) ?? 0;
                  pageIndexByTable.set(table, idx + 1);
                  return Promise.resolve(pagesByTable.get(table)?.[idx] ?? []);
                },
              }),
            }),
          };
        },
      }),
      update: (table: unknown) => ({
        set: (values: unknown) => ({
          where: (where: unknown) => {
            updates.push({ table, values, where });
            return Promise.resolve();
          },
        }),
      }),
      execute: () =>
        Promise.resolve({
          rows: [
            {
              muni_linked: 0,
              muni_total: 0,
              legi_linked: 0,
              legi_total: 0,
              sena_linked: 0,
              sena_total: 0,
              spons_linked: 0,
              spons_total: 1,
            },
          ],
        }),
    };

    const result = await reconcileElections(db as never);

    expect(result.sponsorships).toMatchObject({
      updated: 0,
      total: 1,
      noMatch: 1,
    });

    // Un seul UPDATE, celui du verdict, et il porte la protection : sans
    // elle, le `no_official` d'un modérateur redeviendrait `ambiguous` au run
    // suivant et la ligne reviendrait dans la file sans fin.
    expect(updates).toHaveLength(1);
    expect(updates[0].table).toBe(sponsorships);
    expect(updates[0].values).toMatchObject({ resolution: 'no_match' });
    const { sql, params } = renderSql(updates[0].where);
    expect(sql).toContain('"resolution" is null');
    expect(params).toContain('no_official');
  });
});
