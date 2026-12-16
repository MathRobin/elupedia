/**
 * Tests de l'annuaire des élus (#501) : regroupement des mandats par élu
 * (`groupMandatesByOfficial`) et libellés des badges. Les cas multi-mandats
 * reprennent les deux cas relevés (maire + conseiller communautaire, ministre
 * + député) ; aucun appel à la base.
 */
import { describe, it, expect } from 'vitest';
import {
  groupMandatesByOfficial,
  mandateBadgeClass,
  mandateBadgeLabel,
  type OfficialMandateRow,
} from './officials-directory';

function row(overrides: Partial<OfficialMandateRow>): OfficialMandateRow {
  return {
    id: 'o1',
    slug: 'o-un',
    firstName: 'Franck',
    lastName: 'Raynal',
    photoUrl: null,
    isFemale: false,
    mandateType: 'maire',
    district: 'Pessac',
    department: 'Gironde',
    politicalGroup: null,
    startDate: '2026-03-27',
    endDate: null,
    ...overrides,
  };
}

describe('groupMandatesByOfficial', () => {
  it('keeps one entry with one mandate for a single-mandate official', () => {
    const result = groupMandatesByOfficial([row({})]);

    expect(result).toHaveLength(1);
    expect(result[0].mandates).toEqual([
      {
        mandateType: 'maire',
        district: 'Pessac',
        department: 'Gironde',
        politicalGroup: null,
        active: true,
      },
    ]);
  });

  it('merges the mandates of different types of one official into one entry', () => {
    const result = groupMandatesByOfficial([
      row({
        mandateType: 'conseiller_communautaire',
        district: 'Metropole Bordeaux Metropole',
      }),
      row({}),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].mandates.map((m) => m.mandateType)).toEqual([
      'maire',
      'conseiller_communautaire',
    ]);
  });

  it('keeps one mandate per type, the ongoing one over the ended one', () => {
    const result = groupMandatesByOfficial([
      row({ startDate: '2020-07-03', endDate: '2026-03-27' }),
      row({
        startDate: '2026-03-27',
        endDate: null,
        district: 'Pessac (nouveau)',
      }),
    ]);

    expect(result[0].mandates).toHaveLength(1);
    expect(result[0].mandates[0]).toMatchObject({
      active: true,
      district: 'Pessac (nouveau)',
    });
  });

  it('keeps every ongoing mandate of a type held in several territories', () => {
    const result = groupMandatesByOfficial([
      row({ mandateType: 'conseiller_communautaire', district: 'Métropole A' }),
      row({ mandateType: 'conseiller_communautaire', district: 'Métropole B' }),
    ]);

    expect(result[0].mandates.map((m) => m.district)).toEqual([
      'Métropole A',
      'Métropole B',
    ]);
  });

  it('collapses identical ongoing mandates (same type and territory) and ignores ended ones', () => {
    const result = groupMandatesByOfficial([
      row({ startDate: '2026-03-27' }),
      row({ startDate: '2026-03-22' }),
      row({ startDate: '2014-03-01', endDate: '2020-07-03' }),
    ]);

    expect(result[0].mandates).toHaveLength(1);
    expect(result[0].mandates[0].active).toBe(true);
  });

  it('gives the same result whatever the row order, even on ties', () => {
    const a = row({
      startDate: '2014-03-01',
      endDate: '2020-07-03',
      district: 'A',
    });
    const b = row({
      startDate: '2014-03-01',
      endDate: '2020-07-03',
      district: 'B',
    });

    expect(groupMandatesByOfficial([a, b])).toEqual(
      groupMandatesByOfficial([b, a]),
    );
  });

  it('keeps the most recently ended mandate when none is ongoing, whatever the row order', () => {
    const old = row({
      startDate: '2008-03-01',
      endDate: '2014-03-01',
      district: 'ancien',
    });
    const recent = row({
      startDate: '2014-03-01',
      endDate: '2020-07-03',
      district: 'récent',
    });

    expect(groupMandatesByOfficial([old, recent])[0].mandates[0].district).toBe(
      'récent',
    );
    expect(groupMandatesByOfficial([recent, old])[0].mandates[0].district).toBe(
      'récent',
    );
  });

  it('orders mandates: ongoing first, then by type priority (deputy before minister)', () => {
    const result = groupMandatesByOfficial([
      row({
        id: 'g',
        mandateType: 'ministre',
        district: 'Ministère du travail',
        department: null,
      }),
      row({
        id: 'g',
        mandateType: 'maire',
        startDate: '2014-03-01',
        endDate: '2020-07-03',
      }),
      row({ id: 'g', mandateType: 'depute', district: '1e circonscription' }),
    ]);

    expect(result[0].mandates.map((m) => m.mandateType)).toEqual([
      'depute',
      'ministre',
      'maire',
    ]);
    expect(result[0].mandates.map((m) => m.active)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('keeps one entry per official id, even when rows of other officials are interleaved', () => {
    const result = groupMandatesByOfficial([
      row({ id: 'a', firstName: 'A' }),
      row({ id: 'b', firstName: 'B' }),
      row({ id: 'a', firstName: 'A', mandateType: 'depute' }),
    ]);

    expect(result.map((o) => o.id)).toEqual(['a', 'b']);
    expect(result[0].mandates).toHaveLength(2);
    expect(result[1].mandates).toHaveLength(1);
  });

  it('does not merge two distinct official ids with the same name', () => {
    const result = groupMandatesByOfficial([
      row({ id: 'a' }),
      row({ id: 'b' }),
    ]);

    expect(result.map((o) => o.id)).toEqual(['a', 'b']);
  });
});

describe('mandateBadgeLabel', () => {
  it('never falls back to « Maire » for types without a dedicated label', () => {
    expect(mandateBadgeLabel('conseiller_communautaire', false)).toBe(
      'Conseiller communautaire',
    );
    expect(mandateBadgeLabel('ministre', false)).toBe('Ministre');
    expect(mandateBadgeLabel('secretaire_etat', false)).toBe(
      "Secrétaire d'État",
    );
    expect(mandateBadgeLabel('premier_ministre', true)).toBe(
      'Première ministre',
    );
  });

  it('agrees the label with the civility', () => {
    expect(mandateBadgeLabel('maire', true)).toBe('Mairesse');
    expect(mandateBadgeLabel('depute', true)).toBe('Députée');
    expect(mandateBadgeLabel('senateur', false)).toBe('Sénateur');
    expect(mandateBadgeLabel('conseiller_communautaire', true)).toBe(
      'Conseillère communautaire',
    );
  });

  it('shows an unknown type as is rather than hiding it', () => {
    expect(mandateBadgeLabel('type_inconnu', false)).toBe('type_inconnu');
  });

  it('gives each type of the directory a distinct label', () => {
    const types = [
      'depute',
      'senateur',
      'maire',
      'eurodepute',
      'conseiller_departemental',
      'conseiller_regional',
      'conseiller_arrondissement',
      'membre_assemblee_statut_particulier',
      'conseiller_francais_etranger',
      'membre_afe',
      'conseiller_communautaire',
      'ministre',
      'secretaire_etat',
      'premier_ministre',
    ];
    const labels = types.map((t) => mandateBadgeLabel(t, false));

    expect(new Set(labels).size).toBe(types.length);
  });
});

describe('mandateBadgeClass', () => {
  it('gives a neutral class to types without their own colour', () => {
    expect(mandateBadgeClass('ministre')).toBe(
      mandateBadgeClass('conseiller_communautaire'),
    );
    expect(mandateBadgeClass('ministre')).not.toBe(mandateBadgeClass('maire'));
  });
});
