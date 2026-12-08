import { describe, it, expect, vi } from 'vitest';
import type { FrenchMep, MepDetail } from '../sources/parlement-europeen.js';
import { normalizeName, closeDepartedMepMandates } from './meps.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

function makeThenable(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  return Object.assign(promise, {
    limit: (n: number) => Promise.resolve(rows.slice(0, n)),
  });
}

/**
 * Mock minimal : chaque appel à `select(...).from(...).where(...)` consomme
 * la prochaine entrée de `selectQueue`, dans l'ordre exact où `upsertMep`
 * les émet (officials par europarl_id, puis par nom+naissance si besoin,
 * mandates, affiliations x2, data_provenance). Les `where(...)` réels sont
 * couverts par les tests d'intégration manuels de M24T3 (voir commentaire du
 * ticket) ; ce mock isole la logique de décision (dédoublonnage, non-écrasement
 * entre parti national et groupe européen).
 */
function createMockDb(selectQueue: unknown[][]) {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
    affiliations: [],
    data_provenance: [],
  };
  const DRIZZLE_NAME = Symbol.for('drizzle:Name');
  const getTableName = (table: unknown): string =>
    (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';

  let i = 0;
  const db = {
    select: () => ({
      from: () => ({
        where: () => makeThenable(selectQueue[i++] ?? []),
      }),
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
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  };

  return { db, store };
}

const marieToussaint: FrenchMep = {
  id: '97236',
  familyName: 'Toussaint',
  givenName: 'Marie',
  politicalGroup: 'Verts/ALE',
};

const marieToussaintDetail: MepDetail = {
  id: '97236',
  birthDate: '1987-05-27',
  currentParliamentaryMandate: { startDate: '2024-07-16', endDate: null },
  currentNationalPartyOrgId: 'org/6727',
  currentNationalPartyStartDate: '2024-07-16',
};

describe('normalizeName', () => {
  it('strips accents, case and normalizes separators', () => {
    expect(normalizeName('Toussaint')).toBe(normalizeName('TOUSSAINT'));
    expect(normalizeName('François')).toBe(normalizeName('francois'));
    expect(normalizeName('Jean-Pierre')).toBe(normalizeName('Jean Pierre'));
  });
});

describe('upsertMep', () => {
  it('creates a new official, mandate and both affiliations when no match exists', async () => {
    const { db, store } = createMockDb([
      [], // officials by europarl_id
      [], // officials candidates by birth date
      [], // mandates
      [], // affiliations (european_group)
      [], // affiliations (national_party)
      [], // data_provenance
    ]);
    const { upsertMep } = await import('./meps.js');

    const result = await upsertMep(db as never, {
      mep: marieToussaint,
      detail: marieToussaintDetail,
      nationalPartyLabel: 'Europe Écologie',
    });

    expect(result.created).toBe(true);
    expect(store.officials).toHaveLength(1);
    expect(store.officials[0].europarlId).toBe('97236');
    expect(store.mandates).toHaveLength(1);
    expect(store.mandates[0]).toMatchObject({
      type: 'eurodepute',
      legislature: 10,
      politicalGroup: 'Verts/ALE',
    });
    expect(store.affiliations).toHaveLength(2);
    expect(store.affiliations.map((a) => a.kind).sort()).toEqual([
      'european_group',
      'national_party',
    ]);
    expect(
      store.affiliations.find((a) => a.kind === 'european_group')?.partyOrGroup,
    ).toBe('Verts/ALE');
    expect(
      store.affiliations.find((a) => a.kind === 'national_party')?.partyOrGroup,
    ).toBe('Europe Écologie');
  });

  it('links to an existing official matched by normalized name + exact birth date', async () => {
    const existing = {
      id: 'existing-official-id',
      firstName: 'MARIE',
      lastName: 'toussaint',
      birthDate: '1987-05-27',
      europarlId: null,
      slug: 'marie-toussaint',
    };
    const { db, store } = createMockDb([
      [], // officials by europarl_id
      [existing], // candidates by birth date (already un-linked, un-normalized case)
      [], // mandates
      [], // affiliations (european_group)
      [], // affiliations (national_party)
      [], // data_provenance
    ]);
    const { upsertMep } = await import('./meps.js');

    const result = await upsertMep(db as never, {
      mep: marieToussaint,
      detail: marieToussaintDetail,
      nationalPartyLabel: 'Europe Écologie',
    });

    expect(result.created).toBe(false);
    expect(result.officialId).toBe('existing-official-id');
    // Pas de nouvel official créé : l'update est un rattachement, pas une insertion.
    expect(store.officials).toHaveLength(0);
    expect(store.mandates).toHaveLength(1);
  });

  it('does not link on name match alone when the birth date differs (avoids a false positive)', async () => {
    // Un homonyme né un autre jour ne doit jamais figurer dans les candidats
    // renvoyés par la requête SQL (filtrée par date de naissance) — mais on
    // vérifie ici que si un candidat homonyme sans date de naissance
    // correspondante devait apparaître, la comparaison de nom seule ne suffit
    // pas à décider un rattachement erroné : le code compare aussi le prénom.
    const homonymWrongFirstName = {
      id: 'other-official-id',
      firstName: 'Marion',
      lastName: 'Toussaint',
      birthDate: '1987-05-27',
      europarlId: null,
      slug: 'marion-toussaint',
    };
    const { db, store } = createMockDb([
      [],
      [homonymWrongFirstName],
      [],
      [],
      [],
      [],
    ]);
    const { upsertMep } = await import('./meps.js');

    const result = await upsertMep(db as never, {
      mep: marieToussaint,
      detail: marieToussaintDetail,
      nationalPartyLabel: 'Europe Écologie',
    });

    expect(result.created).toBe(true);
    expect(store.officials).toHaveLength(1);
  });

  it('creates a new official without linking when the API has no birth date (avoids a risky match)', async () => {
    const detailNoBirthDate: MepDetail = {
      ...marieToussaintDetail,
      birthDate: null,
    };
    const { db, store } = createMockDb([
      [], // officials by europarl_id
      // pas de select candidats : detail.birthDate est null
      [], // mandates
      [], // affiliations (european_group)
      [], // affiliations (national_party)
      [], // data_provenance
    ]);
    const { upsertMep } = await import('./meps.js');

    const result = await upsertMep(db as never, {
      mep: marieToussaint,
      detail: detailNoBirthDate,
      nationalPartyLabel: 'Europe Écologie',
    });

    expect(result.created).toBe(true);
    expect(store.officials).toHaveLength(1);
    expect(store.officials[0].birthDate).toBeNull();
  });

  it('only records the European group affiliation when no national party could be resolved', async () => {
    const { db, store } = createMockDb([[], [], [], []]);
    const { upsertMep } = await import('./meps.js');

    await upsertMep(db as never, {
      mep: marieToussaint,
      detail: { ...marieToussaintDetail, currentNationalPartyOrgId: null },
      nationalPartyLabel: null,
    });

    expect(store.affiliations).toHaveLength(1);
    expect(store.affiliations[0].kind).toBe('european_group');
  });

  it('suffixes the slug when it is already taken by an unrelated homonym', async () => {
    // Cas réel rencontré en ingestion (M24T3) : un "Philippe Olivier" déjà en
    // base (né à une autre date, donc pas un candidat de rattachement) porte
    // déjà le slug "philippe-olivier".
    const { db, store } = createMockDb([
      [], // officials by europarl_id
      [], // candidates by birth date (l'homonyme n'a pas la bonne naissance, absent ici)
      [{ id: 'homonym-id' }], // uniqueSlug: "marie-toussaint" déjà pris
      [], // uniqueSlug: "marie-toussaint-1" libre
      [], // mandates
      [], // affiliations (european_group)
      [], // affiliations (national_party)
      [], // data_provenance
    ]);
    const { upsertMep } = await import('./meps.js');

    await upsertMep(db as never, {
      mep: marieToussaint,
      detail: marieToussaintDetail,
      nationalPartyLabel: 'Europe Écologie',
    });

    expect(store.officials).toHaveLength(1);
    expect(store.officials[0].slug).toBe('marie-toussaint-1');
  });
});

describe('upsertMeps', () => {
  it('summarizes created/linked/error counts across MEPs', async () => {
    const { db } = createMockDb([
      [],
      [],
      [],
      [],
      [],
      [], // MEP 1: fully created
      [],
      [],
      [],
      [],
      [],
      [], // MEP 2: fully created
    ]);
    const { upsertMeps } = await import('./meps.js');

    const summary = await upsertMeps(db as never, [
      {
        mep: marieToussaint,
        detail: marieToussaintDetail,
        nationalPartyLabel: 'Europe Écologie',
      },
      {
        mep: { ...marieToussaint, id: '99999', familyName: 'Dupont' },
        detail: { ...marieToussaintDetail, id: '99999' },
        nationalPartyLabel: 'Renaissance',
      },
    ]);

    expect(summary).toEqual({ created: 2, linked: 0, errors: 0 });
  });

  it('counts a failing MEP as an error without stopping the batch', async () => {
    const DRIZZLE_NAME = Symbol.for('drizzle:Name');
    const getTableName = (table: unknown): string =>
      (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
    const store: Record<string, Record<string, unknown>[]> = {
      officials: [],
      mandates: [],
      affiliations: [],
      data_provenance: [],
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error('boom')),
          }),
        }),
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
      update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    };
    const { upsertMeps } = await import('./meps.js');

    const summary = await upsertMeps(db as never, [
      {
        mep: marieToussaint,
        detail: marieToussaintDetail,
        nationalPartyLabel: 'Europe Écologie',
      },
    ]);

    expect(summary).toEqual({ created: 0, linked: 0, errors: 1 });
  });
});

describe('closeDepartedMepMandates', () => {
  /**
   * Mock dédié : un seul `select(...).from(...).innerJoin(...).where(...)`
   * (les mandats ouverts), puis des `update(...).set(...).where(...)` dont on
   * capture les valeurs.
   */
  function createMandateDb(openMandates: Record<string, unknown>[]) {
    const updates: Record<string, unknown>[] = [];
    const db = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: () => Promise.resolve(openMandates),
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => ({
          where: () => {
            updates.push(values);
            return Promise.resolve();
          },
        }),
      }),
    };
    return {
      db: db as unknown as Parameters<typeof closeDepartedMepMandates>[0],
      updates,
    };
  }

  const openMandates = [
    {
      mandateId: 'mandate-sortant',
      officialId: 'official-sortant',
      europarlId: '256921',
      startDate: '2024-07-16',
    },
    {
      mandateId: 'mandate-en-exercice',
      officialId: 'official-en-exercice',
      europarlId: '256912',
      startDate: '2024-07-16',
    },
  ];

  it('closes the mandate of an MEP who is no longer in office', async () => {
    const { db, updates } = createMandateDb(openMandates);
    const fetchEndDate = vi.fn().mockResolvedValue('2026-09-26');

    const summary = await closeDepartedMepMandates(
      db,
      new Set(['256912']),
      fetchEndDate,
    );

    expect(fetchEndDate).toHaveBeenCalledExactlyOnceWith('256921');
    expect(summary.closed).toBe(1);
    expect(summary.unknownEndDate).toBe(0);
    expect(summary.mandates).toEqual([
      {
        mandateId: 'mandate-sortant',
        officialId: 'official-sortant',
        europarlId: '256921',
        startDate: '2024-07-16',
        endDate: '2026-09-26',
      },
    ]);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ endDate: '2026-09-26' });
  });

  it('leaves the mandate open when the API publishes no end date', async () => {
    const { db, updates } = createMandateDb(openMandates);
    const fetchEndDate = vi.fn().mockResolvedValue(null);

    const summary = await closeDepartedMepMandates(
      db,
      new Set(['256912']),
      fetchEndDate,
    );

    expect(summary.closed).toBe(0);
    expect(summary.unknownEndDate).toBe(1);
    expect(updates).toHaveLength(0);
  });

  it('touches nothing when every open mandate is in office', async () => {
    const { db, updates } = createMandateDb(openMandates);
    const fetchEndDate = vi.fn();

    const summary = await closeDepartedMepMandates(
      db,
      new Set(['256921', '256912']),
      fetchEndDate,
    );

    expect(fetchEndDate).not.toHaveBeenCalled();
    expect(summary).toEqual({ closed: 0, unknownEndDate: 0, mandates: [] });
    expect(updates).toHaveLength(0);
  });
});

describe('upsertHistoricalMep', () => {
  const glucksmann: FrenchMep = {
    id: '197694',
    familyName: 'Glucksmann',
    givenName: 'Raphaël',
    politicalGroup: null,
  };
  const legislature9Detail: MepDetail = {
    id: '197694',
    birthDate: '1979-10-15',
    currentParliamentaryMandate: {
      startDate: '2019-07-02',
      endDate: '2024-07-15',
    },
    currentNationalPartyOrgId: null,
    currentNationalPartyStartDate: null,
    offices: [],
  };

  it('adds a dated mandate of the past legislature to an official already linked by europarl_id', async () => {
    const { db, store } = createMockDb([
      [{ id: 'official-glucksmann', birthDate: '1979-10-15', photoUrl: 'x' }], // officials by europarl_id
      [], // mandates (aucun mandat 2019-07-02)
      [], // data_provenance
    ]);
    const { upsertHistoricalMep } = await import('./meps.js');

    const result = await upsertHistoricalMep(db as never, {
      mep: glucksmann,
      detail: legislature9Detail,
      legislature: 9,
    });

    expect(result).toEqual({
      officialId: 'official-glucksmann',
      created: false,
      mandate: true,
    });
    expect(store.officials).toHaveLength(0);
    expect(store.mandates).toEqual([
      expect.objectContaining({
        officialId: 'official-glucksmann',
        type: 'eurodepute',
        startDate: '2019-07-02',
        endDate: '2024-07-15',
        legislature: 9,
        politicalGroup: null,
      }),
    ]);
    // Aucune affiliation : le groupe d'une législature passée n'est pas publié.
    expect(store.affiliations).toHaveLength(0);
    expect(store.data_provenance[0]).toMatchObject({
      sourceRecordId: 'europarl:197694:l9',
    });
  });

  it('links a former MEP to an existing deputy record by name and exact birth date', async () => {
    const formerDeputy = {
      id: 'official-deputy',
      firstName: 'Jean-Luc',
      lastName: 'MÉLENCHON',
      photoUrl: 'https://an.example/photo.jpg',
    };
    const { db, store } = createMockDb([
      [], // officials by europarl_id
      [formerDeputy], // candidates by birth date
      [], // mandates
      [], // data_provenance
    ]);
    const { upsertHistoricalMep } = await import('./meps.js');

    const result = await upsertHistoricalMep(db as never, {
      mep: {
        id: '96742',
        familyName: 'Mélenchon',
        givenName: 'Jean-Luc',
        politicalGroup: null,
      },
      detail: {
        ...legislature9Detail,
        id: '96742',
        birthDate: '1951-08-19',
        currentParliamentaryMandate: {
          startDate: '2014-07-01',
          endDate: '2017-06-18',
        },
      },
      legislature: 8,
    });

    expect(result.created).toBe(false);
    expect(result.officialId).toBe('official-deputy');
    expect(store.officials).toHaveLength(0);
    expect(store.mandates[0]).toMatchObject({ legislature: 8 });
  });

  it('writes nothing when the MEP has no mandate published for that legislature', async () => {
    const { db, store } = createMockDb([]);
    const { upsertHistoricalMep } = await import('./meps.js');

    const result = await upsertHistoricalMep(db as never, {
      mep: glucksmann,
      detail: { ...legislature9Detail, currentParliamentaryMandate: null },
      legislature: 9,
    });

    expect(result.mandate).toBe(false);
    expect(store.officials).toHaveLength(0);
    expect(store.mandates).toHaveLength(0);
  });

  it('refuses the current legislature, handled by upsertMep', async () => {
    const { db } = createMockDb([]);
    const { upsertHistoricalMep } = await import('./meps.js');
    await expect(
      upsertHistoricalMep(db as never, {
        mep: glucksmann,
        detail: legislature9Detail,
        legislature: 10,
      }),
    ).rejects.toThrow('non passée');
  });
});
