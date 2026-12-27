/**
 * Garde-fou #555 : tout bloc `application/ld+json` du site passe par
 * `serializeJsonLd` (packages/site/src/lib/json-ld.ts). Un `JSON.stringify` nu
 * laisserait `</script>` ou `<!--` d'un nom venu de la base sortir du bloc.
 *
 * Lit le source de packages/site/src. Pour chaque occurrence de `ld+json`, la
 * fenêtre suivante (jusqu'à la fermeture de l'élément) ne doit contenir aucun
 * `JSON.stringify(`. Les fichiers qui émettent du JSON-LD doivent importer
 * `serializeJsonLd`. Échoue si un appel nu est réintroduit.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const siteSrc = resolve(root, 'packages/site/src');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(astro|ts|tsx|js|jsx)$/.test(name) && !/\.test\./.test(name))
      out.push(full);
  }
  return out;
}

// Fenêtre d'un élément script : depuis `ld+json` jusqu'à `/>` ou `</script>`.
function scriptWindows(src) {
  const windows = [];
  let i = src.indexOf('ld+json');
  while (i !== -1) {
    const endSelf = src.indexOf('/>', i);
    const endTag = src.indexOf('</script>', i);
    const ends = [endSelf, endTag].filter((n) => n !== -1);
    const end = ends.length ? Math.min(...ends) : src.length;
    windows.push(src.slice(i, end));
    i = src.indexOf('ld+json', end);
  }
  return windows;
}

describe('blocs application/ld+json échappés (#555)', () => {
  // lib/json-ld.ts est le helper lui-même : il cite ld+json et JSON.stringify.
  const files = walk(siteSrc).filter(
    (f) =>
      !f.endsWith('lib/json-ld.ts') &&
      readFileSync(f, 'utf-8').includes('ld+json'),
  );

  it('le site émet du JSON-LD dans au moins un fichier', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('aucun bloc ld+json n’utilise JSON.stringify nu', () => {
    const offenders = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf-8');
      for (const win of scriptWindows(src)) {
        if (win.includes('JSON.stringify(')) {
          offenders.push(relative(root, file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('chaque fichier qui émet du JSON-LD importe serializeJsonLd', () => {
    const missing = files
      .filter((f) => !readFileSync(f, 'utf-8').includes('serializeJsonLd'))
      .map((f) => relative(root, f));
    expect(missing).toEqual([]);
  });

  it('le helper échappe <, >, & et U+2028/U+2029', () => {
    const helper = readFileSync(resolve(siteSrc, 'lib/json-ld.ts'), 'utf-8');
    expect(helper).toMatch(/\\u003c/);
    expect(helper).toMatch(/\\u003e/);
    expect(helper).toMatch(/\\u0026/);
    expect(helper).toMatch(/\\u2028/);
    expect(helper).toMatch(/\\u2029/);
  });
});
