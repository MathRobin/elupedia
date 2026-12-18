/**
 * runSenatSeats (#511, revue) : le dry-run n'écrit rien ; un garde-fou bloquant
 * interrompt l'écriture ; un changement massif exige --accept-large-change.
 * Base et réseau sont simulés, aucune connexion réelle.
 */
import { describe, it, expect, vi } from 'vitest';
import { officials } from '@elupedia/shared';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from './logger.js';
import { runSenatSeats, type RunSenatSeatsOptions } from './run-senat-seats.js';

const senators = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    matricule: `M${i + 1}`,
    siege: i + 1,
  }));
const fetchOf = (body: unknown[]) =>
  vi.fn(
    async () => new Response(JSON.stringify(body), { status: 200 }),
  ) as unknown as typeof fetch;

function makeDb(opts: {
  officials: { id: string; senatId: string | null }[];
  current?: { officialId: string; seatNumber: number }[];
}) {
  const writes: string[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const rows =
          table === officials ? opts.officials : (opts.current ?? []);
        return Object.assign(Promise.resolve(rows), {
          where: () => Promise.resolve(rows),
        });
      },
    }),
    delete: () => ({
      where: async () => {
        writes.push('delete');
      },
    }),
    insert: () => ({
      values: async () => {
        writes.push('insert');
      },
    }),
  };
  return {
    db: db as unknown as NonNullable<RunSenatSeatsOptions['db']>,
    writes,
  };
}

const linked348 = Array.from({ length: 348 }, (_, i) => ({
  id: `o${i + 1}`,
  senatId: `M${i + 1}`,
}));

describe('runSenatSeats', () => {
  it("en dry-run : lit, compte, n'écrit jamais", async () => {
    const { db, writes } = makeDb({ officials: linked348 });
    const report = await runSenatSeats({
      dryRun: true,
      db,
      fetchFn: fetchOf(senators(348)),
    });
    expect(report.attached).toBe(348);
    expect(report.inserted).toBe(348);
    expect(writes).toEqual([]);
  });

  it('en écriture : abandonne sans rien écrire si aucun senat_id ne correspond', async () => {
    const { db, writes } = makeDb({ officials: [] });
    await expect(
      runSenatSeats({ dryRun: false, db, fetchFn: fetchOf(senators(348)) }),
    ).rejects.toThrow(/abandon sans écriture/);
    expect(writes).toEqual([]);
  });

  it('en écriture : refuse un changement massif sans --accept-large-change', async () => {
    // 60 places actuelles, toutes absentes du relevé : 60 suppressions.
    const current = Array.from({ length: 60 }, (_, i) => ({
      officialId: `x${i}`,
      seatNumber: i + 1,
    }));
    const { db, writes } = makeDb({ officials: linked348, current });
    await expect(
      runSenatSeats({ dryRun: false, db, fetchFn: fetchOf(senators(348)) }),
    ).rejects.toThrow(/suppressions/);
    expect(writes).toEqual([]);
  });

  it('en écriture : applique le changement massif avec acceptLargeChange', async () => {
    const current = Array.from({ length: 60 }, (_, i) => ({
      officialId: `x${i}`,
      seatNumber: i + 1,
    }));
    const { db, writes } = makeDb({ officials: linked348, current });
    await runSenatSeats({
      dryRun: false,
      acceptLargeChange: true,
      db,
      fetchFn: fetchOf(senators(348)),
    });
    expect(writes[0]).toBe('delete');
    expect(writes).toContain('insert');
    expect(writes.indexOf('delete')).toBeLessThan(writes.indexOf('insert'));
  });

  it('en dry-run : un garde-fou bloquant est journalisé sans lever d’erreur ni écrire', async () => {
    const { db, writes } = makeDb({ officials: [] });
    await expect(
      runSenatSeats({ dryRun: true, db, fetchFn: fetchOf(senators(348)) }),
    ).resolves.toMatchObject({ attached: 0 });
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('abandon sans écriture'),
    );
    expect(writes).toEqual([]);
  });

  it('en dry-run : un changement massif est signalé sans lever d’erreur ni écrire', async () => {
    const current = Array.from({ length: 60 }, (_, i) => ({
      officialId: `x${i}`,
      seatNumber: i + 1,
    }));
    const { db, writes } = makeDb({ officials: linked348, current });
    await expect(
      runSenatSeats({ dryRun: true, db, fetchFn: fetchOf(senators(348)) }),
    ).resolves.toMatchObject({ deleted: 60 });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('suppressions'),
    );
    expect(writes).toEqual([]);
  });

  it('table vide : tout est inséré, rien n’est supprimé', async () => {
    const { db, writes } = makeDb({ officials: linked348, current: [] });
    const report = await runSenatSeats({
      dryRun: false,
      db,
      fetchFn: fetchOf(senators(348)),
    });
    expect(report).toMatchObject({ current: 0, deleted: 0, inserted: 348 });
    expect(writes).toEqual(['insert']);
  });
});
