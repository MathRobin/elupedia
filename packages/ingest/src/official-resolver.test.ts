/** Tests de official-resolver.ts : index, règles de rapprochement, découpage des noms. */
import { describe, it, expect } from 'vitest';
import {
  buildOfficialIndex,
  isMatch,
  resolveOfficial,
  splitUppercaseLastName,
} from './official-resolver.js';

const index = buildOfficialIndex(
  [
    { id: 'bony', firstName: 'Jean-Yves', lastName: 'Bony' },
    { id: 'martin-13', firstName: 'Pierre', lastName: 'Martin' },
    { id: 'martin-69', firstName: 'Pierre', lastName: 'Martin' },
    { id: 'durand', firstName: 'Alice', lastName: 'Durand' },
    { id: 'petit', firstName: 'Paul', lastName: 'Petit' },
    // Cinq homonymes dont deux seulement ont une commune connue : de quoi
    // éprouver la règle de la circonscription et celle du rejet.
    { id: 'roux-varennes', firstName: 'Gérard', lastName: 'Roux' },
    { id: 'roux-faurilles', firstName: 'Gérard', lastName: 'Roux' },
    // Alsace et Français de l'étranger : le libellé de la source diffère de
    // celui du RNE sans désigner un autre territoire.
    { id: 'munck', firstName: 'Marc', lastName: 'Munck' },
    { id: 'sadeque', firstName: 'Vincent', lastName: 'Sadeque' },
    // Nom connu, commune connue, mais ailleurs : une autre personne.
    { id: 'noel-dollot', firstName: 'Jean-Jacques', lastName: 'Noël' },
  ],
  [
    { officialId: 'bony', department: 'Cantal' },
    { officialId: 'martin-13', department: 'Bouches-Du-Rhône' },
    { officialId: 'martin-69', department: 'Rhône' },
    { officialId: 'petit', department: 'Nord' },
    {
      officialId: 'roux-varennes',
      department: 'Dordogne',
      district: 'Varennes',
    },
    {
      officialId: 'roux-faurilles',
      department: 'Dordogne',
      district: 'Faurilles',
    },
    { officialId: 'munck', department: "Collectivité européenne d'Alsace" },
    {
      officialId: 'sadeque',
      department: 'Français établis hors de France',
      district: 'Djibouti',
    },
    { officialId: 'noel-dollot', department: 'Yonne', district: 'Dollot' },
  ],
);

describe('resolveOfficial', () => {
  it('matches on normalized name whatever the spelling, confirmed by department', () => {
    expect(resolveOfficial(index, 'BONY', 'Jean Yves', 'Cantal')).toMatchObject(
      { officialId: 'bony' },
    );
  });
  it('falls back on the first given name', () => {
    expect(resolveOfficial(index, 'BONY', 'Jean', 'Cantal')).toMatchObject({
      officialId: 'bony',
    });
  });
  it('uses the department to pick among homonyms', () => {
    expect(
      resolveOfficial(index, 'MARTIN', 'Pierre', 'Bouches-du-Rhône'),
    ).toEqual({ officialId: 'martin-13', rule: 'department' });
    expect(resolveOfficial(index, 'MARTIN', 'Pierre', 'Loire')).toEqual({
      verdict: 'ambiguous',
    });
    expect(resolveOfficial(index, 'MARTIN', 'Pierre', null)).toEqual({
      verdict: 'ambiguous',
    });
  });
  it('accepts a single candidate when no department can be compared', () => {
    expect(resolveOfficial(index, 'DURAND', 'Alice', 'Gers')).toEqual({
      officialId: 'durand',
      rule: 'sole_candidate',
    });
    expect(resolveOfficial(index, 'PETIT', 'Paul', null)).toEqual({
      officialId: 'petit',
      rule: 'sole_candidate',
    });
  });
  it('flags a single candidate whose department disagrees', () => {
    expect(resolveOfficial(index, 'PETIT', 'Paul', 'Gers')).toEqual({
      verdict: 'ambiguous',
    });
  });
  it('reports no_match when nobody has that name', () => {
    expect(resolveOfficial(index, 'INCONNU', 'Zoé', 'Nord')).toEqual({
      verdict: 'no_match',
      reason: 'unknown_name',
    });
  });

  // La circonscription tranche là où le département ne peut pas : les deux
  // Gérard Roux sont dans le même département.
  it('uses the district to pick among homonyms of the same department', () => {
    expect(
      resolveOfficial(index, 'ROUX', 'Gérard', 'Dordogne', 'Varennes'),
    ).toEqual({ officialId: 'roux-varennes', rule: 'district' });
    expect(
      resolveOfficial(index, 'ROUX', 'Gérard', 'Dordogne', 'Faurilles'),
    ).toEqual({ officialId: 'roux-faurilles', rule: 'district' });
  });

  // Le département seul laisserait « ambiguous » et renverrait la ligne à un
  // humain alors que la commune suffit.
  it('prefers the district over the department', () => {
    expect(resolveOfficial(index, 'ROUX', 'Gérard', 'Dordogne')).toEqual({
      verdict: 'ambiguous',
    });
  });

  it('treats the source department labels of DEPARTMENT_ALIASES as equivalent', () => {
    expect(resolveOfficial(index, 'MUNCK', 'Marc', 'Haut-Rhin')).toEqual({
      officialId: 'munck',
      rule: 'department_alias',
    });
    expect(
      resolveOfficial(index, 'SADEQUE', 'Vincent', "Français de l'étranger"),
    ).toEqual({ officialId: 'sadeque', rule: 'department_alias' });
  });

  // « Haut-Rhin » vaut « Collectivité européenne d'Alsace », mais cela ne doit
  // pas rendre Haut-Rhin et Bas-Rhin équivalents entre eux : les alias ne
  // s'appliquent que de la source vers le mandat.
  it('does not make two aliases of the same target equivalent', () => {
    const alsace = buildOfficialIndex(
      [{ id: 'a', firstName: 'Marc', lastName: 'Munck' }],
      [{ officialId: 'a', department: 'Haut-Rhin' }],
    );
    expect(resolveOfficial(alsace, 'MUNCK', 'Marc', 'Bas-Rhin')).toEqual({
      verdict: 'ambiguous',
    });
  });

  // Le maire de Cirey n'est pas celui de Dollot : il n'est plus au RNE, il
  // n'y a personne à qui le rattacher, et la ligne doit sortir de la file.
  it('reports no_match when the name is known but the district is elsewhere', () => {
    expect(
      resolveOfficial(index, 'NOËL', 'Jean-Jacques', 'Haute-Saône', 'Cirey'),
    ).toEqual({ verdict: 'no_match', reason: 'district_mismatch' });
  });

  // Sans circonscription connue sur la fiche, l'absence de correspondance ne
  // prouve rien : la ligne reste à trancher à la main.
  it('does not reject when a homonym has no known district', () => {
    expect(resolveOfficial(index, 'PETIT', 'Paul', 'Gers', 'Poliénas')).toEqual(
      { verdict: 'ambiguous' },
    );
  });

  // Un rattachement sûr l'emporte toujours sur un rejet : le département
  // confirme la fiche même si la commune de la source est inconnue d'elle.
  it('prefers a confident match over a rejection', () => {
    expect(
      resolveOfficial(index, 'NOËL', 'Jean-Jacques', 'Yonne', 'Cirey'),
    ).toEqual({ officialId: 'noel-dollot', rule: 'department' });
  });
});

describe('isMatch', () => {
  it('separates a designated fiche from a verdict', () => {
    expect(isMatch({ officialId: 'x', rule: 'district' })).toBe(true);
    expect(isMatch({ verdict: 'ambiguous' })).toBe(false);
    expect(isMatch({ verdict: 'no_match', reason: 'unknown_name' })).toBe(
      false,
    );
  });
});

describe('splitUppercaseLastName', () => {
  it('takes the leading uppercase words as the last name', () => {
    expect(splitUppercaseLastName('DUPONT Jean Pierre')).toEqual({
      lastName: 'DUPONT',
      firstName: 'Jean Pierre',
    });
    expect(splitUppercaseLastName('FOURNIÉ TURQUIN Brigitte')).toEqual({
      lastName: 'FOURNIÉ TURQUIN',
      firstName: 'Brigitte',
    });
  });
  it('returns null when the split is impossible', () => {
    expect(splitUppercaseLastName('DUPONT')).toBeNull();
    expect(splitUppercaseLastName('Jean Dupont')).toBeNull();
  });
});
