/**
 * Tests de public-visibility.ts (garde #573, étendue aux adjoints en #561) :
 * types masqués, SQL généré et règle de fiche publique. Le SQL est rendu par
 * le dialecte Postgres de drizzle, sans base ; `isOfficialPublic` est le
 * miroir TypeScript de `publicOfficialCondition`.
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  HIDDEN_PUBLIC_MANDATE_TYPES,
  isOfficialPublic,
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
  it('hides adjoint_maire (#561) until #562 is delivered', () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toContain('adjoint_maire');
    expect(isPublicMandateType('adjoint_maire')).toBe(false);
  });
  it('keeps the other mandate types visible', () => {
    for (const type of [
      'maire',
      'depute',
      'conseiller_communautaire',
      'conseiller_departemental',
    ]) {
      expect(isPublicMandateType(type)).toBe(true);
    }
  });
});

describe('isOfficialPublic (miroir de publicOfficialCondition)', () => {
  it('hides a fiche whose only mandates are conseiller_municipal + adjoint_maire', () => {
    expect(isOfficialPublic(['conseiller_municipal', 'adjoint_maire'])).toBe(
      false,
    );
  });
  it('hides a fiche with a single adjoint_maire mandate', () => {
    expect(isOfficialPublic(['adjoint_maire'])).toBe(false);
  });
  it('shows a fiche that also has a visible mandate, and hides nothing else', () => {
    // Le maire reste visible ; ses mandats cachés ne sont pas affichés
    // (filtrés par publicMandateCondition côté pages).
    expect(
      isOfficialPublic(['maire', 'conseiller_municipal', 'adjoint_maire']),
    ).toBe(true);
    expect(isOfficialPublic(['depute', 'adjoint_maire'])).toBe(true);
  });
  it('shows a fiche without any mandate', () => {
    expect(isOfficialPublic([])).toBe(true);
  });
});

describe('publicMandateCondition', () => {
  it('excludes hidden types through bound parameters', () => {
    const query = render(publicMandateCondition());
    expect(query.sql).toContain('"mandates"."type" not in');
    expect(query.params).toEqual(['conseiller_municipal', 'adjoint_maire']);
  });
});

describe('publicOfficialCondition', () => {
  it('is an OR of "no hidden mandate" and "a visible mandate"', () => {
    const query = render(publicOfficialCondition());
    expect(query.sql).toMatch(/^\(not exists .* or exists .*\)$/);
  });
  it('correlates on officials.id and uses every hidden type as parameters', () => {
    const query = render(publicOfficialCondition());
    expect(query.sql).toContain('"hm"."official_id" = "officials"."id"');
    expect(query.sql).toContain('"vm"."official_id" = "officials"."id"');
    // Deux sous-requêtes, chacune avec tous les types masqués.
    expect(
      query.params.filter((p) => p === 'conseiller_municipal'),
    ).toHaveLength(2);
    expect(query.params.filter((p) => p === 'adjoint_maire')).toHaveLength(2);
  });
});
