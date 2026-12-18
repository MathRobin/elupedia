/**
 * Tests de `mandate_corrections` : source obligatoire pour `information_fausse`
 * (#513, sans exception). Vérifie le schéma Drizzle (contrainte CHECK) et le
 * texte de la migration 0054. Ce fichier ne se connecte pas à la base : le
 * comportement de la contrainte est vérifié par lecture seule en dev (journal
 * du ticket).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { mandateCorrections } from './index.js';

describe('mandate_corrections : source de information_fausse (#513)', () => {
  const config = getTableConfig(mandateCorrections);

  it('déclare la contrainte CHECK de la source, sans colonne d’exception', () => {
    const names = config.checks.map((c) => c.name);
    expect(names).toContain(
      'mandate_corrections_information_fausse_source_check',
    );
    expect(names).toContain('mandate_corrections_fin_sourcee_check');
    expect(names).toContain('mandate_corrections_source_url_check');
    expect(
      config.columns.find((c) => c.name === 'source_absent'),
    ).toBeUndefined();
  });

  it('la migration 0054 pose la contrainte et rien d’autre', () => {
    const migration = readFileSync(
      fileURLToPath(
        new URL(
          '../../../../drizzle/0054_information_fausse_source.sql',
          import.meta.url,
        ),
      ),
      'utf-8',
    );
    expect(migration).toContain(
      `ADD CONSTRAINT "mandate_corrections_information_fausse_source_check" CHECK ("mandate_corrections"."decision" <> 'information_fausse' or "mandate_corrections"."source_url" is not null)`,
    );
    expect(migration).not.toMatch(/UPDATE|ADD COLUMN|DROP/i);
  });
});
