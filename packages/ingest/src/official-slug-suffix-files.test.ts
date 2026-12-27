/** Tests de official-slug-suffix-files.ts : écriture exclusive et lecture du journal (#553). */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJournal, writeNewFile } from './official-slug-suffix-files.js';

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
    writeFileSync(
      path,
      JSON.stringify({
        fixes: [
          { id: 'i1', oldSlug: 'x-1', newSlug: 'x', principalType: 'maire' },
        ],
      }),
    );
    expect(readJournal(path)).toEqual([
      { id: 'i1', oldSlug: 'x-1', newSlug: 'x' },
    ]);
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
