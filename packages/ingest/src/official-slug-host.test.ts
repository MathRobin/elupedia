/**
 * Tests du contrôle de cible de la restauration (#504 lot 2, #553) :
 * hôte noté dans le journal, comparé à celui de DATABASE_URL. Données fictives.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { journalHostMismatch } from './official-slug-apply.js';
import { readJournalHost } from './official-slug-suffix-files.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function journalFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'slug-host-'));
  dirs.push(dir);
  const path = join(dir, 'journal.json');
  writeFileSync(path, content);
  return path;
}

describe('journalHostMismatch', () => {
  it('rien à signaler quand les hôtes sont identiques', () => {
    expect(
      journalHostMismatch('db.example.test', 'db.example.test'),
    ).toBeNull();
  });

  it('signale un hôte différent, sans identifiants', () => {
    const message = journalHostMismatch(
      'prod.example.test',
      'dev.example.test',
    );
    expect(message).toMatch(/prod\.example\.test/);
    expect(message).toMatch(/dev\.example\.test/);
    expect(message).not.toMatch(/@|:\/\//);
  });

  it('signale un journal sans hôte : la cible ne peut pas être vérifiée', () => {
    expect(journalHostMismatch(null, 'dev.example.test')).toMatch(
      /journal sans hôte/,
    );
  });
});

describe('readJournalHost', () => {
  it("lit le champ host d'un journal", () => {
    const path = journalFile(
      JSON.stringify({ host: 'dev.example.test', fixes: [] }),
    );
    expect(readJournalHost(path)).toBe('dev.example.test');
  });

  it('renvoie null si le champ manque ou si le fichier est illisible', () => {
    expect(readJournalHost(journalFile('{"fixes":[]}'))).toBeNull();
    expect(readJournalHost(journalFile('pas du json'))).toBeNull();
  });
});
