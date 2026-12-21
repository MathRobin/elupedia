/**
 * Tests de lib/mandate-display.ts : ligne de détail d'un mandat sur la fiche
 * élu (#546, lot 3). Aucune base : fonction pure.
 */
import { describe, it, expect } from 'vitest';
import {
  adjointRankShort,
  adjointTitle,
  mandateDetailText,
} from './mandate-display.js';

describe('mandateDetailText', () => {
  it('garde le format complet : circonscription — département · groupe', () => {
    expect(
      mandateDetailText({
        district: 'Paris 1',
        department: 'Paris',
        politicalGroup: 'Renaissance',
      }),
    ).toBe('Paris 1 — Paris · Renaissance');
  });

  it('pas de « — » orphelin quand le département manque (chargé de mission)', () => {
    const text = mandateDetailText({
      district: "Ministère de l'intérieur",
      department: null,
      politicalGroup: null,
    });
    expect(text).toBe("Ministère de l'intérieur");
    expect(text).not.toMatch(/—\s*$/);
  });

  it('pas de « — » en tête quand seul le département est connu', () => {
    expect(mandateDetailText({ district: null, department: 'Rhône' })).toBe(
      'Rhône',
    );
  });

  it('pas de « · » orphelin quand seul le groupe est connu', () => {
    expect(
      mandateDetailText({
        district: '',
        department: null,
        politicalGroup: 'LFI',
      }),
    ).toBe('LFI');
  });

  it('chaîne vide quand rien n est renseigné', () => {
    expect(
      mandateDetailText({
        district: null,
        department: null,
        politicalGroup: null,
      }),
    ).toBe('');
    expect(mandateDetailText({ district: '   ', department: undefined })).toBe(
      '',
    );
  });

  it('ne modifie pas le texte (les caractères HTML restent du texte)', () => {
    expect(mandateDetailText({ district: '<i>X</i>' })).toBe('<i>X</i>');
  });
});

describe('adjointRankShort', () => {
  it('rang court masculin : 1er, puis 2e, 3e…', () => {
    expect(adjointRankShort(1)).toBe('1er');
    expect(adjointRankShort(2)).toBe('2e');
    expect(adjointRankShort(36)).toBe('36e');
  });

  it('féminin : 1re, 2e et 3e inchangés', () => {
    expect(adjointRankShort(1, true)).toBe('1re');
    expect(adjointRankShort(2, true)).toBe('2e');
    expect(adjointRankShort(3, true)).toBe('3e');
  });

  it('rang absent, nul, non entier ou au-delà de 36 : pas de rang', () => {
    expect(adjointRankShort(null)).toBeNull();
    expect(adjointRankShort(0)).toBeNull();
    expect(adjointRankShort(1.5)).toBeNull();
    expect(adjointRankShort(37)).toBeNull();
    expect(adjointRankShort(99)).toBeNull();
  });
});

describe('adjointTitle', () => {
  it('2e adjoint au maire de X', () => {
    expect(adjointTitle(2, 'Lyon')).toBe('2e adjoint au maire de Lyon');
  });

  it('féminin : 1re adjointe au maire de X', () => {
    expect(adjointTitle(1, 'Lyon', true)).toBe('1re adjointe au maire de Lyon');
  });

  it('sans rang lisible : pas de rang inventé', () => {
    expect(adjointTitle(null, 'Lyon')).toBe('Adjoint au maire de Lyon');
    expect(adjointTitle(40, 'Lyon')).toBe('Adjoint au maire de Lyon');
  });

  it('sans commune : le libellé seul', () => {
    expect(adjointTitle(3, '  ')).toBe('3e adjoint au maire');
  });
});
