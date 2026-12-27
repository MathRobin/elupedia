import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  overrunWarning,
  MAX_VIDEO_SEC,
  fetchProposerPhotos,
} from './render.js';
import type { ShortFacts } from './script-facts.js';

describe('overrunWarning', () => {
  it('stays silent up to the target length', () => {
    expect(overrunWarning('abc', 62.4)).toBeNull();
    expect(overrunWarning('abc', 84)).toBeNull();
    expect(overrunWarning('abc', MAX_VIDEO_SEC)).toBeNull();
  });

  it('names the short, the length and the fix beyond it', () => {
    const w = overrunWarning('abc', 92.4);
    expect(w).toContain('92.4 s');
    expect(w).toContain('make abc --rescript');
  });
});

describe('fetchProposerPhotos', () => {
  function factsWith(photoUrl: string | null): ShortFacts {
    return {
      ballots: [{ proposers: [{ officialId: 'o1', name: 'A', photoUrl }] }],
    } as unknown as ShortFacts;
  }

  it('télécharge une photo autorisée dans le dossier du short', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shorts-photo-'));
    try {
      const fetchFn = vi.fn(
        async () =>
          new Response(new Uint8Array(300), {
            headers: { 'content-type': 'image/jpeg' },
          }),
      );
      const photos = await fetchProposerPhotos(
        factsWith('https://www.senat.fr/senimg/x_carre.jpg'),
        dir,
        fetchFn as unknown as typeof fetch,
      );
      expect(photos).toEqual({ o1: 'photos/o1.jpg' });
      expect(await readdir(path.join(dir, 'photos'))).toEqual(['o1.jpg']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("ignore une URL interne sans l'appeler (SSRF)", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'shorts-photo-'));
    try {
      const fetchFn = vi.fn();
      const photos = await fetchProposerPhotos(
        factsWith('http://169.254.169.254/latest/meta-data/'),
        dir,
        fetchFn as unknown as typeof fetch,
      );
      expect(photos).toEqual({});
      expect(fetchFn).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
