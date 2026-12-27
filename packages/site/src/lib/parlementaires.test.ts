import { describe, expect, it } from 'vitest';
import {
  compareParlementaires,
  groupParlementaires,
  parlementaireHref,
  type Parlementaire,
} from './parlementaires.js';
import { parlementairesResponse } from './parlementaires-page.js';

function p(
  overrides: Partial<Parlementaire> &
    Pick<Parlementaire, 'officialId' | 'lastName'>,
): Parlementaire {
  return {
    slug: null,
    firstName: 'Prénom',
    department: null,
    politicalGroup: null,
    district: null,
    ...overrides,
  };
}

describe('compareParlementaires', () => {
  it('ignore les accents et la casse : Éloi avant Fabre, Dupont avant Éloi', () => {
    const noms = [
      p({ officialId: '1', lastName: 'Fabre' }),
      p({ officialId: '2', lastName: 'Éloi' }),
      p({ officialId: '3', lastName: 'dupont' }),
    ];
    const tries = [...noms].sort(compareParlementaires).map((x) => x.lastName);
    expect(tries).toEqual(['dupont', 'Éloi', 'Fabre']);
  });

  it('garde les particules à leur place : « de Courson » se classe au d', () => {
    const noms = [
      p({ officialId: '1', lastName: 'Dubois' }),
      p({ officialId: '2', lastName: 'de Courson' }),
    ];
    const tries = [...noms].sort(compareParlementaires).map((x) => x.lastName);
    expect(tries).toEqual(['de Courson', 'Dubois']);
  });

  it("traite le trait d'union comme un espace", () => {
    const noms = [
      p({ officialId: '1', lastName: 'Le Roux' }),
      p({ officialId: '2', lastName: 'Lerouxel' }),
      p({ officialId: '3', lastName: 'Le-Pen' }),
    ];
    const tries = [...noms].sort(compareParlementaires).map((x) => x.lastName);
    expect(tries).toEqual(['Le-Pen', 'Le Roux', 'Lerouxel']);
  });

  it('départage les homonymes par prénom puis UUID', () => {
    const noms = [
      p({ officialId: 'b', lastName: 'Martin', firstName: 'Paul' }),
      p({ officialId: 'a', lastName: 'Martin', firstName: 'Paul' }),
      p({ officialId: 'c', lastName: 'Martin', firstName: 'Anne' }),
    ];
    const tries = [...noms]
      .sort(compareParlementaires)
      .map((x) => `${x.firstName}/${x.officialId}`);
    expect(tries).toEqual(['Anne/c', 'Paul/a', 'Paul/b']);
  });
});

describe('groupParlementaires', () => {
  it('regroupe par département, groupes triés en français, élus triés dans chaque groupe', () => {
    const rows = [
      p({ officialId: '1', lastName: 'Zola', department: 'Rhône' }),
      p({ officialId: '2', lastName: 'Émile', department: 'Ain' }),
      p({ officialId: '3', lastName: 'Abel', department: 'Ain' }),
      p({ officialId: '4', lastName: 'Bernard', department: 'Éure' }),
    ];
    const groupes = groupParlementaires(rows, 'department');
    expect(groupes.map((g) => g.label)).toEqual(['Ain', 'Éure', 'Rhône']);
    expect(groupes[0].members.map((m) => m.lastName)).toEqual([
      'Abel',
      'Émile',
    ]);
    expect(groupes.every((g) => !g.isFallback)).toBe(true);
  });

  it('range les élus sans département dans un groupe final nommé en texte', () => {
    const rows = [
      p({ officialId: '1', lastName: 'Dupont', department: 'Ain' }),
      p({ officialId: '2', lastName: 'Arnaud', department: null }),
      p({ officialId: '3', lastName: 'Blanc', department: '  ' }),
    ];
    const groupes = groupParlementaires(rows, 'department');
    expect(groupes.map((g) => g.label)).toEqual([
      'Ain',
      'Département non renseigné',
    ]);
    const dernier = groupes[groupes.length - 1];
    expect(dernier.isFallback).toBe(true);
    expect(dernier.members.map((m) => m.lastName)).toEqual(['Arnaud', 'Blanc']);
  });

  it('regroupe par groupe politique avec le groupe sans valeur en dernier', () => {
    const rows = [
      p({
        officialId: '1',
        lastName: 'Martin',
        politicalGroup: 'Groupe B (B)',
      }),
      p({
        officialId: '2',
        lastName: 'Lefèvre',
        politicalGroup: 'Groupe A (A)',
      }),
      p({ officialId: '3', lastName: 'Morel', politicalGroup: null }),
    ];
    const groupes = groupParlementaires(rows, 'politicalGroup');
    expect(groupes.map((g) => g.label)).toEqual([
      'Groupe A (A)',
      'Groupe B (B)',
      'Groupe non renseigné',
    ]);
  });

  it("ne garde qu'une fois un élu présent sur plusieurs lignes", () => {
    const rows = [
      p({ officialId: '1', lastName: 'Dupont', department: 'Ain' }),
      p({ officialId: '1', lastName: 'Dupont', department: 'Ain' }),
    ];
    const groupes = groupParlementaires(rows, 'department');
    expect(groupes).toHaveLength(1);
    expect(groupes[0].members).toHaveLength(1);
  });

  it("prend la valeur d'une autre ligne en cours quand la première n'en a pas", () => {
    const rows = [
      p({
        officialId: '1',
        lastName: 'Dupont',
        department: null,
        politicalGroup: null,
      }),
      p({
        officialId: '1',
        lastName: 'Dupont',
        department: 'Ain',
        politicalGroup: 'Groupe A (A)',
      }),
    ];
    const parDepartement = groupParlementaires(rows, 'department');
    expect(parDepartement.map((g) => g.label)).toEqual(['Ain']);
    expect(parDepartement[0].members).toHaveLength(1);
    const parGroupe = groupParlementaires(rows, 'politicalGroup');
    expect(parGroupe.map((g) => g.label)).toEqual(['Groupe A (A)']);
  });

  it('range en repli un élu sans valeur sur aucune de ses lignes', () => {
    const rows = [
      p({ officialId: '1', lastName: 'Dupont', department: null }),
      p({ officialId: '1', lastName: 'Dupont', department: '' }),
    ];
    const groupes = groupParlementaires(rows, 'department');
    expect(groupes).toHaveLength(1);
    expect(groupes[0].isFallback).toBe(true);
    expect(groupes[0].members).toHaveLength(1);
  });

  it('renvoie une liste vide sans ligne', () => {
    expect(groupParlementaires([], 'department')).toEqual([]);
  });
});

describe('parlementaireHref', () => {
  it("utilise le slug, sinon l'UUID", () => {
    expect(parlementaireHref({ slug: 'jean-dupont', officialId: 'u' })).toBe(
      '/elus/jean-dupont',
    );
    expect(parlementaireHref({ slug: null, officialId: 'u-1' })).toBe(
      '/elus/u-1',
    );
  });
});

describe('parlementairesResponse', () => {
  it('répond 200 et un cache CDN de 1 h quand la lecture réussit', () => {
    expect(parlementairesResponse(false)).toEqual({
      status: 200,
      cacheControl: 'public, s-maxage=3600, stale-while-revalidate=86400',
    });
  });

  it("répond 503 sans cache en cas d'erreur de lecture", () => {
    expect(parlementairesResponse(true)).toEqual({
      status: 503,
      cacheControl: 'no-store',
    });
  });
});
