/**
 * Tests de upsert/an-votes.ts : rendu SQL du rattrapage ensembliste de
 * `votes.group_name` (aucune base : le dialecte Postgres de drizzle rend la
 * requête et ses paramètres).
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { groupNameBackfillQuery } from './an-votes.js';

describe('groupNameBackfillQuery', () => {
  it('met à jour toute une tranche en une requête, sans toucher updated_at', () => {
    const query = new PgDialect().sqlToQuery(
      groupNameBackfillQuery([
        {
          id: '11111111-1111-4111-8111-111111111111',
          groupName: 'Les Républicains (LR)',
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          groupName: 'Non inscrit (NI)',
        },
      ]),
    );

    expect(query.sql).toBe(
      'update "votes" set "group_name" = "data"."group_name" from (values ($1::uuid, $2::varchar), ($3::uuid, $4::varchar)) as "data"("id", "group_name") where "votes"."id" = "data"."id"',
    );
    expect(query.params).toEqual([
      '11111111-1111-4111-8111-111111111111',
      'Les Républicains (LR)',
      '22222222-2222-4222-8222-222222222222',
      'Non inscrit (NI)',
    ]);
    expect(query.sql).not.toContain('updated_at');
  });
});
