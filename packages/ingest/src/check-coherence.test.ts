/**
 * Tests de la règle official_without_mandate (check-coherence.ts) sans base.
 *
 * Ce que la suite vérifie :
 * - officialsWithoutMandate, fonction pure qui est le MIROIR du prédicat SQL
 *   de la règle, sur les trois cas du ticket #556 et deux cas de bord ;
 * - la requête rendue (PgDialect), comparée en entier : tout filtre ajouté à
 *   la sous-requête (erroned, end_date, start_date...) fait échouer le test ;
 * - le comptage exact et la troncature de checkCoherence, avec un faux `db`.
 *
 * Ce que la suite NE vérifie PAS : la requête SQL elle-même n'est pas
 * exécutée (aucun pilote Postgres n'est installé pour les tests de l'ingest).
 * Son comportement a été vérifié à part sur un Postgres local jetable (voir
 * la description de la PR #606).
 *
 * Données fictives uniquement.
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
  officialsWithoutMandate,
  printCoherenceReport,
} from './check-coherence.js';

const dialect = new PgDialect();

/** Rendu SQL d\x27une requête drizzle, espaces normalisés. */
function renderSql(query: unknown): string {
  return dialect
    .sqlToQuery(query as never)
    .sql.replace(/\s+/g, ' ')
    .trim();
}

const LIST_SQL =
  'select o.id, o.slug, o.updated_at, o.an_id, o.senat_id, o.europarl_id from officials o where not exists (select 1 from mandates m where m.official_id = o.id) order by o.id limit $1';
const COUNT_SQL =
  'select count(*)::int as count from officials o where not exists (select 1 from mandates m where m.official_id = o.id)';

/** Faux `db` : renvoie `listRows` pour la liste et `count` pour le comptage de la règle. */
function fakeDb(
  listRows: Record<string, unknown>[],
  count: number,
): { db: NeonHttpDatabase; calls: string[] } {
  const calls: string[] = [];
  const db = {
    execute: vi.fn(async (query: unknown) => {
      const text = renderSql(query);
      calls.push(text);
      if (text === COUNT_SQL) return { rows: [{ count }] };
      if (text === LIST_SQL) return { rows: listRows };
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

describe('officialsWithoutMandate (miroir du prédicat SQL)', () => {
  const FICHE_ECHUE = { id: 'a', slug: 'fiche-echue' };
  const FICHE_ERRONEE = { id: 'b', slug: 'fiche-erronee' };
  const FICHE_SANS_MANDAT = { id: 'c', slug: 'fiche-sans-mandat' };

  it('fiche avec un mandat échu : non signalée', () => {
    // Mandat clos en 2007 : une ligne suffit, la date n\x27entre pas en jeu.
    const mandates = [{ officialId: 'a' }];
    expect(officialsWithoutMandate([FICHE_ECHUE], mandates)).toEqual([]);
  });

  it('fiche dont tous les mandats sont erronés : non signalée', () => {
    // Fin avant début, mandats en double : des lignes existent, la fiche reste servie.
    const mandates = [{ officialId: 'b' }, { officialId: 'b' }];
    expect(officialsWithoutMandate([FICHE_ERRONEE], mandates)).toEqual([]);
  });

  it('fiche sans aucun mandat : signalée', () => {
    expect(officialsWithoutMandate([FICHE_SANS_MANDAT], [])).toEqual([
      FICHE_SANS_MANDAT,
    ]);
  });

  it('fiche à plusieurs mandats : non signalée', () => {
    const mandates = [
      { officialId: 'a' },
      { officialId: 'a' },
      { officialId: 'a' },
    ];
    expect(officialsWithoutMandate([FICHE_ECHUE], mandates)).toEqual([]);
  });

  it('fiche sans slug : signalée avec slug null', () => {
    const sansSlug = { id: 'd', slug: null };
    expect(officialsWithoutMandate([sansSlug], [{ officialId: 'a' }])).toEqual([
      sansSlug,
    ]);
  });

  it('ne signale que les fiches sans ligne parmi plusieurs', () => {
    const officials = [FICHE_ECHUE, FICHE_ERRONEE, FICHE_SANS_MANDAT];
    const mandates = [{ officialId: 'a' }, { officialId: 'b' }];
    expect(officialsWithoutMandate(officials, mandates)).toEqual([
      FICHE_SANS_MANDAT,
    ]);
  });
});

describe('requête de la règle (SQL rendu en entier)', () => {
  // Compare la requête entière : tout filtre ajouté (erroned, start_date,
  // end_date...) change le texte et fait échouer ces tests.
  it('liste : anti-jointure sur mandates, sans autre filtre', async () => {
    const { db, calls } = fakeDb([], 0);
    await checkCoherence(db);
    expect(calls).toContain(LIST_SQL);
  });

  it('comptage : même sous-requête, sans autre filtre', async () => {
    const { db, calls } = fakeDb([], 0);
    await checkCoherence(db);
    expect(calls).toContain(COUNT_SQL);
  });
});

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

  it("signale l'absence de tout identifiant source (déduction, pas donnée stockée)", () => {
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
  it('donne slug, id, date du jour et source, sans nom ni heure', () => {
    const line = formatOfficialWithoutMandate({
      id: 'abc',
      slug: 'fiche-fictive-1',
      updated_at: '2026-12-01 10:00:00.123+00',
      an_id: 'PA1',
      senat_id: null,
      europarl_id: null,
    });
    expect(line).toBe(
      'fiche-fictive-1 (id abc) : mis à jour le 2026-12-01, source : AN',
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

describe('checkCoherence : comptage et troncature de la règle', () => {
  it('compte exact et liste complète quand il y a peu de cas', async () => {
    const { db } = fakeDb([orphanRow(1), orphanRow(2)], 2);
    const report = await checkCoherence(db);
    const rule = report.results.find(
      (r) => r.key === 'official_without_mandate',
    );
    expect(rule?.count).toBe(2);
    expect(rule?.exact).toBe(true);
    expect(rule?.truncated).toBe(false);
    expect(rule?.samples).toHaveLength(2);
  });

  it("compte à zéro sans exemple quand aucune fiche n'est sans mandat", async () => {
    const { db } = fakeDb([], 0);
    const report = await checkCoherence(db);
    const rule = report.results.find(
      (r) => r.key === 'official_without_mandate',
    );
    expect(rule?.count).toBe(0);
    expect(rule?.samples).toEqual([]);
    expect(rule?.truncated).toBe(false);
  });

  it('garde le compte total au-delà de la liste limitée à 200', async () => {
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
