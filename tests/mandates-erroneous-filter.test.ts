/**
 * Garde-fou #487 : chaque requête publique qui lit `mandates` exclut les mandats
 * `erroneous` (information fausse), et `charge_de_mission` ne figure pas sur
 * /gouvernement. Test de source : lit les pages et API et vérifie le filtre.
 * Appelants : `yarn vitest run` à la racine. Pas de base requise.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { GOVERNMENT_MANDATE_TYPES } from '../packages/shared/src/mandate-labels.ts';

const SITE = join(__dirname, '..', 'packages', 'site', 'src');
const FILTER = 'eq(mandates.erroneous, false)';
// Exception voulue (#488) : la fiche élu lit aussi les mandats erronés, sans
// filtre, pour la note corrective (jointure mandate_corrections → mandates) et
// pour garder publique la fiche d'un élu dont tous les mandats sont erronés.
// Elle n'en affiche aucun dans la liste des mandats (le filtre ci-dessus y reste).

const PUBLIC_MANDATE_READERS = [
  'lib/doc-examples.ts',
  'pages/index.astro',
  'lib/annuaire-elus.ts',
  'pages/elus/[slug]/index.astro',
  'pages/elus/[slug]/embed.astro',
  'pages/gouvernement.astro',
  'pages/scrutins/[id].astro',
  'pages/api/oembed.ts',
  'pages/api/og/official/[slug].png.ts',
  'pages/api/commune/[code].ts',
  'lib/search-elus.ts',
  'lib/parlementaires-data.ts',
  'lib/departement-data.ts',
  'lib/commune-page.ts',
];

function read(file: string): string {
  return readFileSync(join(SITE, file), 'utf8');
}

describe('mandats erronés exclus des affichages publics (#487)', () => {
  for (const file of PUBLIC_MANDATE_READERS) {
    it(`${file} filtre mandates.erroneous`, () => {
      expect(read(file)).toContain(FILTER);
    });
  }

  it('toute page ou API du site qui lit mandates figure dans la liste', () => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(astro|ts)$/.test(entry.name)) {
          const text = readFileSync(full, 'utf8');
          if (
            /(from|innerJoin)\(mandates\)|innerJoin\(mandates,|from\(mandates\)/.test(
              text,
            )
          ) {
            found.push(relative(SITE, full).split(sep).join('/'));
          }
        }
      }
    };
    walk(SITE);
    expect(found.sort()).toEqual([...PUBLIC_MANDATE_READERS].sort());
  });
});

describe('charge_de_mission hors /gouvernement (#487)', () => {
  it("le type n'est pas un type gouvernemental", () => {
    expect(GOVERNMENT_MANDATE_TYPES.has('charge_de_mission')).toBe(false);
  });

  it('la page /gouvernement ne lit que les types gouvernementaux', () => {
    expect(read('pages/gouvernement.astro')).toContain(
      'inArray(mandates.type, [...GOVERNMENT_MANDATE_TYPES])',
    );
  });
});
