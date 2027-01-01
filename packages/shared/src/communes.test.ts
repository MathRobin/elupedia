/**
 * Tests des adresses de commune (#642) : forme du slug, lien de page,
 * lecture du code depuis un slug. Exemples fictifs ou codes publics du COG.
 */
import { describe, it, expect } from 'vitest';
import {
  buildCommuneSlug,
  communeHref,
  isCommuneCode,
  parseCommuneSlug,
  COG_TYPECOM_TO_COMMUNE_TYPE,
} from './communes.js';

describe('buildCommuneSlug', () => {
  it('assemble le code et le nom normalisé', () => {
    expect(buildCommuneSlug('01004', 'Ambérieu-en-Bugey')).toBe(
      '01004-amberieu-en-bugey',
    );
  });

  it('accepte les codes corses et ultramarins', () => {
    expect(buildCommuneSlug('2A004', 'Ajaccio')).toBe('2A004-ajaccio');
    expect(buildCommuneSlug('97501', 'Miquelon-Langlade')).toBe(
      '97501-miquelon-langlade',
    );
  });

  it('transcrit les ligatures œ et æ au lieu de les perdre', () => {
    expect(buildCommuneSlug('02201', 'Cœuvres-et-Valsery')).toBe(
      '02201-coeuvres-et-valsery',
    );
    expect(buildCommuneSlug('14087', 'Bonnœil')).toBe('14087-bonnoeil');
  });

  it('refuse un code invalide', () => {
    expect(() => buildCommuneSlug('1001', 'Exemple')).toThrow(/invalide/);
    expect(() => buildCommuneSlug('2C001', 'Exemple')).toThrow(/invalide/);
  });

  it('refuse un nom sans caractère utilisable', () => {
    expect(() => buildCommuneSlug('01001', " '- ")).toThrow(/sans caractère/);
  });
});

describe('communeHref et parseCommuneSlug', () => {
  it('construit le chemin de page', () => {
    expect(communeHref('01004-amberieu-en-bugey')).toBe(
      '/commune/01004-amberieu-en-bugey',
    );
  });

  it('lit le code depuis un slug valide', () => {
    expect(parseCommuneSlug('2B033-exemple')).toBe('2B033');
    expect(parseCommuneSlug('01004-amberieu-en-bugey')).toBe('01004');
  });

  it('renvoie null pour un slug mal formé', () => {
    expect(parseCommuneSlug('amberieu')).toBeNull();
    expect(parseCommuneSlug('01004')).toBeNull();
    expect(parseCommuneSlug('01004-Majuscules')).toBeNull();
    expect(parseCommuneSlug('01004-')).toBeNull();
  });
});

describe('isCommuneCode et types COG', () => {
  it('reconnaît les codes valides', () => {
    expect(isCommuneCode('75056')).toBe(true);
    expect(isCommuneCode('2A004')).toBe(true);
    expect(isCommuneCode('98701')).toBe(true);
    expect(isCommuneCode('2C004')).toBe(false);
  });

  it('associe chaque TYPECOM à son type', () => {
    expect(COG_TYPECOM_TO_COMMUNE_TYPE).toEqual({
      COM: 'commune',
      COMD: 'commune_deleguee',
      COMA: 'commune_associee',
      ARM: 'arrondissement_municipal',
    });
  });
});
