/**
 * Tests des actions serveur de /gouvernement (actions.ts) sans base ni session
 * réelles : `auth`, `createDb` et `applyMandateCorrection` sont remplacés.
 * Vérifie le refus pour un non-admin, pour une session sans rôle, pour un
 * identifiant qui n'est pas un UUID, pour une sélection au-delà de 100 ids ; et
 * qu'aucune écriture ni aucune lecture de base n'a lieu dans ces cas. Vérifie
 * aussi que les erreurs techniques ne sortent pas brutes vers le client.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const dbCalls: string[] = [];
  // Double de base : toute lecture ou écriture est comptée.
  function chain(): unknown {
    return new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') return undefined;
          return () => chain();
        },
      },
    );
  }
  const db = {
    select: () => {
      dbCalls.push('select');
      return chain();
    },
    update: () => {
      dbCalls.push('update');
      return chain();
    },
    insert: () => {
      dbCalls.push('insert');
      return chain();
    },
    batch: () => {
      dbCalls.push('batch');
      return Promise.resolve([]);
    },
  };
  return {
    session: null as unknown,
    dbCalls,
    db,
    apply: vi.fn(async (_db: unknown, _input: unknown) => {
      void _db;
      void _input;
    }),
  };
});

vi.mock('@/lib/auth', () => ({
  auth: async () => state.session,
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

vi.mock('@elupedia/ingest/src/upsert/mandate-corrections.js', () => ({
  applyMandateCorrection: (db: unknown, input: unknown) =>
    state.apply(db, input),
}));

vi.mock('@elupedia/shared', () => ({
  createDb: () => state.db,
  GOVERNMENT_MANDATE_TYPES: ['premier_ministre', 'ministre', 'secretaire_etat'],
  dataProvenance: {
    sourceName: 'sourceName',
    sourceTable: 'sourceTable',
    sourceRecordId: 'sourceRecordId',
    fetchedAt: 'fetchedAt',
  },
  mandateCorrections: {
    mandateId: 'mandateId',
    decision: 'decision',
    endDate: 'endDate',
    sourceUrl: 'sourceUrl',
    note: 'note',
    decidedBy: 'decidedBy',
    decidedAt: 'decidedAt',
    datasetName: 'datasetName',
    datasetFetchedAt: 'datasetFetchedAt',
  },
  mandateProposals: {
    id: 'id',
    kind: 'kind',
    status: 'status',
    mandateId: 'mandateId',
    officialId: 'officialId',
    proposedDate: 'proposedDate',
    snapshotDate: 'snapshotDate',
    mandateType: 'mandateType',
    portfolio: 'portfolio',
    reason: 'reason',
    source: 'source',
    dataset: 'dataset',
    updatedAt: 'updatedAt',
    decidedBy: 'decidedBy',
    decidedAt: 'decidedAt',
  },
  mandates: {
    id: 'id',
    officialId: 'officialId',
    type: 'type',
    district: 'district',
    startDate: 'startDate',
    endDate: 'endDate',
    erroneous: 'erroneous',
    updatedAt: 'updatedAt',
  },
  officials: {
    id: 'id',
    anId: 'anId',
    firstName: 'firstName',
    lastName: 'lastName',
    slug: 'slug',
    full: 'full',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: (...c: unknown[]) => ({ op: 'and', c }),
  or: (...c: unknown[]) => ({ op: 'or', c }),
  asc: (c: unknown) => ({ op: 'asc', c }),
  eq: (c: unknown, v: unknown) => ({ op: 'eq', c, v }),
  ne: (c: unknown, v: unknown) => ({ op: 'ne', c, v }),
  inArray: (c: unknown, v: unknown) => ({ op: 'inArray', c, v }),
  isNull: (c: unknown) => ({ op: 'isNull', c }),
  isNotNull: (c: unknown) => ({ op: 'isNotNull', c }),
  sql: () => ({ op: 'sql' }),
}));

import {
  decideMission,
  decideProposal,
  listGovernmentMandates,
  listMissionRows,
  listPendingProposals,
  markInformationFausse,
} from './actions';

const UUID_A = '11111111-2222-4333-8444-555555555555';
const UUID_B = '66666666-7777-4888-8999-aaaaaaaaaaaa';

function adminSession(email = 'Admin@Exemple.test') {
  return { user: { role: 'admin', email } };
}

function uuidList(n: number): string[] {
  return Array.from(
    { length: n },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );
}

beforeEach(() => {
  state.session = null;
  state.dbCalls.length = 0;
  state.apply.mockClear();
  state.apply.mockImplementation(async () => undefined);
});

describe('refus d’accès : aucune lecture ni écriture', () => {
  const nonAdmins: [string, unknown][] = [
    ['session absente', null],
    [
      'rôle moderator',
      { user: { role: 'moderator', email: 'm@exemple.test' } },
    ],
    ['rôle absent', { user: { email: 'x@exemple.test' } }],
    ['admin sans email', { user: { role: 'admin' } }],
  ];

  for (const [label, session] of nonAdmins) {
    it(`${label} : chaque action refuse proprement`, async () => {
      state.session = session;

      const gov = await listGovernmentMandates();
      expect(gov.ok).toBe(false);
      const pending = await listPendingProposals();
      expect(pending.ok).toBe(false);
      const missions = await listMissionRows({
        decision: 'toutes',
        search: '',
        page: 1,
        pageSize: 25,
      });
      expect(missions.ok).toBe(false);

      const proposal = await decideProposal(UUID_A, 'accept');
      expect(proposal.ok).toBe(false);
      expect(proposal.message).toContain('accès réservé');

      const mission = await decideMission({
        mandateId: UUID_A,
        decision: 'mission_validee',
      });
      expect(mission.ok).toBe(false);

      const batch = await markInformationFausse([UUID_A]);
      expect(batch.ok).toBe(false);

      expect(state.apply).not.toHaveBeenCalled();
      expect(state.dbCalls).toEqual([]);
    });
  }
});

describe('identifiants : contrôle avant toute écriture', () => {
  beforeEach(() => {
    state.session = adminSession();
  });

  it('decideProposal refuse un identifiant qui n’est pas un UUID', async () => {
    const r = await decideProposal('abc', 'accept');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('identifiant');
    expect(state.dbCalls).toEqual([]);
  });

  it('decideMission refuse un mandateId qui n’est pas un UUID', async () => {
    const r = await decideMission({
      mandateId: "1'; drop table mandates; --",
      decision: 'information_fausse',
    });
    expect(r.ok).toBe(false);
    expect(state.apply).not.toHaveBeenCalled();
  });

  it('markInformationFausse refuse une sélection au-delà de 100 ids', async () => {
    const r = await markInformationFausse(uuidList(101));
    expect(r.ok).toBe(false);
    expect(r.message).toContain('100');
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('markInformationFausse refuse toute la sélection si un seul id est invalide', async () => {
    const r = await markInformationFausse([UUID_A, 'pas-un-uuid']);
    expect(r.ok).toBe(false);
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('markInformationFausse refuse une sélection vide', async () => {
    const r = await markInformationFausse([]);
    expect(r.ok).toBe(false);
    expect(state.apply).not.toHaveBeenCalled();
  });
});

describe('action groupée : rapport par ligne', () => {
  beforeEach(() => {
    state.session = adminSession('Admin@Exemple.test');
  });

  it('applique chaque ligne avec l’email normalisé et rapporte les échecs', async () => {
    state.apply.mockImplementation(async (_db: unknown, input: unknown) => {
      if ((input as { mandateId: string }).mandateId === UUID_B) {
        throw new Error(
          `provenance absente : renseigner datasetName (${UUID_B})`,
        );
      }
    });
    const r = await markInformationFausse([UUID_A, UUID_B]);
    expect(r.ok).toBe(false);
    expect(r.report?.succeeded).toBe(1);
    expect(r.report?.failures).toHaveLength(1);
    expect(r.report?.failures[0].message).toContain('provenance absente');
    expect(r.report?.failures[0].message).not.toContain(UUID_B);
    expect(state.apply).toHaveBeenCalledTimes(2);
    const first = state.apply.mock.calls[0][1] as Record<string, unknown>;
    expect(first.decision).toBe('information_fausse');
    expect(first.decidedBy).toBe('admin@exemple.test');
  });

  it('ne fait pas fuir une erreur technique brute vers le client', async () => {
    state.apply.mockImplementation(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.1:5432 admin@exemple.test');
    });
    const r = await markInformationFausse([UUID_A]);
    expect(r.report?.failures[0].message).toContain('Erreur technique');
    expect(JSON.stringify(r)).not.toContain('10.0.0.1');
    expect(JSON.stringify(r)).not.toContain('admin@exemple.test');
  });
});

describe('décision unitaire', () => {
  beforeEach(() => {
    state.session = adminSession();
  });

  it('ne fait pas fuir une erreur technique de la base', async () => {
    state.apply.mockImplementation(async () => {
      throw new Error('relation "mandate_corrections" does not exist');
    });
    const r = await decideMission({
      mandateId: UUID_A,
      decision: 'information_fausse',
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Erreur technique');
    expect(r.message).not.toContain('relation');
  });
});
