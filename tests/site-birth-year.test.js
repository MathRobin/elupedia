/**
 * Garde-fou #563 / #436 : aucune date complète de naissance ni de décès ne sort
 * du site (le Person JSON-LD est construit dans lib/person-jsonld.ts depuis
 * #555), et la fiche élu ne laisse pas fuir la ligne `officials` entière.
 *
 * Lit le source du site (packages/site/src). Vérifie :
 * - birth_date / birthDate / death_date n'apparaissent que dans
 *   `extract(year from ${officials.…})` ; la seule clé `deathDate` admise est
 *   celle du JSON-LD, alimentée par `deathYearForJsonLd` (année seule) ;
 * - la fiche (`elus/[slug]/index.astro`) ne fait pas de `select()` sans liste
 *   de colonnes sur `officials`, ne passe ni `deputy` ni les lignes brutes à un
 *   composant (`{...deputy}`, `deputy={…}`) ni à `JSON.stringify` ;
 * - le bloc JSON-LD complet ne contient ni birthDate ni date AAAA-MM-JJ.
 * Échoue si une fuite est réintroduite (vérifié en local : ajout de
 * `birthDate: officials.birthDate` dans une requête, puis retrait).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const siteSrc = resolve(root, 'packages/site/src');
const fiche = resolve(siteSrc, 'pages/elus/[slug]/index.astro');
const personJsonLdLib = resolve(siteSrc, 'lib/person-jsonld.ts');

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

// Seules formes autorisées : l'année extraite en SQL, et la clé JSON-LD de décès
// alimentée par deathYearForJsonLd (année seule).
const ALLOWED = [
  /extract\(year from \$\{officials\.(birthDate|deathDate)\}\)/g,
  /deathDate: deathYearJsonLd/g,
  /deathDate: input\.deathYear/g,
];
const stripAllowed = (src) =>
  ALLOWED.reduce((acc, re) => acc.replace(re, ''), src);

describe("dates de naissance et de décès réduites à l'année (#563, #436)", () => {
  it("aucun fichier du site ne lit ni n'émet de date complète de naissance ou de décès", () => {
    const offenders = [];
    for (const file of walk(siteSrc)) {
      const stripped = stripAllowed(readFileSync(file, 'utf-8'));
      if (/birth_date|birthDate|death_date|deathDate/.test(stripped)) {
        offenders.push(relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('la fiche ne sélectionne jamais la ligne officials entière', () => {
    const page = readFileSync(fiche, 'utf-8');
    expect(page).not.toMatch(/\.select\(\s*\)\s*\.from\(officials\)/);
    expect(page).not.toMatch(/db\.select\(\)\.from\(officials\)/);
  });

  it('la fiche ne passe pas la ligne élu brute à un composant ni à JSON.stringify', () => {
    const page = readFileSync(fiche, 'utf-8');
    expect(page).not.toMatch(/\{\s*\.\.\.deputy\s*\}/);
    expect(page).not.toMatch(/\bdeputy=\{/);
    expect(page).not.toMatch(
      /JSON\.stringify\(\s*(deputy|primaryMandateRow|mandateRows|officialFullJson)\b/,
    );
  });

  it("la fiche lit l'année de naissance et de décès en SQL", () => {
    const page = readFileSync(fiche, 'utf-8');
    expect(
      (page.match(/extract\(year from \$\{officials\.birthDate\}\)/g) ?? [])
        .length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      (page.match(/extract\(year from \$\{officials\.deathDate\}\)/g) ?? [])
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('le bloc JSON-LD complet ne contient ni birthDate ni date complète', () => {
    // Le Person est construit dans lib/person-jsonld.ts (#555) : c'est là que
    // le bloc doit être vérifié.
    const page = readFileSync(personJsonLdLib, 'utf-8');
    const start = page.indexOf('export function buildPersonJsonLd');
    expect(start).toBeGreaterThan(-1);
    const end = page.indexOf('\n}', start);
    expect(end).toBeGreaterThan(start);
    const block = page.slice(start, end);
    expect(block).not.toMatch(/birthDate/);
    expect(block).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
