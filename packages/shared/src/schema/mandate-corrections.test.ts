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

describe('mandate_corrections : colonne mission_subject (#546, PR 1)', () => {
  const config = getTableConfig(mandateCorrections);

  it('déclare la colonne nullable, sans CHECK dédié au-delà de la longueur', () => {
    const column = config.columns.find((c) => c.name === 'mission_subject');
    expect(column).toBeDefined();
    expect(column?.notNull).toBe(false);
    expect(column?.getSQLType()).toBe('text');
    const names = config.checks.map((c) => c.name);
    expect(names).toContain('mandate_corrections_mission_subject_check');
  });

  it('la migration 0055 ajoute la colonne et la contrainte, sans toucher aux lignes', () => {
    const migration = readFileSync(
      fileURLToPath(
        new URL(
          '../../../../drizzle/0055_mission_subject.sql',
          import.meta.url,
        ),
      ),
      'utf-8',
    );
    expect(migration).toContain(
      `ALTER TABLE "mandate_corrections" ADD COLUMN "mission_subject" text;`,
    );
    expect(migration).toContain(
      `ADD CONSTRAINT "mandate_corrections_mission_subject_check" CHECK ("mandate_corrections"."mission_subject" is null or char_length("mandate_corrections"."mission_subject") between 1 and 500)`,
    );
    expect(migration).not.toMatch(/UPDATE|DROP|DELETE|NOT NULL/i);
  });
});
