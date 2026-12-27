/**
 * Tests de l'audit des homonymes sénat (#609) : calcul pur, pagination,
 * DATABASE_URL absente, fichier `--list` (écriture hors dépôt, refus). Données
 * fictives, faux client en mémoire, sans base ni réseau.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe('auditSenatHomonyms', () => {
  it('compte les clés partagées, les mandats sénateur et les députés clos à la date de début', async () => {
    const { auditSenatHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const report = auditSenatHomonyms(
      [
        {
          id: 'a',
          firstName: 'Jean',
          lastName: 'Exemple',
          birthDate: '1970-01-01',
          anId: null,
          senatId: null,
        },
        {
          id: 'b',
          firstName: 'Jean',
          lastName: 'Exemple',
          birthDate: null,
          anId: null,
          senatId: 'S-1',
        },
        {
          id: 'c',
          firstName: 'Marie',
          lastName: 'Fictive',
          birthDate: null,
          anId: 'AN-9',
          senatId: null,
        },
        {
          id: 'd',
          firstName: 'Paul',
          lastName: 'Unique',
          birthDate: null,
          anId: null,
          senatId: null,
        },
      ],
      [
        {
          id: 'm1',
          officialId: 'a',
          type: 'depute',
          startDate: '2017-06-21',
          endDate: '2026-10-01',
        },
        {
          id: 'm2',
          officialId: 'b',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm3',
          officialId: 'c',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm4',
          officialId: 'd',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm5',
          officialId: 'd',
          type: 'senateur',
          startDate: '2020-10-01',
          endDate: '2026-10-01',
        },
      ],
    );
    expect(report.officialsTotal).toBe(4);
    expect(report.sharedKeys).toBe(1);
    expect(report.officialsInSharedKeys).toBe(2);
    expect(report.sharedKeysWithSourceId).toBe(1);
    expect(report.senateurActiveTotal).toBe(3);
    expect(report.senateurActiveOnSharedKey).toBe(1);
    expect(report.senateur2026Total).toBe(3);
    expect(report.senateur2026OnSharedKey).toBe(1);
    expect(report.deputeClosedAtStart).toBe(1);
    expect(report.deputeClosedAtStartOnSharedKey).toBe(1);
    expect(report.sharedCases.map((c) => c.officialId)).toEqual(['a', 'b']);
  });

  it('ne signale aucun cas quand toutes les clés sont uniques', async () => {
    const { auditSenatHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const report = auditSenatHomonyms(
      [
        {
          id: 'd',
          firstName: 'Paul',
          lastName: 'Unique',
          birthDate: null,
          anId: null,
          senatId: null,
        },
      ],
      [
        {
          id: 'm4',
          officialId: 'd',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
      ],
    );
    expect(report.sharedKeys).toBe(0);
    expect(report.senateurActiveOnSharedKey).toBe(0);
    expect(report.sharedCases).toEqual([]);
  });
});

const OFFICIALS = [
  {
    id: 'a1',
    firstName: 'Jean',
    lastName: 'Exemple',
    birthDate: '1970-01-01',
    anId: null,
    senatId: null,
  },
  {
    id: 'a2',
    firstName: 'Jean',
    lastName: 'Exemple',
    birthDate: null,
    anId: null,
    senatId: 'S-1',
  },
  {
    id: 'a3',
    firstName: 'Marie',
    lastName: 'Fictive',
    birthDate: null,
    anId: 'AN-9',
    senatId: null,
  },
  {
    id: 'a4',
    firstName: 'Paul',
    lastName: 'Unique',
    birthDate: null,
    anId: null,
    senatId: null,
  },
  {
    id: 'a5',
    firstName: 'Léa',
    lastName: 'Test',
    birthDate: null,
    anId: null,
    senatId: null,
  },
];

const MANDATES = [
  {
    id: 'm1',
    officialId: 'a1',
    type: 'depute',
    startDate: '2017-06-21',
    endDate: '2026-10-01',
  },
  {
    id: 'm2',
    officialId: 'a2',
    type: 'senateur',
    startDate: '2026-10-01',
    endDate: null,
  },
  {
    id: 'm3',
    officialId: 'a4',
    type: 'senateur',
    startDate: '2026-10-01',
    endDate: null,
  },
];

/** Faux client paginé par id, comme les lectures keyset de la base. */
function pagedSource<T extends { id: string }>(rows: T[]) {
  const state = { calls: 0 };
  const page = async (afterId: string | null, limit: number) => {
    state.calls++;
    return rows
      .filter((row) => afterId === null || row.id > afterId)
      .sort((x, y) => (x.id < y.id ? -1 : 1))
      .slice(0, limit);
  };
  return { state, page };
}

function makeSource(officialRows = OFFICIALS, mandateRows = MANDATES) {
  const o = pagedSource(officialRows);
  const m = pagedSource(mandateRows);
  return {
    officials: o.state,
    mandates: m.state,
    source: { officialsPage: o.page, mandatesPage: m.page },
  };
}

describe('runSenatAuditHomonyms', () => {
  let dir: string;
  let savedUrl: string | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'senat-audit-'));
    savedUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (savedUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedUrl;
  });

  it('parcourt les lectures par pages jusqu’à une page incomplète', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const fake = makeSource();
    const report = await runSenatAuditHomonyms({
      source: fake.source,
      pageSize: 2,
      repoRoot: dir,
    });
    // 5 fiches à 2 par page : 3 appels (2, 2, 1). 3 mandats : 2 appels (2, 1 puis arrêt).
    expect(fake.officials.calls).toBe(3);
    expect(fake.mandates.calls).toBe(2);
    expect(report.officialsTotal).toBe(5);
    expect(report.sharedKeys).toBe(1);
    expect(report.senateurActiveTotal).toBe(2);
    expect(report.deputeClosedAtStart).toBe(1);
  });

  it('lève une erreur claire quand DATABASE_URL est absente', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    await expect(runSenatAuditHomonyms({ repoRoot: dir })).rejects.toThrow(
      /DATABASE_URL absente/,
    );
  });

  it('écrit la liste des seules fiches sur clé partagée hors du dépôt', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const listFile = join(dir, 'liste.tsv');
    await runSenatAuditHomonyms({
      source: makeSource().source,
      listFile,
      repoRoot: join(dir, 'depot'),
    });
    const lines = readFileSync(listFile, 'utf8').trimEnd().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'officiel_id\tcle_nom_prenom\tdate_naissance\tindicateurs',
    );
    expect(lines[1]).toMatch(/^a1\t.+\t1970-01-01\tdepute-clos-2026$/);
    expect(lines[2]).toMatch(
      /^a2\t.+\tsans-naissance\tsenateur-actif,senateur-2026$/,
    );
    expect(lines.join('\n')).not.toContain('Unique');
  });

  it('refuse un fichier --list sous la racine du dépôt, sans rien écrire', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const listFile = join(dir, 'liste.tsv');
    await expect(
      runSenatAuditHomonyms({
        source: makeSource().source,
        listFile,
        repoRoot: dir,
      }),
    ).rejects.toThrow(/sous la racine du dépôt/);
    expect(existsSync(listFile)).toBe(false);
  });

  it('refuse un fichier --list déjà présent sans le modifier', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const listFile = join(dir, 'liste.tsv');
    writeFileSync(listFile, 'run précédent');
    await expect(
      runSenatAuditHomonyms({
        source: makeSource().source,
        listFile,
        repoRoot: join(dir, 'depot'),
      }),
    ).rejects.toThrow(/fichier déjà présent/);
    expect(readFileSync(listFile, 'utf8')).toBe('run précédent');
  });

  it('sans --list, n’écrit aucun fichier', async () => {
    const { runSenatAuditHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    await runSenatAuditHomonyms({ source: makeSource().source, repoRoot: dir });
    expect(existsSync(join(dir, 'liste.tsv'))).toBe(false);
  });
});

describe('chemin et racine du dépôt', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'senat-audit-path-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('findRepoRoot remonte jusqu’au .git (fichier de worktree accepté)', async () => {
    const { findRepoRoot } = await import('./run-senat-audit-homonymes.js');
    writeFileSync(join(dir, '.git'), 'gitdir: ailleurs');
    const sub = join(dir, 'packages', 'ingest', 'src');
    expect(findRepoRoot(sub)).toBe(dir);
  });

  it('resolveListFile refuse un chemin sous la racine et accepte un chemin hors racine', async () => {
    const { resolveListFile } = await import('./run-senat-audit-homonymes.js');
    expect(() => resolveListFile(join(dir, 'x.tsv'), dir)).toThrow(
      /racine du dépôt/,
    );
    expect(resolveListFile(join(dir, 'x.tsv'), join(dir, 'depot'))).toBe(
      join(dir, 'x.tsv'),
    );
    expect(resolveListFile(join(dir, 'x.tsv'), null)).toBe(join(dir, 'x.tsv'));
  });

  it('formatAuditList sans cas écrit seulement l’en-tête', async () => {
    const { formatAuditList } = await import('./run-senat-audit-homonymes.js');
    expect(formatAuditList([])).toBe(
      'officiel_id\tcle_nom_prenom\tdate_naissance\tindicateurs\n',
    );
  });
});
