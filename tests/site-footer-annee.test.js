/**
 * Pied de page (#645, correction annexe) : l'année de fin de la mention de
 * copyright est calculée à la construction, pas écrite en dur.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const layout = readFileSync(
  resolve(here, '../packages/site/src/layouts/BaseLayout.astro'),
  'utf8',
);

describe('pied de page : année de copyright', () => {
  it('calcule l’année courante au lieu de l’écrire en dur', () => {
    expect(layout).toMatch(/new Date\(\)\.getFullYear\(\)/);
    expect(layout).toMatch(/\{anneePremiere\}–\{anneeCourante\} Elupedia/);
    expect(layout).not.toMatch(/2024–2026/);
  });
});
