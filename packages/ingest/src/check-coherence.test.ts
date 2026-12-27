/**
 * Tests de check-coherence.ts sans base : libellés de provenance, format
 * d'exemple et forme SQL de la règle « fiche sans mandat » (rendue via
 * PgDialect), comptage et troncature de checkCoherence avec un faux `db`.
 *
 * Le comportement SQL réel (fiche sans mandat signalée ; mandat échu ou
 * erroné non signalé) est vérifié à part sur un Postgres local jetable, pas
 * ici : aucun pilote Postgres n'est installé pour les tests de l'ingest.
 */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  checkCoherence,
  formatOfficialWithoutMandate,
  officialProvenanceLabel,
  printCoherenceReport,
} from './check-coherence.js';

const dialect = new PgDialect();

/** Faux `db` : renvoie `rows` pour la liste, `count` pour le comptage de la règle. */
function fakeDb(
  listRows: Record<string, unknown>[],
  count: number,
): { db: NeonHttpDatabase; calls: string[] } {
  const calls: string[] = [];
  const db = {
    execute: vi.fn(async (query: unknown) => {
      const text = dialect.sqlToQuery(query as never).sql;
      calls.push(text);
      if (
        text.includes('count(*)::int as count') &&
        text.includes('from officials o')
      ) {
        return { rows: [{ count }] };
      }
      if (
        text.includes('from officials o') &&
        text.includes('not exists (select 1 from mandates m')
      ) {
        return { rows: listRows };
      }
      return { rows: [] };
    }),
  } as unknown as NeonHttpDatabase;
  return { db, calls };
}

function orphanRow(i: number): Record<string, unknown> {
  return {
    id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    slug: `fiche-fictive-${i}`,
    updated_at: '2026-12-01T10:00:00Z',
    an_id: null,
    senat_id: null,
    europarl_id: null,
  };
}

describe('officialProvenanceLabel', () => {
  it("nomme la source selon l'identifiant open data renseigné", () => {
    expect(
      officialProvenanceLabel({
        an_id: 'PA1',
        senat_id: null,
        europarl_id: null,
      }),
    ).toBe('AN');
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: '1234',
        europarl_id: null,
      }),
    ).toBe('Sénat');
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: null,
        europarl_id: '9',
      }),
    ).toBe('Parlement européen');
  });

  it('liste toutes les sources quand plusieurs identifiants sont présents', () => {
    expect(
      officialProvenanceLabel({
        an_id: 'PA1',
        senat_id: '1234',
        europarl_id: null,
      }),
    ).toBe('AN + Sénat');
  });

  it("signale l'absence de tout identifiant source", () => {
    expect(
      officialProvenanceLabel({
        an_id: null,
        senat_id: null,
        europarl_id: null,
      }),
    ).toBe('aucune (RNE ou saisie)');
  });
});

describe('formatOfficialWithoutMandate', () => {
  it('donne slug, id, updated_at et source, sans nom', () => {
    const line = formatOfficialWithoutMandate({
      id: 'abc',
      slug: 'fiche-fictive-1',
      updated_at: '2026-12-01',
      an_id: 'PA1',
      senat_id: null,
      europarl_id: null,
    });
    expect(line).toBe(
      'fiche-fictive-1 (id abc) : updated_at 2026-12-01, source : AN',
    );
  });

  it('tolère un slug absent', () => {
    expect(
      formatOfficialWithoutMandate({
        id: 'abc',
        slug: null,
        updated_at: '2026-12-01',
        an_id: null,
        senat_id: null,
        europarl_id: null,
      }),
    ).toContain('(sans slug)');
  });
});

describe('règle official_without_mandate (forme SQL)', () => {
  it('compte et liste par anti-jointure sur mandates, sans écriture', async () => {
    const { db, calls } = fakeDb([], 0);
    await checkCoherence(db);
    const rule = calls.filter((text) => text.includes('from officials o'));
    expect(rule).toHaveLength(2);
    for (const text of rule) {
      expect(text).toMatch(
        /not exists \(select 1 from mandates m where m\.official_id = o\.id\)/,
      );
      expect(text).not.toMatch(/\b(insert|update|delete|drop|alter|create)\b/i);
    }
    expect(
      rule.some(
        (text) => text.includes('limit $1') || text.includes('limit 200'),
      ),
    ).toBe(true);
  });

  it('ne filtre pas sur les dates de mandat : un mandat échu ou erroné compte comme une ligne', async () => {
    const { db, calls } = fakeDb([], 0);
    await checkCoherence(db);
    const rule = calls.filter((text) => text.includes('from officials o'));
    for (const text of rule) {
      expect(text).not.toMatch(/start_date|end_date/);
    }
  });
});

describe('checkCoherence : règle official_without_mandate', () => {
  it('signale une fiche sans mandat avec le compte exact et ses exemples', async () => {
    const { db } = fakeDb([orphanRow(1), orphanRow(2)], 2);
    const report = await checkCoherence(db);
    const rule = report.results.find(
      (r) => r.key === 'official_without_mandate',
    );
    expect(rule).toBeDefined();
    expect(rule?.count).toBe(2);
    expect(rule?.exact).toBe(true);
    expect(rule?.truncated).toBe(false);
    expect(rule?.samples).toHaveLength(2);
    expect(rule?.durationMs).toBeGreaterThanOrEqual(0);
    expect(report.totalIssues).toBeGreaterThanOrEqual(2);
  });

  it("ne signale rien quand la base n'a aucune fiche sans mandat", async () => {
    const { db } = fakeDb([], 0);
    const report = await checkCoherence(db);
    const rule = report.results.find(
      (r) => r.key === 'official_without_mandate',
    );
    expect(rule?.count).toBe(0);
    expect(rule?.samples).toEqual([]);
    expect(rule?.truncated).toBe(false);
  });

  it('garde le compte total au-delà de la liste limitée', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => orphanRow(i));
    const { db } = fakeDb(rows, 1234);
    const report = await checkCoherence(db);
    const rule = report.results.find(
      (r) => r.key === 'official_without_mandate',
    );
    expect(rule?.count).toBe(1234);
    expect(rule?.exact).toBe(true);
    expect(rule?.truncated).toBe(true);
    expect(rule?.samples).toHaveLength(200);
  });
});

describe('printCoherenceReport : règle official_without_mandate', () => {
  it('affiche le compte exact sans « + » et la durée de la règle', async () => {
    const { db } = fakeDb([orphanRow(1)], 1);
    const report = await checkCoherence(db);
    const warn = vi.fn();
    const info = vi.fn();
    printCoherenceReport(report, { info, warn });
    const line = warn.mock.calls
      .map((args) => String(args[0]))
      .find((text) => text.includes('Fiche élu sans aucune ligne de mandat'));
    expect(line).toMatch(/: 1 cas \(\d+ ms\)$/);
    expect(
      warn.mock.calls.some((args) =>
        String(args[0]).includes('fiche-fictive-1'),
      ),
    ).toBe(true);
  });
});
