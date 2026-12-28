/**
 * Tests de l'orchestration de la réparation #617 : dry-run sans écriture,
 * dry-run et apply annoncent les mêmes comptes (paires ignorées comprises),
 * second apply sans effet, sauvegarde avant application, refus (sans --backup,
 * fichier existant, sous le dépôt), restauration dans l'ordre. Faux magasin
 * en mémoire, données fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countSkips,
  parseBackup,
  runSenatRepairHomonymes,
  runSenatRepairRestore,
  type RepairStore,
} from './run-senat-repair-homonymes.js';
import type {
  RepairOfficial,
  RepairMandate,
} from './upsert/senat-homonymes-repair.js';

const off = (
  id: string,
  birth: string | null,
  senatId: string | null,
  slug: string,
): RepairOfficial => ({
  id,
  firstName: 'Jean',
  lastName: 'Durand',
  birthDate: birth,
  anId: null,
  europarlId: null,
  senatId,
  slug,
});
const etat = (body: unknown) =>
  (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
    })) as unknown as typeof fetch;
const SENATE_JSON = {
  results: [
    {
      Matricule: 'M1',
      Nom_usuel: 'Durand',
      Prenom_usuel: 'Jean',
      Date_naissance: '1980/06/08 00:00:00',
      Etat: 'ACTIF',
    },
  ],
};

interface FakeOptions {
  skippedPairs?: { keptId: string; dupId: string; reason: string }[];
  dupStillThere?: boolean;
}

function fakeStore(
  log: string[],
  officials: RepairOfficial[],
  mandates: RepairMandate[],
  opts: FakeOptions = {},
): RepairStore {
  return {
    async readOfficials() {
      log.push('read-officials');
      return officials;
    },
    async readMandates(ids) {
      return mandates.filter((m) => ids.includes(m.officialId));
    },
    async readReferencedMandateIds() {
      return new Set<string>();
    },
    async readRedirectMap() {
      return new Map<string, string>();
    },
    async snapshotOfficial(id) {
      return { id, slug: officials.find((o) => o.id === id)?.slug ?? null };
    },
    async snapshotMergeTables() {
      return {};
    },
    async snapshotMandates(ids) {
      return mandates.filter((m) => ids.includes(m.id)).map((m) => ({ ...m }));
    },
    async deleteMandates(ids) {
      log.push(`delete-mandates:${ids.join(',')}`);
    },
    async officialExists() {
      return opts.dupStillThere ?? false;
    },
    async setBirthDate() {
      log.push('set-birth');
    },
    async insertRedirects(rows) {
      log.push(`insert-redirects:${rows.length}`);
    },
    async deleteRedirects(rows) {
      log.push(`delete-redirects:${rows.length}`);
    },
    async restoreRows(table, rows) {
      log.push(`restore:${table}:${rows.length}`);
    },
    async mergePairs(pairs, dryRun) {
      log.push(`merge:${pairs.length}:dry=${dryRun}`);
      return {
        pairs: pairs.length,
        skipped: opts.skippedPairs?.length ?? 0,
        moved: 0,
        dropped: 0,
        dryRun,
        skippedPairs: opts.skippedPairs ?? [],
      };
    },
  };
}

describe('runSenatRepairHomonymes', () => {
  let dir: string;
  let repo: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'repair-617-'));
    repo = join(dir, 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const officials = [
    off('F', '1967-05-11', null, 'slug-f'),
    off('G', '1980-06-08', 'M1', 'slug-g'),
  ];
  const mandates: RepairMandate[] = [
    {
      id: 'mf',
      officialId: 'F',
      type: 'senateur',
      startDate: '2026-10-01',
      endDate: null,
    },
    {
      id: 'mg',
      officialId: 'G',
      type: 'senateur',
      startDate: '2026-10-01',
      endDate: null,
    },
  ];

  it("dry-run : compte les orphelines, n'écrit rien", async () => {
    const log: string[] = [];
    const report = await runSenatRepairHomonymes({
      apply: false,
      repoRoot: repo,
      store: fakeStore(log, officials, mandates),
      fetchFn: etat(SENATE_JSON),
    });
    expect(report.mode).toBe('dry-run');
    expect(report.mandatesDeleted).toBe(1);
    expect(report.orphans).toBe(1);
    expect(
      log.some(
        (l) =>
          l.startsWith('delete-mandates') || l.startsWith('insert-redirects'),
      ),
    ).toBe(false);
  });

  it('--apply sans --backup : refus', async () => {
    await expect(
      runSenatRepairHomonymes({
        apply: true,
        repoRoot: repo,
        store: fakeStore([], officials, mandates),
        fetchFn: etat(SENATE_JSON),
      }),
    ).rejects.toThrow('exige --backup');
  });

  it('--backup sous la racine du dépôt : refus', async () => {
    await expect(
      runSenatRepairHomonymes({
        apply: true,
        backupFile: join(repo, 'sauvegarde.json'),
        repoRoot: repo,
        store: fakeStore([], officials, mandates),
        fetchFn: etat(SENATE_JSON),
      }),
    ).rejects.toThrow('sous la racine du dépôt');
  });

  it('--apply : sauvegarde écrite avant la suppression du mandat', async () => {
    const log: string[] = [];
    const backupFile = join(dir, 'backup.json');
    await runSenatRepairHomonymes({
      apply: true,
      backupFile,
      repoRoot: repo,
      store: fakeStore(log, officials, mandates),
      fetchFn: etat(SENATE_JSON),
    });
    expect(existsSync(backupFile)).toBe(true);
    expect(
      parseBackup(readFileSync(backupFile, 'utf8')).deletions,
    ).toHaveLength(1);
    expect(log).toContain('delete-mandates:mf');
  });

  it('--apply : refus si la sauvegarde existe déjà, sans rien écrire', async () => {
    const backupFile = join(dir, 'backup.json');
    writeFileSync(backupFile, '{}');
    const log: string[] = [];
    await expect(
      runSenatRepairHomonymes({
        apply: true,
        backupFile,
        repoRoot: repo,
        store: fakeStore(log, officials, mandates),
        fetchFn: etat(SENATE_JSON),
      }),
    ).rejects.toThrow('fichier déjà présent');
    expect(log.some((l) => l.startsWith('delete-mandates'))).toBe(false);
  });

  it("paire ignorée par la fusion : exclue du dry-run comme de l'apply", async () => {
    const withMerge: RepairOfficial[] = [
      off('G', '1964-06-14', 'M1', 'slug-g'),
      off('H', '1964-06-13', null, 'slug-h'),
    ];
    const merges: RepairMandate[] = [
      {
        id: 'cg',
        officialId: 'G',
        type: 'conseiller_departemental',
        startDate: '2021-07-01',
        endDate: null,
      },
      {
        id: 'ch',
        officialId: 'H',
        type: 'conseiller_departemental',
        startDate: '2021-07-01',
        endDate: null,
      },
    ];
    const report = await runSenatRepairHomonymes({
      apply: false,
      repoRoot: repo,
      store: fakeStore([], withMerge, merges, {
        skippedPairs: [{ keptId: 'G', dupId: 'H', reason: 'deux conflit' }],
      }),
      fetchFn: etat({
        results: [
          {
            Matricule: 'M1',
            Nom_usuel: 'Durand',
            Prenom_usuel: 'Jean',
            Date_naissance: '1964/06/13 00:00:00',
            Etat: 'ACTIF',
          },
        ],
      }),
    });
    expect(report.merges).toBe(0);
    expect(report.redirects).toBe(0);
    expect(report.skippedMerges).toEqual([
      { keptId: 'G', dupId: 'H', reason: 'deux conflit' },
    ]);
  });

  it('--apply : redirections et naissance seulement si le doublon a disparu', async () => {
    const withMerge: RepairOfficial[] = [
      off('G', '1964-06-14', 'M1', 'slug-g'),
      off('H', '1964-06-13', null, 'slug-h'),
    ];
    const merges: RepairMandate[] = [
      {
        id: 'cg',
        officialId: 'G',
        type: 'conseiller_departemental',
        startDate: '2021-07-01',
        endDate: null,
      },
      {
        id: 'ch',
        officialId: 'H',
        type: 'conseiller_departemental',
        startDate: '2021-07-01',
        endDate: null,
      },
    ];
    const log: string[] = [];
    await runSenatRepairHomonymes({
      apply: true,
      backupFile: join(dir, 'b.json'),
      repoRoot: repo,
      store: fakeStore(log, withMerge, merges, { dupStillThere: true }),
      fetchFn: etat({
        results: [
          {
            Matricule: 'M1',
            Nom_usuel: 'Durand',
            Prenom_usuel: 'Jean',
            Date_naissance: '1964/06/13 00:00:00',
            Etat: 'ACTIF',
          },
        ],
      }),
    });
    expect(
      log.some((l) => l.startsWith('insert-redirects') || l === 'set-birth'),
    ).toBe(false);
  });

  it('dry-run et apply annoncent les mêmes comptes, puis le second apply ne planifie rien', async () => {
    const state = {
      officials: [
        {
          id: 'G',
          firstName: 'Jean',
          lastName: 'Durand',
          birthDate: '1964-06-14',
          anId: null,
          europarlId: null,
          senatId: 'M1',
          slug: 'slug-g',
        },
        {
          id: 'H',
          firstName: 'Jean',
          lastName: 'Durand',
          birthDate: '1964-06-13',
          anId: null,
          europarlId: null,
          senatId: null,
          slug: 'slug-h',
        },
        {
          id: 'F',
          firstName: 'Paul',
          lastName: 'Martin',
          birthDate: '1967-05-11',
          anId: null,
          europarlId: null,
          senatId: null,
          slug: 'slug-f',
        },
        {
          id: 'X',
          firstName: 'Paul',
          lastName: 'Martin',
          birthDate: '1980-06-08',
          anId: null,
          europarlId: null,
          senatId: 'M3',
          slug: 'slug-x',
        },
      ] as RepairOfficial[],
      mandates: [
        {
          id: 'cg',
          officialId: 'G',
          type: 'conseiller_departemental',
          startDate: '2021-07-01',
          endDate: null,
        },
        {
          id: 'ch',
          officialId: 'H',
          type: 'conseiller_departemental',
          startDate: '2021-07-01',
          endDate: null,
        },
        {
          id: 'mf',
          officialId: 'F',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'mx',
          officialId: 'X',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
      ] as RepairMandate[],
      redirects: new Map<string, string>(),
    };
    const stateful = (): RepairStore => ({
      async readOfficials() {
        return state.officials;
      },
      async readMandates(ids) {
        return state.mandates.filter((m) => ids.includes(m.officialId));
      },
      async readReferencedMandateIds() {
        return new Set<string>();
      },
      async readRedirectMap() {
        return new Map(state.redirects);
      },
      async snapshotOfficial(id) {
        return { id };
      },
      async snapshotMergeTables() {
        return {};
      },
      async snapshotMandates(ids) {
        return state.mandates
          .filter((m) => ids.includes(m.id))
          .map((m) => ({ ...m }));
      },
      async deleteMandates(ids) {
        state.mandates = state.mandates.filter((m) => !ids.includes(m.id));
      },
      async officialExists(id) {
        return state.officials.some((o) => o.id === id);
      },
      async setBirthDate(id, d) {
        state.officials = state.officials.map((o) =>
          o.id === id ? { ...o, birthDate: d } : o,
        );
      },
      async insertRedirects(rows) {
        for (const r of rows) state.redirects.set(r.oldSlug, r.officialId);
      },
      async deleteRedirects(rows) {
        for (const r of rows) state.redirects.delete(r.oldSlug);
      },
      async restoreRows() {},
      async mergePairs(pairs, dryRun) {
        if (!dryRun)
          for (const p of pairs)
            state.officials = state.officials.filter((o) => o.id !== p.dupId);
        return {
          pairs: pairs.length,
          skipped: 0,
          moved: 0,
          dropped: 0,
          dryRun,
          skippedPairs: [],
        };
      },
    });
    const senate = etat({
      results: [
        {
          Matricule: 'M1',
          Nom_usuel: 'Durand',
          Prenom_usuel: 'Jean',
          Date_naissance: '1964/06/13 00:00:00',
          Etat: 'ACTIF',
        },
        {
          Matricule: 'M3',
          Nom_usuel: 'Martin',
          Prenom_usuel: 'Paul',
          Date_naissance: '1980/06/08 00:00:00',
          Etat: 'ACTIF',
        },
      ],
    });
    const dry = await runSenatRepairHomonymes({
      apply: false,
      repoRoot: repo,
      store: stateful(),
      fetchFn: senate,
    });
    const applied = await runSenatRepairHomonymes({
      apply: true,
      backupFile: join(dir, 'b.json'),
      repoRoot: repo,
      store: stateful(),
      fetchFn: senate,
    });
    expect({
      merges: applied.merges,
      redirects: applied.redirects,
      mandatesDeleted: applied.mandatesDeleted,
    }).toEqual({
      merges: dry.merges,
      redirects: dry.redirects,
      mandatesDeleted: dry.mandatesDeleted,
    });
    expect(applied.merges).toBe(1);
    expect(applied.redirects).toBe(1);
    const again = await runSenatRepairHomonymes({
      apply: true,
      backupFile: join(dir, 'c.json'),
      repoRoot: repo,
      store: stateful(),
      fetchFn: senate,
    });
    expect({
      merges: again.merges,
      redirects: again.redirects,
      mandatesDeleted: again.mandatesDeleted,
    }).toEqual({ merges: 0, redirects: 0, mandatesDeleted: 0 });
  });
});

describe('restauration', () => {
  it("rejette un fichier d'un autre type", () => {
    expect(() => parseBackup('{"kind":"autre","version":1}')).toThrow(
      'type attendu',
    );
  });

  it('supprime les redirections créées, puis remet fiches, lignes puis mandats retirés', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'restore-617-'));
    try {
      const file = join(dir, 'backup.json');
      writeFileSync(
        file,
        JSON.stringify({
          version: 1,
          kind: 'senat-homonymes-617',
          createdAt: '2026-12-28T00:00:00Z',
          deletions: [{ officialId: 'F', mandates: [{ id: 'mf' }] }],
          merges: [
            {
              keptId: 'G',
              dupId: 'H',
              keptRow: { id: 'G' },
              dupRow: { id: 'H' },
              tables: { mandates: [{ id: 'mh' }] },
              redirects: [{ oldSlug: 'h', officialId: 'G' }],
            },
          ],
        }),
      );
      const log: string[] = [];
      const n = await runSenatRepairRestore(file, {
        store: fakeStore(log, [], []),
      });
      expect(n).toBe(2);
      expect(log).toEqual([
        'delete-redirects:1',
        'restore:officials:1',
        'restore:officials:1',
        'restore:mandates:1',
        'restore:mandates:1',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ne supprime que les redirections de la sauvegarde (une redirection préexistante n'y figure pas)", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'restore-617-'));
    try {
      const file = join(dir, 'backup.json');
      // Redirection préexistante (old « pre » → G) : absente de `redirects`, donc jamais supprimée.
      writeFileSync(
        file,
        JSON.stringify({
          version: 1,
          kind: 'senat-homonymes-617',
          createdAt: '2026-12-28T00:00:00Z',
          deletions: [],
          merges: [
            {
              keptId: 'G',
              dupId: 'H',
              keptRow: { id: 'G' },
              dupRow: { id: 'H' },
              tables: {},
              redirects: [{ oldSlug: 'h', officialId: 'G' }],
            },
          ],
        }),
      );
      const deleted: string[] = [];
      const store = {
        ...fakeStore([], [], []),
        deleteRedirects: async (rows: { oldSlug: string }[]) => {
          deleted.push(...rows.map((r) => r.oldSlug));
        },
      };
      await runSenatRepairRestore(file, { store });
      expect(deleted).toEqual(['h']);
      expect(deleted).not.toContain('pre');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('countSkips compte par règle et par raison', () => {
    const c = countSkips({
      mandateDeletions: [],
      merges: [],
      orphans: [],
      skipped: [
        { rule: 'doublon', officialId: 'a', reason: 'x' },
        { rule: 'doublon', officialId: 'b', reason: 'x' },
      ],
    });
    expect(c.byRule).toEqual({ doublon: 2 });
    expect(c.byReason).toEqual({ 'doublon : x': 2 });
  });
});
