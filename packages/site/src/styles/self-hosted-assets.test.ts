/**
 * Tests des polices et icônes auto-hébergées (#540).
 *
 * - Chaque icône `fa-<nom>` présente dans le source (classes littérales,
 *   données qui portent un nom d'icône) a une règle dans la feuille
 *   Font Awesome 6.7.2 importée par le site : sinon l'icône ne s'affiche pas.
 * - Chaque graisse Inter utilisée par une classe Tailwind (font-medium…) est
 *   bien importée depuis @fontsource/inter : sinon le navigateur synthétise
 *   une graisse à partir d'une autre.
 * - Plus aucune référence à Google Fonts ni à cdnjs dans le code servi au
 *   visiteur.
 *
 * Les fichiers de test eux-mêmes sont exclus du balayage.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SITE_ROOT = resolve(__dirname, '..', '..');
const SRC = join(SITE_ROOT, 'src');
const FA_CSS = join(
  SITE_ROOT,
  'node_modules',
  '@fortawesome',
  'fontawesome-free',
  'css',
  'all.min.css',
);
// Résolu depuis la racine du monorepo si le paquet est hissé.
const FA_CSS_FALLBACK = resolve(
  SITE_ROOT,
  '..',
  '..',
  'node_modules',
  '@fortawesome',
  'fontawesome-free',
  'css',
  'all.min.css',
);

function faCss(): string {
  try {
    return readFileSync(FA_CSS, 'utf-8');
  } catch {
    return readFileSync(FA_CSS_FALLBACK, 'utf-8');
  }
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(astro|tsx?|jsx?|css)$/.test(entry) && !/\.test\./.test(entry))
      out.push(full);
  }
  return out;
}

const sourceFiles = walk(SRC);
const sourceText = sourceFiles
  .map((f) => `\n/* ${relative(SITE_ROOT, f)} */\n${readFileSync(f, 'utf-8')}`)
  .join('\n');

// Modificateurs Font Awesome (taille, rotation, largeur) et styles : ce ne
// sont pas des icônes.
const NOT_ICON_NAMES = new Set([
  'solid',
  'regular',
  'brands',
  'fw',
  'lg',
  'xs',
  'sm',
  '1x',
  '2x',
  '3x',
  '4x',
  '5x',
  '6x',
  '7x',
  '8x',
  '9x',
  '10x',
  'spin',
  'pulse',
  'border',
  'li',
  'ul',
  'inverse',
  'rotate-90',
  'rotate-180',
  'rotate-270',
  'flip-horizontal',
  'flip-vertical',
]);

function iconNames(text: string): Set<string> {
  const names = new Set<string>();
  // Classes FA : `fa-solid fa-xmark`, `fa-brands fa-github`, `fa-regular fa-clock`.
  for (const m of text.matchAll(/\bfa-([a-z0-9]+(?:-[a-z0-9]+)*)\b/g)) {
    const name = m[1];
    if (!NOT_ICON_NAMES.has(name) && !/^\d/.test(name)) names.add(name);
  }
  return names;
}

describe('icônes Font Awesome (#540)', () => {
  const css = faCss();

  it('la feuille importée est la version 6.7.2', () => {
    expect(css).toContain('Font Awesome Free 6.7.2');
  });

  it('chaque icône utilisée dans le source a une règle dans la feuille', () => {
    const missing = [...iconNames(sourceText)].filter(
      (name) => !new RegExp(`\\.fa-${name}[,{:\\s]`).test(css),
    );
    expect(missing).toEqual([]);
  });

  it('le code servi au visiteur ne charge plus Font Awesome depuis cdnjs', () => {
    // src/lib/og.ts récupère Inter côté serveur pour les images OG : hors
    // périmètre visiteur, exclu volontairement.
    const visitorText = sourceFiles
      .filter((f) => !f.endsWith(join('lib', 'og.ts')))
      .map((f) => readFileSync(f, 'utf-8'))
      .join('\n');
    expect(visitorText).not.toMatch(/cdnjs\.cloudflare\.com/);
    expect(visitorText).not.toMatch(
      /fonts\.googleapis\.com|fonts\.gstatic\.com/,
    );
  });
});

describe('polices Inter (#540)', () => {
  // Correspondance graisse Tailwind -> graisse CSS (Inter servie par
  // @fontsource/inter en 400, 500, 600, 700, 800).
  const TAILWIND_WEIGHTS: Record<string, number> = {
    'font-normal': 400,
    'font-medium': 500,
    'font-semibold': 600,
    'font-bold': 700,
    'font-extrabold': 800,
  };
  const IMPORTED = new Set([400, 500, 600, 700, 800]);

  it('chaque graisse utilisée par Tailwind est importée depuis @fontsource/inter', () => {
    const used = new Set<string>();
    for (const m of sourceText.matchAll(
      /\bfont-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)\b/g,
    )) {
      used.add(`font-${m[1]}`);
    }
    for (const cls of used) {
      expect(
        TAILWIND_WEIGHTS[cls],
        `graisse non importée : ${cls}`,
      ).toBeDefined();
      expect(IMPORTED.has(TAILWIND_WEIGHTS[cls])).toBe(true);
    }
  });

  it('BaseLayout importe les cinq graisses et précharge 400 et 500 en latin', () => {
    const layout = readFileSync(
      join(SRC, 'layouts', 'BaseLayout.astro'),
      'utf-8',
    );
    for (const w of IMPORTED) {
      expect(layout).toContain(`@fontsource/inter/${w}.css`);
    }
    expect(layout).toContain('inter-latin-400-normal.woff2?url');
    expect(layout).toContain('inter-latin-500-normal.woff2?url');
    expect(layout).not.toContain('fonts.googleapis.com');
  });
});
