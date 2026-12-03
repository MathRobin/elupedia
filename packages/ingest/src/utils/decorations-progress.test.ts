/**
 * Tests de la reprise de l'ingestion des décorations : un run interrompu
 * doit reprendre où il s'est arrêté, mais un état oublié ne doit pas faire
 * sauter des noms indéfiniment. Fichiers dans un dossier temporaire ;
 * aucun accès au dossier du package.
 */
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_AGE_DAYS,
  clearProgress,
  isProgressUsable,
  readDoneLastNames,
  writeProgress,
} from './decorations-progress.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'decorations-progress-'));
  file = join(dir, '.decorations-progress.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const now = new Date('2026-12-03T12:00:00Z');

describe('isProgressUsable', () => {
  it('accepte un état du jour', () => {
    expect(
      isProgressUsable(
        { startedAt: '2026-12-03T06:00:00Z', doneLastNames: ['durand'] },
        now,
      ),
    ).toBe(true);
  });

  it('refuse un état plus vieux que la fenêtre de reprise', () => {
    const old = new Date(
      now.getTime() - (MAX_AGE_DAYS + 1) * 24 * 60 * 60 * 1000,
    ).toISOString();
    expect(
      isProgressUsable({ startedAt: old, doneLastNames: ['durand'] }, now),
    ).toBe(false);
  });

  it('refuse une date illisible, une date future et un état absent', () => {
    expect(
      isProgressUsable({ startedAt: 'jamais', doneLastNames: [] }, now),
    ).toBe(false);
    expect(
      isProgressUsable(
        { startedAt: '2027-01-01T00:00:00Z', doneLastNames: [] },
        now,
      ),
    ).toBe(false);
    expect(isProgressUsable(null, now)).toBe(false);
  });
});

describe('readDoneLastNames', () => {
  it('relit les noms écrits par un run interrompu', () => {
    writeProgress('2026-12-03T06:00:00Z', ['durand', 'dupont'], file);

    expect(readDoneLastNames(now, file)).toEqual(new Set(['durand', 'dupont']));
  });

  it('renvoie un ensemble vide sans fichier', () => {
    expect(readDoneLastNames(now, file).size).toBe(0);
  });

  it('renvoie un ensemble vide sur un fichier illisible', () => {
    writeFileSync(file, 'pas du json');

    expect(readDoneLastNames(now, file).size).toBe(0);
  });

  it('ignore un état périmé plutôt que de sauter ces noms', () => {
    writeProgress('2026-10-01T06:00:00Z', ['durand'], file);

    expect(readDoneLastNames(now, file).size).toBe(0);
  });
});

describe('clearProgress', () => {
  it('supprime le fichier, et ne lève pas s’il manque', () => {
    writeProgress('2026-12-03T06:00:00Z', ['durand'], file);
    clearProgress(file);

    expect(existsSync(file)).toBe(false);
    expect(() => clearProgress(file)).not.toThrow();
  });
});
