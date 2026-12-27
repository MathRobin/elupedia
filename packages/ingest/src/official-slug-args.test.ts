/** Tests de official-slug-args.ts : combinaisons d'arguments (#504, #553). */
import { describe, it, expect } from 'vitest';
import { parseOfficialSlugArgs } from './official-slug-args.js';

const HASH = 'a'.repeat(64);

describe('parseOfficialSlugArgs', () => {
  it('lot 2 : --dry-run ou --apply', () => {
    expect(parseOfficialSlugArgs(['--dry-run'])).toEqual({
      kind: 'lot2',
      apply: false,
    });
    expect(parseOfficialSlugArgs(['--apply'])).toEqual({
      kind: 'lot2',
      apply: true,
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

  it('refuse --journal, --list, --expect sans --suffixes', () => {
    expect(() =>
      parseOfficialSlugArgs(['--apply', '--journal', 'j.json']),
    ).toThrow(/ne s'utilisent qu'avec --suffixes/);
    expect(() =>
      parseOfficialSlugArgs(['--dry-run', '--list', 'l.tsv']),
    ).toThrow(/ne s'utilisent qu'avec --suffixes/);
    expect(() => parseOfficialSlugArgs(['--apply', '--expect', '3'])).toThrow(
      /ne s'utilisent qu'avec --suffixes/,
    );
  });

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

  it('--journal exige --apply (suffixes)', () => {
    expect(() =>
      parseOfficialSlugArgs(['--suffixes', '--dry-run', '--journal', 'j.json']),
    ).toThrow(/--journal ne s'utilise qu'avec --suffixes --apply/);
  });

  it('--expect et --expect-hash exigent --apply (suffixes)', () => {
    expect(() =>
      parseOfficialSlugArgs(['--suffixes', '--dry-run', '--expect', '3']),
    ).toThrow(
      /--expect et --expect-hash ne s'utilisent qu'avec --suffixes --apply/,
    );
  });

  it('--apply --suffixes exige --journal, --expect et --expect-hash', () => {
    expect(() => parseOfficialSlugArgs(['--suffixes', '--apply'])).toThrow(
      /exige --journal/,
    );
    expect(() =>
      parseOfficialSlugArgs(['--suffixes', '--apply', '--journal', 'j.json']),
    ).toThrow(/exige --expect/);
    expect(() =>
      parseOfficialSlugArgs([
        '--suffixes',
        '--apply',
        '--journal',
        'j.json',
        '--expect',
        '3',
      ]),
    ).toThrow(/exige --expect-hash/);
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

  it('valide le format de --expect et --expect-hash', () => {
    expect(() =>
      parseOfficialSlugArgs([
        '--suffixes',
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
        '--suffixes',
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

  it('restauration : dry-run par défaut, --apply écrit', () => {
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

  it("restauration incompatible avec --dry-run et les options d'application", () => {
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

  it('erreurs de forme : valeur manquante, flag inconnu, flag répété', () => {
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
