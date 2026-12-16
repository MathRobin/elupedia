import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { mandateProposals } from '@elupedia/shared';
import {
  closureProposal,
  endDateProposal,
  insertMandateProposals,
  openingProposal,
  PROPOSAL_SOURCE,
} from './mandate-proposals.js';

/**
 * Faux client : enregistre le mode de conflit (ignorer ou mettre à jour), la
 * cible et les valeurs ; `conflicts` simule un doublon à chaque insertion.
 */
function fakeDb(conflicts: boolean[]) {
  const calls: {
    mode: 'nothing' | 'update';
    target: unknown;
    values: Record<string, unknown>;
    set?: Record<string, unknown>;
    where?: unknown;
  }[] = [];
  let i = 0;
  const result = (conflict: boolean) => ({
    returning: () => Promise.resolve(conflict ? [] : [{ id: 'x' }]),
  });
  const db = {
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoNothing: (opts: { target: unknown }) => {
          calls.push({ mode: 'nothing', target: opts.target, values });
          return result(conflicts[i++] ?? false);
        },
        onConflictDoUpdate: (opts: {
          target: unknown;
          set: Record<string, unknown>;
          setWhere: unknown;
        }) => {
          calls.push({
            mode: 'update',
            target: opts.target,
            values,
            set: opts.set,
            where: opts.setWhere,
          });
          return result(conflicts[i++] ?? false);
        },
      }),
    }),
  };
  return { db, calls };
}

const dialect = new PgDialect();

const mandate = {
  id: 'mandate-1',
  type: 'ministre',
  startDate: '2025-10-13',
  endDate: null,
  department: null,
  district: 'Économie',
};

describe('mandate-proposals', () => {
  it('builds an absence closure dated at the run date, with the AN source', () => {
    const p = closureProposal('official-1', mandate, '2026-12-15');
    expect(p).toMatchObject({
      kind: 'closure',
      mandateId: 'mandate-1',
      officialId: 'official-1',
      mandateType: 'ministre',
      portfolio: 'Économie',
      proposedDate: '2026-12-15',
      snapshotDate: '2026-12-15',
    });
    expect(p.reason).toContain('aucun mandat en cours de ce type');
  });

  it('builds a closure at the published end date, flagged to replace a pending proposal', () => {
    const p = endDateProposal(
      'official-1',
      mandate,
      '2026-02-21',
      '2026-12-15',
    );
    expect(p).toMatchObject({
      kind: 'closure',
      proposedDate: '2026-02-21',
      snapshotDate: '2026-12-15',
      replacePending: true,
    });
    expect(p.reason).toContain('2026-02-21');
  });

  it('builds an opening proposal without a proposed date', () => {
    const p = openingProposal('official-1', mandate, '2026-12-15');
    expect(p.kind).toBe('opening');
    expect(p.proposedDate).toBeNull();
  });

  it('inserts with the (kind, mandate_id) conflict target, the AN source, status pending', async () => {
    const { db, calls } = fakeDb([false]);
    await insertMandateProposals(db as never, [
      closureProposal('official-1', mandate, '2026-12-15'),
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].mode).toBe('nothing');
    expect(calls[0].target).toEqual([
      mandateProposals.kind,
      mandateProposals.mandateId,
    ]);
    expect(calls[0].values).toMatchObject({
      source: PROPOSAL_SOURCE,
      status: 'pending',
      mandateId: 'mandate-1',
    });
  });

  it('a published end date replaces a pending proposal on the same mandate (update, not ignore)', async () => {
    const { db, calls } = fakeDb([false]);
    const p = endDateProposal(
      'official-1',
      mandate,
      '2026-02-21',
      '2026-12-15',
    );
    expect(await insertMandateProposals(db as never, [p])).toBe(1);
    expect(calls[0].mode).toBe('update');
    expect(calls[0].set).toMatchObject({ proposedDate: '2026-02-21' });
    // Écriture seulement si la date ou le motif change, et jamais sur une décision.
    const rendered = dialect.sqlToQuery(calls[0].where as never);
    expect(rendered.sql).toContain('"status"');
    expect(rendered.sql).toContain('is distinct from excluded.proposed_date');
    expect(rendered.sql).toContain('is distinct from excluded.reason');
    expect(rendered.sql).toContain("= 'pending'");
  });

  it('an absence closure never replaces an existing proposal (ignore on conflict)', async () => {
    const { db, calls } = fakeDb([true]);
    const p = closureProposal('official-1', mandate, '2026-12-15');
    expect(p.replacePending).toBeFalsy();
    expect(await insertMandateProposals(db as never, [p])).toBe(0);
    expect(calls[0].mode).toBe('nothing');
  });

  it('counts only the insertions actually made: a conflict counts zero', async () => {
    const proposal = closureProposal('official-1', mandate, '2026-12-15');
    const first = fakeDb([false]);
    expect(await insertMandateProposals(first.db as never, [proposal])).toBe(1);
    const second = fakeDb([true]);
    expect(await insertMandateProposals(second.db as never, [proposal])).toBe(
      0,
    );
  });

  it('a published end date counts as written only when the pending proposal actually changes', async () => {
    const p = endDateProposal(
      'official-1',
      mandate,
      '2026-02-21',
      '2026-12-15',
    );
    const changed = fakeDb([false]);
    expect(await insertMandateProposals(changed.db as never, [p])).toBe(1);
    const unchanged = fakeDb([true]);
    expect(await insertMandateProposals(unchanged.db as never, [p])).toBe(0);
  });
});
