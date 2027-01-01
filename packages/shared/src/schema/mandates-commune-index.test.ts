/**
 * Tests des index de `mandates` pour la page et l'API commune (#643).
 * Vérifie le schéma Drizzle ; la création en base est la migration
 * `drizzle/0063_mandates_commune_index.sql`.
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { mandates } from './mandates.js';

describe('mandates, index commune (#643)', () => {
  const config = getTableConfig(mandates);

  it('déclare un index partiel sur commune_code pour les mandats en cours', () => {
    const index = config.indexes.find(
      (i) => i.config.name === 'mandates_commune_code_current_idx',
    );
    expect(index).toBeDefined();
    const columns = index!.config.columns.map(
      (c) => (c as { name: string }).name,
    );
    expect(columns).toEqual(['commune_code']);
    expect(index!.config.where).toBeDefined();
  });

  it('déclare un index partiel sur parent_commune_code, pour le OR de la requête', () => {
    const index = config.indexes.find(
      (i) => i.config.name === 'mandates_parent_commune_code_current_idx',
    );
    expect(index).toBeDefined();
    const columns = index!.config.columns.map(
      (c) => (c as { name: string }).name,
    );
    expect(columns).toEqual(['parent_commune_code']);
    expect(index!.config.where).toBeDefined();
  });
});
