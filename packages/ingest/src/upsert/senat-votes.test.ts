// Tests de upsertSenatVotes (M35T2, siège le jour du vote) : complétion des
// sièges des votes existants par une mise à jour groupée, position jamais
// réécrite, seconde passe sans écriture. Base simulée, aucune connexion réelle.
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { officials, ballots, votes } from '@elupedia/shared';
import type { SenatScrutinWithVotes } from '../sources/senat-scrutins.js';
import { normalizeBallotResult } from './ballot-result.js';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { upsertSenatVotes } from './senat-votes.js';

const scrutin: SenatScrutinWithVotes = {
  session: '2026',
  number: 1,
  title: 'sur un amendement fictif',
  date: '2026-10-01',
  result: 'Adoption',
  votes: [
    { matricule: 'FAKE01', position: 'p', seat: 5 },
    { matricule: 'FAKE02', position: 'c', seat: 3 },
    { matricule: 'FAKE03', position: 'a', seat: null },
    { matricule: 'FAKE04', position: 'p', seat: 8 },
  ],
};

const OFFICIALS = [
  { id: 'off-1', senatId: 'FAKE01' },
  { id: 'off-2', senatId: 'FAKE02' },
  { id: 'off-3', senatId: 'FAKE03' },
  { id: 'off-4', senatId: 'FAKE04' },
];

interface ExistingVote {
  id: string;
  officialId: string;
  seatNumber: number | null;
}

function makeDb(existing: ExistingVote[]) {
  const inserted: { table: unknown; rows: unknown }[] = [];
  const executed: { sql: string; params: unknown[] }[] = [];
  const dialect = new PgDialect();
  const ballotRow = {
    id: 'ballot-1',
    anId: 'senat-scrutin-2026-1',
    title: scrutin.title,
    date: scrutin.date,
    result: normalizeBallotResult(scrutin.result),
  };
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === officials
            ? OFFICIALS
            : table === ballots
              ? [ballotRow]
              : existing;
        return Object.assign(Promise.resolve(rows), {
          where: () =>
            Object.assign(Promise.resolve(rows), {
              limit: () => Promise.resolve(rows),
            }),
        });
      },
    }),
    insert: (table: unknown) => ({
      values: (rows: unknown) => {
        inserted.push({ table, rows });
        return {
          returning: () => Promise.resolve([{ id: 'ballot-new' }]),
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
      },
    }),
    update: () => ({
      set: () => ({ where: () => Promise.resolve() }),
    }),
    execute: (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
      const q = dialect.sqlToQuery(query);
      executed.push({ sql: q.sql, params: q.params });
      return Promise.resolve();
    },
  };
  return {
    db: db as unknown as Parameters<typeof upsertSenatVotes>[0],
    inserted,
    executed,
  };
}

describe('upsertSenatVotes : sièges du jour du vote', () => {
  it('complète les sièges manquants ou différents, sans toucher aux positions', async () => {
    const { db, inserted, executed } = makeDb([
      { id: 'v-1', officialId: 'off-1', seatNumber: 20 }, // siège différent : corrigé
      { id: 'v-2', officialId: 'off-2', seatNumber: null }, // absent : complété
      { id: 'v-3', officialId: 'off-3', seatNumber: 9 }, // source null : conservé
    ]);

    const summary = await upsertSenatVotes(db, [scrutin]);

    expect(summary.seats).toBe(2);
    expect(summary.votes).toBe(1); // off-4 absent de la base
    expect(executed).toHaveLength(1);
    expect(executed[0].sql).toContain('UPDATE votes');
    expect(executed[0].sql).toContain('SET seat_number = f.seat_number');
    expect(executed[0].sql).not.toMatch(/position|updated_at/);
    expect(executed[0].params).toEqual(['v-1', 5, 'v-2', 3]);
    const newRows = inserted.find((i) => i.table === votes)?.rows as {
      officialId: string;
      position: string;
      seatNumber: number | null;
    }[];
    expect(newRows).toEqual([
      {
        ballotId: 'ballot-1',
        officialId: 'off-4',
        position: 'for',
        seatNumber: 8,
      },
    ]);
  });

  it('seconde passe : aucun siège à compléter, aucune écriture', async () => {
    const { db, inserted, executed } = makeDb([
      { id: 'v-1', officialId: 'off-1', seatNumber: 5 },
      { id: 'v-2', officialId: 'off-2', seatNumber: 3 },
      { id: 'v-3', officialId: 'off-3', seatNumber: null },
      { id: 'v-4', officialId: 'off-4', seatNumber: 8 },
    ]);

    const summary = await upsertSenatVotes(db, [scrutin]);

    expect(summary).toEqual({ ballots: 0, updated: 0, votes: 0, seats: 0 });
    expect(executed).toHaveLength(0);
    expect(inserted).toHaveLength(0);
  });

  it('un siège source null n\u2019écrase jamais un siège connu', async () => {
    const { db, executed } = makeDb([
      { id: 'v-3', officialId: 'off-3', seatNumber: 12 },
    ]);
    const summary = await upsertSenatVotes(db, [scrutin]);
    expect(summary.seats).toBe(0);
    expect(executed).toHaveLength(0);
  });
});
