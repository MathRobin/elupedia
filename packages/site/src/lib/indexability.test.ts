/**
 * Tests de lib/indexability.ts (#728) : traduction SQL de la règle d'indexabilité
 * (quatre types, trois exceptions), forme des sous-requêtes et forme `set` de la
 * presse (sitemaps, #728). Le SQL est rendu
 * sans connexion ; la comparaison SQL / référence sur des cas fictifs n'a lieu
 * que si `ELUS_SQL_TEST_DATABASE_URL` est posée (lecture seule : tables masquées
 * par des CTE `values`, aucune table lue ni écrite).
 */
import { describe, expect, it } from 'vitest';
import { sql as sqlTag } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  createDb,
  isIndexableOfficial,
  NON_INDEXABLE_ONLY_TYPES,
} from '@elupedia/shared';
import {
  indexabilityExceptionSql,
  indexableOfficialSql,
  nonIndexableTypesSql,
  pressOfficialIdsSql,
} from './indexability.js';
import {
  caseExceptions,
  caseMandates,
  INDEXABILITY_CASES,
} from './indexability-cases.fixture.js';

const dialect = new PgDialect();

describe('nonIndexableTypesSql : liste dérivée de la constante (#728)', () => {
  it('renvoie les quatre types, en paramètres', () => {
    const { sql, params } = dialect.sqlToQuery(nonIndexableTypesSql());
    expect(params).toEqual([...NON_INDEXABLE_ONLY_TYPES]);
    expect(sql).toBe('$1, $2, $3, $4');
  });
});

describe('forme set de la presse (sitemaps, #728)', () => {
  const { sql } = dialect.sqlToQuery(
    indexabilityExceptionSql(sqlTag`o.id`, 'set'),
  );

  it("lit les élus à mention par saut d'index, en sous-requête non corrélée", () => {
    expect(sql).toMatch(/o\.id in \(with recursive press_ids/);
    expect(sql).not.toMatch(/exists \(select 1 from press_mentions/);
    expect(dialect.sqlToQuery(pressOfficialIdsSql()).sql).not.toMatch(/\bo\./);
  });
});

describe('exceptions en SQL', () => {
  const { sql } = dialect.sqlToQuery(indexabilityExceptionSql(sqlTag`o.id`));

  it('couvre HATVP (interests, declaration_snapshots), parrainage et presse', () => {
    expect(sql).toMatch(
      /o\.id in \(select hi\.official_id from interests hi\)/,
    );
    expect(sql).toMatch(
      /o\.id in \(select hd\.official_id from declaration_snapshots hd\)/,
    );
    expect(sql).toMatch(
      /o\.id in \(select hs\.official_id from sponsorships hs where hs\.official_id is not null\)/,
    );
    expect(sql).toMatch(
      /exists \(select 1 from press_mentions hp where hp\.official_id = o\.id\)/,
    );
  });

  it('n’utilise pas de sous-requête corrélée sur les tables sans index (#728)', () => {
    // interests, declaration_snapshots et sponsorships n'ont pas d'index sur
    // official_id : elles doivent rester des sous-requêtes non corrélées.
    expect(sql).not.toMatch(/exists \(select 1 from interests/);
    expect(sql).not.toMatch(/exists \(select 1 from sponsorships/);
    expect(sql).not.toMatch(/exists \(select 1 from declaration_snapshots/);
  });
});

describe('indexableOfficialSql', () => {
  const { sql, params } = dialect.sqlToQuery(
    indexableOfficialSql(sqlTag`officials.id`),
  );

  it('dit indexable sans mandat public, avec un mandat hors liste, ou avec une exception', () => {
    expect(sql).toMatch(
      /^\(not exists \(select 1 from mandates im where im\.official_id = officials\.id and im\.erroneous = false\)/,
    );
    expect(sql).toMatch(
      /or exists \(select 1 from mandates io where io\.official_id = officials\.id and io\.erroneous = false and io\.type not in \(\$1, \$2, \$3, \$4\)\)/,
    );
    expect(sql).toContain('officials.id in (select hi.official_id');
  });

  it('lit la liste de types dans les paramètres, sans valeur écrite en dur', () => {
    expect(params).toEqual([...NON_INDEXABLE_ONLY_TYPES]);
    expect(sql).not.toContain('conseiller_municipal');
  });
});

describe.skipIf(!process.env.ELUS_SQL_TEST_DATABASE_URL)(
  'SQL exécuté et référence (#728)',
  () => {
    it('donne les mêmes fiches indexables que isIndexableOfficial', async () => {
      const idOf = (i: number) => `id-${String(i).padStart(2, '0')}`;
      const officials = INDEXABILITY_CASES.map(
        (_case, i) => sqlTag`(${idOf(i)}::text)`,
      );
      const mandates = INDEXABILITY_CASES.flatMap(([, rows], i) =>
        caseMandates(rows).map(
          (m) =>
            sqlTag`(${idOf(i)}::text, ${m.mandateType}::text, ${m.erroneous}::boolean)`,
        ),
      );
      const exceptionRows = (key: 'hatvp' | 'sponsorship' | 'press') =>
        INDEXABILITY_CASES.flatMap(([, , , exceptions], i) =>
          caseExceptions(exceptions)[key] ? [sqlTag`(${idOf(i)}::text)`] : [],
        );
      // Une table ne peut pas être un `values` vide : une ligne sans fiche la remplace.
      const rowsOrNone = (rows: ReturnType<typeof sqlTag>[]) =>
        sqlTag.join(
          rows.length > 0 ? rows : [sqlTag`('aucune-fiche'::text)`],
          sqlTag`, `,
        );
      const query = sqlTag`with officials(id) as (values ${sqlTag.join(officials, sqlTag`, `)}), mandates(official_id, type, erroneous) as (values ${sqlTag.join(mandates, sqlTag`, `)}), interests(official_id) as (values ${rowsOrNone(exceptionRows('hatvp'))}), declaration_snapshots(official_id) as (select null::text where false), sponsorships(official_id) as (values ${rowsOrNone(exceptionRows('sponsorship'))}), press_mentions(official_id) as (values ${rowsOrNone(exceptionRows('press'))}) select officials.id from officials where ${indexableOfficialSql(sqlTag`officials.id`)}`;
      const result = await createDb(
        process.env.ELUS_SQL_TEST_DATABASE_URL!,
      ).execute(query);
      const rows = Array.isArray(result) ? result : result.rows;
      const listed = new Set(rows.map((row: { id: string }) => row.id));
      INDEXABILITY_CASES.forEach(([, rows, , exceptions], i) => {
        const pageRows = caseMandates(rows).filter((m) => !m.erroneous);
        const expected = isIndexableOfficial(
          pageRows,
          caseExceptions(exceptions),
        );
        expect(listed.has(idOf(i))).toBe(expected);
      });
    });
  },
);
