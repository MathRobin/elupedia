/**
 * Tests de decideMandateProposal (proposals.ts) sans base réelle : une base
 * en mémoire réduite aux opérations utilisées (select, update, batch) et aux
 * opérateurs drizzle (eq, ne, isNull, isNotNull, and). Vérifie les effets sur
 * `mandates` et `mandate_proposals`, les refus (déjà décidée, mandat erroné ou
 * traité, mandat déjà clos ou déjà ouvert, autre mandat du même type en cours)
 * et la trace de la décision (auteur, date).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  type Cond =
    | { op: 'eq'; col: string; value: unknown }
    | { op: 'ne'; col: string; value: unknown }
    | { op: 'isNull'; col: string }
    | { op: 'isNotNull'; col: string }
    | { op: 'acceptedHere'; id: string; at: string }
    | { op: 'and'; conds: Cond[] };

  const tables: Record<string, Row[]> = {
    proposals: [],
    mandates: [],
    corrections: [],
  };
  // Simule une autre décision entre la lecture et l'écriture (une fois).
  const hooks: {
    afterProposalRead: (() => void) | null;
    betweenBatchStatements: (() => void) | null;
  } = {
    afterProposalRead: null,
    betweenBatchStatements: null,
  };

  function matches(row: Row, cond: Cond | undefined): boolean {
    if (!cond) return true;
    switch (cond.op) {
      case 'eq':
        return row[cond.col] === cond.value;
      case 'ne':
        return row[cond.col] !== cond.value;
      case 'isNull':
        return row[cond.col] === null || row[cond.col] === undefined;
      case 'isNotNull':
        return row[cond.col] !== null && row[cond.col] !== undefined;
      case 'acceptedHere':
        return tables.proposals.some(
          (p) =>
            p.id === cond.id &&
            p.status === 'accepted' &&
            (p.decidedAt as Date | null)?.toISOString() === cond.at,
        );
      case 'and':
        return cond.conds.every((c) => matches(row, c));
    }
  }

  function select() {
    return {
      from(table: { __table: string }) {
        return {
          where(cond?: Cond) {
            const found = () => {
              const rows = tables[table.__table]
                .filter((r) => matches(r, cond))
                .map((r) => ({ ...r }));
              if (table.__table === 'proposals' && hooks.afterProposalRead) {
                const hook = hooks.afterProposalRead;
                hooks.afterProposalRead = null;
                hook();
              }
              return rows;
            };
            return {
              limit: async (n: number) => found().slice(0, n),
              then: (resolve: (v: Row[]) => void) => resolve(found()),
            };
          },
        };
      },
    };
  }

  function update(table: { __table: string }) {
    return {
      set(values: Row) {
        return {
          where(cond: Cond) {
            // Exécution différée : seule l'attente (await) applique l'écriture.
            const run = () => {
              const touched: Row[] = [];
              for (const r of tables[table.__table]) {
                if (matches(r, cond)) {
                  Object.assign(r, values);
                  touched.push({ ...r });
                }
              }
              return touched;
            };
            return {
              then(resolve: (v: unknown) => void) {
                resolve(run());
              },
              returning() {
                return {
                  then(resolve: (v: Row[]) => void) {
                    resolve(run());
                  },
                };
              },
            };
          },
        };
      },
    };
  }

  const db = {
    select,
    update,
    batch: async (queries: PromiseLike<unknown>[]) => {
      const out: unknown[] = [];
      for (const [i, q] of queries.entries()) {
        out.push(await q);
        // Hook entre le 1er et le 2e statement : une décision « concurrente ».
        if (i === 0 && hooks.betweenBatchStatements) {
          const hook = hooks.betweenBatchStatements;
          hooks.betweenBatchStatements = null;
          hook();
        }
      }
      return out;
    },
  };

  return { tables, db, hooks };
});

vi.mock('drizzle-orm', () => ({
  eq: (col: string, value: unknown) => ({ op: 'eq', col, value }),
  ne: (col: string, value: unknown) => ({ op: 'ne', col, value }),
  isNull: (col: string) => ({ op: 'isNull', col }),
  isNotNull: (col: string) => ({ op: 'isNotNull', col }),
  and: (...conds: unknown[]) => ({ op: 'and', conds }),
  // Seul usage de `sql` : la garde « proposition acceptée par cet appel » (id, decided_at).
  sql: (_strings: TemplateStringsArray, id: string, at: string) => ({
    op: 'acceptedHere',
    id,
    at,
  }),
}));

vi.mock('@elupedia/shared', () => ({
  mandateProposals: {
    __table: 'proposals',
    id: 'id',
    kind: 'kind',
    mandateId: 'mandateId',
    status: 'status',
    proposedDate: 'proposedDate',
    snapshotDate: 'snapshotDate',
    decidedBy: 'decidedBy',
    decidedAt: 'decidedAt',
    updatedAt: 'updatedAt',
  },
  mandates: {
    __table: 'mandates',
    id: 'id',
    officialId: 'officialId',
    type: 'type',
    startDate: 'startDate',
    endDate: 'endDate',
    erroneous: 'erroneous',
    updatedAt: 'updatedAt',
  },
  mandateCorrections: {
    __table: 'corrections',
    id: 'id',
    mandateId: 'mandateId',
  },
}));

import { decideMandateProposal } from './proposals';

const DECIDED_AT = new Date('2026-12-16T09:00:00.000Z');

function proposal(overrides: Record<string, unknown>) {
  return {
    id: 'p1',
    kind: 'closure',
    mandateId: 'm1',
    officialId: 'o1',
    status: 'pending',
    proposedDate: '2026-11-30',
    snapshotDate: '2026-12-01',
    decidedBy: null,
    decidedAt: null,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

function mandate(overrides: Record<string, unknown>) {
  return {
    id: 'm1',
    officialId: 'o1',
    type: 'ministre',
    startDate: '2024-05-01',
    endDate: null,
    erroneous: false,
    updatedAt: new Date('2025-01-01T00:00:00Z'),
    ...overrides,
  };
}

function seed(
  proposals: Record<string, unknown>[],
  mandates: Record<string, unknown>[],
  corrections: Record<string, unknown>[] = [],
) {
  store.tables.proposals = proposals;
  store.tables.mandates = mandates;
  store.tables.corrections = corrections;
}

const db = store.db as unknown as Parameters<typeof decideMandateProposal>[0];

function get(table: 'proposals' | 'mandates', id: string) {
  return store.tables[table].find((r) => r.id === id)!;
}

describe('decideMandateProposal', () => {
  beforeEach(() => {
    seed([], []);
  });

  it('valide une fermeture : fin du mandat à la date proposée, auteur et date tracés', async () => {
    seed([proposal({})], [mandate({})]);
    const message = await decideMandateProposal(db, {
      proposalId: 'p1',
      decision: 'accept',
      decidedBy: '  admin@exemple.test ',
      decidedAt: DECIDED_AT,
    });
    expect(message).toContain('2026-11-30');
    expect(get('mandates', 'm1').endDate).toBe('2026-11-30');
    const p = get('proposals', 'p1');
    expect(p.status).toBe('accepted');
    expect(p.decidedBy).toBe('admin@exemple.test');
    expect(p.decidedAt).toBe(DECIDED_AT);
  });

  it('utilise la date du snapshot quand la date proposée est vide', async () => {
    seed([proposal({ proposedDate: null })], [mandate({})]);
    await decideMandateProposal(db, {
      proposalId: 'p1',
      decision: 'accept',
      decidedBy: 'admin@exemple.test',
    });
    expect(get('mandates', 'm1').endDate).toBe('2026-12-01');
  });

  it('valide une réouverture : le mandat clos redevient en cours', async () => {
    seed(
      [proposal({ id: 'p2', kind: 'opening', proposedDate: null })],
      [mandate({ endDate: '2025-03-01' })],
    );
    const message = await decideMandateProposal(db, {
      proposalId: 'p2',
      decision: 'accept',
      decidedBy: 'admin@exemple.test',
      decidedAt: DECIDED_AT,
    });
    expect(message).toContain('Réouverture');
    expect(get('mandates', 'm1').endDate).toBeNull();
    expect(get('proposals', 'p2').status).toBe('accepted');
  });

  it('refuse une réouverture si un autre mandat du même type est déjà en cours', async () => {
    seed(
      [proposal({ id: 'p2', kind: 'opening', proposedDate: null })],
      [
        mandate({ endDate: '2025-03-01' }),
        mandate({ id: 'm2', startDate: '2025-04-01', endDate: null }),
      ],
    );
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p2',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('autre mandat de ce type est déjà en cours');
    expect(get('mandates', 'm1').endDate).toBe('2025-03-01');
    expect(get('proposals', 'p2').status).toBe('pending');
  });

  it('refuse une réouverture d’un mandat déjà en cours', async () => {
    seed(
      [proposal({ id: 'p2', kind: 'opening', proposedDate: null })],
      [mandate({})],
    );
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p2',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('mandat déjà en cours');
  });

  it('refuse une fermeture d’un mandat déjà clos, sans rien écrire', async () => {
    seed([proposal({})], [mandate({ endDate: '2025-03-01' })]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('mandat déjà clos (fin 2025-03-01)');
    expect(get('mandates', 'm1').endDate).toBe('2025-03-01');
    expect(get('proposals', 'p1').status).toBe('pending');
  });

  it('refuse une fin antérieure au début du mandat', async () => {
    seed([proposal({ proposedDate: '2024-01-01' })], [mandate({})]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('précède le début');
  });

  it('refuse une proposition déjà décidée, sans seconde écriture', async () => {
    seed([proposal({ status: 'rejected' })], [mandate({})]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('proposition déjà décidée (refusée)');
    expect(get('mandates', 'm1').endDate).toBeNull();
  });

  it('refuse de décider une proposition inconnue', async () => {
    seed([], [mandate({})]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'absente',
        decision: 'reject',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('proposition introuvable');
  });

  it('refuse sans toucher au mandat et conserve la ligne', async () => {
    seed([proposal({})], [mandate({})]);
    const message = await decideMandateProposal(db, {
      proposalId: 'p1',
      decision: 'reject',
      decidedBy: 'admin@exemple.test',
      decidedAt: DECIDED_AT,
    });
    expect(message).toContain('refusée');
    expect(store.tables.proposals).toHaveLength(1);
    expect(get('mandates', 'm1').endDate).toBeNull();
    const p = get('proposals', 'p1');
    expect(p.status).toBe('rejected');
    expect(p.decidedBy).toBe('admin@exemple.test');
    expect(p.decidedAt).toBe(DECIDED_AT);
  });

  it('refuse de valider un mandat marqué erroné, mais permet de le refuser', async () => {
    seed([proposal({})], [mandate({ erroneous: true })]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('erroné');
    await decideMandateProposal(db, {
      proposalId: 'p1',
      decision: 'reject',
      decidedBy: 'admin@exemple.test',
    });
    expect(get('proposals', 'p1').status).toBe('rejected');
  });

  it('refuse de valider un mandat déjà traité dans « Mandats en mission »', async () => {
    seed([proposal({})], [mandate({})], [{ id: 'c1', mandateId: 'm1' }]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('déjà traité dans « Mandats en mission »');
    expect(get('mandates', 'm1').endDate).toBeNull();
  });

  it('refuse un auteur vide', async () => {
    seed([proposal({})], [mandate({})]);
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'reject',
        decidedBy: '   ',
      }),
    ).rejects.toThrow('auteur de la décision manquant');
    expect(get('proposals', 'p1').status).toBe('pending');
  });

  it('refuse une réouverture d’un mandat erroné, sans rien écrire', async () => {
    seed(
      [proposal({ id: 'p2', kind: 'opening', proposedDate: null })],
      [mandate({ endDate: '2025-03-01', erroneous: true })],
    );
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p2',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('erroné');
    expect(get('mandates', 'm1').endDate).toBe('2025-03-01');
    expect(get('proposals', 'p2').status).toBe('pending');
  });

  it('refuse une réouverture d’un mandat déjà corrigé', async () => {
    seed(
      [proposal({ id: 'p2', kind: 'opening', proposedDate: null })],
      [mandate({ endDate: '2025-03-01' })],
      [{ id: 'c1', mandateId: 'm1' }],
    );
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p2',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('déjà traité');
    expect(get('mandates', 'm1').endDate).toBe('2025-03-01');
  });

  it('refuse un refus concurrent : la proposition n’est plus pending, rien n’est touché', async () => {
    seed([proposal({})], [mandate({})]);
    store.hooks.afterProposalRead = () => {
      get('proposals', 'p1').status = 'accepted';
    };
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'reject',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('proposition déjà décidée');
    expect(get('proposals', 'p1').decidedBy).toBeNull();
  });

  it('refuse une acceptation concurrente : le mandat n’est pas modifié', async () => {
    seed([proposal({})], [mandate({})]);
    store.hooks.afterProposalRead = () => {
      get('proposals', 'p1').status = 'rejected';
    };
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
      }),
    ).rejects.toThrow('proposition déjà décidée');
    expect(get('mandates', 'm1').endDate).toBeNull();
    expect(get('proposals', 'p1').decidedBy).toBeNull();
  });
  it('refus inséré entre les deux statements du batch : le mandat reste intact', async () => {
    seed([proposal({})], [mandate({})]);
    store.hooks.betweenBatchStatements = () => {
      get('proposals', 'p1').status = 'rejected';
    };
    await expect(
      decideMandateProposal(db, {
        proposalId: 'p1',
        decision: 'accept',
        decidedBy: 'admin@exemple.test',
        decidedAt: DECIDED_AT,
      }),
    ).rejects.toThrow('proposition déjà décidée');
    expect(get('mandates', 'm1').endDate).toBeNull();
    expect(get('proposals', 'p1').status).toBe('rejected');
  });
});
