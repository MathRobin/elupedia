/**
 * Tests de lib/search-elus.ts (#571) sans base : normalisation de la saisie,
 * échappement du préfixe, SQL rendu (garde d'exposition, expression d'index,
 * plafond et limite) et construction des résultats (mandat principal, année
 * seule pour les homonymes).
 */
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  buildHits,
  candidatesSql,
  escapeLikePrefix,
  isSearchableQuery,
  normalizeSearchQuery,
  prefixPattern,
  probeSql,
  type ActiveMandateRow,
  type CandidateRow,
} from './search-elus.js';
import {
  SEARCH_MAX_CANDIDATES,
  SEARCH_MIN_LENGTH,
  SEARCH_RESULT_LIMIT,
} from './search-constants.js';

const dialect = new PgDialect();
const render = (q: ReturnType<typeof candidatesSql>) => dialect.sqlToQuery(q);

describe('normalizeSearchQuery', () => {
  it('normalise accents, casse, tirets et espaces', () => {
    expect(normalizeSearchQuery('  Jean-Marie  DUPONT ')).toBe(
      'jean marie dupont',
    );
    expect(normalizeSearchQuery('Éloïse')).toBe('eloise');
  });

  it('une saisie courte ou vide n’est pas recherchable', () => {
    expect(isSearchableQuery(normalizeSearchQuery('a'))).toBe(false);
    expect(isSearchableQuery(normalizeSearchQuery('  '))).toBe(false);
    expect(isSearchableQuery(normalizeSearchQuery('abc'))).toBe(true);
    expect(SEARCH_MIN_LENGTH).toBe(3);
  });
});

describe('préfixe LIKE', () => {
  it('échappe les caractères joker', () => {
    expect(escapeLikePrefix('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
    expect(prefixPattern('dup')).toBe('dup%');
  });
});

describe('SQL de recherche', () => {
  const sqlText = render(candidatesSql('dupont'));

  it('filtre par la garde d’exposition et par les mandats masqués', () => {
    expect(sqlText.sql).toContain('"hm"."type" in');
    expect(sqlText.sql).toContain('"vm"."type" not in');
    expect(sqlText.params).toContain('conseiller_municipal');
    expect(sqlText.params).toContain('adjoint_maire');
    expect(sqlText.sql).toContain('"mandates"."type" not in');
  });

  it('ne lit que les mandats actifs et non erronés', () => {
    expect(sqlText.sql).toContain('"mandates"."end_date" is null');
    expect(sqlText.sql).toContain('"mandates"."erroneous" = false');
  });

  it('utilise les deux expressions des index de recherche (nom prénom, prénom nom)', () => {
    expect(sqlText.sql).toContain(
      'translate(replace(lower("officials"."last_name")',
    );
    expect(sqlText.sql).toContain(
      'translate(replace(lower("officials"."first_name")',
    );
    expect(sqlText.params).toContain('dupont%');
  });

  it('classe par rang, nombre de mandats, puis nom, et limite le résultat', () => {
    expect(sqlText.sql).toContain('order by agg.tier desc, agg.n desc');
    expect(sqlText.params).toContain(SEARCH_RESULT_LIMIT);
  });

  it('le comptage préalable est plafonné', () => {
    const probe = dialect.sqlToQuery(probeSql('dupont'));
    expect(probe.sql).toContain('limit $');
    expect(probe.params).toContain(SEARCH_MAX_CANDIDATES + 1);
  });

  it('la saisie est un paramètre, jamais du texte de requête', () => {
    const hostile = render(candidatesSql("x'; drop table officials; --"));
    expect(hostile.sql).not.toContain('drop table');
  });
});

describe('buildHits', () => {
  const candidate = (over: Partial<CandidateRow> = {}): CandidateRow => ({
    id: 'o1',
    slug: 'jean-dupont',
    first_name: 'Jean',
    last_name: 'Dupont',
    birth_year: 1960,
    mandate_count: 1,
    tier: 2,
    ...over,
  });
  const mandate = (over: Partial<ActiveMandateRow>): ActiveMandateRow => ({
    officialId: 'o1',
    mandateType: 'maire',
    startDate: '2020-06-01',
    endDate: null,
    politicalGroup: null,
    department: 'Landes',
    ...over,
  });

  it('prend le mandat principal selon la priorité des types', () => {
    const [hit] = buildHits(
      [candidate()],
      [
        mandate({ mandateType: 'conseiller_departemental', department: 'Ain' }),
        mandate({
          mandateType: 'depute',
          department: 'Landes',
          politicalGroup: 'RE',
        }),
      ],
    );
    expect(hit.mandateLabel).toBe('Député');
    expect(hit.politicalGroup).toBe('RE');
    expect(hit.mandateCount).toBe(1);
  });

  it("n'affiche que l'année de naissance, jamais la date", () => {
    const [hit] = buildHits([candidate({ birth_year: 1960 })], [mandate({})]);
    expect(hit.birthYearLabel).toBe('Année de naissance : 1960');
    expect(JSON.stringify(hit)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('distingue deux homonymes par le département et l’année', () => {
    const hits = buildHits(
      [
        candidate({
          id: 'a',
          slug: 'jean-abadie-1',
          birth_year: 1955,
          last_name: 'Abadie',
          first_name: 'Jean',
        }),
        candidate({
          id: 'b',
          slug: 'jean-abadie-2',
          birth_year: 1979,
          last_name: 'Abadie',
          first_name: 'Jean',
        }),
      ],
      [
        mandate({ officialId: 'a', department: 'Landes' }),
        mandate({ officialId: 'b', department: 'Haute-Garonne' }),
      ],
    );
    expect(hits[0].department).not.toBe(hits[1].department);
    expect(hits[0].birthYearLabel).not.toBe(hits[1].birthYearLabel);
  });

  it('écarte une fiche sans mandat actif visible', () => {
    expect(buildHits([candidate()], [])).toEqual([]);
  });
});
