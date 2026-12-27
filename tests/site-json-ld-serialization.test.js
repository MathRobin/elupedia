/**
 * Garde-fou #555 : tout bloc `application/ld+json` du site passe par
 * `serializeJsonLd` (packages/site/src/lib/json-ld.ts). Un `JSON.stringify` nu
 * laisserait `</script>` ou `<!--` d'un nom venu de la base sortir du bloc.
 *
 * Lit le source de packages/site/src. Pour chaque occurrence de `ld+json`, on
 * isole l'élément `<script …>` qui la contient (de son `<script` jusqu'à `/>`
 * ou `</script>`), quel que soit l'ordre des attributs. Cet élément ne doit
 * contenir aucun `JSON.stringify(`. Les fichiers qui émettent du JSON-LD doivent
 * importer `serializeJsonLd`. Le filtre `status = 'published'` des liens de la
 * fiche élu reste dans la requête de la page (la logique de `sameAs` est dans
 * lib/person-jsonld.ts, testée unitairement).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const siteSrc = resolve(root, 'packages/site/src');
const fiche = resolve(siteSrc, 'pages/elus/[slug]/index.astro');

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

/**
 * Éléments `<script>` dont le contenu est un bloc ld+json. L'ordre des
 * attributs ne compte pas : on remonte au `<script` précédent le marqueur.
 */
export function jsonLdScriptElements(src) {
  const elements = [];
  let i = src.indexOf('ld+json');
  while (i !== -1) {
    const start = src.lastIndexOf('<script', i);
    const ends = [src.indexOf('/>', i), src.indexOf('</script>', i)].filter(
      (n) => n !== -1,
    );
    const end = ends.length ? Math.min(...ends) : src.length;
    if (start !== -1) elements.push(src.slice(start, end));
    i = src.indexOf('ld+json', end);
  }
  return elements;
}

/** Vrai si un élément ld+json de `src` contient un `JSON.stringify(` nu. */
export function hasBareStringifyInJsonLd(src) {
  return jsonLdScriptElements(src).some((el) => el.includes('JSON.stringify('));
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
    const offenders = files
      .filter((f) => hasBareStringifyInJsonLd(readFileSync(f, 'utf-8')))
      .map((f) => relative(root, f));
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

  it('le détecteur voit JSON.stringify quel que soit l’ordre des attributs', () => {
    expect(
      hasBareStringifyInJsonLd(
        '<script type="application/ld+json" set:html={JSON.stringify(x)} />',
      ),
    ).toBe(true);
    expect(
      hasBareStringifyInJsonLd(
        '<script set:html={JSON.stringify(x)} type="application/ld+json" />',
      ),
    ).toBe(true);
    expect(
      hasBareStringifyInJsonLd(
        '<script\n  set:html={JSON.stringify(x)}\n  type="application/ld+json"\n/>',
      ),
    ).toBe(true);
  });

  it('le détecteur accepte serializeJsonLd, et un JSON.stringify hors script ld+json', () => {
    expect(
      hasBareStringifyInJsonLd(
        '<script set:html={serializeJsonLd(x)} type="application/ld+json" />',
      ),
    ).toBe(false);
    expect(
      hasBareStringifyInJsonLd(
        'const a = JSON.stringify(b);\n<script type="application/ld+json" set:html={serializeJsonLd(x)} />',
      ),
    ).toBe(false);
  });
});

describe('liens sameAs de la fiche élu (#555)', () => {
  it('la requête des liens ne lit que les liens publiés (status = published)', () => {
    const page = readFileSync(fiche, 'utf-8');
    expect(page).toMatch(/eq\(externalLinks\.status,\s*'published'\)/);
  });

  it('sameAs passe par sameAsLinks (lib/person-jsonld.ts), pas par un filtre local', () => {
    const page = readFileSync(fiche, 'utf-8');
    expect(page).toMatch(
      /sameAs:\s*sameAsLinks\(nominativeUrl,\s*deputyLinks\)/,
    );
    expect(page).not.toMatch(/\.filter\(\(u\) => u\.startsWith\('http'\)\)/);
  });
});
