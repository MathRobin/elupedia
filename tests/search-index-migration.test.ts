/**
 * Garde-fou de la migration 0057 (#571) : le texte des index d'expression de
 * `drizzle/0057_officials_search_index.sql` doit être identique à l'expression
 * rendue par le helper partagé (`officialSearchKeySql`, packages/shared), qui
 * sert aussi à la requête de recherche. Sans cette identité, PostgreSQL
 * n'utilise pas l'index. Test de source : pas de base requise.
 *
 * Retrait : ne jamais retirer tant que l'index existe en prod.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PgDialect } from 'drizzle-orm/pg-core';
import { officialSearchKeySql } from '../packages/shared/src/search-name.ts';
import { officials } from '../packages/shared/src/schema/officials.ts';

const MIGRATION = join(
  __dirname,
  '..',
  'drizzle',
  '0057_officials_search_index.sql',
);

describe('migration 0057 : index de recherche des élus (#571)', () => {
  const sqlText = readFileSync(MIGRATION, 'utf8');
  const dialect = new PgDialect();
  // Le helper rend « "officials"."col" » ; le SQL de migration écrit « "col" ».
  const rendered = (lastFirst: boolean) =>
    dialect
      .sqlToQuery(
        officialSearchKeySql(
          officials.firstName,
          officials.lastName,
          lastFirst,
        ),
      )
      .sql.replace(/"officials"\./g, '');

  it('crée les deux index attendus, btree text_pattern_ops', () => {
    expect(sqlText).toContain(
      'CREATE INDEX "officials_search_last_first_idx" ON "officials" USING btree',
    );
    expect(sqlText).toContain(
      'CREATE INDEX "officials_search_first_last_idx" ON "officials" USING btree',
    );
    expect(sqlText.match(/text_pattern_ops/g)).toHaveLength(2);
  });

  it('l’expression « nom prénom » est identique au helper partagé', () => {
    expect(sqlText).toContain(`${rendered(true)} text_pattern_ops`);
  });

  it('l’expression « prénom nom » est identique au helper partagé', () => {
    expect(sqlText).toContain(`${rendered(false)} text_pattern_ops`);
  });

  it('ne contient aucun CREATE EXTENSION ni CONCURRENTLY', () => {
    expect(sqlText).not.toMatch(/create extension/i);
    expect(sqlText).not.toMatch(/concurrently/i);
  });
});
