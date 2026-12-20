/**
 * Tests de search-name.ts (#571) : normalisation TypeScript, longueur des
 * chaînes `translate`, et identité entre l'expression SQL de la requête de
 * recherche et celle des index `officials_search_*_idx` (SQL rendu, sans base).
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  SEARCH_FROM,
  SEARCH_TO,
  normalizeSearchText,
  normalizedNameSql,
  officialSearchKeySql,
} from './search-name.js';
import { officials } from './schema/officials.js';

const dialect = new PgDialect();
const render = (sqlValue: Parameters<PgDialect['sqlToQuery']>[0]) =>
  dialect.sqlToQuery(sqlValue).sql;

describe('normalizeSearchText', () => {
  it('ramène en minuscules sans accents', () => {
    expect(normalizeSearchText('Éléonore Lefèvre')).toBe('eleonore lefevre');
  });

  it('remplace tirets et apostrophes par un espace', () => {
    expect(normalizeSearchText("Jean-Marie d'Artagnan")).toBe(
      'jean marie d artagnan',
    );
  });

  it('traite le œ comme oe', () => {
    expect(normalizeSearchText('Cœur')).toBe('coeur');
  });

  it('garde les chiffres et les autres caractères', () => {
    expect(normalizeSearchText('Élu 2')).toBe('elu 2');
  });
});

describe('chaînes de translate', () => {
  it('ont la même longueur (translate ne doit rien supprimer)', () => {
    expect([...SEARCH_FROM].length).toBe([...SEARCH_TO].length);
  });
});

describe('expression SQL de recherche', () => {
  it('normalizedNameSql rend translate(replace(lower(...))) avec les constantes', () => {
    const text = render(normalizedNameSql(officials.lastName));
    expect(text).toContain('translate(replace(lower("officials"."last_name")');
    expect(text).toContain("'œ', 'oe'");
  });

  it("l'index « nom prénom » a la même expression que la requête (ordre inverse : « prénom nom »)", () => {
    const config = getTableConfig(officials);
    const names = config.indexes.map((index) => index.config.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'officials_search_last_first_idx',
        'officials_search_first_last_idx',
      ]),
    );
    const indexExpression = (name: string) => {
      const index = config.indexes.find((i) => i.config.name === name);
      return render(
        index!.config.columns[0] as Parameters<PgDialect['sqlToQuery']>[0],
      ).replace(/"officials"\./g, '');
    };
    const queryLastFirst = render(
      officialSearchKeySql(officials.firstName, officials.lastName, true),
    );
    const queryFirstLast = render(
      officialSearchKeySql(officials.firstName, officials.lastName, false),
    );
    expect(indexExpression('officials_search_last_first_idx')).toContain(
      queryLastFirst.replace(/"officials"\./g, ''),
    );
    expect(indexExpression('officials_search_first_last_idx')).toContain(
      queryFirstLast.replace(/"officials"\./g, ''),
    );
  });
});
