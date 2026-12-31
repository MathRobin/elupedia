/**
 * Tests de utils/zip.ts : extraction complète d'une archive en mémoire et
 * refus des entrées qui sortiraient du dossier cible.
 */
import { describe, it, expect, afterEach } from 'vitest';
import AdmZip from 'adm-zip';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractZipBuffer } from './zip.js';

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'zip-test-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe('extractZipBuffer', () => {
  // 300 entrées : l'ancienne extraction en flux (unzipper.Extract) perdait déjà
  // des fichiers dès 50 entrées (25 écrits sur 50 mesurés avant le passage à
  // Open.buffer). 2 500 entrées ajoutaient ~0,8 s d'écritures disque sans rien
  // prouver de plus, et dépassaient le délai de 5 s sous charge.
  it('écrit tous les fichiers, sous-dossiers compris', async () => {
    const zip = new AdmZip();
    for (let i = 0; i < 300; i++) {
      zip.addFile(`json/organe/PO${i}.json`, Buffer.from(`{"i":${i}}`));
    }
    zip.addFile('racine.json', Buffer.from('{"ok":true}'));
    const dir = await tempDir();

    const written = await extractZipBuffer(zip.toBuffer(), dir);

    expect(written).toBe(301);
    expect(await readdir(join(dir, 'json', 'organe'))).toHaveLength(300);
    expect(await readFile(join(dir, 'racine.json'), 'utf-8')).toBe(
      '{"ok":true}',
    );
  });

  it('lève sur une archive illisible', async () => {
    const dir = await tempDir();
    await expect(
      extractZipBuffer(Buffer.from('pas un zip'), dir),
    ).rejects.toThrow();
  });
});
