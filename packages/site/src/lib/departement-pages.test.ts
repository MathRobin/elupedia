/**
 * Tests de la logique pure de la page département (#645) : numéro de page,
 * découpage, canonique de pagination, regroupement des élus. Noms fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  DEPARTEMENT_PAGE_TAILLE,
  decoupePage,
  hrefPage,
  libelleRoles,
  messageConseillersAbsents,
  parsePageParam,
  regroupeElus,
  type DepartementElu,
  type EluMandatRow,
} from './departement-pages.js';
import { isUndefinedTable } from './departement-data.js';

describe('parsePageParam', () => {
  it('vaut 1 sans paramètre, le nombre sinon', () => {
    expect(parsePageParam(null)).toBe(1);
    expect(parsePageParam('3')).toBe(3);
  });

  it('refuse tout ce qui n’est pas un entier positif', () => {
    for (const brut of ['0', '-2', '1.5', 'abc', '', '01', '9999999']) {
      expect(parsePageParam(brut)).toBeNull();
    }
  });
});

describe('decoupePage et hrefPage', () => {
  const liste = Array.from({ length: 250 }, (_, i) => i + 1);

  it('découpe par tranches de 100 et compte les pages', () => {
    expect(DEPARTEMENT_PAGE_TAILLE).toBe(100);
    const p3 = decoupePage(liste, 3);
    expect(p3.pageCount).toBe(3);
    expect(p3.items).toHaveLength(50);
    expect(p3.items[0]).toBe(201);
  });

  it('garde une page au moins, même sans élément', () => {
    expect(decoupePage([], 1)).toEqual({ items: [], page: 1, pageCount: 1 });
  });

  it('page 1 sans query, les autres en ?page=N', () => {
    expect(hrefPage('/departement/33-gironde', 1)).toBe(
      '/departement/33-gironde',
    );
    expect(hrefPage('/departement/33-gironde', 2)).toBe(
      '/departement/33-gironde?page=2',
    );
  });
});

describe('regroupeElus', () => {
  const ligne = (
    id: string,
    nom: string,
    type: string,
    indexable = true,
    isFemale = false,
  ): EluMandatRow => ({
    officialId: id,
    slug: `elu-${id}`,
    firstName: 'Prénom',
    lastName: nom,
    isFemale,
    type,
    indexable,
  });

  it('sépare parlementaires et conseillers, trie par nom', () => {
    const res = regroupeElus([
      ligne('2', 'Zola', 'depute'),
      ligne('1', 'Arnaud', 'conseiller_departemental'),
      ligne('3', 'Martin', 'senateur'),
      ligne('4', 'Dupont', 'maire'),
    ]);
    expect(res.parlementaires.map((e) => e.lastName)).toEqual([
      'Martin',
      'Zola',
    ]);
    expect(res.conseillers.map((e) => e.lastName)).toEqual(['Arnaud']);
  });

  it('affiche une personne une seule fois : parlementaire prime sur conseiller', () => {
    const res = regroupeElus([
      ligne('3', 'Martin', 'senateur'),
      ligne('3', 'Martin', 'conseiller_departemental'),
      ligne('5', 'Leroy', 'conseiller_departemental'),
      ligne('5', 'Leroy', 'conseiller_departemental'),
    ]);
    expect(res.parlementaires.map((e) => e.officialId)).toEqual(['3']);
    expect(res.parlementaires[0]!.roles).toEqual([
      'senateur',
      'conseiller_departemental',
    ]);
    expect(res.conseillers.map((e) => e.officialId)).toEqual(['5']);
    expect(res.conseillers[0]!.roles).toEqual(['conseiller_departemental']);
  });

  it('accorde les libellés de rôle selon la civilité, comme l’annuaire', () => {
    const res = regroupeElus([
      ligne('1', 'Arnaud', 'depute', true, true),
      ligne('2', 'Bernard', 'conseiller_departemental', true, true),
      ligne('3', 'Cadet', 'conseiller_departemental', true, false),
    ]);
    const libelles = (e: DepartementElu) => libelleRoles(e);
    expect(libelles(res.parlementaires[0]!)).toBe('Députée');
    expect(libelles(res.conseillers[0]!)).toBe('Conseillère départementale');
    expect(libelles(res.conseillers[1]!)).toBe('Conseiller départemental');
  });

  it('dit pourquoi la liste des conseillers est vide dans les collectivités sans conseil départemental', () => {
    expect(messageConseillersAbsents('67')).toMatch(
      /Collectivité européenne d'Alsace/,
    );
    expect(messageConseillersAbsents('68')).toMatch(
      /Collectivité européenne d'Alsace/,
    );
    expect(messageConseillersAbsents('75')).toMatch(/Conseil de Paris/);
    expect(messageConseillersAbsents('2A')).toMatch(/Assemblée de Corse/);
    expect(messageConseillersAbsents('2B')).toMatch(/Assemblée de Corse/);
    expect(messageConseillersAbsents('972')).toMatch(/Martinique/);
    expect(messageConseillersAbsents('973')).toMatch(/Guyane/);
  });

  it('garde un message générique pour les autres départements', () => {
    expect(messageConseillersAbsents('33')).toBe(
      "Aucun conseiller départemental en mandat n'est enregistré pour ce département.",
    );
  });

  it('lie la fiche seulement si elle est indexable', () => {
    const res = regroupeElus([
      ligne('1', 'Arnaud', 'depute', true),
      ligne('2', 'Bernard', 'depute', false),
    ]);
    expect(res.parlementaires[0]!.href).toBe('/elus/elu-1');
    expect(res.parlementaires[1]!.href).toBeNull();
  });

  it('ordonne en collation française (accents ignorés)', () => {
    const res = regroupeElus([
      ligne('1', 'Éluard', 'depute'),
      ligne('2', 'Durand', 'depute'),
      ligne('3', 'Eteve', 'depute'),
    ]);
    expect(res.parlementaires.map((e) => e.lastName)).toEqual([
      'Durand',
      'Éluard',
      'Eteve',
    ]);
  });

  it('renvoie des sections vides sans élus', () => {
    expect(regroupeElus([])).toEqual({ parlementaires: [], conseillers: [] });
  });
});

describe('isUndefinedTable', () => {
  it('reconnaît la relation absente, même enveloppée', () => {
    expect(isUndefinedTable({ code: '42P01' })).toBe(true);
    expect(isUndefinedTable({ cause: { code: '42P01' } })).toBe(true);
  });

  it('ignore les autres erreurs', () => {
    expect(isUndefinedTable({ code: '08006' })).toBe(false);
    expect(isUndefinedTable(new Error('connexion'))).toBe(false);
    expect(isUndefinedTable(null)).toBe(false);
  });
});
