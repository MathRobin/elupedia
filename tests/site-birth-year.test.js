/**
 * Garde-fou #563 / #436 : aucune date complète de naissance ne sort du site.
 *
 * Lit le source du site (packages/site/src) : la fiche élu, son JSON-LD,
 * l'embed, l'oEmbed, l'image OG et tout autre fichier qui lirait
 * `birth_date` / `birthDate`. Seule forme autorisée : l'année extraite en
 * SQL, `extract(year from ${officials.birthDate})`, dans la fiche et l'embed.
 * Le test échoue si une date complète est lue, passée à un composant ou écrite
 * dans le HTML (JSON-LD compris).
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

// Seule lecture autorisée : l'année, extraite en SQL.
const YEAR_ONLY = /extract\(year from \$\{officials\.birthDate\}\)/g;

describe('année de naissance seule sur le site (#563, #436)', () => {
  const files = walk(siteSrc);

  it("aucun fichier du site ne lit birth_date / birthDate hors de l'année extraite", () => {
    const offenders = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf-8');
      const stripped = src.replace(YEAR_ONLY, '');
      if (/birth_date|birthDate/.test(stripped)) {
        offenders.push(relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("la fiche élu lit l'année de naissance en SQL", () => {
    const page = readFileSync(
      resolve(siteSrc, 'pages/elus/[slug]/index.astro'),
      'utf-8',
    );
    const matches = page.match(YEAR_ONLY) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('le JSON-LD de la fiche ne porte pas de birthDate', () => {
    const page = readFileSync(
      resolve(siteSrc, 'pages/elus/[slug]/index.astro'),
      'utf-8',
    );
    const jsonLd = page.slice(
      page.indexOf('const personJsonLd'),
      page.indexOf('const personJsonLd') + 2000,
    );
    expect(jsonLd).not.toMatch(/birthDate/);
  });

  it("les points d'entrée publics ne lisent aucune date de naissance", () => {
    const entries = [
      'pages/elus/[slug]/embed.astro',
      'pages/api/oembed.ts',
      'pages/api/og/official/[slug].png.ts',
      'components/TimelineDrawer.tsx',
    ];
    for (const e of entries) {
      const src = readFileSync(resolve(siteSrc, e), 'utf-8');
      expect(src.replace(YEAR_ONLY, ''), e).not.toMatch(/birth_date|birthDate/);
    }
  });
});
