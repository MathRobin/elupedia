// Tests de utils/checkpoint : aller-retour, liaison à l'identité du fichier
// source (`source`) et suppression. HOME est redirigé vers un dossier
// temporaire AVANT l'import du module (il fige son dossier à l'import).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const fakeHome = mkdtempSync(join(tmpdir(), 'elupedia-cp-util-'));
process.env.HOME = fakeHome;
afterAll(() => rmSync(fakeHome, { recursive: true, force: true }));

describe('checkpoint', () => {
  it('round-trips the last key', async () => {
    const { saveCheckpoint, loadCheckpoint } = await import('./checkpoint.js');
    saveCheckpoint('t-roundtrip', 'abc');
    expect(loadCheckpoint('t-roundtrip')).toBe('abc');
  });

  it('returns the key only for the source it was saved with', async () => {
    const { saveCheckpoint, loadCheckpoint } = await import('./checkpoint.js');
    saveCheckpoint('t-source', 'k1', 'fichier-A');
    expect(loadCheckpoint('t-source', 'fichier-A')).toBe('k1');
    expect(loadCheckpoint('t-source', 'fichier-B')).toBeNull();
  });

  it('ignores a checkpoint saved without source when one is required', async () => {
    const { saveCheckpoint, loadCheckpoint } = await import('./checkpoint.js');
    saveCheckpoint('t-legacy', 'k1');
    expect(loadCheckpoint('t-legacy', 'fichier-A')).toBeNull();
    expect(loadCheckpoint('t-legacy')).toBe('k1');
  });

  it('clears the checkpoint and tolerates a missing one', async () => {
    const { saveCheckpoint, loadCheckpoint, clearCheckpoint } =
      await import('./checkpoint.js');
    saveCheckpoint('t-clear', 'k1');
    clearCheckpoint('t-clear');
    expect(loadCheckpoint('t-clear')).toBeNull();
    expect(() => clearCheckpoint('t-clear')).not.toThrow();
  });
});
