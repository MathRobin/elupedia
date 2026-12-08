/**
 * Données et mise en forme de la page « Présidentielle 2027 »
 * (`lib/presidentielle-2027.ts`) : tri alphabétique, même champs pour chaque
 * candidat, regroupement des votes par chambre dans un ordre fixe.
 */
import { describe, it, expect } from 'vitest';
import {
  DECLARED_CANDIDATES,
  buildVoteCoverage,
  formatFrDate,
  sortCandidates,
} from './presidentielle-2027';

describe('candidats déclarés', () => {
  it('sont triés par nom, sans tenir compte des accents ni des particules', () => {
    const names = sortCandidates(DECLARED_CANDIDATES).map((c) => c.lastName);
    expect(names.slice(0, 3)).toEqual(['Arthaud', 'Asselineau', 'Attal']);
    expect(names.indexOf('Mélenchon')).toBeLessThan(names.indexOf('Philippe'));
    expect(names.indexOf('Markovic')).toBeLessThan(names.indexOf('Mélenchon'));
    expect(names.at(-2)).toBe('de Villepin');
    expect(names.at(-1)).toBe('Zemmour');
  });

  it('ont tous les mêmes champs renseignés', () => {
    for (const c of DECLARED_CANDIDATES) {
      expect(c.firstName).not.toBe('');
      expect(c.lastName).not.toBe('');
      expect(c.party).not.toBe('');
      expect(c.declaration).not.toBe('');
    }
  });

  it("n'ont pas de doublon de slug", () => {
    const slugs = DECLARED_CANDIDATES.flatMap((c) => (c.slug ? [c.slug] : []));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe('buildVoteCoverage', () => {
  it('regroupe par slug dans l’ordre AN, Sénat, Parlement européen', () => {
    const coverage = buildVoteCoverage([
      {
        slug: 'a',
        chamber: 'parlement_europeen',
        firstDate: '2019-07-02',
        lastDate: '2024-04-25',
      },
      {
        slug: 'a',
        chamber: 'assemblee_nationale',
        firstDate: '2012-07-03',
        lastDate: '2017-06-20',
      },
      {
        slug: 'b',
        chamber: 'senat',
        firstDate: '2020-10-15',
        lastDate: '2026-12-07',
      },
    ]);
    expect(coverage.get('a')?.map((c) => c.label)).toEqual([
      'Assemblée nationale',
      'Parlement européen',
    ]);
    expect(coverage.get('b')?.[0]).toMatchObject({
      chamber: 'senat',
      firstDate: '2020-10-15',
      lastDate: '2026-12-07',
    });
  });

  it('ignore les chambres inconnues et les lignes incomplètes', () => {
    const coverage = buildVoteCoverage([
      {
        slug: 'a',
        chamber: null,
        firstDate: '2020-01-01',
        lastDate: '2020-01-02',
      },
      {
        slug: null,
        chamber: 'senat',
        firstDate: '2020-01-01',
        lastDate: '2020-01-02',
      },
      { slug: 'c', chamber: 'senat', firstDate: null, lastDate: null },
    ]);
    expect(coverage.size).toBe(0);
  });
});

describe('formatFrDate', () => {
  it('formate une date ISO en JJ/MM/AAAA', () => {
    expect(formatFrDate('2027-04-18')).toBe('18/04/2027');
    expect(formatFrDate('2026-12-08T00:00:00Z')).toBe('08/12/2026');
  });
});
