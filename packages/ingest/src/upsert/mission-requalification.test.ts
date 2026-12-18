/**
 * Tests du repérage des missions AN requalifiables (#522) : fonctions pures,
 * sans base ni réseau.
 */
import { describe, it, expect } from 'vitest';
import {
  missionCandidates,
  mixedMissionActors,
  planMissionRequalifications,
  type GovernmentMandateRow,
} from './mission-requalification.js';
import { sizeDeviationExceeded } from '../run-mission-requalification.js';
import type { MinistereLine } from '../sources/assemblee-nationale.js';

const mission = (
  anId: string,
  dateDebut: string,
  dateFin?: string,
): MinistereLine => ({
  anId,
  libQualite: 'en mission',
  dateDebut,
  dateFin,
});
const gov = (
  anId: string,
  dateDebut: string,
  libQualite = 'Ministre',
): MinistereLine => ({
  anId,
  libQualite,
  dateDebut,
});
const row = (
  mandateId: string,
  anId: string,
  startDate: string,
  type = 'ministre',
): GovernmentMandateRow => ({
  mandateId,
  officialId: `off-${anId}`,
  anId,
  type,
  startDate,
  endDate: null,
});

describe('missionCandidates', () => {
  it('retient les lignes « en mission » et ignore les autres qualités', () => {
    const r = missionCandidates([
      mission('PA1', '2018-05-07', '2018-10-16'),
      gov('PA2', '2018-05-07'),
      { anId: 'PA3', libQualite: 'membre', dateDebut: '2018-05-07' },
    ]);
    expect(r.missionLines).toBe(1);
    expect(r.candidates).toEqual([
      {
        anId: 'PA1',
        startDate: '2018-05-07',
        endDate: '2018-10-16',
        libQualite: 'en mission',
      },
    ]);
    expect(r.excludedByGovernmentLine).toBe(0);
  });

  it('compare la qualité sans casse ni espaces de bord', () => {
    const r = missionCandidates([
      { anId: 'PA1', libQualite: '  En Mission ', dateDebut: '2018-05-07' },
    ]);
    expect(r.candidates).toHaveLength(1);
  });

  it('écarte la mission quand une ligne gouvernementale existe à la même date', () => {
    const r = missionCandidates([
      mission('PA1', '2018-05-07'),
      gov('PA1', '2018-05-07'),
    ]);
    expect(r.candidates).toEqual([]);
    expect(r.excludedByGovernmentLine).toBe(1);
  });

  it('garde la mission quand la ligne gouvernementale est à une autre date', () => {
    const r = missionCandidates([
      mission('PA1', '2018-05-07'),
      gov('PA1', '2019-01-01'),
    ]);
    expect(r.candidates).toHaveLength(1);
  });

  it('regroupe deux lignes « en mission » de même acteur et même date de début', () => {
    const r = missionCandidates([
      mission('PA1', '2018-05-07'),
      mission('PA1', '2018-05-07'),
    ]);
    expect(r.missionLines).toBe(2);
    expect(r.candidates).toHaveLength(1);
  });
});

describe('planMissionRequalifications', () => {
  it('rapproche sur (anId, date de début) et ne retient que les mandats ministre', () => {
    const plan = planMissionRequalifications(
      [
        mission('PA1', '2018-05-07', '2018-10-16'),
        mission('PA2', '2019-01-01'),
      ],
      [
        row('m1', 'PA1', '2018-05-07'),
        row('m2', 'PA2', '2019-01-01', 'depute'),
      ],
      new Set(),
    );
    expect(plan.items).toEqual([
      {
        mandateId: 'm1',
        officialId: 'off-PA1',
        anId: 'PA1',
        previousType: 'ministre',
        startDate: '2018-05-07',
        endDate: '2018-10-16',
        libQualite: 'en mission',
      },
    ]);
    expect(plan.skipped).toEqual([
      {
        anId: 'PA2',
        startDate: '2019-01-01',
        libQualite: 'en mission',
        reason: 'aucun mandat ministre à cette date',
      },
    ]);
  });

  it("ne rapproche jamais un premier ministre ni un secrétaire d'État (#522 : type ministre seul)", () => {
    const plan = planMissionRequalifications(
      [mission('PA1', '2018-05-07'), mission('PA2', '2018-05-07')],
      [
        row('m1', 'PA1', '2018-05-07', 'premier_ministre'),
        row('m2', 'PA2', '2018-05-07', 'secretaire_etat'),
      ],
      new Set(),
    );
    expect(plan.items).toEqual([]);
    expect(plan.skipped.map((s) => s.reason)).toEqual([
      'aucun mandat ministre à cette date',
      'aucun mandat ministre à cette date',
    ]);
  });

  it('ignore un mandat déjà corrigé (une décision par mandat)', () => {
    const plan = planMissionRequalifications(
      [mission('PA1', '2018-05-07')],
      [row('m1', 'PA1', '2018-05-07')],
      new Set(['m1']),
    );
    expect(plan.items).toEqual([]);
    expect(plan.skipped[0].reason).toBe('mandat déjà corrigé');
  });

  it('écarte un rapprochement ambigu (deux mandats ministre à la même date)', () => {
    const plan = planMissionRequalifications(
      [mission('PA1', '2018-05-07')],
      [row('m1', 'PA1', '2018-05-07'), row('m2', 'PA1', '2018-05-07')],
      new Set(),
    );
    expect(plan.items).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'plusieurs mandats ministre à cette date',
    );
  });

  it('est idempotent : sans mandat ministre restant, le plan est vide', () => {
    const plan = planMissionRequalifications(
      [mission('PA1', '2018-05-07')],
      [],
      new Set(),
    );
    expect(plan.items).toEqual([]);
    expect(plan.candidates).toBe(1);
  });
});

describe('mixedMissionActors', () => {
  it("liste un acteur avec une ligne « en mission » et une ligne gouvernementale à d'autres dates", () => {
    const mixed = mixedMissionActors([
      mission('PA1', '2018-05-07'),
      gov('PA1', '2019-01-01'),
    ]);
    expect(mixed).toEqual([
      {
        anId: 'PA1',
        missionDates: ['2018-05-07'],
        governmentDates: ['2019-01-01'],
      },
    ]);
  });

  it('ne liste pas un acteur dont les lignes sont toutes de même date (écartées ailleurs)', () => {
    expect(
      mixedMissionActors([
        mission('PA1', '2018-05-07'),
        gov('PA1', '2018-05-07'),
      ]),
    ).toEqual([]);
  });

  it('ne liste pas un acteur sans ligne gouvernementale', () => {
    expect(mixedMissionActors([mission('PA1', '2018-05-07')])).toEqual([]);
  });
});

describe('sizeDeviationExceeded', () => {
  it("tolère 5 % d'écart et refuse au-delà", () => {
    expect(sizeDeviationExceeded(407, 407)).toBe(false);
    expect(sizeDeviationExceeded(390, 407)).toBe(false); // 17 = 4,2 %
    expect(sizeDeviationExceeded(380, 407)).toBe(true); // 27 = 6,6 %
  });

  it("tolère au moins 1 mandat d'écart sur un petit lot", () => {
    expect(sizeDeviationExceeded(3, 2)).toBe(false);
    expect(sizeDeviationExceeded(5, 2)).toBe(true);
  });
});
