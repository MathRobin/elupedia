/**
 * Garantie #538 (décision de Mathieu) : le lien de décret d'un mandat terminé
 * reste affiché. `buildDecreeLinks` ne reçoit aucune date (lib/decree-link.ts) ;
 * ce test lit la fiche élu pour vérifier que la liste « Tous les mandats »
 * qui alimente `buildDecreeLinks` ne filtre pas les mandats terminés, et que le
 * lien est rendu sur chacune de ses lignes.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const page = readFileSync(
  resolve(root, 'packages/site/src/pages/elus/[slug]/index.astro'),
  'utf-8',
);

describe('Décret : mandats terminés (#538)', () => {
  // Requête de la liste « Tous les mandats » : entre `const deputyMandates` et
  // le tri, la clause where ne doit pas filtrer sur la date de fin.
  const query = page.slice(
    page.indexOf('const deputyMandates = await db'),
    page.indexOf(
      '.orderBy(desc(mandates.startDate));',
      page.indexOf('const deputyMandates = await db'),
    ),
  );
  const where = query.slice(query.indexOf('.where('));

  it('la liste des mandats ne filtre pas sur la date de fin', () => {
    expect(where).toContain('eq(mandates.erroneous, false)');
    expect(where).not.toMatch(/endDate|isNull|isNotNull/);
  });

  it('les liens sont construits depuis cette liste, sans filtre', () => {
    expect(page).toMatch(/buildDecreeLinks\(\s*deputyMandates\.map\(/);
    expect(page).not.toMatch(/deputyMandates\.filter\([^)]*endDate/);
  });

  it('chaque ligne de « Tous les mandats » rend son lien', () => {
    const section = page.slice(page.indexOf('id="tous-mandats"'));
    expect(section).toContain('decreeLinks.get(m.id)');
    expect(section).toContain('<DecreeLink ');
    // Boucle du gabarit : la liste complète, sans filtre ni autre appel sur
    // `deputyMandates` (hors `.length`) avant le `.map` de la section.
    expect(section).toMatch(/deputyMandates\s*\.map\(\s*\(m\)\s*=>/);
    expect(section).not.toMatch(
      /deputyMandates\s*\.(?!length\b|map\b)\w+\s*\(/,
    );
  });
});
