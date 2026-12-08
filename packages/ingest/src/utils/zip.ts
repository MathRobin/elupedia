/**
 * Extraction fiable d'une archive ZIP déjà téléchargée en mémoire.
 *
 * Pourquoi : `unzipper.Extract` (lecture en flux des en-têtes locaux) émet
 * `close` avant d'avoir écrit tous les fichiers sur les archives de l'open
 * data AN. Constaté le 08/12/2026 : 2 121 à 2 186 scrutins extraits sur 4 417
 * (législature 15), environ 4 200 organes AMO30 sur 10 834, et un nombre
 * différent à chaque essai, sans aucune erreur. `Open.buffer` lit le
 * répertoire central de l'archive : il connaît la liste complète des
 * fichiers, et l'extraction est complète et reproductible.
 *
 * Appelé par sources/an-scrutins.ts et sources/assemblee-nationale.ts. Les
 * autres sources qui utilisent encore `Extract` sont listées dans
 * docs/KNOWN-ISSUES.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Open } from 'unzipper';

/**
 * Écrit sous `extractDir` tous les fichiers de l'archive `buffer` et renvoie
 * leur nombre. Lève si l'archive est illisible ou si une entrée sortirait du
 * dossier cible (chemin en `../`).
 */
export async function extractZipBuffer(
  buffer: Buffer,
  extractDir: string,
): Promise<number> {
  const root = resolve(extractDir);
  const directory = await Open.buffer(buffer);
  let written = 0;

  for (const entry of directory.files) {
    if (entry.type !== 'File') continue;
    const target = resolve(join(root, entry.path));
    if (target !== root && !target.startsWith(root + sep)) {
      throw new Error(`Entrée ZIP hors du dossier cible : ${entry.path}`);
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await entry.buffer());
    written++;
  }

  return written;
}
