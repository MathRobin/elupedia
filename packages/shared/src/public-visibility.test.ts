/**
 * Tests de public-visibility.ts (garde #573) : types masqués et SQL généré.
 * Le SQL est rendu par le dialecte Postgres de drizzle, sans base.
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  HIDDEN_PUBLIC_MANDATE_TYPES,
  isPublicMandateType,
  publicMandateCondition,
  publicOfficialCondition,
} from './public-visibility.js';

const dialect = new PgDialect();
const render = (condition: ReturnType<typeof publicMandateCondition>) =>
  dialect.sqlToQuery(condition);

describe('isPublicMandateType', () => {
  it('hides conseiller_municipal', () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toContain('conseiller_municipal');
    expect(isPublicMandateType('conseiller_municipal')).toBe(false);
  });
  it('keeps the other mandate types visible', () => {
    for (const type of [
      'maire',
      'adjoint_maire',
      'depute',
      'conseiller_communautaire',
    ]) {
      expect(isPublicMandateType(type)).toBe(true);
    }
  });
});

describe('publicMandateCondition', () => {
  it('excludes hidden types through a bound parameter', () => {
    const query = render(publicMandateCondition());
    expect(query.sql).toContain('"mandates"."type" not in');
    expect(query.params).toEqual(['conseiller_municipal']);
  });
});

describe('publicOfficialCondition', () => {
  it('is an OR of "no hidden mandate" and "a visible mandate"', () => {
    const query = render(publicOfficialCondition());
    expect(query.sql).toMatch(/^\(not exists .* or exists .*\)$/);
  });
  it('correlates on officials.id and uses the hidden types as parameters', () => {
    const query = render(publicOfficialCondition());
    expect(query.sql).toContain('"hm"."official_id" = "officials"."id"');
    expect(query.sql).toContain('"vm"."official_id" = "officials"."id"');
    expect(
      query.params.filter((p) => p === 'conseiller_municipal'),
    ).toHaveLength(2);
  });
});
