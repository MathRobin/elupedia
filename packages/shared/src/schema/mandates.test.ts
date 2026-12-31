/**
 * Tests du schéma `mandates` : colonnes `rank` (#559) et `decree_url` (#538),
 * nullables, avec leur contrainte CHECK. Sans connexion à la base : la
 * contrainte de `decree_url` est vérifiée par son motif, évalué en JavaScript
 * (syntaxe commune avec l'opérateur `~*` de Postgres), et par le texte de la
 * migration 0059.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

describe('mandates.decree_url (#538)', () => {
  const config = getTableConfig(mandates);
  const column = config.columns.find((c) => c.name === 'decree_url');
  const check = config.checks.find(
    (c) => c.name === 'mandates_decree_url_check',
  );
  const { sql } = new PgDialect().sqlToQuery(check!.value);
  const pattern = new RegExp(/~\* '(.+)'$/.exec(sql)![1], 'i');

  it('is a nullable text column', () => {
    expect(column?.getSQLType()).toBe('text');
    expect(column?.notNull).toBe(false);
    expect(column?.hasDefault).toBe(false);
  });

  it('allows NULL', () => {
    expect(sql).toContain('"mandates"."decree_url" is null or');
  });

  it.each([
    'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000000000000',
    'http://legifrance.gouv.fr/jorf/id/JORFTEXT000000000000',
    'HTTPS://WWW.LEGIFRANCE.GOUV.FR/jorf',
    'https://www.legifrance.gouv.fr',
    'https://www.legifrance.gouv.fr?id=1',
    'https://legifrance.gouv.fr',
    'https://legifrance.gouv.fr/',
    'https://legifrance.gouv.fr#article',
    'https://www.legifrance.gouv.fr/jorf?a=1&b=%20#c',
  ])('accepts %s', (url) => {
    expect(pattern.test(url)).toBe(true);
  });

  it.each([
    '',
    'www.legifrance.gouv.fr/jorf',
    'ftp://www.legifrance.gouv.fr/jorf',
    'javascript:alert(1)',
    'https://example.org/jorf',
    'https://example.org/?u=https://www.legifrance.gouv.fr/',
    'https://faux-legifrance.gouv.fr/jorf',
    'https://legifrance.gouv.fr.example.org/jorf',
    'https://www.legifrance.gouv.fr@example.org/jorf',
    'https://example.org#.legifrance.gouv.fr/',
    'https://legifranceXgouv.fr/jorf',
    'https://legifrance.gouv.fr/jorf\n',
    'https://legifrance.gouv.fr\n',
    'https://legifrance.gouv.fr/jorf\nx',
    'https://legifrance.gouv.fr/jorf\r\n',
    'https://legifrance.gouv.fr/a b',
    'https://legifrance.gouv.fr/jorf ',
    'https://legifrance.gouv.fr/a\tb',
    'https://legifrance.gouv.fr/?q=a b',
    ' https://legifrance.gouv.fr/jorf',
  ])('rejects %j', (url) => {
    expect(pattern.test(url)).toBe(false);
  });

  it('la migration 0059 ajoute la colonne et la contrainte, et rien d’autre', () => {
    const migration = readFileSync(
      fileURLToPath(
        new URL(
          '../../../../drizzle/0059_mandates_decree_url.sql',
          import.meta.url,
        ),
      ),
      'utf-8',
    );
    expect(migration.split('--> statement-breakpoint')).toHaveLength(2);
    expect(migration).toContain(
      `ALTER TABLE "mandates" ADD COLUMN "decree_url" text;`,
    );
    expect(migration).toContain(
      `ADD CONSTRAINT "mandates_decree_url_check" CHECK (${sql});`,
    );
    expect(migration).not.toMatch(/UPDATE|DROP|DELETE|NOT NULL/i);
  });
});
