/**
 * Tests de lib/search-status.ts (#571) : messages du champ de recherche et
 * détail des résultats (texte seul, pas de couleur seule).
 */
import { describe, it, expect } from 'vitest';
import {
  hitDetailLines,
  searchStatusMessage,
  shouldQuery,
} from './search-status.js';
import type { SearchHit } from './search-elus.js';

const hit: SearchHit = {
  slug: 'jean-dupont',
  firstName: 'Jean',
  lastName: 'Dupont',
  mandateLabel: 'Maire',
  politicalGroup: null,
  department: 'Landes',
  birthYearLabel: 'Année de naissance : 1960',
  mandateCount: 2,
};

describe('searchStatusMessage', () => {
  it('ne dit rien sans saisie', () => {
    expect(searchStatusMessage('  ', null, false, 3)).toBe('');
  });

  it('demande au moins 3 lettres tant que la saisie est trop courte', () => {
    expect(searchStatusMessage('du', null, false, 3)).toBe(
      'Tapez au moins 3 lettres.',
    );
  });

  it('demande de préciser quand la recherche est trop large', () => {
    expect(
      searchStatusMessage('mar', { status: 'too_broad' }, false, 3),
    ).toMatch(/Trop de résultats/);
  });

  it('compte les résultats au singulier et au pluriel', () => {
    expect(
      searchStatusMessage('dupont', { status: 'ok', results: [hit] }, false, 3),
    ).toBe('1 résultat trouvé.');
    expect(
      searchStatusMessage(
        'dupont',
        { status: 'ok', results: [hit, hit] },
        false,
        3,
      ),
    ).toBe('2 résultats trouvés.');
  });

  it('signale un résultat vide et une erreur', () => {
    expect(
      searchStatusMessage('zzzz', { status: 'ok', results: [] }, false, 3),
    ).toBe('Aucun élu trouvé.');
    expect(searchStatusMessage('zzzz', null, true, 3)).toMatch(/indisponible/);
  });
});

describe('hitDetailLines', () => {
  it('liste le mandat, le groupe, le département et l’année, en texte', () => {
    expect(hitDetailLines({ ...hit, politicalGroup: 'RE' })).toEqual([
      'Maire',
      'RE',
      'Landes',
      'Année de naissance : 1960',
    ]);
  });

  it('omet les champs absents', () => {
    expect(
      hitDetailLines({ ...hit, department: null, birthYearLabel: null }),
    ).toEqual(['Maire']);
  });
});

describe('shouldQuery', () => {
  it('ne lance aucune requête sous le seuil, espaces compris', () => {
    expect(shouldQuery('d', 3)).toBe(false);
    expect(shouldQuery('  du ', 3)).toBe(false);
  });

  it('lance la requête à partir du seuil', () => {
    expect(shouldQuery('dup', 3)).toBe(true);
    expect(shouldQuery(' dupont ', 3)).toBe(true);
  });
});
