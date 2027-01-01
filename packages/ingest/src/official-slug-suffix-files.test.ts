/** Tests de official-slug-suffix-files.ts : écriture exclusive et lecture du journal (#553). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planHash } from './official-slug-apply.js';
import {
  assertAbsent,
  assertOutsideRepo,
  formatList,
  readJournal,
  writeNewFile,
  writeOutputFiles,
} from './official-slug-suffix-files.js';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'slug-suffix-files-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('writeNewFile', () => {
  it('écrit un fichier neuf', () => {
    const path = join(dir, 'journal.json');
    writeNewFile(path, 'contenu\n');
    expect(readFileSync(path, 'utf8')).toBe('contenu\n');
  });

  it('refuse un fichier existant sans le modifier', () => {
    const path = join(dir, 'journal.json');
    writeFileSync(path, 'run précédent');
    expect(() => writeNewFile(path, 'nouveau')).toThrow(/fichier déjà présent/);
    expect(readFileSync(path, 'utf8')).toBe('run précédent');
  });
});

describe('readJournal', () => {
  it('lit les entrées de fixes', () => {
    const path = join(dir, 'journal.json');
    const fixes = [
      { id: 'i1', oldSlug: 'x-1', newSlug: 'x', principalType: 'maire' },
    ];
    writeFileSync(path, JSON.stringify({ fixes, hash: planHash(fixes) }));
    expect(readJournal(path)).toEqual([
      { id: 'i1', oldSlug: 'x-1', newSlug: 'x' },
    ]);
  });

  it('refuse un journal sans empreinte ou dont les corrections ont été modifiées', () => {
    const path = join(dir, 'journal.json');
    const fixes = [{ id: 'i1', oldSlug: 'x-1', newSlug: 'x' }];
    writeFileSync(path, JSON.stringify({ fixes }));
    expect(() => readJournal(path)).toThrow(/journal abîmé/);
    writeFileSync(
      path,
      JSON.stringify({
        fixes: [{ id: 'i1', oldSlug: 'x-1', newSlug: 'autre' }],
        hash: planHash(fixes),
      }),
    );
    expect(() => readJournal(path)).toThrow(/journal abîmé/);
  });

  it('refuse une fiche qui figure deux fois', () => {
    const path = join(dir, 'journal.json');
    const fixes = [
      { id: 'i1', oldSlug: 'x-1', newSlug: 'x' },
      { id: 'i1', oldSlug: 'y-1', newSlug: 'y' },
    ];
    writeFileSync(path, JSON.stringify({ fixes, hash: planHash(fixes) }));
    expect(() => readJournal(path)).toThrow(/deux fois/);
  });

  it('assertOutsideRepo : refuse un chemin dans un dépôt git, accepte un dossier hors dépôt', () => {
    expect(() => assertOutsideRepo(join(dir, 'journal.json'))).not.toThrow();
    mkdirSync(join(dir, 'depot', '.git'), { recursive: true });
    expect(() =>
      assertOutsideRepo(join(dir, 'depot', 'sous', 'journal.json')),
    ).toThrow(/dans le dépôt git/);
  });

  it('refuse un journal sans corrections', () => {
    const path = join(dir, 'journal.json');
    writeFileSync(path, JSON.stringify({ fixes: [] }));
    expect(() => readJournal(path)).toThrow(/sans corrections/);
  });

  it('refuse une entrée incomplète', () => {
    const path = join(dir, 'journal.json');
    writeFileSync(
      path,
      JSON.stringify({ fixes: [{ id: 'i1', oldSlug: 'x-1' }] }),
    );
    expect(() => readJournal(path)).toThrow(/entrée 0/);
  });

  it('refuse un fichier illisible', () => {
    const path = join(dir, 'journal.json');
    writeFileSync(path, '{pas du json');
    expect(() => readJournal(path)).toThrow(/illisible/);
  });
});

describe('sorties : liste et journal', () => {
  it('formatList : en-tête puis une ligne par correction, sans champ manquant', () => {
    expect(
      formatList([
        { oldSlug: 'a-1', newSlug: 'a', principalType: 'maire' },
        { oldSlug: 'b-2', newSlug: 'b' },
      ]),
    ).toBe(
      'ancien_slug\tnouveau_slug\ttype_mandat_principal\na-1\ta\tmaire\nb-2\tb\t\n',
    );
  });

  it('assertAbsent : lève si le fichier existe, rien sinon', () => {
    const path = join(dir, 'liste.tsv');
    expect(() => assertAbsent(path)).not.toThrow();
    writeFileSync(path, 'x');
    expect(() => assertAbsent(path)).toThrow(/fichier déjà présent/);
  });

  it('writeOutputFiles : liste déjà présente → aucun journal écrit', () => {
    const journalPath = join(dir, 'journal.json');
    const listPath = join(dir, 'liste.tsv');
    writeFileSync(listPath, 'ancien');
    expect(() =>
      writeOutputFiles({
        journalPath,
        journalContent: '{}\n',
        listPath,
        listFixes: [{ oldSlug: 'a-1', newSlug: 'a' }],
      }),
    ).toThrow(/fichier déjà présent/);
    expect(existsSync(journalPath)).toBe(false);
    expect(readFileSync(listPath, 'utf8')).toBe('ancien');
  });

  it('writeOutputFiles : journal puis liste, sans liste', () => {
    const journalPath = join(dir, 'journal.json');
    const listPath = join(dir, 'liste.tsv');
    writeOutputFiles({
      journalPath,
      journalContent: '{"ok":true}\n',
      listPath,
      listFixes: [{ oldSlug: 'a-1', newSlug: 'a' }],
    });
    expect(readFileSync(journalPath, 'utf8')).toBe('{"ok":true}\n');
    expect(readFileSync(listPath, 'utf8')).toContain('a-1\ta\t');
    const journal2 = join(dir, 'journal2.json');
    writeOutputFiles({
      journalPath: journal2,
      journalContent: '{}\n',
      listPath: null,
      listFixes: [],
    });
    expect(existsSync(journal2)).toBe(true);
  });
});
