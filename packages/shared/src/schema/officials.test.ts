/**
 * Tests du schéma `officials` pour le crédit photo (#727) : colonnes
 * `photo_credit_*` nullables, contraintes https sur les adresses. Vérifie le
 * schéma Drizzle ; la création en base est couverte par la migration
 * `drizzle/0061_officials_photo_credit.sql`.
 */
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { officials } from './officials.js';

describe('officials : crédit photo (#727)', () => {
  const config = getTableConfig(officials);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it.each([
    'photo_credit_author',
    'photo_credit_license',
    'photo_credit_license_url',
    'photo_credit_source_url',
  ])('%s est nullable, sans valeur par défaut', (name) => {
    const col = column(name);
    expect(col).toBeDefined();
    expect(col!.notNull).toBe(false);
    expect(col!.hasDefault).toBe(false);
  });

  it('déclare les deux contraintes https sur les adresses', () => {
    const names = config.checks.map((c) => c.name);
    expect(names).toContain('officials_photo_credit_license_url_check');
    expect(names).toContain('officials_photo_credit_source_url_check');
  });

  it('garde les colonnes photo existantes', () => {
    expect(column('photo_url')).toBeDefined();
    expect(column('s3_photo_url')).toBeDefined();
  });
});
