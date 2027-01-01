import { describe, it, expect } from 'vitest';
import type { Depute } from '../sources/assemblee-nationale.js';
import { endDateProposal } from './mandate-proposals.js';

const mockDepute: Depute = {
  id_an: 'PA100001',
  nom: 'Dupont',
  prenom: 'Marie',
  sexe: 'F',
  date_naissance: '1975-03-14',
  num_deptmt: '33',
  nom_circo: 'Gironde',
  num_circo: 3,
  mandat_debut: '2022-06-19',
  groupe_sigle: 'RE',
  slug: 'marie-dupont',
  photo_url:
    'https://www2.assemblee-nationale.fr/static/tribun/17/photos/100001.jpg',
  mandat_type: 'depute',
  full: { uid: 'PA100001', raw: true },
  allMandates: [
    {
      type: 'depute',
      nom_circo: 'Gironde',
      num_deptmt: '33',
      num_circo: 3,
      mandat_debut: '2022-06-19',
      groupe_sigle: 'RE',
    },
  ],
};

const DRIZZLE_NAME = Symbol.for('drizzle:Name');

function getTableName(table: unknown): string {
  return (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
}

function createMockDb() {
  const store: Record<string, Record<string, unknown>[]> = {
    officials: [],
    mandates: [],
    data_provenance: [],
    official_slug_redirects: [],
  };

  let currentTable = '';

  const db = {
    select: () => ({
      from: (table: unknown) => {
        currentTable = getTableName(table);
        const rows = store[currentTable]?.filter(() => true) ?? [];
        return Object.assign(Promise.resolve(rows), {
          where: () =>
            Object.assign(Promise.resolve(rows), {
              limit: () => Promise.resolve(rows),
            }),
        });
      },
    }),
    insert: (table: unknown) => {
      currentTable = getTableName(table);
      return {
        values: (values: Record<string, unknown>) => {
          const id = crypto.randomUUID();
          const row = { ...values, id };
          store[currentTable]?.push(row);
          return {
            returning: () => Promise.resolve([row]),
          };
        },
      };
    },
    update: (table: unknown) => {
      currentTable = getTableName(table);
      return {
        set: () => ({
          where: () => Promise.resolve(),
        }),
      };
    },
  };

  return { db, store };
}

describe('upsertOfficials', () => {
  it('never gives a new official a slug redirected to another official (#608)', async () => {
    const { db, store } = createMockDb();
    store.official_slug_redirects.push({ oldSlug: 'marie-dupont' });
    const { upsertOfficials } = await import('./officials.js');

    await upsertOfficials(db as never, [mockDepute]);

    expect(store.officials).toHaveLength(1);
    expect(store.officials[0].slug).toBe('marie-dupont-1');
  });

  it('inserts a new official and mandate', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    const results = await upsertOfficials(db as never, [mockDepute]);

    expect(results).toHaveLength(1);
    expect(results[0].anId).toBe('PA100001');
    expect(store.officials).toHaveLength(1);
    expect(store.mandates).toHaveLength(1);
    expect(store.officials[0].firstName).toBe('Marie');
  });

  it('stores a government mandate with the portfolio as district and no department or group', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    await upsertOfficials(db as never, [
      {
        ...mockDepute,
        id_an: 'PA643210',
        mandat_type: 'gouvernement',
        allMandates: [
          {
            type: 'premier_ministre',
            nom_circo: '',
            num_deptmt: '',
            num_circo: 0,
            mandat_debut: '2025-10-11',
            intitule: 'Premier ministre',
          },
          {
            type: 'ministre',
            nom_circo: '',
            num_deptmt: '',
            num_circo: 0,
            mandat_debut: '2022-05-21',
            mandat_fin: '2024-01-09',
            groupe_sigle: 'RE',
            intitule: 'Ministre des Armées',
          },
        ],
      },
    ]);

    expect(store.mandates).toHaveLength(2);
    expect(store.mandates[0]).toMatchObject({
      type: 'premier_ministre',
      district: 'Premier ministre',
      department: null,
      politicalGroup: null,
      startDate: '2025-10-11',
    });
    expect(store.mandates[1]).toMatchObject({
      type: 'ministre',
      district: 'Ministre des Armées',
      department: null,
      politicalGroup: null,
      endDate: '2024-01-09',
    });
  });

  it('inserts a government member without birth date with birthDate null, not an empty string', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    await upsertOfficials(db as never, [
      {
        ...mockDepute,
        id_an: 'PA759830',
        prenom: 'Emmanuelle',
        nom: 'Wargon',
        date_naissance: '',
        mandat_type: 'gouvernement',
        allMandates: [
          {
            type: 'ministre',
            nom_circo: '',
            num_deptmt: '',
            num_circo: 0,
            mandat_debut: '2020-07-07',
            mandat_fin: '2022-05-16',
            intitule: 'Ministre délégué chargé du Logement',
          },
        ],
      },
    ]);

    expect(store.officials).toHaveLength(1);
    expect(store.officials[0]).toMatchObject({
      anId: 'PA759830',
      birthDate: null,
    });
  });

  it('is idempotent — second run does not create duplicates', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    await upsertOfficials(db as never, [mockDepute]);
    await upsertOfficials(db as never, [mockDepute]);

    expect(store.officials).toHaveLength(1);
    expect(store.mandates).toHaveLength(1);
  });

  it('writes data_provenance for each official', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    await upsertOfficials(db as never, [mockDepute]);

    expect(store.data_provenance).toHaveLength(1);
    const prov = store.data_provenance[0];
    expect(prov.sourceTable).toBe('officials');
    expect(prov.sourceRecordId).toBe('PA100001');
    expect(prov.sourceName).toBe('Assemblée nationale - Open Data');
    expect(prov.sourceUrl).toContain('PA100001');
    expect(prov.legalBasis).toBeTruthy();
    expect(prov.rawData).toEqual({ uid: 'PA100001', raw: true });
    expect(prov.fetchedAt).toBeInstanceOf(Date);
  });

  it('handles null raw_data gracefully', async () => {
    const { db, store } = createMockDb();
    const { upsertOfficials } = await import('./officials.js');

    const deputeNoFull = { ...mockDepute, full: undefined };
    await upsertOfficials(db as never, [deputeNoFull]);

    expect(store.data_provenance).toHaveLength(1);
    expect(store.data_provenance[0].rawData).toBeNull();
  });
});

describe('upsertOfficials — mandat en cours cross-source (AN + Sénat)', () => {
  function makeThenable(rows: unknown[]) {
    const promise = Promise.resolve(rows);
    return Object.assign(promise, {
      limit: (n: number) => Promise.resolve(rows.slice(0, n)),
    });
  }

  /**
   * Mock à file d'attente : chaque select consomme la prochaine entrée, dans
   * l'ordre exact émis par upsertOfficials (officials par anId, puis pour
   * chaque mandat un select mandates par date de début, puis — seulement si
   * vide et mandat sans fin — un select du mandat actif, puis data_provenance).
   */
  function createQueueMockDb(selectQueue: unknown[][]) {
    const DRIZZLE_NAME = Symbol.for('drizzle:Name');
    const getTableName = (table: unknown): string =>
      (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
    let i = 0;
    const inserts: { table: string; values: Record<string, unknown> }[] = [];
    const updates: { table: string; set: Record<string, unknown> }[] = [];
    const db = {
      select: () => ({
        from: (table: unknown) => {
          if (
            (table as Record<symbol, string>)[Symbol.for('drizzle:Name')] ===
            'official_slug_redirects'
          )
            return Promise.resolve([]);
          const rows = selectQueue[i++] ?? [];
          return Object.assign(Promise.resolve(rows), {
            where: () => makeThenable(rows),
          });
        },
      }),
      insert: (table: unknown) => {
        const name = getTableName(table);
        return {
          values: (values: Record<string, unknown>) => {
            inserts.push({ table: name, values });
            const row = { id: crypto.randomUUID(), ...values };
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
    };
    return { db, inserts, updates };
  }

  const existingOfficial = { id: 'official-1', slug: 'anne-marie-nedelec' };

  // Reproduit le cas réel : l'AN republie le mandat sénateur en cours d'une
  // personne avec une date de début différente de celle du Sénat, et sans
  // info de circonscription (mLieu absent côté AN pour ce mandat).
  const senateurMandateFromAn: Depute = {
    ...mockDepute,
    id_an: 'PA999',
    mandat_type: 'senateur',
    allMandates: [
      {
        type: 'senateur',
        nom_circo: '',
        num_deptmt: '',
        num_circo: 0,
        mandat_debut: '2023-10-04',
      },
    ],
  };

  it('updates the existing active senator mandate instead of duplicating it when the AN source has a different start date', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [], // officials.slug (uniqueSlug pool)
      [], // corrections (#487)
      [existingOfficial], // officials by anId
      [
        {
          id: 'mandate-1',
          type: 'senateur',
          startDate: '2023-10-02',
          endDate: null,
          department: 'Haute-Marne',
        },
      ], // mandates: mandat actif déjà connu (venant du Sénat)
      [], // data_provenance
    ]);

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [senateurMandateFromAn]);

    expect(inserts.filter((i) => i.table === 'mandates')).toHaveLength(0);
    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).toMatchObject({
      startDate: '2023-10-04',
      department: 'Haute-Marne', // pas écrasé par la valeur vide de l'AN
    });
  });

  it('keeps the closed mandate closed when the AN source lags behind a Senate renewal', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [], // officials.slug (uniqueSlug pool)
      [], // corrections (#487)
      [existingOfficial], // officials by anId
      [
        {
          id: 'mandate-2023',
          type: 'senateur',
          startDate: '2023-10-04',
          endDate: '2026-09-30',
          department: 'Haute-Marne',
        },
        {
          id: 'mandate-2026',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
          department: 'Haute-Marne',
        },
      ], // mandates : clos par le Sénat + successeur en cours
      [], // data_provenance
    ]);

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [senateurMandateFromAn]);

    expect(inserts.filter((i) => i.table === 'mandates')).toHaveLength(0);
    const mandateUpdates = updates.filter((u) => u.table === 'mandates');
    expect(mandateUpdates).toHaveLength(1);
    expect(mandateUpdates[0].set).toMatchObject({
      startDate: '2023-10-04',
      endDate: '2026-09-30',
    });
  });

  it('inserts a new mandate when no active mandate exists yet', async () => {
    const { db, inserts } = createQueueMockDb([
      [], // officials.slug (uniqueSlug pool)
      [], // corrections (#487)
      [existingOfficial], // officials by anId
      [], // mandates par date de début
      [], // mandates: aucun mandat actif existant
      [], // data_provenance
    ]);

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [senateurMandateFromAn]);

    const mandateInsert = inserts.find((i) => i.table === 'mandates');
    expect(mandateInsert?.values).toMatchObject({
      type: 'senateur',
      startDate: '2023-10-04',
      department: null,
    });
  });

  // #759 : le mandat clos publié par le Sénat (début exact) n'est pas dupliqué
  // par l'AN quand la date de début de l'AN diffère de quelques jours.
  it('matches a closed senate term published by the Senate with a start a few days apart, without rewriting its start', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [
        {
          id: 'mandate-senat',
          type: 'senateur',
          startDate: '2017-10-04',
          endDate: '2023-10-01',
          department: 'Haute-Marne',
        },
      ],
      [],
    ]);
    const closedFromAn: Depute = {
      ...senateurMandateFromAn,
      allMandates: [
        {
          type: 'senateur',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2017-10-02',
          mandat_fin: '2023-10-01',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [closedFromAn]);

    expect(inserts.filter((i) => i.table === 'mandates')).toHaveLength(0);
    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).toMatchObject({
      startDate: '2017-10-04',
      endDate: '2023-10-01',
    });
  });

  // #759 : un intervalle vide publié par la source n'est jamais écrit.
  it('skips a source mandate whose end is not after its start', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [],
      [],
    ]);
    const emptyFromAn: Depute = {
      ...senateurMandateFromAn,
      allMandates: [
        {
          type: 'senateur',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2020-06-25',
          mandat_fin: '2020-06-25',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [emptyFromAn]);

    expect(inserts.filter((i) => i.table === 'mandates')).toHaveLength(0);
    expect(updates.filter((u) => u.table === 'mandates')).toHaveLength(0);
  });

  // #779 : l'AN publie en cours un mandat d'un élu décédé dont la base l'a ouvert :
  // il n'est pas clos à l'ingestion (signalement seulement).
  it('does not close an ongoing source mandate of a deceased official (#779)', async () => {
    const { db, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [
        {
          id: 'mandate-ouvert',
          type: 'senateur',
          startDate: '2021-07-02',
          endDate: null,
          department: 'Haute-Marne',
        },
      ],
      [],
    ]);
    const deceasedFromAn: Depute = {
      ...senateurMandateFromAn,
      death_date: '2026-09-30',
      allMandates: [
        {
          type: 'senateur',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2021-07-02',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deceasedFromAn]);

    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set.endDate).toBeNull();
  });

  // #779 : un mandat clos à la date de décès (par ingest:mandats:repair) reste
  // clos quand l'AN le republie ouvert.
  it('keeps a mandate closed at the death date closed when the source republishes it open (#779)', async () => {
    const { db, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [
        {
          id: 'mandate-clos',
          type: 'senateur',
          startDate: '2021-07-02',
          endDate: '2026-09-30',
          department: 'Haute-Marne',
        },
      ],
      [],
    ]);
    const deceasedFromAn: Depute = {
      ...senateurMandateFromAn,
      death_date: '2026-09-30',
      allMandates: [
        {
          type: 'senateur',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2021-07-02',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deceasedFromAn]);

    const mandateUpdate = updates.find((u) => u.table === 'mandates');
    expect(mandateUpdate?.set).toMatchObject({ endDate: '2026-09-30' });
  });
});

describe('upsertOfficials — propositions gouvernementales (#475)', () => {
  function makeThenable(rows: unknown[]) {
    const promise = Promise.resolve(rows);
    return Object.assign(promise, {
      limit: (n: number) => Promise.resolve(rows.slice(0, n)),
    });
  }

  /**
   * Mock à file d'attente : chaque select consomme la prochaine entrée. Les
   * insertions sont enregistrées avec leur table ; `onConflictDoNothing` est
   * supporté (l'idempotence est testée dans mandate-proposals.test.ts).
   */
  function createQueueMockDb(selectQueue: unknown[][]) {
    const DRIZZLE_NAME = Symbol.for('drizzle:Name');
    const getTableName = (table: unknown): string =>
      (table as Record<symbol, string>)[DRIZZLE_NAME] ?? 'unknown';
    let i = 0;
    const inserts: { table: string; values: Record<string, unknown> }[] = [];
    const updates: { table: string; set: Record<string, unknown> }[] = [];
    const db = {
      select: () => ({
        from: (table: unknown) => {
          if (
            (table as Record<symbol, string>)[Symbol.for('drizzle:Name')] ===
            'official_slug_redirects'
          )
            return Promise.resolve([]);
          const rows = selectQueue[i++] ?? [];
          return Object.assign(Promise.resolve(rows), {
            where: () => makeThenable(rows),
          });
        },
      }),
      insert: (table: unknown) => ({
        values: (values: Record<string, unknown>) => {
          const name = getTableName(table);
          inserts.push({ table: name, values });
          const row = { id: crypto.randomUUID(), ...values };
          const returning = () => Promise.resolve([row]);
          return {
            returning,
            onConflictDoNothing: () => ({ returning }),
            onConflictDoUpdate: () => ({ returning }),
          };
        },
      }),
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => {
          updates.push({ table: getTableName(table), set: values });
          return { where: () => Promise.resolve() };
        },
      }),
    };
    return { db, inserts, updates };
  }

  const existingOfficial = { id: 'official-gov', slug: 'roland-lescure' };
  const ministreOuvert = {
    id: 'mandate-ministre',
    type: 'ministre',
    startDate: '2025-10-13',
    endDate: null,
    department: null,
    district: 'Ministère de l’économie',
  };

  /** Élu présent dans le jeu AN, sans mandat gouvernemental dans la source. */
  const deputeSansMinistere: Depute = {
    ...mockDepute,
    id_an: 'PA721134',
    prenom: 'Roland',
    nom: 'Lescure',
    allMandates: [],
  };

  function proposalInserts(
    inserts: { table: string; values: Record<string, unknown> }[],
  ) {
    return inserts.filter((i) => i.table === 'mandate_proposals');
  }

  it('proposes closing an open government mandate absent from the source, without writing mandates', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [], // officials.slug (uniqueSlug pool)
      [], // corrections (#487)
      [existingOfficial], // officials by anId
      [ministreOuvert], // mandates de l'élu
      [], // data_provenance
    ]);

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deputeSansMinistere], {
      runDate: '2026-12-15',
    });

    expect(inserts.filter((i) => i.table === 'mandates')).toHaveLength(0);
    expect(updates.filter((u) => u.table === 'mandates')).toHaveLength(0);
    const proposals = proposalInserts(inserts);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].values).toMatchObject({
      kind: 'closure',
      mandateId: 'mandate-ministre',
      officialId: 'official-gov',
      mandateType: 'ministre',
      portfolio: 'Ministère de l’économie',
      proposedDate: '2026-12-15',
      snapshotDate: '2026-12-15',
      status: 'pending',
    });
  });

  it('neither recreates nor proposes a mandate corrected in mandate_corrections (#487)', async () => {
    const sourceMinistre = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          mandat_debut: '2025-10-13',
          mandat_fin: null,
          intitule: 'Ministère de l’économie',
          nom_circo: 0,
          num_circo: 0,
          groupe_sigle: null,
        },
      ] as unknown as Depute['allMandates'],
    } as Depute;
    const { db, inserts, updates } = createQueueMockDb([
      [], // officials.slug (uniqueSlug pool)
      [{ mandateId: 'mandate-ministre', previousType: 'ministre' }], // mandate_corrections
      [
        {
          id: 'mandate-ministre',
          officialId: 'official-gov',
          startDate: '2025-10-13',
        },
      ], // mandates corrigés
      [existingOfficial], // officials by anId
      [{ ...ministreOuvert, type: 'charge_de_mission' }], // mandates de l'élu
      [], // data_provenance
    ]);

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [sourceMinistre], {
      runDate: '2026-12-15',
    });

    expect(inserts.filter((i) => i.table === 'mandates')).toEqual([]);
    expect(updates.filter((u) => u.table === 'mandates')).toEqual([]);
    expect(proposalInserts(inserts)).toEqual([]);
  });

  it('proposes closing at the published end date instead of writing endDate on an open government mandate (B1)', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [ministreOuvert],
      [],
    ]);
    const deputeFin: Depute = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2025-10-13',
          mandat_fin: '2026-02-21',
          intitule: 'Ministre de l’économie',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deputeFin], {
      runDate: '2026-12-15',
    });

    // Le mandat reste ouvert dans mandates : la fin n'est écrite que par une validation.
    const mandateUpdates = updates.filter((u) => u.table === 'mandates');
    expect(mandateUpdates).toHaveLength(1);
    expect(mandateUpdates[0].set.endDate).toBeNull();
    const proposals = proposalInserts(inserts);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].values).toMatchObject({
      kind: 'closure',
      mandateId: 'mandate-ministre',
      proposedDate: '2026-02-21',
    });
  });

  it('keeps an open ministerial mandate protected when the source publishes an ongoing one of the same type (règle A)', async () => {
    const { db, inserts } = createQueueMockDb([
      [],
      [existingOfficial],
      [
        {
          id: 'gov-2023',
          type: 'ministre',
          startDate: '2023-01-01',
          endDate: '2024-01-01',
          department: null,
        },
        ministreOuvert,
      ],
      [],
    ]);
    const republished: Depute = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2023-01-01',
          intitule: 'Ministre',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [republished], {
      runDate: '2026-12-15',
    });

    expect(proposalInserts(inserts)).toHaveLength(0);
  });

  it('proposes reopening a mandate closed in the database when the source publishes it ongoing, without rewriting its end date', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [
        {
          id: 'mandate-closed',
          type: 'ministre',
          startDate: '2024-01-12',
          endDate: '2024-09-05',
          department: null,
          district: 'Ministère X',
        },
      ],
      [],
    ]);
    const deputeReopen: Depute = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2024-01-12',
          intitule: 'Ministre X',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deputeReopen], {
      runDate: '2026-12-15',
    });

    const proposals = proposalInserts(inserts);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].values).toMatchObject({
      kind: 'opening',
      mandateId: 'mandate-closed',
      proposedDate: null,
    });
    // La fin existante n'est pas réécrite à null ; seule la mise à jour
    // habituelle du mandat rapproché a lieu.
    const mandateUpdates = updates.filter((u) => u.table === 'mandates');
    expect(mandateUpdates).toHaveLength(1);
    expect(mandateUpdates[0].set.endDate).toBe('2024-09-05');
  });

  it('proposes nothing when the source still lists the open government mandate', async () => {
    const { db, inserts } = createQueueMockDb([
      [],
      [existingOfficial],
      [ministreOuvert],
      [],
    ]);
    const deputeMinistre: Depute = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2025-10-13',
          intitule: 'Ministre de l’économie',
        },
      ],
    };

    const { upsertOfficials } = await import('./officials.js');
    await upsertOfficials(db as never, [deputeMinistre], {
      runDate: '2026-12-15',
    });

    expect(proposalInserts(inserts)).toHaveLength(0);
  });

  it('dry-run lists closure and opening proposals from the database and writes nothing', async () => {
    const { db, inserts, updates } = createQueueMockDb([
      [{ id: 'official-gov', anId: 'PA721134' }], // officials avec anId
      [{ ...ministreOuvert, officialId: 'official-gov' }], // mandats gouvernementaux
      [], // mandate_proposals existantes
    ]);

    const { planGovernmentProposals } = await import('./officials.js');
    const plan = await planGovernmentProposals(
      db as never,
      [deputeSansMinistere],
      '2026-12-15',
    );

    expect(plan).toEqual([
      {
        kind: 'closure',
        mandateId: 'mandate-ministre',
        officialId: 'official-gov',
        anId: 'PA721134',
        mandateType: 'ministre',
        startDate: '2025-10-13',
        proposedDate: '2026-12-15',
        alreadyProposed: false,
      },
    ]);
    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });

  it.each([
    [
      'pending with the same date and reason',
      'pending',
      '2026-02-21',
      null,
      true,
    ],
    ['pending with another date', 'pending', '2026-03-01', null, false],
    [
      'pending with the same date but another reason',
      'pending',
      '2026-02-21',
      'autre motif',
      false,
    ],
    ['rejected', 'rejected', '2026-02-21', null, true],
    ['accepted', 'accepted', '2026-02-21', null, true],
  ])(
    'dry-run marks an end-date proposal as already written only when the write would change nothing (%s)',
    async (_label, status, storedDate, storedReason, expected) => {
      const reason =
        storedReason ??
        endDateProposal(
          'official-gov',
          ministreOuvert,
          '2026-02-21',
          '2026-12-15',
        ).reason;
      const { db } = createQueueMockDb([
        [{ id: 'official-gov', anId: 'PA721134' }],
        [{ ...ministreOuvert, officialId: 'official-gov' }],
        [
          {
            kind: 'closure',
            mandateId: 'mandate-ministre',
            status,
            proposedDate: storedDate,
            reason,
          },
        ],
      ]);
      const deputeFin: Depute = {
        ...deputeSansMinistere,
        allMandates: [
          {
            type: 'ministre',
            nom_circo: '',
            num_deptmt: '',
            num_circo: 0,
            mandat_debut: '2025-10-13',
            mandat_fin: '2026-02-21',
            intitule: 'Ministre de l’économie',
          },
        ],
      };
      const { planGovernmentProposals } = await import('./officials.js');
      const plan = await planGovernmentProposals(
        db as never,
        [deputeFin],
        '2026-12-15',
      );
      expect(plan).toHaveLength(1);
      expect(plan[0].alreadyProposed).toBe(expected);
    },
  );

  it('dry-run ignores an official whose anId is absent from the source', async () => {
    const { db } = createQueueMockDb([
      [
        { id: 'official-gov', anId: 'PA721134' },
        { id: 'official-absent', anId: 'PA999999' }, // absent du jeu AN
      ],
      [
        { ...ministreOuvert, officialId: 'official-gov' },
        {
          id: 'mandate-absent',
          officialId: 'official-absent',
          type: 'ministre',
          startDate: '2024-01-01',
          endDate: null,
          department: null,
        },
      ],
      [],
    ]);

    const { planGovernmentProposals } = await import('./officials.js');
    const plan = await planGovernmentProposals(
      db as never,
      [deputeSansMinistere],
      '2026-12-15',
    );

    expect(plan.map((p) => p.mandateId)).toEqual(['mandate-ministre']);
  });

  it('dry-run flags a mandate that already has a proposal, whatever its status', async () => {
    const { db } = createQueueMockDb([
      [{ id: 'official-gov', anId: 'PA721134' }],
      [{ ...ministreOuvert, officialId: 'official-gov' }],
      [{ kind: 'closure', mandateId: 'mandate-ministre' }],
    ]);

    const { planGovernmentProposals } = await import('./officials.js');
    const plan = await planGovernmentProposals(
      db as never,
      [deputeSansMinistere],
      '2026-12-15',
    );

    expect(plan).toHaveLength(1);
    expect(plan[0].alreadyProposed).toBe(true);
  });

  it('dry-run and write agree when a closed mandate of the same type drives the match', async () => {
    const closed2023 = {
      id: 'gov-2023',
      type: 'ministre',
      startDate: '2023-01-01',
      endDate: '2024-01-01',
      department: null,
    };
    const open2026 = {
      id: 'gov-2026',
      type: 'ministre',
      startDate: '2026-01-01',
      endDate: null,
      department: null,
    };
    // Source : le ministre de 2023 publié comme clos (aucun mandat en cours du
    // type). Le ministre ouvert de 2026 n'est donc pas rapproché et doit être
    // proposé en fermeture, en écriture comme en dry-run.
    const republishedClosed: Depute = {
      ...deputeSansMinistere,
      allMandates: [
        {
          type: 'ministre',
          nom_circo: '',
          num_deptmt: '',
          num_circo: 0,
          mandat_debut: '2023-01-01',
          mandat_fin: '2024-01-01',
          intitule: 'Ministre',
        },
      ],
    };

    const write = createQueueMockDb([
      [],
      [],
      [existingOfficial],
      [closed2023, open2026],
      [],
    ]);
    const { upsertOfficials, planGovernmentProposals } =
      await import('./officials.js');
    await upsertOfficials(write.db as never, [republishedClosed], {
      runDate: '2026-12-15',
    });
    const written = proposalInserts(write.inserts).map(
      (i) => i.values.mandateId,
    );
    expect(written).toEqual(['gov-2026']);

    const plan = await planGovernmentProposals(
      createQueueMockDb([
        [{ id: 'official-gov', anId: 'PA721134' }],
        [
          { ...closed2023, officialId: 'official-gov' },
          { ...open2026, officialId: 'official-gov' },
        ],
        [],
      ]).db as never,
      [republishedClosed],
      '2026-12-15',
    );
    expect(plan.map((p) => p.mandateId)).toEqual(['gov-2026']);
  });
});
