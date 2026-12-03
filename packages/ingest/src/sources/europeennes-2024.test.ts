/**
 * Tests de europeennes-2024.ts (CSV par circonscription simulé au format publié,
 * séparateur « ; », colonnes « Numéro de panneau N » / « Voix N ») et de
 * la planification des têtes de liste (upsert/europe-electoral-results.ts).
 */
import { describe, it, expect } from 'vitest';
import {
  aggregateNationalResults,
  splitSemicolonLine,
  TETES_DE_LISTE,
} from './europeennes-2024.js';
import { planEuropeanResults } from '../upsert/europe-electoral-results.js';
import { buildOfficialIndex } from '../official-resolver.js';

const CSV = [
  '"Code département";"Libellé département";Inscrits;Exprimés;"Numéro de panneau 1";"Nuance liste 1";"Libellé de liste 1";"Voix 1";"Numéro de panneau 2";"Nuance liste 2";"Libellé de liste 2";"Voix 2"',
  '11;"Île-de-France";100;60;2;LFI;"LA FRANCE INSOUMISE";10;1;LRN;"LA FRANCE REVIENT";20',
  '24;"Centre-Val de Loire";50;40;2;LFI;"LA FRANCE INSOUMISE";5;1;LRN;"LA FRANCE REVIENT";15',
].join('\n');

describe('splitSemicolonLine', () => {
  it('garde les séparateurs et guillemets doublés dans un champ quoté', () => {
    expect(splitSemicolonLine('1;"A;B";"dit ""oui""";3')).toEqual([
      '1',
      'A;B',
      'dit "oui"',
      '3',
    ]);
  });
});

describe('aggregateNationalResults', () => {
  it('additionne les voix par panneau et les exprimés sur les lignes du CSV', () => {
    const result = aggregateNationalResults(CSV);
    expect(result.exprimes).toBe(100);
    // Colonne « Numéro de panneau 1 » porte le panneau 2 et inversement :
    // on agrège par numéro de panneau lu dans la cellule, pas par position.
    expect(result.lists).toEqual([
      { panneau: 1, voix: 35 },
      { panneau: 2, voix: 15 },
    ]);
  });

  it('lève si la colonne Exprimés manque', () => {
    expect(() =>
      aggregateNationalResults(
        'Inscrits;"Numéro de panneau 1";"Voix 1"\n10;1;3',
      ),
    ).toThrow(/Exprimés/);
  });
});

describe('TETES_DE_LISTE', () => {
  it("couvre les 38 listes de l'arrêté, un panneau par rang", () => {
    expect(TETES_DE_LISTE).toHaveLength(38);
    expect(TETES_DE_LISTE.map((t) => t.panneau)).toEqual(
      Array.from({ length: 38 }, (_, i) => i + 1),
    );
  });

  it('contient les trois têtes de liste de référence', () => {
    const byPanneau = new Map(TETES_DE_LISTE.map((t) => [t.panneau, t]));
    expect(byPanneau.get(4)?.teteDeListe).toBe('AUBRY Manon');
    expect(byPanneau.get(5)?.teteDeListe).toBe('BARDELLA Jordan');
    expect(byPanneau.get(27)?.teteDeListe).toBe('GLUCKSMANN Raphaël');
  });
});

describe('planEuropeanResults', () => {
  const national = {
    exprimes: 1000,
    lists: [
      { panneau: 4, voix: 100 },
      { panneau: 5, voix: 300 },
      { panneau: 27, voix: 50 },
      { panneau: 6, voix: 550 },
    ],
  };
  const officials = [
    { id: 'aubry', firstName: 'Manon', lastName: 'Aubry' },
    { id: 'bardella', firstName: 'Jordan', lastName: 'Bardella' },
    // Homonyme : Glucksmann ne doit pas être rattaché à l'un ou l'autre.
    { id: 'g1', firstName: 'Raphaël', lastName: 'Glucksmann' },
    { id: 'g2', firstName: 'Raphael', lastName: 'Glucksmann' },
  ];
  const index = buildOfficialIndex(officials, []);

  it('rattache la tête de liste et calcule le score de sa liste', () => {
    const plan = planEuropeanResults(
      national,
      [
        { panneau: 4, nomOfficiel: 'LFI', teteDeListe: 'AUBRY Manon' },
        { panneau: 5, nomOfficiel: 'RN', teteDeListe: 'BARDELLA Jordan' },
      ],
      index,
    );
    expect(plan.unresolved).toEqual([]);
    expect(plan.rows).toEqual([
      expect.objectContaining({
        officialId: 'aubry',
        scorePercent: 10,
        opponentCount: 3,
      }),
      expect.objectContaining({
        officialId: 'bardella',
        scorePercent: 30,
        opponentCount: 3,
      }),
    ]);
  });

  it('applique la désignation manuelle des homonymes (panneaux 29 et 31)', () => {
    const plan = planEuropeanResults(
      {
        exprimes: 1000,
        lists: [
          { panneau: 29, voix: 40 },
          { panneau: 31, voix: 20 },
        ],
      },
      [
        {
          panneau: 29,
          nomOfficiel: 'RÉSISTONS!',
          teteDeListe: 'LASSALLE Jean',
        },
        { panneau: 31, nomOfficiel: 'LISTE', teteDeListe: 'LACROIX Guillaume' },
      ],
      buildOfficialIndex(
        [
          { id: 'j1', firstName: 'Jean', lastName: 'Lassalle' },
          { id: 'j2', firstName: 'Jean', lastName: 'LASSALLE' },
          { id: 'g1', firstName: 'Guillaume', lastName: 'LACROIX' },
          { id: 'g2', firstName: 'Guillaume', lastName: 'Lacroix' },
        ],
        [],
      ),
    );
    expect(plan.unresolved).toEqual([]);
    expect(plan.rows.map((r) => r.officialId)).toEqual([
      '6b0eb7a2-8b1c-431a-967d-c5093467c5f0',
      '6af520a2-c19c-49f2-a669-6ac8db6561cf',
    ]);
  });

  it('signale les têtes sans fiche, à homonymes ou au nom illisible', () => {
    const plan = planEuropeanResults(
      national,
      [
        { panneau: 27, nomOfficiel: 'PS', teteDeListe: 'GLUCKSMANN Raphaël' },
        { panneau: 6, nomOfficiel: 'EELV', teteDeListe: 'TOUSSAINT Marie' },
        { panneau: 1, nomOfficiel: 'X', teteDeListe: 'Léopold DEHER' },
      ],
      index,
    );
    expect(plan.rows).toEqual([]);
    expect(plan.unresolved.map((u) => u.reason)).toEqual([
      'homonymes',
      'aucune fiche',
      'panneau absent du CSV',
    ]);
  });
});
