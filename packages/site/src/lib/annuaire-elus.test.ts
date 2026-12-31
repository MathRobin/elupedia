/**
 * Tests de lib/annuaire-elus.ts : texte SQL des filtres de mandat et de la
 * recherche par nom (sans base). Vérifie que la garde #573 est retirée (#562 :
 * aucun type masqué), les exclusions de type, le filtre « mandat en cours », et
 * la recherche `q` (#583) : préfixe sur le nom, insensible à la casse et aux
 * accents, avec les expressions des index 0057. La réponse réelle est testée
 * par le test d'oracle (annuaire-elus.db.test.ts) et e2e (packages/e2e, annuaire).
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  countWhereSql,
  indexableOnlySql,
  isDefaultListing,
  mandateMatchSql,
  nameSearchSql,
} from './annuaire-elus.js';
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

  it('ne porte plus la recherche sur le mandat (circonscription, département)', () => {
    const { sql: text } = render({ ...DEFAULT_FILTERS, search: 'Élise' });
    expect(text).not.toContain('strpos(');
    expect(text).not.toContain('"district"');
  });
});

describe('nameSearchSql (#583, recherche par préfixe du nom)', () => {
  const renderName = (search: string) => {
    const expr = nameSearchSql(search);
    return expr ? dialect.sqlToQuery(expr) : undefined;
  };

  it('normalise la saisie (casse, accents) et ajoute le motif de préfixe', () => {
    const query = renderName('Élise');
    expect(query?.params).toContain('elise%');
  });

  it('cherche dans les deux ordres « nom prénom » et « prénom nom » avec les expressions d’index', () => {
    const query = renderName('dupont');
    expect(query?.sql).toContain('translate(replace(lower(');
    expect(query?.sql).toContain(' like ');
    expect(query?.sql.match(/ like /g)?.length).toBe(2);
  });

  it.each([
    ['Jean Dupont', 'jean dupont%'],
    ['Le Pen', 'le pen%'],
    ['Anne-Marie', 'anne marie%'],
    ["D'Artagnan", 'd artagnan%'],
    ['Élise', 'elise%'],
    ['Cœur', 'coeur%'],
    ['a_b', 'a\\_b%'],
    ['ma%rt', 'ma\\%rt%'],
  ])('normalise « %s » en motif « %s »', (input, pattern) => {
    expect(renderName(input)?.params).toContain(pattern);
  });

  it('n’ajoute rien quand la saisie est vide ou trop courte (moins de 3 caractères)', () => {
    expect(nameSearchSql('')).toBeUndefined();
    expect(nameSearchSql('ab')).toBeUndefined();
    expect(renderName(DEFAULT_FILTERS.search)).toBeUndefined();
  });

  it('échappe les caractères joker LIKE de la saisie', () => {
    expect(renderName('ma%rt')?.params).toContain('ma\\%rt%');
  });
});

describe('isDefaultListing : seule la liste par défaut masque les fiches non indexables (#728)', () => {
  it('les filtres par défaut sont la liste par défaut', () => {
    expect(isDefaultListing(DEFAULT_FILTERS)).toBe(true);
  });

  it('le tri et le mandat en cours ne changent pas la liste par défaut', () => {
    expect(isDefaultListing({ ...DEFAULT_FILTERS, sort: 'department' })).toBe(
      true,
    );
    expect(isDefaultListing({ ...DEFAULT_FILTERS, mandatActif: false })).toBe(
      true,
    );
  });

  it('une recherche (au moins trois caractères) n’est plus la liste par défaut', () => {
    expect(isDefaultListing({ ...DEFAULT_FILTERS, search: 'dup' })).toBe(false);
  });

  it('une saisie trop courte est ignorée : toujours la liste par défaut', () => {
    expect(isDefaultListing({ ...DEFAULT_FILTERS, search: 'du' })).toBe(true);
  });

  it('une case de type décochée, un département, un groupe ou une photo ne sont pas la liste par défaut', () => {
    expect(isDefaultListing({ ...DEFAULT_FILTERS, maire: false })).toBe(false);
    expect(isDefaultListing({ ...DEFAULT_FILTERS, department: '75' })).toBe(
      false,
    );
    expect(isDefaultListing({ ...DEFAULT_FILTERS, group: 'X' })).toBe(false);
    expect(isDefaultListing({ ...DEFAULT_FILTERS, photoFilter: 'with' })).toBe(
      false,
    );
  });
});

describe("forme de la condition d'indexabilité (#728)", () => {
  const renderOrNone = (filters: Filters, press?: 'probe' | 'set') => {
    const condition = press
      ? indexableOnlySql(filters, press)
      : indexableOnlySql(filters);
    return condition === undefined
      ? undefined
      : dialect.sqlToQuery(condition).sql;
  };

  it('le total par défaut lit la presse en forme set', () => {
    const text = renderOrNone(DEFAULT_FILTERS, 'set')!;
    expect(text).toContain('with recursive press_ids');
    expect(text).not.toMatch(/from press_mentions hp/);
  });

  it('la page par défaut garde la sonde exists par fiche', () => {
    const text = renderOrNone(DEFAULT_FILTERS)!;
    expect(text).toMatch(/exists \(select 1 from press_mentions hp/);
    expect(text).not.toContain('press_ids');
  });

  it('le total (countWhereSql) prend la forme set pour la liste par défaut', () => {
    const text = dialect.sqlToQuery(countWhereSql(DEFAULT_FILTERS)!).sql;
    expect(text).toContain('with recursive press_ids');
    expect(text).not.toMatch(/from press_mentions hp/);
  });

  it("le total d'une recherche ou d'un filtre n'a aucune condition presse", () => {
    for (const filters of [
      { ...DEFAULT_FILTERS, search: 'dup' },
      { ...DEFAULT_FILTERS, department: '75' },
    ]) {
      const text = dialect.sqlToQuery(countWhereSql(filters)!).sql;
      expect(text).not.toContain('press_ids');
      expect(text).not.toContain('press_mentions');
    }
  });

  it("une recherche ou un filtre n'a aucune condition d'indexabilité, presse comprise", () => {
    expect(
      renderOrNone({ ...DEFAULT_FILTERS, search: 'dup' }, 'set'),
    ).toBeUndefined();
    expect(
      renderOrNone({ ...DEFAULT_FILTERS, department: '75' }, 'set'),
    ).toBeUndefined();
    expect(renderOrNone({ ...DEFAULT_FILTERS, maire: false })).toBeUndefined();
  });
});
