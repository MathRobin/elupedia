import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Débordement horizontal à 375 px (correctif site). Cause : une grille sans
 * `grid-cols-1` a une colonne `auto` qui s'élargit au contenu le plus large
 * (un libellé `truncate` en `nowrap`) ; un champ `flex-1` garde sa largeur
 * intrinsèque sans `min-w-0`. Test de source : la mesure réelle est dans
 * packages/e2e/tests/debordement-mobile.spec.ts.
 */
const root = resolve(import.meta.dirname, '..');
const read = (rel) =>
  readFileSync(resolve(root, 'packages/site/src', rel), 'utf-8');

describe('Débordement horizontal à 375 px', () => {
  it('la page scrutin force une colonne en mobile pour le panorama par groupe et les votes', () => {
    const content = read('pages/scrutins/[id].astro');
    expect(content).toContain(
      '<div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">',
    );
    expect(content).toContain(
      '<div class="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" id="votes-grid">',
    );
  });

  it('le panorama d une élection force une colonne en mobile', () => {
    const content = read('components/ElectionPanorama.tsx');
    expect(content).toContain(
      '<div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">',
    );
  });

  it('le champ de recherche de commune peut se réduire dans sa ligne flex', () => {
    const content = read('components/ElectionPanorama.tsx');
    expect(content).toMatch(/className="[^"]*\bmin-w-0 flex-1\b[^"]*"/);
  });

  it('les intitulés de groupe, de liste et de candidat passent à la ligne, sans truncate', () => {
    expect(read('pages/scrutins/[id].astro')).not.toMatch(/\btruncate\b/);
    expect(read('components/ElectionPanorama.tsx')).not.toMatch(/\btruncate\b/);
  });

  it('aucun overflow-x: hidden sur le corps de page pour masquer le débordement', () => {
    for (const rel of [
      'layouts/BaseLayout.astro',
      'pages/scrutins/[id].astro',
      'pages/elections/[type]/[id].astro',
    ]) {
      expect(read(rel)).not.toMatch(/overflow-x-hidden/);
    }
  });
});
