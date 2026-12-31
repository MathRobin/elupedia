/**
 * Tests des actions serveur de /gouvernement (actions.ts) sans base ni session
 * réelles : `auth`, `createDb` et `applyMandateCorrection` sont remplacés.
 * Vérifie le refus pour un non-admin, pour une session sans rôle, pour un
 * identifiant qui n'est pas un UUID, pour une sélection au-delà de 100 ids ; et
 * qu'aucune écriture ni aucune lecture de base n'a lieu dans ces cas. Vérifie
 * aussi que les erreurs techniques ne sortent pas brutes vers le client.
 * `markMandateInformationFausse` (#514) : refus (UUID, mandat introuvable, non
 * gouvernemental, clos, déjà erroné, déjà corrigé), écriture avec l'email
 * normalisé, jeu de données demandé si la provenance manque, revalidation.
 * Lien source obligatoire pour toute « information fausse » (#513) : action
 * unitaire, modale et action groupée refusent sans lien, avant toute lecture.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const dbCalls: string[] = [];
  // Double de base : toute lecture ou écriture est comptée.
  function chain(result?: unknown): unknown {
    return new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            return result === undefined
              ? undefined
              : (resolve: (v: unknown) => void) => resolve(result);
          }
          return () => chain(result);
        },
      },
    );
  }
  const db = {
    select: () => {
      dbCalls.push('select');
      return chain(state.selectResult);
    },
    update: () => {
      dbCalls.push('update');
      return chain();
    },
    insert: () => {
      dbCalls.push('insert');
      return chain();
    },
    batch: (queries: unknown[]) => {
      dbCalls.push('batch');
      state.batched.push(...queries);
      return state.batchError
        ? Promise.reject(state.batchError)
        : Promise.resolve([]);
    },
  };
  const state = {
    batched: [] as unknown[],
    batchError: null as Error | null,
    session: null as unknown,
    /** Lignes renvoyées par toute lecture ; undefined : proxy sans résultat. */
    selectResult: undefined as unknown[] | undefined,
    revalidated: [] as string[],
    dbCalls,
    db,
    updateEdit: vi.fn(async (_db: unknown, _input: unknown) => {
      void _db;
      void _input;
    }),
    apply: vi.fn(async (_db: unknown, _input: unknown) => {
      void _db;
      void _input;
    }),
  };
  return state;
});

vi.mock('@/lib/auth', () => ({
  auth: async () => state.session,
}));

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path);
  },
}));

vi.mock('@elupedia/ingest/src/upsert/mandate-corrections.js', () => ({
  applyMandateCorrection: (db: unknown, input: unknown) =>
    state.apply(db, input),
  updateMissionValideeDecision: (db: unknown, input: unknown) =>
    state.updateEdit(db, input),
}));

vi.mock('@elupedia/shared', () => ({
  createDb: () => state.db,
  GOVERNMENT_MANDATE_TYPES: new Set([
    'premier_ministre',
    'ministre',
    'secretaire_etat',
  ]),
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
    missionSubject: 'missionSubject',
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
  markMandateInformationFausse,
  setMandateDecreeUrl,
  updateMissionValidee,
} from './actions';

const UUID_A = '11111111-2222-4333-8444-555555555555';
const SRC = 'https://www.info.gouv.fr/gouvernement';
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
  state.selectResult = undefined;
  state.revalidated.length = 0;
  state.dbCalls.length = 0;
  state.batched.length = 0;
  state.batchError = null;
  state.apply.mockClear();
  state.apply.mockImplementation(async () => undefined);
  state.updateEdit.mockClear();
  state.updateEdit.mockImplementation(async () => undefined);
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

      const decree = await setMandateDecreeUrl({
        mandateId: UUID_A,
        decreeUrl: 'https://www.legifrance.gouv.fr/jorf',
      });
      expect(decree.ok).toBe(false);
      expect(decree.message).toContain('accès réservé');

      const batch = await markInformationFausse([UUID_A], SRC);
      expect(batch.ok).toBe(false);

      const single = await markMandateInformationFausse({
        mandateId: UUID_A,
        sourceUrl: SRC,
      });
      expect(single.ok).toBe(false);
      expect(single.message).toContain('accès réservé');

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
    const r = await markInformationFausse(uuidList(101), SRC);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('100');
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('markInformationFausse refuse toute la sélection si un seul id est invalide', async () => {
    const r = await markInformationFausse([UUID_A, 'pas-un-uuid'], SRC);
    expect(r.ok).toBe(false);
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('markInformationFausse refuse une sélection vide', async () => {
    const r = await markInformationFausse([], SRC);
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
    const r = await markInformationFausse([UUID_A, UUID_B], SRC);
    expect(r.ok).toBe(false);
    expect(r.report?.succeeded).toBe(1);
    expect(r.report?.failures).toHaveLength(1);
    expect(r.report?.failures[0].message).toContain('provenance absente');
    expect(r.report?.failures[0].message).not.toContain(UUID_B);
    expect(state.apply).toHaveBeenCalledTimes(2);
    const first = state.apply.mock.calls[0][1] as Record<string, unknown>;
    expect(first.decision).toBe('information_fausse');
    expect(first.decidedBy).toBe('admin@exemple.test');
    expect(first.sourceUrl).toBe(SRC);
  });

  it('refuse toute la sélection sans lien source, et dit quoi fournir (#513)', async () => {
    for (const url of ['', '   ', 'ftp://exemple.test/a', 'www.info.gouv.fr']) {
      const r = await markInformationFausse([UUID_A, UUID_B], url);
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/lien source/);
    }
    const none = await markInformationFausse([UUID_A], '');
    expect(none.message).toContain('liste officielle du Gouvernement');
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('ne fait pas fuir une erreur technique brute vers le client', async () => {
    state.apply.mockImplementation(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.1:5432 admin@exemple.test');
    });
    const r = await markInformationFausse([UUID_A], SRC);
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
      sourceUrl: SRC,
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Erreur technique');
    expect(r.message).not.toContain('relation');
  });

  it('refuse information_fausse sans lien source, avant toute écriture (#513)', async () => {
    const r = await decideMission({
      mandateId: UUID_A,
      decision: 'information_fausse',
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('lien source');
    expect(state.apply).not.toHaveBeenCalled();
  });
});

describe('« Information fausse » sur un mandat gouvernemental en cours (#514)', () => {
  const OFFICIAL = '99999999-8888-4777-8666-555555555555';

  function mandate(over: Partial<Record<string, unknown>> = {}) {
    return {
      officialId: OFFICIAL,
      type: 'ministre',
      endDate: null,
      erroneous: false,
      ...over,
    };
  }

  beforeEach(() => {
    state.session = adminSession('Admin@Exemple.test');
  });

  it('refuse un identifiant qui n’est pas un UUID, sans lecture', async () => {
    const r = await markMandateInformationFausse({
      mandateId: 'abc',
      sourceUrl: SRC,
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('identifiant');
    expect(state.dbCalls).toEqual([]);
    expect(state.apply).not.toHaveBeenCalled();
  });

  it('refuse une date de récupération invalide avant toute lecture', async () => {
    const r = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
      datasetFetchedAt: '31/12/2026',
    });
    expect(r.ok).toBe(false);
    expect(state.dbCalls).toEqual([]);
  });

  it('refuse sans lien source, avant toute lecture (#513)', async () => {
    for (const sourceUrl of ['', '   ', 'ftp://exemple.test/a']) {
      const r = await markMandateInformationFausse({
        mandateId: UUID_A,
        sourceUrl,
      });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/lien source/);
    }
    const none = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: '',
    });
    expect(none.message).toContain('URL http(s) publique');
    expect(state.dbCalls).toEqual([]);
    expect(state.apply).not.toHaveBeenCalled();
  });

  it('refuse un mandat introuvable', async () => {
    state.selectResult = [];
    const r = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('introuvable');
    expect(state.apply).not.toHaveBeenCalled();
  });

  it('refuse un mandat non gouvernemental, clos ou déjà erroné', async () => {
    for (const over of [
      { type: 'depute' },
      { type: 'charge_de_mission' },
      { endDate: '2024-09-21' },
      { erroneous: true },
    ]) {
      state.selectResult = [mandate(over)];
      const r = await markMandateInformationFausse({
        mandateId: UUID_A,
        sourceUrl: SRC,
      });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/mandat/);
      expect(r.message).not.toContain('Erreur technique');
    }
    expect(state.apply).not.toHaveBeenCalled();
    expect(state.revalidated).toEqual([]);
  });

  it('applique information_fausse avec l’email normalisé et la note, puis revalide', async () => {
    state.selectResult = [mandate()];
    const r = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: `  ${SRC}  `,
      note: '  jamais ministre  ',
    });
    expect(r.ok).toBe(true);
    expect(state.apply).toHaveBeenCalledTimes(1);
    const input = state.apply.mock.calls[0][1] as Record<string, unknown>;
    expect(input).toMatchObject({
      mandateId: UUID_A,
      decision: 'information_fausse',
      note: 'jamais ministre',
      sourceUrl: SRC,
      decidedBy: 'admin@exemple.test',
    });
    expect(state.revalidated).toEqual(['/gouvernement', `/elus/${OFFICIAL}`]);
  });

  it('accepte aussi un Premier ministre et un secrétaire d’État, note absente', async () => {
    for (const type of ['premier_ministre', 'secretaire_etat']) {
      state.selectResult = [mandate({ type })];
      const r = await markMandateInformationFausse({
        mandateId: UUID_A,
        sourceUrl: SRC,
      });
      expect(r.ok).toBe(true);
    }
    const input = state.apply.mock.calls[1][1] as Record<string, unknown>;
    expect(input.note).toBeUndefined();
  });

  it('demande le jeu de données quand la provenance manque', async () => {
    state.selectResult = [mandate()];
    state.apply.mockImplementation(async () => {
      throw new Error(
        'provenance absente : renseigner datasetName et datasetFetchedAt',
      );
    });
    const r = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
    });
    expect(r.ok).toBe(false);
    expect(r.needsDataset).toBe(true);
    expect(state.revalidated).toEqual([]);
  });

  it('transmet le jeu de données saisi', async () => {
    state.selectResult = [mandate()];
    await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
      datasetName: ' AMO30 ',
      datasetFetchedAt: '2026-12-14',
    });
    const input = state.apply.mock.calls[0][1] as Record<string, unknown>;
    expect(input).toMatchObject({
      datasetName: 'AMO30',
      datasetFetchedAt: '2026-12-14',
    });
  });

  it('un mandat déjà corrigé ressort en message métier, sans fuite technique', async () => {
    state.selectResult = [mandate()];
    state.apply.mockImplementation(async () => {
      throw new Error(`mandat déjà corrigé : ${UUID_A}`);
    });
    const r = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('déjà corrigé');
    expect(r.message).not.toContain(UUID_A);

    state.apply.mockImplementation(async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.1:5432');
    });
    const r2 = await markMandateInformationFausse({
      mandateId: UUID_A,
      sourceUrl: SRC,
    });
    expect(r2.message).toContain('Erreur technique');
    expect(r2.message).not.toContain('10.0.0.1');
  });
});

describe('objet de la mission à la validation (#546)', () => {
  beforeEach(() => {
    state.session = adminSession();
  });

  it('transmet l’objet recopié pour mission_validee, sans espaces de bord', async () => {
    const r = await decideMission({
      mandateId: UUID_A,
      decision: 'mission_validee',
      missionSubject: '  la défense de la laïcité ',
    });
    expect(r.ok).toBe(true);
    expect(state.apply).toHaveBeenCalledTimes(1);
    expect(state.apply.mock.calls[0][1]).toMatchObject({
      decision: 'mission_validee',
      missionSubject: '  la défense de la laïcité ',
    });
  });

  it('refuse un objet sur une autre décision, avant toute écriture', async () => {
    const r = await decideMission({
      mandateId: UUID_A,
      decision: 'information_fausse',
      sourceUrl: SRC,
      missionSubject: 'la laïcité',
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Mission validée');
    expect(state.apply).not.toHaveBeenCalled();
  });

  it('refuse un objet de plus de 500 caractères, avant toute écriture', async () => {
    const r = await decideMission({
      mandateId: UUID_A,
      decision: 'mission_validee',
      missionSubject: 'a'.repeat(501),
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('500 caractères');
    expect(state.apply).not.toHaveBeenCalled();
  });
});

describe('modification d’un objet « Mission validée » (#546)', () => {
  it('refuse sans session admin, sans aucune lecture ni écriture', async () => {
    state.session = { user: { role: 'moderateur', email: 'm@example.test' } };
    const r = await updateMissionValidee({
      mandateId: UUID_A,
      missionSubject: 'la laïcité',
      sourceUrl: '',
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('accès réservé');
    expect(state.updateEdit).not.toHaveBeenCalled();
    expect(state.dbCalls).toEqual([]);
  });

  it('refuse un identifiant qui n’est pas un UUID', async () => {
    state.session = adminSession();
    const r = await updateMissionValidee({
      mandateId: 'pas-un-uuid',
      missionSubject: 'x',
      sourceUrl: '',
    });
    expect(r.ok).toBe(false);
    expect(state.updateEdit).not.toHaveBeenCalled();
  });

  it('refuse un lien non http(s) et un objet trop long', async () => {
    state.session = adminSession();
    const bad = await updateMissionValidee({
      mandateId: UUID_A,
      missionSubject: 'x',
      sourceUrl: 'javascript:alert(1)',
    });
    expect(bad.ok).toBe(false);
    const long = await updateMissionValidee({
      mandateId: UUID_A,
      missionSubject: 'a'.repeat(501),
      sourceUrl: '',
    });
    expect(long.ok).toBe(false);
    expect(state.updateEdit).not.toHaveBeenCalled();
  });

  it('écrit avec l’email normalisé, valeurs vides converties en null, puis revalide', async () => {
    state.session = adminSession();
    const r = await updateMissionValidee({
      mandateId: UUID_A,
      missionSubject: '  ',
      sourceUrl: ' https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000001 ',
    });
    expect(r.ok).toBe(true);
    expect(state.updateEdit.mock.calls[0][1]).toEqual({
      mandateId: UUID_A,
      missionSubject: null,
      sourceUrl: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000001',
      updatedBy: 'admin@exemple.test',
    });
    expect(state.revalidated).toContain('/gouvernement');
  });

  it('ne fait pas fuir une erreur technique de la base', async () => {
    state.session = adminSession();
    state.updateEdit.mockImplementation(async () => {
      throw new Error('relation "mandate_corrections" does not exist');
    });
    const r = await updateMissionValidee({
      mandateId: UUID_A,
      missionSubject: 'x',
      sourceUrl: '',
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Erreur technique');
    expect(r.message).not.toContain('relation');
  });
});

describe('setMandateDecreeUrl (#538)', () => {
  const URL_OK = 'https://www.legifrance.gouv.fr/jorf/id/X';

  function mandate(over: Record<string, unknown> = {}) {
    return [
      {
        officialId: UUID_B,
        type: 'ministre',
        erroneous: false,
        decreeUrl: null,
        ...over,
      },
    ];
  }

  beforeEach(() => {
    state.session = adminSession();
    state.selectResult = mandate();
  });

  const save = (decreeUrl: string, mandateId = UUID_A) =>
    setMandateDecreeUrl({ mandateId, decreeUrl });

  it('writes the trimmed value and its trace in one batch', async () => {
    const result = await save(`  ${URL_OK} `);
    expect(result).toEqual({
      ok: true,
      message: 'Décret enregistré.',
      decreeUrl: URL_OK,
    });
    expect(state.dbCalls).toEqual(['select', 'update', 'insert', 'batch']);
    expect(state.batched).toHaveLength(2);
    expect(state.revalidated).toEqual(['/gouvernement', `/elus/${UUID_B}`]);
  });

  it('removes the value with null, never an empty string', async () => {
    state.selectResult = mandate({ decreeUrl: URL_OK });
    const result = await save('   ');
    expect(result).toEqual({
      ok: true,
      message: 'Décret retiré.',
      decreeUrl: null,
    });
    expect(state.dbCalls).toContain('batch');
  });

  it('writes nothing when the value does not change', async () => {
    const result = await save('');
    expect(result.ok).toBe(true);
    expect(state.dbCalls).toEqual(['select']);
  });

  it('accepts the decree of a government mandate that has ended (lot 3)', async () => {
    state.selectResult = mandate({ endDate: '2024-09-21' });
    const result = await save(URL_OK);
    expect(result).toEqual({
      ok: true,
      message: 'Décret enregistré.',
      decreeUrl: URL_OK,
    });
    expect(state.dbCalls).toContain('batch');
  });

  it.each([
    ['an invalid id', URL_OK, 'abc'],
    ['another host', 'https://example.org/x', UUID_A],
    ['a non ASCII character', `${URL_OK}\ufeffa`, UUID_A],
  ])('refuses %s before any read', async (_label, url, id) => {
    const result = await save(url, id);
    expect(result.ok).toBe(false);
    expect(state.dbCalls).toEqual([]);
  });

  it.each([
    ['an unknown mandate', []],
    ['a non government mandate', mandate({ type: 'depute' })],
    ['an erroneous mandate', mandate({ erroneous: true })],
  ])('refuses %s without writing', async (_label, rows) => {
    state.selectResult = rows;
    const result = await save(URL_OK);
    expect(result.ok).toBe(false);
    expect(state.dbCalls).toEqual(['select']);
  });

  it('turns a constraint error into a readable message', async () => {
    state.batchError = new Error('Failed query', {
      cause: new Error('violates check constraint "mandates_decree_url_check"'),
    });
    const result = await save(URL_OK);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('la base refuse ce lien');
  });

  it('hides any other database error', async () => {
    state.batchError = new Error('column "decree_url" does not exist');
    const result = await save(URL_OK);
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('decree_url');
    expect(result.message).toContain('Erreur technique');
  });
});

describe('listGovernmentMandates : en cours et terminés (#538, lot 3)', () => {
  it('renvoie les mandats en cours et terminés, fin nulle pour un mandat en cours', async () => {
    state.session = adminSession();
    state.selectResult = [
      {
        mandateId: UUID_A,
        officialId: UUID_B,
        firstName: 'Camille',
        lastName: 'Exemple',
        slug: 'camille-exemple',
        type: 'ministre',
        district: 'Portefeuille fictif',
        startDate: '2022-05-20',
        endDate: null,
        source: null,
        decreeUrl: null,
      },
      {
        mandateId: UUID_B,
        officialId: UUID_A,
        firstName: 'Dana',
        lastName: 'Fictive',
        slug: 'dana-fictive',
        type: 'secretaire_etat',
        district: null,
        startDate: '2017-05-17',
        endDate: '2020-07-03',
        source: 'Source fictive',
        decreeUrl: 'https://www.legifrance.gouv.fr/jorf/id/X',
      },
    ];
    const r = await listGovernmentMandates();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.map((m) => [m.endDate, m.decreeUrl !== null])).toEqual([
      [null, false],
      ['2020-07-03', true],
    ]);
  });
});
