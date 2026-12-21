/**
 * Tests de public-visibility.ts après le retrait de la garde (#562) : aucun
 * type masqué, donc toute condition publique est vraie, sans sous-requête.
 * Le SQL est rendu par le dialecte Postgres de drizzle, sans base.
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  HIDDEN_PUBLIC_MANDATE_TYPES,
  hiddenOfficialCondition,
  isOfficialPublic,
  isPublicMandateType,
  publicMandateCondition,
  publicOfficialCondition,
} from './public-visibility.js';

const dialect = new PgDialect();
const render = (condition: ReturnType<typeof publicMandateCondition>) =>
  dialect.sqlToQuery(condition);

describe('liste des types masqués', () => {
  it('est vide : conseiller_municipal et adjoint_maire sont publics (#562)', () => {
    expect(HIDDEN_PUBLIC_MANDATE_TYPES).toEqual([]);
  });

  it('tous les types sont publics', () => {
    for (const type of ['conseiller_municipal', 'adjoint_maire', 'depute']) {
      expect(isPublicMandateType(type)).toBe(true);
    }
  });
});

describe('isOfficialPublic', () => {
  it('une fiche de conseiller seul ou d adjoint seul est publique', () => {
    expect(isOfficialPublic(['conseiller_municipal'])).toBe(true);
    expect(isOfficialPublic(['adjoint_maire'])).toBe(true);
    expect(isOfficialPublic(['conseiller_municipal', 'adjoint_maire'])).toBe(
      true,
    );
  });

  it('une fiche sans mandat reste publique', () => {
    expect(isOfficialPublic([])).toBe(true);
  });
});

describe('conditions SQL publiques', () => {
  it('publicMandateCondition est toujours vraie', () => {
    expect(render(publicMandateCondition())).toEqual({
      sql: 'true',
      params: [],
    });
  });

  it('publicOfficialCondition est toujours vraie, sans sous-requête', () => {
    expect(render(publicOfficialCondition())).toEqual({
      sql: 'true',
      params: [],
    });
  });

  it('hiddenOfficialCondition est toujours fausse', () => {
    expect(render(hiddenOfficialCondition())).toEqual({
      sql: 'false',
      params: [],
    });
  });
});
