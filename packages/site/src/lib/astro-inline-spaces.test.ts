/**
 * Tests de `astro-inline-spaces.ts` : cas fictifs du détecteur, puis contrôle de
 * tous les fichiers `.astro` de `src/`. Le contrôle échoue si un saut de ligne
 * entre un texte et une balise en ligne revient sans `{' '}`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findInlineSpaceDefects, fixInlineSpaces } from './astro-inline-spaces';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function astroFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return astroFiles(path);
    return entry.name.endsWith('.astro') ? [path] : [];
  });
}

describe('findInlineSpaceDefects', () => {
  it("signale un texte suivi d'une balise en ligne sur la ligne suivante", () => {
    const source =
      '<p>\n  Voir la page (page\n  <a href="/x">Liste</a>).\n</p>';
    expect(findInlineSpaceDefects(source)).toHaveLength(1);
    expect(findInlineSpaceDefects(source)[0]).toMatchObject({
      line: 2,
      kind: 'texte-puis-balise',
    });
  });

  it('signale une balise fermante suivie de texte sur la ligne suivante', () => {
    const source = '<p>\n  <strong>Nom</strong>\n  du dépôt.\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([
      expect.objectContaining({ line: 2, kind: 'balise-puis-texte' }),
    ]);
  });

  it('signale une balise ouvrante seule sur sa ligne, après du texte', () => {
    const source =
      '<p>\n  Si vous lisez (CNIL)&nbsp;:\n  <a\n    href="/x">Lien</a>\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([
      expect.objectContaining({ line: 2, kind: 'texte-puis-balise' }),
    ]);
  });

  it('signale un tiret cadratin collé à une balise fermante', () => {
    const source =
      '<p>\n  <a href="/x">data.fictif.fr</a>\n  — Licence fictive\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([
      expect.objectContaining({ line: 2, kind: 'balise-puis-texte' }),
    ]);
  });

  it("ne signale pas un texte suivi d'un span à marge (ml-2) : la marge tient lieu d'espace", () => {
    const source =
      '<h2>\n  Membres actuels\n  <span class="ml-2 text-sm">(3)</span>\n</h2>';
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it("signale quand même un texte suivi d'un span sans marge", () => {
    const source =
      '<h2>\n  Membres actuels\n  <span class="text-sm">(3)</span>\n</h2>';
    expect(findInlineSpaceDefects(source)).toHaveLength(1);
  });

  it('ne signale pas la ponctuation après une balise', () => {
    const source = '<p>\n  <a href="/x">Liste</a>\n  .\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it('ne signale pas un texte dans un mot ni une balise sur la même ligne', () => {
    const source =
      '<p>\n  pa<a href="/x">ge</a> et <strong>gras</strong>\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it('ne signale pas une fin de ligne de balise de bloc ni une expression JSX ouverte', () => {
    const source = [
      '<p>',
      '  <a href="/x">Liste</a>',
      '</p>',
      '{cond && (',
      '  <a href="/y">Autre</a>',
      ')}',
    ].join('\n');
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it('ignore le frontmatter et le contenu de script', () => {
    const source = [
      '---',
      'const label = "fictif"',
      '<a href="/x">Lien</a>',
      '---',
      '<script>',
      "  const html = 'texte'",
      '  <a href="/x">Lien</a>',
      '</script>',
    ].join('\n');
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it('considère comme corrigé un espace explicite', () => {
    const source =
      '<p>\n  Voir la page (page{\' \'}\n  <a href="/x">Liste</a>).\n</p>';
    expect(findInlineSpaceDefects(source)).toEqual([]);
  });

  it('corrige les lignes fautives en ajoutant un espace explicite', () => {
    const source =
      '<p>\n  (page\n  <a href="/x">Liste</a> pour\n  <strong>voir</strong>\n  la suite.\n</p>';
    expect(fixInlineSpaces(source)).toBe(
      "<p>\n  (page{' '}\n  <a href=\"/x\">Liste</a> pour{' '}\n  <strong>voir</strong>{' '}\n  la suite.\n</p>",
    );
    expect(findInlineSpaceDefects(fixInlineSpaces(source))).toEqual([]);
  });
});

describe('fichiers .astro du site', () => {
  it('ne contient aucun saut de ligne qui fait perdre un espace au rendu', () => {
    const defects = astroFiles(SRC).flatMap((file) =>
      findInlineSpaceDefects(readFileSync(file, 'utf8')).map(
        (defect) =>
          `${relative(SRC, file)}:${defect.line} (${defect.kind}) « ${defect.text.trim()} » / « ${defect.next} »`,
      ),
    );
    expect(defects, defects.join('\n')).toEqual([]);
  });
});
