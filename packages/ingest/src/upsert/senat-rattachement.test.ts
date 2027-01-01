/**
 * Tests des règles de rattachement sénateur (#762) : fonctions pures, noms
 * et dates fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  birthVerdict,
  resolveSenatElu,
  slugFallbackRefusal,
} from './senat-rattachement.js';

describe('birthVerdict (#762)', () => {
  it('ne dit concordante que si les deux dates sont présentes et identiques', () => {
    expect(birthVerdict('1960-04-12', '1960-04-12')).toBe('concordante');
  });

  it('dit divergente quand les deux dates existent et diffèrent', () => {
    expect(birthVerdict('1960-04-12', '1960-04-21')).toBe('divergente');
  });

  it("dit absente quand l'une des deux dates manque", () => {
    expect(birthVerdict(null, '1960-04-12')).toBe('absente');
    expect(birthVerdict('1960-04-12', null)).toBe('absente');
    expect(birthVerdict(undefined, null)).toBe('absente');
  });
});

describe('slugFallbackRefusal (#762)', () => {
  it('accepte une fiche sans matricule dont la naissance concorde', () => {
    expect(
      slugFallbackRefusal(
        { senatId: null, birthDate: '1955-01-02' },
        'M-001',
        '1955-01-02',
      ),
    ).toBeNull();
  });

  it('refuse une naissance divergente', () => {
    expect(
      slugFallbackRefusal(
        { senatId: null, birthDate: '1970-01-02' },
        'M-001',
        '1955-01-02',
      ),
    ).toMatch(/différente/);
  });

  it('refuse une naissance absente côté fiche ou côté source', () => {
    expect(
      slugFallbackRefusal(
        { senatId: null, birthDate: null },
        'M-001',
        '1955-01-02',
      ),
    ).toMatch(/absente/);
    expect(
      slugFallbackRefusal(
        { senatId: null, birthDate: '1955-01-02' },
        'M-001',
        null,
      ),
    ).toMatch(/absente/);
  });

  it("refuse une fiche qui porte le matricule d'un autre sénateur, même à naissance concordante", () => {
    expect(
      slugFallbackRefusal(
        { senatId: 'M-999', birthDate: '1955-01-02' },
        'M-001',
        '1955-01-02',
      ),
    ).toMatch(/autre sénateur/);
  });

  it('accepte une fiche portant déjà le même matricule', () => {
    expect(
      slugFallbackRefusal(
        { senatId: 'M-001', birthDate: '1955-01-02' },
        'M-001',
        '1955-01-02',
      ),
    ).toBeNull();
  });
});

describe('resolveSenatElu (#762)', () => {
  it('crée une fiche quand aucune fiche ne porte la clé', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: false,
        candidates: [],
        sortantCandidates: [],
      }),
    ).toEqual({ kind: 'create' });
  });

  it('rattache le sortant réélu par son matricule, même si la clé est partagée en base', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: true,
        candidates: ['o1', 'o2'],
        sortantCandidates: ['o1'],
      }),
    ).toEqual({ kind: 'sortant', officialId: 'o1' });
  });

  it('ne rattache pas une clé unique sans sortant au matricule : la naissance manque', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: false,
        candidates: ['o1'],
        sortantCandidates: [],
      }),
    ).toEqual({ kind: 'unverified' });
  });

  it('refuse une clé partagée en base sans sortant unique', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: false,
        candidates: ['o1', 'o2'],
        sortantCandidates: [],
      }),
    ).toEqual({ kind: 'ambiguous' });
  });

  it('refuse un élu dont la clé est portée par deux élus de la source', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 2,
        sourceSortant: false,
        candidates: ['o1'],
        sortantCandidates: ['o1'],
      }),
    ).toEqual({ kind: 'ambiguous' });
  });

  it('ne rattache pas à un sortant un élu non marqué « sortant », même homonyme', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: false,
        candidates: ['o1'],
        sortantCandidates: ['o1'],
      }),
    ).toEqual({ kind: 'unverified' });
  });

  it('ne retient pas un sortant dont la fiche ne fait pas partie des candidats', () => {
    expect(
      resolveSenatElu({
        sourceHomonyms: 1,
        sourceSortant: false,
        candidates: ['o2'],
        sortantCandidates: ['o1'],
      }),
    ).toEqual({ kind: 'unverified' });
  });
});
