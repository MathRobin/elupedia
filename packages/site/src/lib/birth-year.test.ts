/**
 * Tests de lib/birth-year.ts : libellé de l'année de naissance sur la fiche
 * élu (#563). Fonction pure, aucune base.
 */
import { describe, it, expect } from 'vitest';
import { birthYearLabel } from './birth-year.js';

describe('birthYearLabel', () => {
  it('accorde au masculin', () => {
    expect(birthYearLabel(1968, 'Male')).toBe('Né en 1968');
  });

  it('accorde au féminin', () => {
    expect(birthYearLabel(1968, 'Female')).toBe('Née en 1968');
  });

  it('reste neutre si le genre est inconnu', () => {
    expect(birthYearLabel(1968, undefined)).toBe('Année de naissance : 1968');
  });

  it('ne produit rien si la date de naissance est inconnue', () => {
    expect(birthYearLabel(null, 'Male')).toBeNull();
    expect(birthYearLabel(undefined, 'Female')).toBeNull();
    expect(birthYearLabel(null, undefined)).toBeNull();
  });

  it('ignore une année invalide', () => {
    expect(birthYearLabel(0, 'Male')).toBeNull();
    expect(birthYearLabel(1968.5, 'Male')).toBeNull();
    expect(birthYearLabel(NaN, 'Female')).toBeNull();
  });

  it('ne contient jamais de jour ni de mois', () => {
    for (const g of ['Male', 'Female', undefined] as const) {
      expect(birthYearLabel(1968, g)).not.toMatch(
        /\d{1,2}[/-]\d|\b(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/i,
      );
    }
  });
});
