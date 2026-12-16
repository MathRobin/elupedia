import { describe, it, expect } from 'vitest';
import {
  checkMandateCorrection,
  correctionSourceKey,
  guardExistingMandates,
  guardSourceMandates,
  type CorrectionGuard,
  type CorrectionTarget,
  type MandateCorrectionInput,
} from './mandate-corrections.js';

const ministre: CorrectionTarget = {
  id: 'm1',
  officialId: 'o1',
  type: 'ministre',
  startDate: '2026-10-16',
  endDate: null,
  erroneous: false,
};

const depute: CorrectionTarget = { ...ministre, id: 'm2', type: 'depute' };

function input(
  partial: Partial<MandateCorrectionInput> &
    Pick<MandateCorrectionInput, 'decision'>,
): MandateCorrectionInput {
  return { mandateId: 'm1', decidedBy: 'admin@example.org', ...partial };
}

describe('checkMandateCorrection', () => {
  it('accepte mission_validee sur un mandat gouvernemental', () => {
    expect(
      checkMandateCorrection(input({ decision: 'mission_validee' }), ministre),
    ).toEqual([]);
  });

  it('refuse mission_validee sur un mandat non gouvernemental', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'mission_validee' }),
      depute,
    );
    expect(errors.join(' ')).toMatch(/mandat gouvernemental/);
  });

  it('exige une date de fin et un lien http(s) pour fin_sourcee', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'fin_sourcee' }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/date de fin/);
    expect(errors.join(' ')).toMatch(/lien http/);
  });

  it('accepte fin_sourcee avec date de fin et lien https', () => {
    expect(
      checkMandateCorrection(
        input({
          decision: 'fin_sourcee',
          endDate: '2026-12-01',
          sourceUrl: 'https://www.legifrance.gouv.fr/x',
        }),
        ministre,
      ),
    ).toEqual([]);
  });

  it('refuse une date de fin antérieure au début du mandat', () => {
    const errors = checkMandateCorrection(
      input({
        decision: 'fin_sourcee',
        endDate: '2026-01-01',
        sourceUrl: 'https://example.org',
      }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/précède/);
  });

  it('refuse un lien qui n est pas http(s)', () => {
    const errors = checkMandateCorrection(
      input({
        decision: 'information_fausse',
        sourceUrl: 'javascript:alert(1)',
      }),
      ministre,
    );
    expect(errors.join(' ')).toMatch(/lien source invalide/);
  });

  it('refuse une décision inconnue et un auteur vide', () => {
    const errors = checkMandateCorrection(
      input({ decision: 'supprimer' as never, decidedBy: '  ' }),
      ministre,
    );
    expect(errors).toHaveLength(2);
  });

  it('accepte information_fausse sans lien', () => {
    expect(
      checkMandateCorrection(input({ decision: 'information_fausse' }), depute),
    ).toEqual([]);
  });
});

describe('garde-fou de l ingestion', () => {
  const guard: CorrectionGuard = {
    excludedMandateIds: new Set(['m1']),
    sourceKeys: new Set([correctionSourceKey('ministre', '2026-10-16')]),
  };

  it('retire les mandats corrigés de la base', () => {
    const existing = [
      {
        id: 'm1',
        type: 'charge_de_mission',
        startDate: '2026-10-16',
        endDate: null,
        department: null,
        district: null,
      },
      {
        id: 'm3',
        type: 'depute',
        startDate: '2024-07-01',
        endDate: null,
        department: null,
        district: null,
      },
    ];
    expect(guardExistingMandates(existing, guard).map((r) => r.id)).toEqual([
      'm3',
    ]);
  });

  it('sans garde, renvoie la liste telle quelle', () => {
    const existing = [
      {
        id: 'm1',
        type: 'ministre',
        startDate: '2026-10-16',
        endDate: null,
        department: null,
        district: null,
      },
    ];
    expect(guardExistingMandates(existing, undefined)).toBe(existing);
  });

  it('écarte la ligne source corrigée (type publié et date de début)', () => {
    const source = [
      { type: 'ministre', mandat_debut: '2026-10-16', mandat_fin: null },
      { type: 'depute', mandat_debut: '2026-10-16', mandat_fin: null },
      { type: 'ministre', mandat_debut: '2020-01-01', mandat_fin: null },
    ] as never[];
    const kept = guardSourceMandates(source, guard) as unknown as {
      type: string;
      mandat_debut: string;
    }[];
    expect(kept.map((m) => `${m.type}|${m.mandat_debut}`)).toEqual([
      'depute|2026-10-16',
      'ministre|2020-01-01',
    ]);
  });
});
