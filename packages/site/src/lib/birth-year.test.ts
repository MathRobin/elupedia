/**
 * Tests de lib/birth-year.ts : libellé de l'année de naissance sur la fiche
 * élu (#563). Fonction pure, aucune base.
 */
import { describe, it, expect } from 'vitest';
import { birthYearLabel, maxBirthYear } from './birth-year.js';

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

  it('ignore une valeur non entière', () => {
    expect(birthYearLabel(1968.5, 'Male', 2026)).toBeNull();
    expect(birthYearLabel(NaN, 'Female', 2026)).toBeNull();
  });

  it('applique le plancher 1850 et le plafond année courante - 18', () => {
    const now = 2026;
    expect(maxBirthYear(now)).toBe(2008);
    expect(birthYearLabel(1850, 'Male', now)).toBe('Né en 1850');
    expect(birthYearLabel(1849, 'Male', now)).toBeNull();
    expect(birthYearLabel(1072, 'Female', now)).toBeNull();
    expect(birthYearLabel(2008, 'Female', now)).toBe('Née en 2008');
    expect(birthYearLabel(2009, 'Female', now)).toBeNull();
    expect(birthYearLabel(0, 'Male', now)).toBeNull();
  });

  it("le plafond suit l'année courante", () => {
    expect(birthYearLabel(2009, 'Male', 2027)).toBe('Né en 2009');
    expect(birthYearLabel(2010, 'Male', 2027)).toBeNull();
  });

  it("une fiche à date complète (fixture 1968-03-14) n'expose aucune date", () => {
    // La page ne lit que l'année (extract(year …)) : seule cette valeur entre en JS.
    const fixtureBirthDate = '1968-03-14';
    const yearOnly = Number(fixtureBirthDate.slice(0, 4));
    const expected = {
      Male: 'Né en 1968',
      Female: 'Née en 1968',
      undefined: 'Année de naissance : 1968',
    };
    for (const g of ['Male', 'Female', undefined] as const) {
      const label = birthYearLabel(yearOnly, g, 2026) ?? '';
      expect(label).toBe(expected[String(g) as keyof typeof expected]);
      expect(label).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(label).not.toMatch(
        /\d{1,2}[/-]\d{1,2}|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre/i,
      );
    }
  });
});
