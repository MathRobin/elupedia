import { describe, it, expect } from 'vitest';
import { mandateProposals } from '@elupedia/shared';
import {
  closureProposal,
  insertMandateProposals,
  openingProposal,
  PROPOSAL_SOURCE,
} from './mandate-proposals.js';

/** Faux client : enregistre la cible du conflit et renvoie `conflict` pour simuler un doublon. */
function fakeDb(conflicts: boolean[]) {
  const calls: { target: unknown; values: Record<string, unknown> }[] = [];
  let i = 0;
  const db = {
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoNothing: (opts: { target: unknown }) => {
          calls.push({ target: opts.target, values });
          const conflict = conflicts[i++] ?? false;
          return {
            returning: () => Promise.resolve(conflict ? [] : [{ id: 'x' }]),
          };
        },
      }),
    }),
  };
  return { db, calls };
}

const mandate = {
  id: 'mandate-1',
  type: 'ministre',
  startDate: '2025-10-13',
  endDate: null,
  department: null,
  district: 'Économie',
};

describe('mandate-proposals', () => {
  it('builds a closure proposal dated at the run date, with the AN source', () => {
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

  it('builds an opening proposal without a proposed date', () => {
    const p = openingProposal('official-1', mandate, '2026-12-15');
    expect(p.kind).toBe('opening');
    expect(p.proposedDate).toBeNull();
  });

  it('inserts with the (kind, mandate_id) conflict target and the AN source, status pending', async () => {
    const { db, calls } = fakeDb([false]);
    await insertMandateProposals(db as never, [
      closureProposal('official-1', mandate, '2026-12-15'),
    ]);
    expect(calls).toHaveLength(1);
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

  it('counts only the proposals actually created: a second run creates nothing (idempotence)', async () => {
    const proposal = closureProposal('official-1', mandate, '2026-12-15');
    const first = fakeDb([false]);
    expect(await insertMandateProposals(first.db as never, [proposal])).toBe(1);
    const second = fakeDb([true]);
    expect(await insertMandateProposals(second.db as never, [proposal])).toBe(
      0,
    );
  });
});
