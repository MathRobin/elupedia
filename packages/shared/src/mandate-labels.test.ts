/** Tests de mandate-labels.ts : choix du mandat principal entre mandats cumulés. */
import { describe, it, expect } from 'vitest';
import {
  pickPrimaryMandate,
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
