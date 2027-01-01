/**
 * Tests de run-official-slug-restore.ts et des allers-retours application →
 * arrêt → restauration, pour le journal du lot 2 et celui des suffixes (#504,
 * #553). Données fictives. Faux client DB en mémoire : `applySlugFix` est
 * remplacé par une écriture sur le même état, et la restauration écrit sur ce
 * même état, ce qui permet de vérifier l'état final.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { OfficialSlugRow } from './official-slug-repair.js';
import type { JournalEntry } from './official-slug-suffix-files.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./official-slug-repair.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('./official-slug-repair.js')>();
  return { ...mod, applySlugFix: vi.fn() };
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
const { buildJournalContent } = await import('./official-slug-apply.js');
const { runOfficialSlugRepair } = await import('./run-official-slug-repair.js');
const { runOfficialSuffixRepair } =
  await import('./run-official-slug-suffix.js');
const { runOfficialSlugRestore, RestoreError, restorePlanSummary } =
  await import('./run-official-slug-restore.js');

const dialect = new PgDialect();
const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

interface State {
  officials: Map<string, OfficialSlugRow>;
  /** ancien slug → id de la fiche (table official_slug_redirects) */
  aliases: Map<string, string>;
}

function makeState(rows: OfficialSlugRow[], aliases: [string, string][] = []) {
  return {
    officials: new Map(rows.map((r) => [r.id, { ...r }])),
    aliases: new Map(aliases),
  } satisfies State;
}

function slugsOf(state: State): Record<string, string | null> {
  return Object.fromEntries(
    [...state.officials.values()].map((r) => [r.id, r.slug]),
  );
}

/** Écrit une correction dans l'état, comme `applySlugFix` (alias puis fiche). */
function writeFix(
  state: State,
  fix: { id: string; oldSlug: string; newSlug: string },
) {
  state.aliases.set(fix.oldSlug, fix.id);
  const row = state.officials.get(fix.id);
  if (row) row.slug = fix.newSlug;
}

/** Client DB pour les runners d'application (lecture de l'état). */
function repairDb(state: State) {
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === officials) {
          const chain = pagedChain([...state.officials.values()]);
          return {
            where: (cond?: unknown) => chain.where(cond),
            orderBy: () => chain.orderBy(),
            limit: (n: number) => chain.limit(n),
          };
        }
        if (table === officialSlugRedirects) {
          return Promise.resolve(
            [...state.aliases.keys()].map((oldSlug) => ({ oldSlug })),
          );
        }
        if (table === mandates) return { where: () => Promise.resolve([]) };
        throw new Error('table inattendue');
      },
    }),
  };
}

/** Exécute un lot de la restauration sur l'état (paramètres lus dans le SQL). */
function execOp(
  state: State,
  op: { kind: string; values?: { slug: string }; where: unknown },
) {
  const params = dialect.sqlToQuery(op.where as never).params;
  if (op.kind === 'update') {
    const [id, slug] = params as string[];
    const row = state.officials.get(id);
    if (row && row.slug === slug) row.slug = op.values!.slug;
  } else if (op.kind === 'delete') {
    // Params : ancien slug, id de la fiche, puis id et ancien slug du `exists`.
    const [oldSlug, id, existsId, existsSlug] = params as string[];
    const holdsOld = state.officials.get(existsId)?.slug === existsSlug;
    if (state.aliases.get(oldSlug) === id && holdsOld) {
      state.aliases.delete(oldSlug);
    }
  }
}

/** Client DB pour la restauration : lit toutes les fiches, exécute les lots sur l'état. */
function restoreDb(state: State) {
  const batches: string[][] = [];
  return {
    batches,
    db: {
      select: () => ({
        from: () => ({
          where: () =>
            Promise.resolve(
              [...state.officials.values()].map(({ id, slug }) => ({
                id,
                slug,
              })),
            ),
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
      batch: vi.fn(async (ops: { kind: string; where: unknown }[]) => {
        batches.push(ops.map((op) => op.kind));
        for (const op of ops) execOp(state, op);
      }),
    },
  };
}

/** Lit les corrections d'un journal produit par `buildJournalContent`. */
function entriesOf(journal: string): JournalEntry[] {
  return (JSON.parse(journal) as { fixes: JournalEntry[] }).fixes;
}

const SUFFIX_ROWS: OfficialSlugRow[] = [
  { id: ID(1), firstName: 'Alba', lastName: 'Premier', slug: 'alba-premier-1' },
  { id: ID(2), firstName: 'Brune', lastName: 'Second', slug: 'brune-second-1' },
];

const LOT2_ROWS: OfficialSlugRow[] = [
  {
    id: ID(3),
    firstName: 'Françoise',
    lastName: 'Vinçon',
    slug: 'frannoise-vinnon',
  },
  { id: ID(4), firstName: 'Alba', lastName: 'Premier', slug: 'alba-premier' },
  {
    id: ID(5),
    firstName: 'Jérôme',
    lastName: 'Pierre',
    slug: 'jeromme-pierre',
  },
];

/** Échec simulé : la correction de cette fiche lève une erreur. */
let failOn: string | null = null;

beforeEach(() => {
  failOn = null;
  vi.mocked(applySlugFix).mockReset();
  vi.mocked(applySlugFix).mockImplementation(async (_db, fix) => {
    if (fix.id === failOn) throw new Error('connexion perdue');
  });
});

describe('runOfficialSlugRestore — décisions et écriture', () => {
  const entries: JournalEntry[] = [
    { id: ID(1), oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
  ];

  it("dry-run par défaut : liste, n'écrit rien", async () => {
    const state = makeState([
      { id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' },
    ]);
    const { db, batches } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries,
      apply: false,
    });
    expect(result.plan).toEqual([
      expect.objectContaining({ action: 'restore' }),
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.restored).toBe(0);
    expect(batches).toEqual([]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier');
  });

  it("apply : remet l'ancien slug et retire l'alias, dans un même lot", async () => {
    const state = makeState(
      [{ id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' }],
      [['alba-premier-1', ID(1)]],
    );
    const { db, batches } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.restored).toBe(1);
    expect(batches).toEqual([['update', 'delete']]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier-1');
    expect(state.aliases.has('alba-premier-1')).toBe(false);
  });

  it("fiche déjà restaurée : retire seulement l'alias (action alias)", async () => {
    const state = makeState(
      [{ id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier-1' }],
      [['alba-premier-1', ID(1)]],
    );
    const { db, batches } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.plan).toEqual([expect.objectContaining({ action: 'alias' })]);
    expect(result.restored).toBe(0);
    expect(batches).toEqual([['delete']]);
    expect(state.aliases.has('alba-premier-1')).toBe(false);
  });

  it('ancien slug repris par une autre fiche : fiche signalée, non touchée, les autres restaurées', async () => {
    const state = makeState([
      { id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' },
      { id: ID(2), firstName: 'C', lastName: 'D', slug: 'alba-premier-1' },
      { id: ID(5), firstName: 'E', lastName: 'F', slug: 'yanis-exemple' },
    ]);
    const { db } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries: [
        ...entries,
        { id: ID(5), oldSlug: 'yanis-exemple-1', newSlug: 'yanis-exemple' },
      ],
      apply: true,
    });
    expect(result.skipped).toEqual([
      expect.objectContaining({
        id: ID(1),
        reason: expect.stringContaining(`repris par la fiche ${ID(2)}`),
      }),
    ]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier');
    expect(slugsOf(state)[ID(5)]).toBe('yanis-exemple-1');
  });

  it('fiche modifiée entre-temps : signalée, ni restaurée ni modifiée, son alias reste', async () => {
    const state = makeState(
      [{ id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-nouveau' }],
      [['alba-premier-1', ID(1)]],
    );
    const { db, batches } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.skipped).toEqual([
      expect.objectContaining({
        id: ID(1),
        reason: expect.stringContaining('fiche modifiée'),
      }),
    ]);
    expect(result.restored).toBe(0);
    expect(batches).toEqual([]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-nouveau');
    expect(state.aliases.get('alba-premier-1')).toBe(ID(1));
  });

  it('modification entre la lecture et le lot : la fiche n est pas remise, son alias reste', async () => {
    const state = makeState(
      [{ id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' }],
      [['alba-premier-1', ID(1)]],
    );
    const { db, batches } = restoreDb(state);
    const write = db.batch;
    db.batch = vi.fn(async (ops: { kind: string; where: unknown }[]) => {
      // Concurrence : la fiche change après la lecture, avant le lot.
      state.officials.get(ID(1))!.slug = 'alba-nouveau';
      return write(ops);
    });
    const result = await runOfficialSlugRestore(db as never, {
      entries,
      apply: true,
    });
    expect(result.restored).toBe(1);
    expect(batches).toEqual([['update', 'delete']]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-nouveau');
    expect(state.aliases.get('alba-premier-1')).toBe(ID(1));
  });

  it("erreur d'écriture en cours : RestoreError donne les fiches restaurées et celles qui restent", async () => {
    const state = makeState(
      [
        { id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' },
        { id: ID(5), firstName: 'E', lastName: 'F', slug: 'yanis-exemple' },
      ],
      [
        ['alba-premier-1', ID(1)],
        ['yanis-exemple-1', ID(5)],
      ],
    );
    const { db } = restoreDb(state);
    const write = db.batch;
    let call = 0;
    db.batch = vi.fn(async (ops: { kind: string; where: unknown }[]) => {
      if (call++ === 1) throw new Error('connexion perdue');
      return write(ops);
    });
    const error = await runOfficialSlugRestore(db as never, {
      entries: [
        ...entries,
        { id: ID(5), oldSlug: 'yanis-exemple-1', newSlug: 'yanis-exemple' },
      ],
      apply: true,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RestoreError);
    expect(error).toMatchObject({ restored: 1, remaining: 1 });
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier-1');
    expect(slugsOf(state)[ID(5)]).toBe('yanis-exemple');
  });

  it('relance sans effet : la seconde restauration ne change rien', async () => {
    const state = makeState(
      [{ id: ID(1), firstName: 'A', lastName: 'B', slug: 'alba-premier' }],
      [['alba-premier-1', ID(1)]],
    );
    const { db } = restoreDb(state);
    await runOfficialSlugRestore(db as never, { entries, apply: true });
    const again = await runOfficialSlugRestore(db as never, {
      entries,
      apply: true,
    });
    expect(again.plan).toEqual([expect.objectContaining({ action: 'alias' })]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier-1');
    expect(state.aliases.size).toBe(0);
  });
});

describe('aller-retour : application, arrêt en cours, restauration', () => {
  it('lot 2 : arrêt au second lot, la restauration remet l état initial', async () => {
    const state = makeState(LOT2_ROWS);
    const initial = slugsOf(state);
    const dry = await runOfficialSlugRepair(repairDb(state) as never, {
      apply: false,
    });
    expect(dry.fixes.map((f) => f.id)).toEqual([ID(3), ID(5)]);

    // Arrêt au second lot : la première fiche est corrigée, la seconde non.
    failOn = ID(5);
    let journal = '';
    vi.mocked(applySlugFix).mockImplementation(async (_db, fix) => {
      if (fix.id === failOn) throw new Error('connexion perdue');
      writeFix(state, fix);
    });
    await expect(
      runOfficialSlugRepair(repairDb(state) as never, {
        apply: true,
        guards: { expect: dry.fixes.length, expectHash: dry.hash },
        beforeApply: (plan) => {
          journal = buildJournalContent('host.test', 'lot2', plan);
        },
      }),
    ).rejects.toThrow(/connexion perdue/);
    expect(JSON.parse(journal).scope).toBe('lot2');

    const { db } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries: entriesOf(journal),
      apply: true,
    });
    expect(result.skipped).toEqual([]);
    expect(slugsOf(state)).toEqual(initial);
    expect(state.aliases.size).toBe(0);
  });

  it('suffixes : application complète, restauration complète', async () => {
    const state = makeState(SUFFIX_ROWS);
    const initial = slugsOf(state);
    vi.mocked(applySlugFix).mockImplementation(async (_db, fix) => {
      writeFix(state, fix);
    });
    const dry = await runOfficialSuffixRepair(repairDb(state) as never, {
      apply: false,
    });
    let journal = '';
    await runOfficialSuffixRepair(repairDb(state) as never, {
      apply: true,
      guards: { expect: dry.fixes.length, expectHash: dry.hash },
      beforeApply: (plan) => {
        journal = buildJournalContent('host.test', 'suffix', plan);
      },
    });
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier');
    expect(slugsOf(state)[ID(2)]).toBe('brune-second');

    const { db } = restoreDb(state);
    await runOfficialSlugRestore(db as never, {
      entries: entriesOf(journal),
      apply: true,
    });
    expect(slugsOf(state)).toEqual(initial);
    expect(state.aliases.size).toBe(0);
  });

  it('une fiche modifiée après application est signalée, les autres restaurées', async () => {
    const state = makeState(SUFFIX_ROWS);
    vi.mocked(applySlugFix).mockImplementation(async (_db, fix) => {
      writeFix(state, fix);
    });
    const dry = await runOfficialSuffixRepair(repairDb(state) as never, {
      apply: false,
    });
    let journal = '';
    await runOfficialSuffixRepair(repairDb(state) as never, {
      apply: true,
      guards: { expect: dry.fixes.length, expectHash: dry.hash },
      beforeApply: (plan) => {
        journal = buildJournalContent('host.test', 'suffix', plan);
      },
    });
    state.officials.get(ID(2))!.slug = 'brune-autre';

    const { db } = restoreDb(state);
    const result = await runOfficialSlugRestore(db as never, {
      entries: entriesOf(journal),
      apply: true,
    });
    expect(result.restored).toBe(1);
    expect(result.skipped.map((s) => s.id)).toEqual([ID(2)]);
    expect(slugsOf(state)[ID(1)]).toBe('alba-premier-1');
    expect(slugsOf(state)[ID(2)]).toBe('brune-autre');
    expect(state.aliases.get('brune-second-1')).toBe(ID(2));
  });
});

describe('restorePlanSummary', () => {
  it('compte à part les fiches à restaurer et les fiches déjà restaurées', () => {
    const summary = restorePlanSummary([
      { id: ID(1), oldSlug: 'a-1', newSlug: 'a', action: 'restore' },
      { id: ID(2), oldSlug: 'b-1', newSlug: 'b', action: 'alias' },
      { id: ID(3), oldSlug: 'c-1', newSlug: 'c', action: 'alias' },
    ]);
    expect(summary).toBe(
      "À restaurer : 1 ; déjà restaurées (alias résiduel retiré s'il existe) : 2",
    );
  });

  it('ne parle plus d alias à retirer quand le rejeu ne restaure rien', () => {
    const summary = restorePlanSummary([
      { id: ID(1), oldSlug: 'a-1', newSlug: 'a', action: 'alias' },
    ]);
    expect(summary).toMatch(/^À restaurer : 0 ;/);
    expect(summary).not.toMatch(/alias seul à retirer/);
  });
});
