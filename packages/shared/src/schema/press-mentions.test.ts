/**
 * Tests de la table `press_mentions` (#728) : index sur `official_id` seul,
 * ajouté par la migration 0060 pour la liste des élus cités (saut d'index
 * de `pressOfficialIdsSql`). Vérifie le schéma Drizzle ; la création en base
 * est couverte par la migration (`drizzle/0060_press_mentions_official_idx.sql`).
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { pressMentions } from './press-mentions.js';

describe('press_mentions', () => {
  const config = getTableConfig(pressMentions);

  it('déclare un index sur official_id seul', () => {
    const index = config.indexes.find(
      (i) => i.config.name === 'press_mentions_official_idx',
    );
    expect(index).toBeDefined();
    const columns = index!.config.columns.map(
      (c) => (c as { name: string }).name,
    );
    expect(columns).toEqual(['official_id']);
  });

  it("garde l'index composite (official_id, source_url)", () => {
    const index = config.indexes.find(
      (i) => i.config.name === 'press_mentions_official_source_idx',
    );
    expect(index).toBeDefined();
    const columns = index!.config.columns.map(
      (c) => (c as { name: string }).name,
    );
    expect(columns).toEqual(['official_id', 'source_url']);
  });
});
