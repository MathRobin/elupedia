/**
 * Tests de lib/annuaire-elus.ts : texte SQL des filtres de mandat (sans base).
 * Vérifie que la garde #573 est retirée (#562 : aucun type masqué), les exclusions de type, le
 * filtre « mandat en cours » et la recherche insensible à la casse et aux
 * accents. La réponse réelle est testée en e2e (packages/e2e, annuaire).
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { mandateMatchSql } from './annuaire-elus.js';
import { DEFAULT_FILTERS, type Filters } from './annuaire-filters.js';

const dialect = new PgDialect();
const render = (filters: Filters) =>
  dialect.sqlToQuery(mandateMatchSql(filters));

describe('mandateMatchSql', () => {
  it('garde les mandats erroneous exclus, sans type masqué (garde retirée, #562)', () => {
    const { sql: text, params } = render(DEFAULT_FILTERS);
    expect(text).toContain('"erroneous" =');
    expect(text).not.toContain('"type" not in');
    expect(params).not.toContain('conseiller_municipal');
    expect(params).not.toContain('adjoint_maire');
  });

  it('n’ajoute pas de filtre de type quand toutes les cases sont cochées', () => {
    const { sql: text, params } = render(DEFAULT_FILTERS);
    expect(params).not.toContain('depute');
    expect(text).not.toContain('"type" not in');
  });

  it('exclut les types d’une case décochée, pas les conseillers municipaux', () => {
    const { params } = render({ ...DEFAULT_FILTERS, maire: false });
    expect(params).toContain('maire');
    expect(params).not.toContain('conseiller_municipal');
  });

  it('filtre les mandats en cours seulement avec mandatActif', () => {
    expect(
      render({ ...DEFAULT_FILTERS, mandatActif: false }).sql,
    ).not.toContain('"end_date" is null');
    expect(render({ ...DEFAULT_FILTERS, mandatActif: true }).sql).toContain(
      '"end_date" is null',
    );
  });

  it('recherche sans casse ni accents des deux côtés (translate, lower)', () => {
    const { sql: text, params } = render({
      ...DEFAULT_FILTERS,
      search: 'Élise',
    });
    expect(text).toContain('translate(replace(lower(');
    expect(text).toContain('strpos(');
    expect(params).toContain('elise');
  });

  it('ne cherche pas quand la recherche est vide', () => {
    expect(render(DEFAULT_FILTERS).sql).not.toContain('strpos(');
  });
});
