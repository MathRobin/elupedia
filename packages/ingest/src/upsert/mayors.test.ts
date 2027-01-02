/**
 * Tests de upsertMayors : historisation des réélections (clôture + nouveau
 * mandat vs mise à jour en place) sur un mock Drizzle minimal. Le
 * checkpoint fichier est neutralisé par mock.
 */
import { describe, it, expect, vi } from 'vitest';
import { pagedChain } from '../utils/paged-chain-fake.js';
import type { RneMaire } from '../sources/rne-maires.js';
import { upsertMayors } from './mayors.js';

// La pause entre lots (1,2 s en production, débit Neon) n'a pas de raison d'être ici.
const SANS_PAUSE = { batchPauseMs: 0 };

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

vi.mock('../utils/checkpoint.js', () => ({
  loadCheckpoint: () => null,
  saveCheckpoint: () => {},
  clearCheckpoint: () => {},
}));

function chain(rows: unknown[]) {
  return pagedChain(rows);
}

/**
 * Mock minimal, dans l'ordre exact des requêtes émises par upsertMayors :
 * officials (bulk), mandates actifs de type maire (bulk), puis pour chaque
 * maire un select mandates actif par officialId+communeCode.
 */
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
    // Les effets de bord (push dans `updates`/`store`) ont déjà eu lieu de
    // façon synchrone à la construction de chaque requête ci-dessus ; pour
    // ce mock, batch se contente donc de résoudre les promesses déjà prêtes.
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

const maire: RneMaire = {
  departmentCode: '94',
  departmentName: 'Val-De-Marne',
  communeCode: '94001',
  communeName: 'Ablon-sur-Seine',
  lastName: 'Dupont',
  firstName: 'Jean',
  gender: 'M',
  birthDate: '1960-01-01',
  mandateStartDate: '2026-03-15',
  functionStartDate: '2026-03-15',
};

describe('upsertMayors — historisation des réélections', () => {
  it('clôt le mandat existant et en ouvre un nouveau quand la date de mandat change', async () => {
    // Reproduit le bug réel : un même maire réélu voyait sa ligne de mandat
    // écrasée en place (nouvelle startDate sur la ligne existante), perdant
    // toute trace de son mandat précédent.
    const { db, store, updates } = createMockDb([
      [existingOfficial], // officials (bulk)
      [{ id: 'mandate-1', officialId: 'official-1', communeCode: '94001' }], // mandats actifs "maire" (bulk)
      [{ id: 'mandate-1', startDate: '2020-05-18' }], // mandat actif existant pour ce maire/cette commune
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.reelected).toBe(1);
    expect(summary.mandates).toBe(1);

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      table: 'mandates',
      set: { endDate: '2026-03-15' },
    });

    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({
      officialId: 'official-1',
      type: 'maire',
      communeCode: '94001',
      startDate: '2026-03-15',
    });
  });

  it('met juste à jour les métadonnées quand la date de mandat est inchangée', async () => {
    const { db, store, updates } = createMockDb([
      [existingOfficial],
      [{ id: 'mandate-1', officialId: 'official-1', communeCode: '94001' }],
      [{ id: 'mandate-1', startDate: '2026-03-15' }], // même date que la source
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.reelected).toBe(0);
    expect(summary.mandates).toBe(1);
    expect(store.mandates).toHaveLength(0);

    expect(updates).toHaveLength(1);
    expect(updates[0].set).toMatchObject({
      startDate: '2026-03-15',
      endDate: null,
    });
  });

  it('corrige la date en place sans historiser quand la nouvelle date est antérieure à celle en base', async () => {
    // La source précise une date provisoire, puis une date plus exacte et
    // plus ancienne (ex. RNE corrige une date de prise de fonction) : ce
    // n'est pas une réélection, juste une correction de la même période.
    const { db, store, updates } = createMockDb([
      [existingOfficial],
      [{ id: 'mandate-1', officialId: 'official-1', communeCode: '94001' }],
      [{ id: 'mandate-1', startDate: '2026-04-01' }], // postérieure à la source
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.reelected).toBe(0);
    expect(summary.mandates).toBe(1);
    expect(store.mandates).toHaveLength(0);

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      table: 'mandates',
      set: { startDate: '2026-03-15', endDate: null },
    });
  });

  it("n'écrit rien et compte un skip quand la source n'a aucune date de mandat/fonction", async () => {
    const maireSansDate: RneMaire = {
      ...maire,
      mandateStartDate: '',
      functionStartDate: '',
    };
    const { db, store, updates } = createMockDb([
      [existingOfficial],
      [{ id: 'mandate-1', officialId: 'official-1', communeCode: '94001' }],
      [{ id: 'mandate-1', startDate: '2020-05-18' }],
    ]);

    const summary = await upsertMayors(
      db as never,
      [maireSansDate],
      SANS_PAUSE,
    );

    expect(summary.skipped).toBe(1);
    expect(summary.mandates).toBe(0);
    expect(summary.reelected).toBe(0);
    expect(updates).toHaveLength(0);
    expect(store.mandates).toHaveLength(0);
  });

  it("insère un nouveau mandat quand aucun mandat actif n'existe", async () => {
    const { db, store } = createMockDb([
      [existingOfficial],
      [], // aucun mandat "maire" actif en base
      [], // donc aucun mandat existant pour ce maire/cette commune
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.reelected).toBe(0);
    expect(summary.mandates).toBe(1);
    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({
      type: 'maire',
      startDate: '2026-03-15',
    });
  });
});

describe('upsertMayors — clés de fiche en double (#575)', () => {
  it('la fiche d’id le plus petit gagne quand deux fiches ont la même clé', async () => {
    // Deux fiches homonymes à l'identique (nom, prénom, naissance) : la
    // lecture paginée arrive en ordre d'id, donc le premier gagne. La fiche
    // d'id « official-1 » doit recevoir le mandat, quel que soit l'ordre de la
    // table physique.
    const { db, store } = createMockDb([
      [
        { ...existingOfficial, id: 'official-9', slug: 'jean-dupont-2' },
        existingOfficial,
      ],
      [],
      [],
    ]);

    await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({ officialId: 'official-1' });
  });
});

describe('upsertMayors — pause entre lots', () => {
  it('garde la pause de 1 200 ms entre lots quand aucune option n’est passée (débit Neon en production)', async () => {
    // setTimeout est remplacé pour enregistrer le délai demandé sans attendre.
    const delays: number[] = [];
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: () => void,
      ms?: number,
    ) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as never);
    try {
      const { db } = createMockDb([[existingOfficial], [], []]);
      await upsertMayors(db as never, [maire]);
    } finally {
      spy.mockRestore();
    }

    expect(delays).toContain(1200);
  });
});

describe('upsertMayors — clôture du prédécesseur (#778)', () => {
  const predecessor = {
    id: 'mandate-pred',
    officialId: 'official-pred',
    communeCode: '94001',
  };

  it('clôt le prédécesseur à la date de prise de fonction du successeur quand elle est postérieure', async () => {
    const { db, updates } = createMockDb([
      [existingOfficial],
      [{ ...predecessor, startDate: '2020-01-01' }],
      [], // mandat actif du successeur : aucun
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.ended).toBe(1);
    expect(summary.endedConstatee).toBe(0);
    expect(updates[0]).toMatchObject({
      table: 'mandates',
      set: { endDate: '2026-03-15' },
    });
  });

  it('clôt le prédécesseur à la date du constat, avec provenance, quand le successeur prend la suite le jour même où il a commencé (#778)', async () => {
    const today = new Date().toISOString().split('T')[0];
    const { db, updates } = createMockDb([
      [existingOfficial],
      [{ ...predecessor, startDate: '2026-03-15' }],
      [], // provenance : pas encore écrite
      [], // mandat actif du successeur : aucun
    ]);

    const summary = await upsertMayors(db as never, [maire], SANS_PAUSE);

    expect(summary.ended).toBe(1);
    expect(summary.endedConstatee).toBe(1);
    expect(summary.skippedZeroLength).toBe(0);
    expect(updates[0]).toMatchObject({
      table: 'mandates',
      set: { endDate: today },
    });
    // Le prédécesseur n'est plus en cours : le successeur prend seul la commune.
    expect(updates.filter((u) => u.table === 'mandates')).toHaveLength(1);
  });

  it('ne clôt rien et compte le cas quand le prédécesseur a commencé le jour du constat (doublon transitoire)', async () => {
    const today = new Date().toISOString().split('T')[0];
    const { db, updates } = createMockDb([
      [existingOfficial],
      [{ ...predecessor, startDate: today }],
      [], // mandat actif du successeur : aucun
    ]);
    const sameDayMaire = { ...maire, functionStartDate: today };

    const summary = await upsertMayors(db as never, [sameDayMaire], SANS_PAUSE);

    expect(summary.skippedZeroLength).toBe(1);
    expect(summary.ended).toBe(0);
    expect(updates.filter((u) => u.table === 'mandates')).toHaveLength(0);
  });
});
