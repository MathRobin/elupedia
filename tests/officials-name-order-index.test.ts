/**
 * Index de tri par défaut de l'annuaire /elus (#583, migration 0058).
 * Vérifie que l'index déclaré dans le schéma, le SQL de migration et le tri
 * keyset de lib/annuaire-elus.ts portent les mêmes colonnes, dans le même
 * ordre : sinon l'index ne sert pas au tri ni au curseur.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const INDEX_NAME = 'officials_name_order_idx';

function read(path: string): string {
  return readFileSync(resolve(root, path), 'utf8');
}

describe('officials_name_order_idx (#583)', () => {
  it('est déclaré dans le schéma avec les colonnes du tri', () => {
    const schema = read('packages/shared/src/schema/officials.ts');
    expect(schema).toContain(`index('${INDEX_NAME}').on(`);
    const block = schema.slice(schema.indexOf(`'${INDEX_NAME}'`));
    expect(block).toMatch(
      /table\.lastName,\s*table\.firstName,\s*table\.id,?\s*\)/,
    );
  });

  it('a une migration qui crée exactement cet index, sans WHERE ni CONCURRENTLY', () => {
    const file = readdirSync(resolve(root, 'drizzle')).find((f) =>
      f.endsWith(`_${INDEX_NAME}.sql`),
    );
    expect(file).toBeDefined();
    const sql = read(`drizzle/${file}`);
    expect(sql).toBe(
      `CREATE INDEX "${INDEX_NAME}" ON "officials" USING btree ("last_name","first_name","id");`,
    );
  });

  it('correspond au tri par défaut de la page et au curseur keyset', () => {
    const annuaire = read('packages/site/src/lib/annuaire-elus.ts');
    const orderBy = annuaire.match(
      /asc\(officials\.lastName\),\s*asc\(officials\.firstName\),\s*asc\(officials\.id\)/,
    );
    expect(orderBy).not.toBeNull();
    expect(annuaire).toContain(
      '("officials"."last_name", "officials"."first_name", "officials"."id") >',
    );
  });
});
