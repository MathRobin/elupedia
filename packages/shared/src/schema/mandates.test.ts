/** Tests du schéma `mandates` : colonne `rank` (#559), nullable, sans écriture ni lecture dans cette PR. */
import { describe, it, expect } from 'vitest';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { mandates } from './mandates.js';

describe('mandates.rank', () => {
  const config = getTableConfig(mandates);
  const rank = config.columns.find((column) => column.name === 'rank');

  it('is a nullable smallint column', () => {
    expect(rank).toBeDefined();
    expect(rank?.getSQLType()).toBe('smallint');
    expect(rank?.notNull).toBe(false);
  });

  it('has a CHECK constraint that allows NULL or a value from 1 to 99', () => {
    const check = config.checks.find((c) => c.name === 'mandates_rank_check');
    expect(check).toBeDefined();
    const { sql } = new PgDialect().sqlToQuery(check!.value);
    expect(sql).toMatch(
      /"mandates"\."rank" is null or "mandates"\."rank" between 1 and 99/,
    );
  });
});
