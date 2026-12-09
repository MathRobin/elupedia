/**
 * Garde les délimiteurs de frontmatter des pages Astro.
 *
 * Une page dont le `---` d'ouverture manque compile en erreur
 * (« [CompilerError] Unexpected token »), mais rien ne l'attrape avant le
 * déploiement : ni ESLint, ni `tsc`, ni Vitest ne compilent les `.astro`, et
 * le job « Déploiement Vercel » qui fait le `astro build` est ignoré sur les
 * PR. Une page cassée passe donc une PR au vert et casse `main`.
 *
 * C'est arrivé le 09/12/2026 avec
 * `elections/presidentielle-2027/[slug].astro`, fusionnée sans son `---` de
 * tête : `main` n'a plus déployé jusqu'à la correction.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');

/** Chemins relatifs des `.astro` sous `dir`, parcours récursif. */
function astroPages(dir) {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return astroPages(path);
      return entry.name.endsWith('.astro') ? [path] : [];
    },
  );
}

const pages = astroPages('packages/site/src').sort();

describe('Frontmatter des pages Astro', () => {
  it('trouve bien les pages du site', () => {
    expect(pages.length).toBeGreaterThan(20);
  });

  for (const page of pages) {
    // Un `---` isolé ailleurs qu'en tête ne peut être qu'une fermeture : si
    // la première ligne n'en est pas une, le délimiteur d'ouverture manque.
    it(`${page} ouvre son frontmatter`, () => {
      const lines = readFileSync(resolve(root, page), 'utf-8').split('\n');
      const fences = lines.filter((l) => l.trim() === '---').length;
      if (fences === 0) return;
      expect(lines[0].trim()).toBe('---');
      expect(fences).toBeGreaterThanOrEqual(2);
    });
  }
});
