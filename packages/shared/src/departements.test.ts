/**
 * Tests des pages département (#645) : forme du slug, lecture d'un segment
 * d'URL, libellé de mandat vers slug, ordre d'affichage des codes.
 */
import { describe, it, expect } from 'vitest';
import {
  DEPARTEMENT_PAGE_CODES,
  buildDepartementSlug,
  departementHref,
  departementSlugFromLabel,
  isDepartementPageCode,
  parseDepartementSlug,
} from './departements.js';

describe('buildDepartementSlug', () => {
  it('assemble le code et le nom normalisé', () => {
    expect(buildDepartementSlug('33')).toBe('33-gironde');
    expect(buildDepartementSlug('94')).toBe('94-val-de-marne');
    expect(buildDepartementSlug('95')).toBe('95-val-d-oise');
  });

  it('garde les codes corses en majuscules et ultramarins', () => {
    expect(buildDepartementSlug('2A')).toBe('2A-corse-du-sud');
    expect(buildDepartementSlug('2B')).toBe('2B-haute-corse');
    expect(buildDepartementSlug('974')).toBe('974-la-reunion');
    expect(buildDepartementSlug('987')).toBe('987-polynesie-francaise');
    expect(buildDepartementSlug('975')).toBe('975-saint-pierre-et-miquelon');
  });

  it('refuse un code sans page, dont le pseudo-code ZZ', () => {
    expect(() => buildDepartementSlug('99')).toThrow(/sans page/);
    expect(() => buildDepartementSlug('ZZ')).toThrow(/sans page/);
  });
});

describe('parseDepartementSlug', () => {
  it('lit le code et le nom, code sans casse', () => {
    expect(parseDepartementSlug('33-gironde')).toEqual({
      code: '33',
      nom: 'gironde',
    });
    expect(parseDepartementSlug('2a-corse-du-sud')).toEqual({
      code: '2A',
      nom: 'corse-du-sud',
    });
  });

  it('accepte un code seul, sans nom', () => {
    expect(parseDepartementSlug('33')).toEqual({ code: '33', nom: '' });
    expect(parseDepartementSlug('971')).toEqual({ code: '971', nom: '' });
  });

  it('refuse un code inconnu ou une forme incorrecte', () => {
    expect(parseDepartementSlug('99-inconnu')).toBeNull();
    expect(parseDepartementSlug('96')).toBeNull();
    expect(parseDepartementSlug('33gironde')).toBeNull();
    expect(parseDepartementSlug('33_gironde')).toBeNull();
    expect(parseDepartementSlug('')).toBeNull();
  });
});

describe('departementHref et isDepartementPageCode', () => {
  it('construit le chemin de page', () => {
    expect(departementHref('33-gironde')).toBe('/departement/33-gironde');
  });

  it('distingue les codes de page', () => {
    expect(isDepartementPageCode('2A')).toBe(true);
    expect(isDepartementPageCode('2a')).toBe(false);
    expect(isDepartementPageCode('ZZ')).toBe(false);
  });
});

describe('departementSlugFromLabel', () => {
  it('trouve le slug depuis le libellé de mandat', () => {
    expect(departementSlugFromLabel('Gironde')).toBe('33-gironde');
    expect(departementSlugFromLabel('Corse-du-Sud')).toBe('2A-corse-du-sud');
  });

  it('ignore la casse du libellé (« Pas-De-Calais » dans les mandats)', () => {
    expect(departementSlugFromLabel('Pas-De-Calais')).toBe('62-pas-de-calais');
  });

  it('renvoie null sans correspondance, pour les français de l’étranger', () => {
    expect(
      departementSlugFromLabel('Français établis hors de France'),
    ).toBeNull();
    expect(
      departementSlugFromLabel('Collectivité Européenne d’Alsace'),
    ).toBeNull();
  });
});

describe('DEPARTEMENT_PAGE_CODES', () => {
  it('range la métropole d’abord (01 à 19, 2A, 2B, 21 à 95), puis l’outre-mer', () => {
    const codes = [...DEPARTEMENT_PAGE_CODES];
    expect(codes.slice(0, 3)).toEqual(['01', '02', '03']);
    expect(codes.indexOf('2A')).toBeLessThan(codes.indexOf('21'));
    expect(codes.indexOf('95')).toBeLessThan(codes.indexOf('971'));
    expect(codes.at(-1)).toBe('988');
  });

  it('ne contient aucun doublon ni le pseudo-code ZZ', () => {
    expect(new Set(DEPARTEMENT_PAGE_CODES).size).toBe(
      DEPARTEMENT_PAGE_CODES.length,
    );
    expect(DEPARTEMENT_PAGE_CODES).not.toContain('ZZ');
  });
});
