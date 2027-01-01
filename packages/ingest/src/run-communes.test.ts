/**
 * Tests de la couverture maires / référentiel (#642). Calcul pur, sans base :
 * codes fictifs.
 */
import { describe, it, expect } from 'vitest';
import { computeMayorCoverage } from './run-communes.js';
import type { CommuneWrite } from './upsert/communes.js';

const base = {
  name: 'X',
  slug: 'x',
  departmentCode: '01',
  departmentName: 'Ain',
  regionCode: '84',
  regionName: 'Auvergne',
  millesime: 2026,
  source: 's',
  sourceUrl: 'u',
  licence: 'l',
  fetchedAt: new Date(0),
};

const incoming: CommuneWrite[] = [
  { ...base, codeInsee: '01001', type: 'commune', parentCode: null },
  { ...base, codeInsee: '01002', type: 'commune', parentCode: null },
  {
    ...base,
    codeInsee: '01010',
    type: 'commune_deleguee',
    parentCode: '01001',
  },
  {
    ...base,
    codeInsee: '01011',
    type: 'commune_associee',
    parentCode: '01002',
  },
];

describe('computeMayorCoverage', () => {
  it('compte les codes sans ligne et ceux rattachés par commune mère', () => {
    const cov = computeMayorCoverage(
      ['01001', '01010', '01011', '99999'],
      incoming,
    );
    expect(cov).toEqual({
      mayorCodes: 4,
      mayorCodesWithoutRow: 1,
      mayorCodesOnDelegated: 2,
      mayorCodesOnDelegatedOnly: 2,
      delegatedParents: 2,
      communesWithoutMayor: 1,
    });
  });

  it('compte une commune qui partage son code avec une déléguée comme commune', () => {
    const shared: CommuneWrite[] = [
      { ...base, codeInsee: '01015', type: 'commune', parentCode: null },
      {
        ...base,
        codeInsee: '01015',
        type: 'commune_deleguee',
        parentCode: '01015',
      },
    ];
    const cov = computeMayorCoverage(['01015'], shared);
    expect(cov.mayorCodesOnDelegated).toBe(1);
    expect(cov.mayorCodesOnDelegatedOnly).toBe(0);
    expect(cov.mayorCodesWithoutRow).toBe(0);
    expect(cov.communesWithoutMayor).toBe(0);
  });

  it('ne compte pas deux fois un code répété', () => {
    const cov = computeMayorCoverage(['01001', '01001'], incoming);
    expect(cov.mayorCodes).toBe(1);
    expect(cov.communesWithoutMayor).toBe(1);
  });
});
