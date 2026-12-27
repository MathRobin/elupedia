/** Tests de l'écriture d'une correction (applySlugFix, #504 lot 2, réutilisée par #553) : valeurs et clause where. */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { officials, officialSlugRedirects } from '@elupedia/shared';
import { applySlugFix } from './official-slug-repair.js';

const ID = '00000000-0000-4000-8000-000000000042';

function recordingDb() {
  const batch = vi.fn(async () => undefined);
  const db = {
    insert: (table: unknown) => ({
      values: (values: unknown) => ({ kind: 'insert', table, values }),
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: (cond: unknown) => ({
          kind: 'update',
          table,
          values,
          where: cond,
        }),
      }),
    }),
    batch,
  };
  return { db, batch };
}

describe('applySlugFix', () => {
  it("insère l'alias puis met à jour la fiche, dans un seul lot, avec les bonnes valeurs", async () => {
    const { db, batch } = recordingDb();
    await applySlugFix(db as never, {
      id: ID,
      oldSlug: 'exemple-1',
      newSlug: 'exemple',
    });

    expect(batch).toHaveBeenCalledTimes(1);
    const [insert, update] = batch.mock.calls[0][0] as {
      kind: string;
      table: unknown;
      values: Record<string, unknown>;
      where?: unknown;
    }[];
    expect(insert.kind).toBe('insert');
    expect(insert.table).toBe(officialSlugRedirects);
    expect(insert.values).toEqual({ oldSlug: 'exemple-1', officialId: ID });

    expect(update.kind).toBe('update');
    expect(update.table).toBe(officials);
    expect(update.values).toEqual(
      expect.objectContaining({ slug: 'exemple', updatedAt: expect.any(Date) }),
    );
  });

  it("la clause where cible la fiche ET l'ancien slug (protège une modification concurrente)", async () => {
    const { db, batch } = recordingDb();
    await applySlugFix(db as never, {
      id: ID,
      oldSlug: 'exemple-1',
      newSlug: 'exemple',
    });
    const update = (batch.mock.calls[0][0] as { where: unknown }[])[1];
    const query = new PgDialect().sqlToQuery(update.where as never);
    expect(query.sql).toMatch(
      /"officials"\."id" = \$1 and "officials"\."slug" = \$2/,
    );
    expect(query.params).toEqual([ID, 'exemple-1']);
  });
});
