/**
 * Tests de `mandate_corrections` : source de la décision `information_fausse`
 * (#513). Vérifie le schéma Drizzle (colonne `source_absent`, deux contraintes
 * CHECK) et la migration 0054, qui reprend les lignes existantes sans source
 * avant de poser les contraintes (sinon la pose échouerait en prod). Le
 * comportement des contraintes est vérifié par lecture seule en dev (voir le
 * journal du ticket) : ce fichier ne se connecte pas à la base.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { mandateCorrections } from './index.js';

describe('mandate_corrections : source de information_fausse (#513)', () => {
  const config = getTableConfig(mandateCorrections);

  it('porte la colonne source_absent, fausse par défaut et non nulle', () => {
    const col = config.columns.find((c) => c.name === 'source_absent');
    expect(col?.notNull).toBe(true);
    expect(col?.default).toBe(false);
  });

  it('déclare les deux contraintes CHECK de la source', () => {
    const names = config.checks.map((c) => c.name);
    expect(names).toContain(
      'mandate_corrections_information_fausse_source_check',
    );
    expect(names).toContain('mandate_corrections_source_absent_check');
    // contraintes existantes conservées
    expect(names).toContain('mandate_corrections_fin_sourcee_check');
    expect(names).toContain('mandate_corrections_source_url_check');
  });

  const migration = readFileSync(
    fileURLToPath(
      new URL(
        '../../../../drizzle/0054_information_fausse_source.sql',
        import.meta.url,
      ),
    ),
    'utf-8',
  );

  it('la migration reprend les lignes sans source avant de poser la contrainte', () => {
    const backfill = migration.indexOf('UPDATE "mandate_corrections"');
    const constraint = migration.indexOf(
      'ADD CONSTRAINT "mandate_corrections_information_fausse_source_check"',
    );
    expect(backfill).toBeGreaterThan(-1);
    expect(constraint).toBeGreaterThan(backfill);
    expect(migration).toContain(`"decision" = 'information_fausse'`);
    // rejouable : un échec en cours de route ne bloque pas le rejeu
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "source_absent"');
    expect(migration).toContain('DROP CONSTRAINT IF EXISTS');
    expect(migration).toContain('"source_url" IS NULL');
  });

  it("la contrainte exige une source, sinon l'exception tracée avec une note", () => {
    expect(migration).toMatch(
      /"decision" <> 'information_fausse' or "mandate_corrections"\."source_url" is not null or \("mandate_corrections"\."source_absent" and "mandate_corrections"\."note" is not null and btrim\("mandate_corrections"\."note"\) <> ''\)/,
    );
  });

  it('source_absent est réservé à information_fausse sans lien', () => {
    expect(migration).toMatch(
      /not "mandate_corrections"\."source_absent" or \("mandate_corrections"\."decision" = 'information_fausse' and "mandate_corrections"\."source_url" is null\)/,
    );
  });
});
