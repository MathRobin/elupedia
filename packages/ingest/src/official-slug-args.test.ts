/** Tests de official-slug-args.ts : combinaisons d'arguments (#504 lot 2, #553). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { parseOfficialSlugArgs } from './official-slug-args.js';

const HASH = 'a'.repeat(64);

describe('parseOfficialSlugArgs — lot 2', () => {
  it('--dry-run ou --apply seul', () => {
    expect(parseOfficialSlugArgs(['--dry-run'])).toEqual({
      kind: 'lot2',
      apply: false,
      listFile: null,
      journalFile: null,
      expect: null,
      expectHash: null,
    });
  });

  it('--apply sans journal, nombre ou empreinte : refus', () => {
    expect(() => parseOfficialSlugArgs(['--apply'])).toThrow(/exige --journal/);
    expect(() =>
      parseOfficialSlugArgs(['--apply', '--journal', 'j.json']),
    ).toThrow(/exige --expect /);
    expect(() =>
      parseOfficialSlugArgs([
        '--apply',
        '--journal',
        'j.json',
        '--expect',
        '104',
      ]),
    ).toThrow(/exige --expect-hash/);
  });

  it('--apply complet, avec liste', () => {
    expect(
      parseOfficialSlugArgs([
        '--apply',
        '--journal',
        'j.json',
        '--expect',
        '104',
        '--expect-hash',
        HASH,
        '--list',
        'l.tsv',
      ]),
    ).toEqual({
      kind: 'lot2',
      apply: true,
      listFile: 'l.tsv',
      journalFile: 'j.json',
      expect: 104,
      expectHash: HASH,
    });
  });

  it('dry-run avec liste, sans option d écriture', () => {
    expect(parseOfficialSlugArgs(['--dry-run', '--list', 'l.tsv'])).toEqual({
      kind: 'lot2',
      apply: false,
      listFile: 'l.tsv',
      journalFile: null,
      expect: null,
      expectHash: null,
    });
  });

  it('refuse zéro ou deux flags de mode', () => {
    expect(() => parseOfficialSlugArgs([])).toThrow(
      /Exactement un des deux flags/,
    );
    expect(() => parseOfficialSlugArgs(['--dry-run', '--apply'])).toThrow(
      /Exactement un des deux flags/,
    );
  });
});

describe('parseOfficialSlugArgs — options d écriture (lot 2 et suffixes)', () => {
  it.each([[[]], [['--suffixes']]])(
    '--journal, --expect et --expect-hash exigent --apply (%j)',
    (prefix) => {
      expect(() =>
        parseOfficialSlugArgs([...prefix, '--dry-run', '--journal', 'j.json']),
      ).toThrow(/--journal ne s'utilise qu'avec --apply/);
      expect(() =>
        parseOfficialSlugArgs([...prefix, '--dry-run', '--expect', '3']),
      ).toThrow(/--expect et --expect-hash ne s'utilisent qu'avec --apply/);
      expect(() =>
        parseOfficialSlugArgs([...prefix, '--dry-run', '--expect-hash', HASH]),
      ).toThrow(/--expect et --expect-hash ne s'utilisent qu'avec --apply/);
    },
  );

  it.each([[[]], [['--suffixes']]])(
    '--apply exige --journal, --expect et --expect-hash (%j)',
    (prefix) => {
      expect(() => parseOfficialSlugArgs([...prefix, '--apply'])).toThrow(
        /exige --journal/,
      );
      expect(() =>
        parseOfficialSlugArgs([...prefix, '--apply', '--journal', 'j.json']),
      ).toThrow(/exige --expect /);
      expect(() =>
        parseOfficialSlugArgs([
          ...prefix,
          '--apply',
          '--journal',
          'j.json',
          '--expect',
          '3',
        ]),
      ).toThrow(/exige --expect-hash/);
    },
  );

  it('valide le format de --expect et --expect-hash', () => {
    expect(() =>
      parseOfficialSlugArgs([
        '--apply',
        '--journal',
        'j',
        '--expect',
        '-2',
        '--expect-hash',
        HASH,
      ]),
    ).toThrow(/entier positif/);
    expect(() =>
      parseOfficialSlugArgs([
        '--apply',
        '--journal',
        'j',
        '--expect',
        '2',
        '--expect-hash',
        'xyz',
      ]),
    ).toThrow(/sha256/);
  });
});

describe('parseOfficialSlugArgs — suffixes', () => {
  it('suffixes dry-run avec liste', () => {
    expect(
      parseOfficialSlugArgs(['--suffixes', '--dry-run', '--list', 'l.tsv']),
    ).toEqual({
      kind: 'suffix',
      apply: false,
      listFile: 'l.tsv',
      journalFile: null,
      expect: null,
      expectHash: null,
    });
  });

  it('--apply --suffixes complet', () => {
    expect(
      parseOfficialSlugArgs([
        '--suffixes',
        '--apply',
        '--journal',
        'j.json',
        '--expect',
        '1310',
        '--expect-hash',
        HASH,
        '--list',
        'l.tsv',
      ]),
    ).toEqual({
      kind: 'suffix',
      apply: true,
      listFile: 'l.tsv',
      journalFile: 'j.json',
      expect: 1310,
      expectHash: HASH,
    });
  });
});

describe('parseOfficialSlugArgs — restauration', () => {
  it('dry-run par défaut, --apply écrit', () => {
    expect(parseOfficialSlugArgs(['--restore', 'j.json'])).toEqual({
      kind: 'restore',
      apply: false,
      restoreFile: 'j.json',
    });
    expect(parseOfficialSlugArgs(['--restore', 'j.json', '--apply'])).toEqual({
      kind: 'restore',
      apply: true,
      restoreFile: 'j.json',
    });
  });

  it("incompatible avec --dry-run et les options d'application", () => {
    expect(() =>
      parseOfficialSlugArgs(['--restore', 'j.json', '--dry-run']),
    ).toThrow(/inutile avec --restore/);
    expect(() =>
      parseOfficialSlugArgs(['--restore', 'j.json', '--journal', 'k.json']),
    ).toThrow(/ne s'utilise qu'avec --apply/);
    expect(() =>
      parseOfficialSlugArgs(['--restore', 'j.json', '--suffixes']),
    ).toThrow(/ne s'utilise qu'avec --apply/);
  });
});

describe('parseOfficialSlugArgs — erreurs de forme', () => {
  it('valeur manquante, flag inconnu, flag répété', () => {
    expect(() =>
      parseOfficialSlugArgs(['--suffixes', '--dry-run', '--list']),
    ).toThrow(/--list exige une valeur/);
    expect(() =>
      parseOfficialSlugArgs(['--suffixes', '--dry-run', '--list', '--apply']),
    ).toThrow(/--list exige une valeur/);
    expect(() => parseOfficialSlugArgs(['--dry-run', '--frob'])).toThrow(
      /argument inconnu : --frob/,
    );
    expect(() => parseOfficialSlugArgs(['--dry-run', '--dry-run'])).toThrow(
      /répété/,
    );
  });
});

/**
 * Chaque commande `ingest:official-slugs` documentée dans AGENTS.md et
 * docs/INGEST.md doit être acceptée par le parseur (valeurs fictives pour les
 * placeholders). Une dérive entre la doc et le code fait échouer ce test.
 */
describe('commandes documentées', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const documented = ['AGENTS.md', 'docs/INGEST.md'].flatMap((file) =>
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) =>
        /^(DATABASE_URL=\S+ )?yarn --cwd packages\/ingest ingest:official-slugs(\s|$)/.test(
          line,
        ),
      )
      .map((line) =>
        line.slice(
          line.indexOf('ingest:official-slugs') +
            'ingest:official-slugs'.length,
        ),
      ),
  );

  function toArgs(rest: string): string[] {
    const withoutComment = rest.split(/\s#\s/)[0];
    const filled = withoutComment
      .replace(/<([^>]+)>/g, (_match, name: string) => {
        if (name === 'n') return '3';
        if (name === 'sha256') return HASH;
        return 'fictif.json';
      })
      .replace(/[[\]]/g, ' ');
    return filled.split(/\s+/).filter(Boolean);
  }

  it('trouve des commandes à vérifier', () => {
    expect(documented.length).toBeGreaterThanOrEqual(8);
  });

  it.each(documented.map((rest) => [rest.trim()]))('accepte « %s »', (rest) => {
    expect(() => parseOfficialSlugArgs(toArgs(rest))).not.toThrow();
  });
});
