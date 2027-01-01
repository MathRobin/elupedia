/** Tests des options de `ingest:communes` (#642). */
import { describe, it, expect } from 'vitest';
import { parseCommunesArgs } from './communes-args.js';

describe('parseCommunesArgs', () => {
  it('utilise le millésime 2026 par défaut, sans écriture ni dossier', () => {
    expect(parseCommunesArgs([])).toEqual({
      help: false,
      millesime: 2026,
      dir: undefined,
      dryRun: false,
    });
  });

  it('lit --millesime, --dir et --dry-run', () => {
    expect(
      parseCommunesArgs([
        '--millesime',
        '2027',
        '--dir',
        '/tmp/cog',
        '--dry-run',
      ]),
    ).toEqual({
      help: false,
      millesime: 2027,
      dir: '/tmp/cog',
      dryRun: true,
    });
  });

  it("refuse un millésime qui n'est pas une année", () => {
    expect(() => parseCommunesArgs(['--millesime', '26'])).toThrow(
      /quatre chiffres/,
    );
    expect(() => parseCommunesArgs(['--millesime'])).toThrow(/quatre chiffres/);
  });

  it('refuse --dir sans chemin', () => {
    expect(() => parseCommunesArgs(['--dir', '--dry-run'])).toThrow(
      /chemin de dossier/,
    );
  });

  it('refuse une option inconnue', () => {
    expect(() => parseCommunesArgs(['--force'])).toThrow(
      /Option inconnue : --force/,
    );
  });

  it('signale --help', () => {
    expect(parseCommunesArgs(['--help'])).toEqual({ help: true });
  });
});
