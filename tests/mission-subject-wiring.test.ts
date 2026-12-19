/**
 * Garde-fou #546 (lot 3) : câblage de l'objet de la mission dans la fiche élu
 * (`packages/site/src/pages/elus/[slug]/index.astro`). Test de source : vérifie
 * la jointure mandate_corrections → mandates par `mandates.id`, la garde
 * `charge_de_mission` et le rendu « Objet : » aux deux emplacements (« Tous les
 * mandats » et carte du mandat en cours). Échoue si l'id relié est faux (par
 * exemple `officialId` à la place de `mandates.id`). Pas de base requise.
 * Appelants : `yarn vitest run` à la racine.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PAGE = join(
  __dirname,
  '..',
  'packages',
  'site',
  'src',
  'pages',
  'elus',
  '[slug]',
  'index.astro',
);
const source = readFileSync(PAGE, 'utf8');

describe('objet de la mission : câblage de la fiche élu (#546)', () => {
  it('mandateRows lit mandates.id (mandateId) pour la carte du mandat en cours', () => {
    expect(source).toMatch(
      /mandateRows = await db[\s\S]*?mandateId: mandates\.id,/,
    );
  });

  it('correctionRows joint mandate_corrections à mandates par mandates.id et lit mission_subject', () => {
    const block = source.slice(
      source.indexOf('const correctionRows = await db'),
      source.indexOf('const correctionNotes'),
    );
    expect(block).toContain(
      'innerJoin(mandates, eq(mandates.id, mandateCorrections.mandateId))',
    );
    expect(block).toContain(
      'missionSubject: mandateCorrections.missionSubject',
    );
  });

  it('les objets sont indexés par mandates.id (buildMissionSubjects sur correctionRows)', () => {
    expect(source).toContain(
      'const missionSubjects = buildMissionSubjects(correctionRows);',
    );
  });

  it('« Tous les mandats » cherche l objet par m.id et garde charge_de_mission', () => {
    expect(source).toMatch(
      /m\.type === 'charge_de_mission' && missionSubjects\.get\(m\.id\)/,
    );
  });

  it('la carte du mandat en cours cherche l objet par deputy.mandateId et garde charge_de_mission', () => {
    expect(source).toMatch(
      /deputy\.mandateType === 'charge_de_mission'\s*\?\s*missionSubjects\.get\(deputy\.mandateId\)/,
    );
  });

  it('le rendu « Objet : » est présent aux deux emplacements', () => {
    const occurrences = source.match(/Objet : \{/g) ?? [];
    expect(occurrences.length).toBe(2);
  });
});
