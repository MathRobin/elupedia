/**
 * Tests de lib/mandate-display.ts : ligne de détail d'un mandat sur la fiche
 * élu (#546, lot 3). Aucune base : fonction pure.
 */
import { describe, it, expect } from 'vitest';
import { mandateDetailText } from './mandate-display.js';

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
