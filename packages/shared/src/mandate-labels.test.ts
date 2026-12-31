/**
 * Tests de mandate-labels.ts : libellés, choix du mandat principal entre mandats
 * cumulés et indexabilité d'une fiche (#636). Cas fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  pickPrimaryMandate,
  isIndexableOfficial,
  NON_INDEXABLE_ONLY_TYPES,
  mandateTypeLabel,
  MANDATE_TYPE_PRIORITY,
  MANDATE_TYPE_DESCRIPTIONS,
  GOVERNMENT_MANDATE_TYPES,
} from './mandate-labels.js';

describe('conseiller_municipal', () => {
  it('has a label', () => {
    expect(mandateTypeLabel('conseiller_municipal')).toBe(
      'Conseiller municipal',
    );
  });
  it('ranks last, after arrondissement and communautaire councillors', () => {
    expect(MANDATE_TYPE_PRIORITY.at(-1)).toBe('conseiller_municipal');
  });
  it('never hides a maire mandate', () => {
    const rows = [
      {
        mandateType: 'conseiller_municipal',
        startDate: '2026-03-15',
        endDate: null,
      },
      { mandateType: 'maire', startDate: '2020-05-18', endDate: null },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('maire');
  });
});

describe('adjoint_maire', () => {
  it('has a label and a description', () => {
    expect(mandateTypeLabel('adjoint_maire')).toBe('Adjoint au maire');
    expect(MANDATE_TYPE_DESCRIPTIONS.adjoint_maire).toBeTruthy();
  });
  it('ranks right after maire', () => {
    const index = MANDATE_TYPE_PRIORITY.indexOf('adjoint_maire');
    expect(index).toBe(MANDATE_TYPE_PRIORITY.indexOf('maire') + 1);
  });
  it('is not a government type', () => {
    expect(GOVERNMENT_MANDATE_TYPES.has('adjoint_maire')).toBe(false);
  });
  it('does not hide a maire mandate', () => {
    const rows = [
      { mandateType: 'adjoint_maire', startDate: '2026-03-20', endDate: null },
      { mandateType: 'maire', startDate: '2020-05-18', endDate: null },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('maire');
  });
});

describe('pickPrimaryMandate', () => {
  it('prefers the parliamentary mandate over a more recent local one', () => {
    const rows = [
      {
        mandateType: 'conseiller_communautaire',
        startDate: '2026-03-22',
        endDate: null,
      },
      { mandateType: 'depute', startDate: '2024-07-07', endDate: null },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('depute');
  });
  it('falls back on the most recent start date within the same type', () => {
    const rows = [
      { mandateType: 'maire', startDate: '2020-05-18', endDate: null },
      { mandateType: 'maire', startDate: '2026-03-20', endDate: null },
    ];
    expect(pickPrimaryMandate(rows)?.startDate).toBe('2026-03-20');
  });
  it('uses the most recently ended mandate when none is active', () => {
    const rows = [
      { mandateType: 'depute', startDate: '2017-06-18', endDate: '2022-06-21' },
      { mandateType: 'maire', startDate: '2020-05-18', endDate: '2026-03-20' },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('maire');
  });
  it('puts the Prime Minister before any parliamentary mandate', () => {
    const rows = [
      { mandateType: 'senateur', startDate: '2020-10-01', endDate: null },
      {
        mandateType: 'premier_ministre',
        startDate: '2025-10-11',
        endDate: null,
      },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('premier_ministre');
  });
  it('ranks unknown types last and returns null for an empty list', () => {
    const rows = [
      { mandateType: 'inconnu', startDate: '2030-01-01', endDate: null },
      {
        mandateType: 'conseiller_arrondissement',
        startDate: '2020-01-01',
        endDate: null,
      },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe(
      'conseiller_arrondissement',
    );
    expect(pickPrimaryMandate([])).toBeNull();
  });
});

describe('isIndexableOfficial (#636, élargie et exceptions en #728)', () => {
  const mandate = (mandateType: string, erroneous = false) => ({
    mandateType,
    erroneous,
  });
  const none = { hatvp: false, sponsorship: false, press: false };

  it('lists the four local types that are not indexable alone', () => {
    expect(NON_INDEXABLE_ONLY_TYPES).toEqual([
      'conseiller_municipal',
      'adjoint_maire',
      'conseiller_communautaire',
      'conseiller_arrondissement',
    ]);
  });

  it.each([
    ['conseiller municipal seul', ['conseiller_municipal'], false],
    [
      'plusieurs mandats de conseiller municipal',
      ['conseiller_municipal', 'conseiller_municipal'],
      false,
    ],
    ['adjoint au maire', ['adjoint_maire'], false],
    ['conseiller communautaire seul', ['conseiller_communautaire'], false],
    ['conseiller d’arrondissement seul', ['conseiller_arrondissement'], false],
    [
      'quatre types locaux ensemble',
      [
        'conseiller_municipal',
        'adjoint_maire',
        'conseiller_communautaire',
        'conseiller_arrondissement',
      ],
      false,
    ],
    [
      'conseiller municipal et ancien maire',
      ['conseiller_municipal', 'maire'],
      true,
    ],
    [
      'conseiller municipal et conseiller communautaire',
      ['conseiller_municipal', 'conseiller_communautaire'],
      false,
    ],
    ['député', ['depute'], true],
    ['type inconnu', ['type_inconnu'], true],
  ])('%s', (_label, types, expected) => {
    expect(isIndexableOfficial(types.map((type) => mandate(type)))).toBe(
      expected,
    );
  });

  it('une exception rend indexable une fiche de types non indexables seuls (#728)', () => {
    const rows = [mandate('conseiller_municipal')];
    expect(isIndexableOfficial(rows, { ...none, hatvp: true })).toBe(true);
    expect(isIndexableOfficial(rows, { ...none, sponsorship: true })).toBe(
      true,
    );
    expect(isIndexableOfficial(rows, { ...none, press: true })).toBe(true);
    expect(isIndexableOfficial(rows, none)).toBe(false);
  });

  it('sans exception, le défaut est aucune exception', () => {
    expect(isIndexableOfficial([mandate('adjoint_maire')], none)).toBe(false);
    expect(isIndexableOfficial([mandate('adjoint_maire')])).toBe(false);
  });

  it('conseiller municipal échu seul : non indexable', () => {
    expect(
      isIndexableOfficial([
        { mandateType: 'conseiller_municipal', endDate: '2020-05-18' },
      ] as { mandateType: string; endDate: string }[]),
    ).toBe(false);
  });

  it('ignores whether a mandate is over', () => {
    const rows = [
      { mandateType: 'conseiller_municipal', endDate: null },
      { mandateType: 'maire', endDate: '2020-05-18' },
    ];
    expect(pickPrimaryMandate(rows)?.mandateType).toBe('conseiller_municipal');
    expect(isIndexableOfficial(rows)).toBe(true);
  });

  it('keeps the current treatment when every mandate is erroneous', () => {
    expect(isIndexableOfficial([mandate('conseiller_municipal', true)])).toBe(
      true,
    );
    expect(isIndexableOfficial([mandate('adjoint_maire', true)], none)).toBe(
      true,
    );
  });

  it('keeps the current treatment without any mandate', () => {
    expect(isIndexableOfficial([])).toBe(true);
  });

  it('does not count an erroneous mandate', () => {
    expect(
      isIndexableOfficial([
        mandate('conseiller_municipal'),
        mandate('maire', true),
      ]),
    ).toBe(false);
  });

  it('treats a row without the erroneous field as public', () => {
    expect(isIndexableOfficial([{ mandateType: 'conseiller_municipal' }])).toBe(
      false,
    );
  });
});
