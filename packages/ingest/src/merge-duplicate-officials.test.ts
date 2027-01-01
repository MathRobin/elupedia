/**
 * Tests de merge-duplicate-officials.ts sans base : couverture des tables
 * par NATURAL_KEYS (vérifiée contre le schéma Drizzle) et garantie qu'un
 * dry-run n'émet aucune écriture (SQL rendu via PgDialect).
 */
import { describe, it, expect, vi } from 'vitest';
import { getTableName, getTableColumns } from 'drizzle-orm';
import { PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import * as schema from '@elupedia/shared';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  NATURAL_KEYS,
  applyTableMerge,
  finalSlug,
  mergeDuplicateOfficials,
  planTableMerge,
} from './merge-duplicate-officials.js';
import { logger } from './logger.js';

function tablesReferencingOfficials(): string[] {
  const names: string[] = [];
  for (const value of Object.values(schema)) {
    if (typeof value !== 'object' || value === null) continue;
    if (!(Symbol.for('drizzle:Name') in value)) continue;
    const table = value as PgTable;
    const columns = getTableColumns(table);
    if ('officialId' in columns && getTableName(table) !== 'officials') {
      names.push(getTableName(table));
    }
  }
  return names.sort();
}

describe('NATURAL_KEYS', () => {
  it('covers every schema table that references officials', () => {
    expect(Object.keys(NATURAL_KEYS).sort()).toEqual(
      tablesReferencingOfficials(),
    );
  });

  it('only names columns that exist in the schema', () => {
    for (const value of Object.values(schema)) {
      if (typeof value !== 'object' || value === null) continue;
      if (!(Symbol.for('drizzle:Name') in value)) continue;
      const table = value as PgTable;
      const keys = NATURAL_KEYS[getTableName(table)];
      if (!keys) continue;
      const sqlColumns = Object.values(getTableColumns(table)).map(
        (column) => column.name,
      );
      for (const key of keys) expect(sqlColumns).toContain(key);
    }
  });
});

const dialect = new PgDialect();

/**
 * Mock DB : la première requête (recherche des paires) renvoie une paire, les
 * comptages renvoient 1 déplacée / 1 supprimée, tout le reste renvoie vide.
 * Chaque SQL émis est rendu en texte pour inspection.
 */
const cadicPair = {
  name: 'Olivier Cadic',
  birth_date: '1962-04-22',
  kept_id: 'kept-1',
  kept_slug: 'olivier-cadic-1',
  kept_an_id: null as string | null,
  kept_europarl_id: null as string | null,
  dup_id: 'dup-1',
  dup_slug: 'olivier-cadic-2',
  dup_an_id: 'PA703525' as string | null,
  dup_europarl_id: null as string | null,
};

function createMockDb(
  pair = cadicPair,
  blockingProposals = 0,
  decreeConflicts: unknown[] = [],
) {
  const statements: string[] = [];
  const db = {
    execute: vi.fn(async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
      const text = dialect.sqlToQuery(query).sql.toLowerCase();
      statements.push(text);
      if (
        text.includes('from ranked kept') &&
        text.includes('join ranked dup')
      ) {
        return { rows: [pair] };
      }
      if (text.includes('kept.decree_url <> dup.decree_url')) {
        return { rows: decreeConflicts };
      }
      if (text.includes('from mandate_proposals p')) {
        return { rows: [{ n: blockingProposals }] };
      }
      if (text.includes('count(*) filter')) {
        return { rows: [{ dropped: 1, moved: 1 }] };
      }
      return { rows: [] };
    }),
  };
  return { db, statements };
}

describe('finalSlug', () => {
  const base = {
    name: '',
    birthDate: '',
    keptId: 'k',
    keptAnId: null,
    keptEuroparlId: null,
    dupId: 'd',
    dupAnId: null,
    dupEuroparlId: null,
  };
  it('takes over the canonical slug when the kept one is a suffixed variant', () => {
    expect(
      finalSlug({
        ...base,
        keptSlug: 'marie-pierre-mouton-1',
        dupSlug: 'marie-pierre-mouton',
      }),
    ).toBe('marie-pierre-mouton');
  });
  it('keeps the kept slug otherwise', () => {
    expect(
      finalSlug({
        ...base,
        keptSlug: 'olivier-cadic-1',
        dupSlug: 'olivier-cadic-2',
      }),
    ).toBe('olivier-cadic-1');
    expect(finalSlug({ ...base, keptSlug: 'a-b', dupSlug: 'a-b-1' })).toBe(
      'a-b',
    );
    expect(finalSlug({ ...base, keptSlug: 'a-b-1', dupSlug: null })).toBe(
      'a-b-1',
    );
  });
});

describe('mergeDuplicateOfficials', () => {
  it('option pairs : fusionne seulement la paire choisie, pas celle que le détecteur trouverait', async () => {
    const statements: { text: string; params: unknown[] }[] = [];
    const db = {
      execute: vi.fn(async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
        const q = dialect.sqlToQuery(query);
        statements.push({ text: q.sql.toLowerCase(), params: q.params });
        if (
          q.sql.toLowerCase().includes('from ranked kept') &&
          q.sql.toLowerCase().includes('join ranked dup')
        ) {
          return { rows: [cadicPair] }; // le détecteur trouverait la paire « dup-1 »
        }
        if (q.sql.toLowerCase().includes('from mandate_proposals p'))
          return { rows: [{ n: 0 }] };
        if (q.sql.toLowerCase().includes('count(*) filter'))
          return { rows: [{ dropped: 0, moved: 0 }] };
        return { rows: [] };
      }),
    };
    const chosen = {
      name: 'choisie',
      birthDate: '1980-01-01',
      keptId: 'kept-x',
      keptSlug: 'kept-x-slug',
      keptAnId: null,
      keptEuroparlId: null,
      dupId: 'dup-chosen',
      dupSlug: 'dup-chosen-slug',
      dupAnId: null,
      dupEuroparlId: null,
    };
    const deletesOf = (ids: string[]) =>
      statements.filter(
        (s) =>
          s.text.includes('delete from officials') &&
          ids.some((id) => s.params.includes(id)),
      );
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
      pairs: [chosen],
    });
    expect(summary.pairs).toBe(1);
    expect(deletesOf(['dup-chosen']).length).toBe(1);
    expect(deletesOf(['dup-1']).length).toBe(0);
  });

  it('réaffecte une redirection préexistante du doublon vers la fiche conservée', async () => {
    const statements: { text: string; params: unknown[] }[] = [];
    const db = {
      execute: vi.fn(async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
        const rendered = dialect.sqlToQuery(query);
        const text = rendered.sql.toLowerCase();
        statements.push({ text, params: rendered.params });
        if (
          text.includes('from ranked kept') &&
          text.includes('join ranked dup')
        )
          return { rows: [cadicPair] };
        if (text.includes('from mandate_proposals p'))
          return { rows: [{ n: 0 }] };
        if (text.includes('count(*) filter'))
          return { rows: [{ dropped: 0, moved: 1 }] };
        return { rows: [] };
      }),
    };
    await mergeDuplicateOfficials(db as never, { dryRun: false });
    // Cible : la réaffectation pointe la fiche conservée ($1) à la place du doublon ($2).
    const RE =
      /update\s+"?official_slug_redirects"?\s+set\s+official_id\s*=\s*\$1\s+where\s+official_id\s*=\s*\$2/;
    const update = statements.find((s) => RE.test(s.text));
    expect(update).toBeDefined();
    expect(update?.params).toEqual([cadicPair.kept_id, cadicPair.dup_id]);
  });

  it('option pairs vide : aucune fusion, même si le détecteur trouverait une paire', async () => {
    const { db, statements } = createMockDb();
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
      pairs: [],
    });
    expect(summary.pairs).toBe(0);
    expect(statements.some((s) => /delete from officials/.test(s))).toBe(false);
  });

  it('in dry-run, reports the plan and issues no write', async () => {
    const { db, statements } = createMockDb();
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: true,
    });

    expect(summary).toMatchObject({ pairs: 1, skipped: 0, dryRun: true });
    expect(summary.moved).toBe(Object.keys(NATURAL_KEYS).length);
    expect(summary.dropped).toBe(Object.keys(NATURAL_KEYS).length);
    expect(statements.some((s) => /^\s*(delete|update)/.test(s))).toBe(false);
  });

  it('skips the pair and writes nothing when a proposal points at a duplicate mandate', async () => {
    const { db, statements } = createMockDb(cadicPair, 1);
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
    });
    expect(summary.skipped).toBe(1);
    expect(summary.pairs).toBe(0);
    expect(statements.some((s) => /^\s*(delete|update|insert)/.test(s))).toBe(
      false,
    );
  });

  it('in dry-run, skips the blocked pair and writes nothing either', async () => {
    const { db, statements } = createMockDb(cadicPair, 1);
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: true,
    });
    expect(summary.skipped).toBe(1);
    expect(summary.pairs).toBe(0);
    expect(statements.some((s) => /^\s*(delete|update|insert)/.test(s))).toBe(
      false,
    );
  });

  it('with --apply, drops duplicates before moving rows, then transfers an_id and deletes the AN official', async () => {
    const { db, statements } = createMockDb();
    await mergeDuplicateOfficials(db as never, { dryRun: false });

    const writes = statements.filter((s) => /^\s*(delete|update)/.test(s));
    // D'abord la reprise des dates de fin et des liens de décret, que la
    // suppression des mandats en doublon rendrait impossible ensuite.
    expect(writes[0]).toMatch(/^\s*update mandates kept\s+set end_date/);
    expect(writes[1]).toMatch(/^\s*update mandates kept\s+set decree_url/);
    // Puis, par table : un delete (doublons) puis un update (réaffectation).
    expect(writes[2]).toMatch(/^\s*delete from "mandates"/);
    expect(writes[3]).toMatch(/^\s*update "mandates"/);
    // Fin : libération de l'an_id, pose sur la fiche conservée, suppression.
    const last = writes.slice(-3);
    expect(last[0]).toMatch(/update officials set "an_id" = null/);
    expect(last[1]).toMatch(/update officials set "an_id" = \$\d/);
    expect(last[2]).toMatch(/delete from officials where id = \$\d/);
  });

  it('reprend le lien du décret du mandat en doublon avant de le supprimer (#538)', async () => {
    const { db, statements } = createMockDb();
    await mergeDuplicateOfficials(db as never, { dryRun: false });
    const decreeIndex = statements.findIndex((s) =>
      /^\s*update mandates kept\s+set decree_url\s*=\s*dup\.decree_url/.test(s),
    );
    const deleteIndex = statements.findIndex((s) =>
      /^\s*delete from "mandates"/.test(s),
    );
    expect(decreeIndex).toBeGreaterThanOrEqual(0);
    expect(decreeIndex).toBeLessThan(deleteIndex);
    expect(statements[decreeIndex]).toMatch(/kept\.decree_url is null/);
    expect(statements[decreeIndex]).toMatch(/dup\.decree_url is not null/);
  });

  it('transfers the europarl_id of the deleted official', async () => {
    const { db, statements } = createMockDb({
      ...cadicPair,
      dup_an_id: null,
      dup_europarl_id: '5565',
    });
    await mergeDuplicateOfficials(db as never, { dryRun: false });

    const writes = statements.filter((s) => /^\s*(delete|update)/.test(s));
    const last = writes.slice(-3);
    expect(last[0]).toMatch(/update officials set "europarl_id" = null/);
    expect(last[1]).toMatch(/update officials set "europarl_id" = \$\d/);
    expect(last[2]).toMatch(/delete from officials where id = \$\d/);
  });

  it('skips a pair whose two sides carry different an_id', async () => {
    const { db, statements } = createMockDb({
      ...cadicPair,
      kept_an_id: 'PA1',
      dup_an_id: 'PA2',
    });
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
    });
    expect(summary).toMatchObject({ pairs: 0, skipped: 1 });
    expect(statements).toHaveLength(1);
  });

  it('skips a pair whose two sides carry different europarl_id', async () => {
    const { db, statements } = createMockDb({
      ...cadicPair,
      kept_europarl_id: '1',
      dup_europarl_id: '2',
    });
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
    });
    expect(summary).toMatchObject({ pairs: 0, skipped: 1 });
    expect(statements).toHaveLength(1);
  });
});

describe('senate_seats : une place par fiche (#511)', () => {
  type Pair = Parameters<typeof planTableMerge>[1];
  type Db = Parameters<typeof planTableMerge>[0];
  const pair = { keptId: 'kept-id', dupId: 'dup-id' } as unknown as Pair;

  function fakeDb(rows: Record<string, unknown>[] = []) {
    const queries: { text: string; params: unknown[] }[] = [];
    const db = {
      execute: vi.fn(async (query: unknown) => {
        const rendered = new PgDialect().sqlToQuery(query as never);
        queries.push({ text: rendered.sql, params: rendered.params });
        return { rows };
      }),
    };
    return { db: db as unknown as Db, queries };
  }

  it('planifie une suppression quand les deux fiches ont une place', async () => {
    const { db } = fakeDb([{ dropped: 1, moved: 0 }]);
    await expect(planTableMerge(db, pair, 'senate_seats')).resolves.toEqual({
      table: 'senate_seats',
      dropped: 1,
      moved: 0,
    });
  });

  it('planifie une réaffectation quand seule la fiche en doublon a une place', async () => {
    const { db } = fakeDb([{ dropped: 0, moved: 1 }]);
    await expect(planTableMerge(db, pair, 'senate_seats')).resolves.toEqual({
      table: 'senate_seats',
      dropped: 0,
      moved: 1,
    });
  });

  it('supprime la ligne du doublon avant de la réaffecter (pas de collision sur la clé primaire)', async () => {
    const { db, queries } = fakeDb();
    await applyTableMerge(db, pair, 'senate_seats');
    expect(queries).toHaveLength(2);
    expect(queries[0].text).toMatch(/^\s*delete from/);
    expect(queries[0].text).toMatch(/exists/);
    expect(queries[1].text).toMatch(/^\s*update/);
    expect(queries[1].text).not.toMatch(/delete/);
    expect(queries.every((q) => q.params.includes('kept-id'))).toBe(true);
    expect(queries.every((q) => q.params.includes('dup-id'))).toBe(true);
  });
});

describe("senate_seats : aucune place de part et d'autre (#511)", () => {
  it('ne planifie ni suppression ni réaffectation', async () => {
    const pair = {
      keptId: 'kept-id',
      dupId: 'dup-id',
    } as unknown as Parameters<typeof planTableMerge>[1];
    const db = {
      execute: vi.fn(async () => ({ rows: [{ dropped: 0, moved: 0 }] })),
    } as unknown as Parameters<typeof planTableMerge>[0];
    await expect(planTableMerge(db, pair, 'senate_seats')).resolves.toEqual({
      table: 'senate_seats',
      dropped: 0,
      moved: 0,
    });
  });
});

describe('liens de décret différents lors d’une fusion (#538, lot 3)', () => {
  const conflict = {
    kept_mandate_id: 'mandat-garde',
    kept_url: 'https://www.legifrance.gouv.fr/jorf/id/AAA',
    dup_mandate_id: 'mandat-doublon',
    dup_url: 'https://www.legifrance.gouv.fr/jorf/id/BBB',
  };

  it('signale le lien écarté dans le journal, en dry-run, sans nom d’élu', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const { db, statements } = createMockDb(cadicPair, 0, [conflict]);
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: true,
    });
    expect(summary.decreeConflicts).toBe(1);
    const line = warn.mock.calls
      .map((c) => String(c[0]))
      .find((m) => m.includes('lien de décret différent'));
    expect(line).toContain('mandat-garde');
    expect(line).toContain('mandat-doublon');
    expect(line).toContain(conflict.kept_url);
    expect(line).toContain(conflict.dup_url);
    expect(line).not.toContain(cadicPair.name);
    expect(statements.some((s) => /^\s*(delete|update)/.test(s))).toBe(false);
    warn.mockRestore();
  });

  it('signale aussi avec --apply, et garde le lien de la fiche conservée', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const { db, statements } = createMockDb(cadicPair, 0, [conflict]);
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: false,
    });
    expect(summary.decreeConflicts).toBe(1);
    expect(
      warn.mock.calls.some((c) => String(c[0]).includes(conflict.dup_url)),
    ).toBe(true);
    // La reprise ne remplace jamais un lien déjà présent sur la fiche conservée.
    const fill = statements.find((s) => /set decree_url/.test(s));
    expect(fill).toMatch(/kept\.decree_url is null/);
    warn.mockRestore();
  });

  it('ne signale aucun conflit quand le mock n’en renvoie pas, et émet le filtre SQL des liens non vides et différents', async () => {
    const { db, statements } = createMockDb(cadicPair, 0, []);
    const summary = await mergeDuplicateOfficials(db as never, {
      dryRun: true,
    });
    expect(summary.decreeConflicts).toBe(0);
    // Le mock ne l'évalue pas : on vérifie la requête émise.
    const query = statements.find((s) =>
      s.includes('kept.decree_url <> dup.decree_url'),
    );
    expect(query).toBeDefined();
    expect(query).toMatch(/kept\.decree_url is not null/);
    expect(query).toMatch(/dup\.decree_url is not null/);
  });
});

describe('crédit photo suit la photo lors d’une fusion (#727)', () => {
  it('reprend le crédit du doublon seulement si la fiche conservée n’a pas de photo', async () => {
    const statements: string[] = [];
    const db = {
      execute: vi.fn(async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
        const text = dialect.sqlToQuery(query).sql.toLowerCase();
        statements.push(text);
        if (text.includes('count(*) filter'))
          return { rows: [{ dropped: 0, moved: 0 }] };
        if (text.includes('from mandate_proposals p'))
          return { rows: [{ n: 0 }] };
        return { rows: [] };
      }),
    };
    await mergeDuplicateOfficials(db as never, {
      dryRun: false,
      pairs: [
        {
          name: 'x',
          birthDate: '1980-01-01',
          keptId: 'kept-1',
          keptSlug: 'kept-1-slug',
          keptAnId: null,
          keptEuroparlId: null,
          dupId: 'dup-1',
          dupSlug: 'dup-1-slug',
          dupAnId: null,
          dupEuroparlId: null,
        },
      ],
    });
    const fill = statements.find((s) => s.includes('photo_credit_author ='));
    expect(fill).toBeDefined();
    expect(fill).toContain(
      'case when kept.photo_url is null then dup.photo_credit_author',
    );
    expect(fill).toContain(
      'photo_credit_source_url = case when kept.photo_url is null',
    );
  });
});
