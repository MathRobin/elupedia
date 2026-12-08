/** Tests de ballot-chamber.ts : chambre d'un scrutin et périmètre de comparaison M23. */
import { describe, it, expect } from 'vitest';
import {
  ballotChamber,
  isInM23ComparisonPerimeter,
  M23_COMPARISON_CHAMBERS,
  BALLOT_AN_ID_PREFIXES,
  BALLOT_CHAMBER_LABELS,
} from './ballot-chamber.js';

describe('ballotChamber', () => {
  it('reads an Assemblée nationale ballot from its an_id prefix', () => {
    expect(
      ballotChamber({
        anId: 'scrutin-VTANR5L17V1234',
        type: 'scrutin public ordinaire',
      }),
    ).toBe('assemblee_nationale');
  });

  it('reads a Sénat ballot from its an_id prefix', () => {
    expect(
      ballotChamber({ anId: 'senat-scrutin-2026-87', type: 'ordinaire' }),
    ).toBe('senat');
  });

  it('reads a European Parliament ballot from its an_id prefix', () => {
    expect(
      ballotChamber({ anId: 'europarl-vote-186543', type: 'europarl' }),
    ).toBe('parlement_europeen');
  });

  it('relies on the prefix, not on the type label shared by AN and Sénat', () => {
    expect(
      ballotChamber({ anId: 'scrutin-VTANR5L17V9', type: 'ordinaire' }),
    ).toBe('assemblee_nationale');
    expect(
      ballotChamber({
        anId: 'senat-scrutin-2020-1',
        type: 'scrutin public ordinaire',
      }),
    ).toBe('senat');
  });

  it('falls back on the europarl type only when an_id is missing', () => {
    expect(ballotChamber({ anId: null, type: 'europarl' })).toBe(
      'parlement_europeen',
    );
    expect(ballotChamber({ anId: null, type: 'ordinaire' })).toBeNull();
  });

  it('returns null for an unknown identifier', () => {
    expect(ballotChamber({ anId: 'autre-123', type: 'ordinaire' })).toBeNull();
  });
});

describe('M23 comparison perimeter', () => {
  it('keeps the Assemblée nationale ballots', () => {
    expect(isInM23ComparisonPerimeter({ anId: 'scrutin-VTANR5L17V1234' })).toBe(
      true,
    );
  });

  it('includes the Sénat ballots', () => {
    expect(isInM23ComparisonPerimeter({ anId: 'senat-scrutin-2024-12' })).toBe(
      true,
    );
  });

  it('includes the European Parliament ballots', () => {
    expect(
      isInM23ComparisonPerimeter({ anId: 'europarl-vote-1', type: 'europarl' }),
    ).toBe(true);
    // Identifiants prévus pour les législatures 9 (décision de l'API) et 8
    // (fichier RCV : date + numéro d'ordre) : même préfixe, même périmètre.
    expect(
      isInM23ComparisonPerimeter({
        anId: 'europarl-vote-MTG-PL-2021-01-20-DEC-126361',
      }),
    ).toBe(true);
    expect(
      isInM23ComparisonPerimeter({ anId: 'europarl-vote-rcv8-2016-01-20-1' }),
    ).toBe(true);
    // Scrutin PE sans an_id : repli sur le type.
    expect(isInM23ComparisonPerimeter({ anId: null, type: 'europarl' })).toBe(
      true,
    );
  });

  it('lists the three chambers in a fixed order', () => {
    expect(M23_COMPARISON_CHAMBERS).toEqual([
      'assemblee_nationale',
      'senat',
      'parlement_europeen',
    ]);
  });

  it('excludes ballots of unknown origin', () => {
    expect(isInM23ComparisonPerimeter({ anId: null })).toBe(false);
  });

  it('exposes a prefix and a label for every chamber', () => {
    for (const chamber of Object.keys(BALLOT_AN_ID_PREFIXES)) {
      expect(
        BALLOT_CHAMBER_LABELS[chamber as keyof typeof BALLOT_CHAMBER_LABELS],
      ).toBeTruthy();
    }
    // Aucun préfixe n'en masque un autre (« senat-scrutin- » ne commence pas
    // par « scrutin- »), sinon un scrutin Sénat serait classé à l'AN.
    const prefixes = Object.values(BALLOT_AN_ID_PREFIXES);
    for (const a of prefixes) {
      for (const b of prefixes) {
        if (a !== b) expect(a.startsWith(b)).toBe(false);
      }
    }
  });
});
