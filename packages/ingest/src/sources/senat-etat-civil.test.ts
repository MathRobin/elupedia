/**
 * Tests de la lecture de l'état civil du Sénat (ODSEN_GENERAL) : dates, lignes
 * incomplètes, forme inattendue, erreur HTTP. Données fictives, sans réseau.
 */
import { describe, it, expect } from 'vitest';
import {
  fetchSenatEtatCivil,
  parseEtatCivil,
  parseSenatDate,
} from './senat-etat-civil.js';

describe('parseSenatDate', () => {
  it('convertit AAAA/MM/JJ 00:00:00 en AAAA-MM-JJ', () => {
    expect(parseSenatDate('1980/06/08 00:00:00')).toBe('1980-06-08');
  });
  it('rend null pour une valeur absente ou illisible', () => {
    expect(parseSenatDate(null)).toBeNull();
    expect(parseSenatDate('pas une date')).toBeNull();
  });
});

describe('parseEtatCivil', () => {
  it('lit les lignes et ignore celles sans matricule ni état', () => {
    const out = parseEtatCivil({
      results: [
        {
          Matricule: 'M1',
          Nom_usuel: 'Durand',
          Prenom_usuel: 'Jean',
          Date_naissance: '1980/06/08 00:00:00',
          Etat: 'ACTIF',
        },
        { Nom_usuel: 'Sans matricule', Etat: 'ACTIF' },
      ],
    });
    expect(out).toEqual([
      {
        matricule: 'M1',
        lastName: 'Durand',
        firstName: 'Jean',
        birthDate: '1980-06-08',
        etat: 'ACTIF',
      },
    ]);
  });
  it('refuse une forme sans tableau results', () => {
    expect(() => parseEtatCivil({ autre: [] })).toThrow('champ « results »');
  });
});

describe('fetchSenatEtatCivil', () => {
  it('lève une erreur sur HTTP non 2xx', async () => {
    const fetchFn = (async () =>
      new Response('', { status: 503 })) as typeof fetch;
    await expect(fetchSenatEtatCivil(fetchFn)).rejects.toThrow('HTTP 503');
  });
});
