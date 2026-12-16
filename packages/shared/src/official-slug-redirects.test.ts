/** Tests du schéma `official_slug_redirects` (#504, lot 1 : schéma seul). */
import { describe, it, expect } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { officialSlugRedirects } from './schema/official-slug-redirects.js';
import * as schema from './schema/index.js';

describe('official_slug_redirects', () => {
  const config = getTableConfig(officialSlugRedirects);

  it('porte le nom de table et les colonnes attendus', () => {
    expect(config.name).toBe('official_slug_redirects');
    const columns = config.columns.map((c) => c.name).sort();
    expect(columns).toEqual(['created_at', 'official_id', 'old_slug']);
  });

  it('a old_slug pour clé primaire, de longueur 512 comme officials.slug', () => {
    const oldSlug = config.columns.find((c) => c.name === 'old_slug');
    expect(oldSlug?.primary).toBe(true);
    expect(oldSlug?.getSQLType()).toBe('varchar(512)');
  });

  it('référence officials avec suppression en cascade', () => {
    expect(config.foreignKeys).toHaveLength(1);
    const fk = config.foreignKeys[0].reference();
    expect(getTableName(fk.foreignTable)).toBe('officials');
    expect(config.foreignKeys[0].onDelete).toBe('cascade');
  });

  it("est exporté par le point d'entrée du schéma", () => {
    expect(schema.officialSlugRedirects).toBe(officialSlugRedirects);
  });
});
