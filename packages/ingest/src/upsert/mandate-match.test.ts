import { describe, it, expect } from 'vitest';
import {
  endDateAfterDeath,
  isClosureAfterStart,
  isEmptyRange,
  matchMandate,
  type ExistingMandate,
} from './mandate-match.js';

const closed2023: ExistingMandate = {
  id: 'm-2023',
  type: 'senateur',
  startDate: '2023-10-02',
  endDate: '2026-09-30',
  department: null,
};
const ongoing2026: ExistingMandate = {
  id: 'm-2026',
  type: 'senateur',
  startDate: '2026-10-01',
  endDate: null,
  department: 'Yvelines',
};

describe('matchMandate', () => {
  it('keeps the closure when the source lags behind a renewal (Larcher 2026)', () => {
    const r = matchMandate([closed2023, ongoing2026], {
      type: 'senateur',
      mandat_debut: '2023-10-02',
    });
    expect(r.target?.id).toBe('m-2023');
    expect(r.endDate).toBe('2026-09-30');
  });

  it('reopens a closed mandate when no successor exists and the source says ongoing', () => {
    const r = matchMandate([closed2023], {
      type: 'senateur',
      mandat_debut: '2023-10-02',
    });
    expect(r.target?.id).toBe('m-2023');
    expect(r.endDate).toBeNull();
  });

  it('matches the ongoing mandate when start dates differ across sources', () => {
    const r = matchMandate([ongoing2026], {
      type: 'senateur',
      mandat_debut: '2026-10-04',
    });
    expect(r.target?.id).toBe('m-2026');
    expect(r.endDate).toBeNull();
  });

  it('never matches a mandate of another type', () => {
    const r = matchMandate([ongoing2026], {
      type: 'depute',
      mandat_debut: '2026-10-01',
    });
    expect(r.target).toBeNull();
  });

  it('inserts a closed mandate with its end date when unknown', () => {
    const r = matchMandate([ongoing2026], {
      type: 'senateur',
      mandat_debut: '2011-10-01',
      mandat_fin: '2017-10-01',
    });
    expect(r.target).toBeNull();
    expect(r.endDate).toBe('2017-10-01');
  });
});

describe('matchMandate, sénateur publié par deux sources (#759)', () => {
  const amClosed: ExistingMandate = {
    id: 'an-row',
    type: 'senateur',
    startDate: '2017-10-02',
    endDate: '2023-10-01',
    department: null,
  };

  it('matches a closed senate term whose start differs by a few days, and keeps the row', () => {
    const r = matchMandate([amClosed], {
      type: 'senateur',
      mandat_debut: '2017-10-04',
      mandat_fin: '2023-10-01',
    });
    expect(r.target?.id).toBe('an-row');
    expect(r.tolerant).toBe(true);
    expect(r.endDate).toBe('2023-10-01');
  });

  it('does not use the tolerance when the end date differs', () => {
    const r = matchMandate([amClosed], {
      type: 'senateur',
      mandat_debut: '2017-10-04',
      mandat_fin: '2020-09-30',
    });
    expect(r.target).toBeNull();
  });

  it('does not use the tolerance for other mandate types', () => {
    const r = matchMandate([{ ...amClosed, type: 'depute' }], {
      type: 'depute',
      mandat_debut: '2017-10-04',
      mandat_fin: '2023-10-01',
    });
    expect(r.target).toBeNull();
  });

  it('does not use the tolerance for an ongoing source mandate', () => {
    const r = matchMandate([amClosed], {
      type: 'senateur',
      mandat_debut: '2017-10-04',
    });
    expect(r.target?.id).not.toBe('an-row');
  });
});

describe('isEmptyRange, isClosureAfterStart, endDateAfterDeath', () => {
  it('flags an end date equal to or before the start', () => {
    expect(isEmptyRange('2026-03-15', '2026-03-15')).toBe(true);
    expect(isEmptyRange('2026-03-15', '2026-03-14')).toBe(true);
    expect(isEmptyRange('2026-03-15', '2026-03-16')).toBe(false);
    expect(isEmptyRange('2026-03-15', null)).toBe(false);
  });

  it('refuses a closure that would not follow the start', () => {
    expect(isClosureAfterStart('2026-03-15', '2026-03-15')).toBe(false);
    expect(isClosureAfterStart('2026-03-15', '2026-03-20')).toBe(true);
  });

  it('never closes an ongoing mandate automatically at the death (#779)', () => {
    expect(endDateAfterDeath(null, null, '2017-09-15')).toBeNull();
    expect(endDateAfterDeath(null, null, '2026-12-03')).toBeNull();
  });

  it('keeps a mandate closed at the death date closed when the source republishes it open (#779)', () => {
    expect(endDateAfterDeath(null, '2026-12-03', '2026-12-03')).toBe(
      '2026-12-03',
    );
  });

  it('keeps the source end date and leaves living officials alone', () => {
    expect(endDateAfterDeath('2020-01-01', null, '2017-09-15')).toBe(
      '2020-01-01',
    );
    expect(endDateAfterDeath('2020-01-01', '2019-01-01', '2017-09-15')).toBe(
      '2020-01-01',
    );
    expect(endDateAfterDeath(null, '2026-12-03', null)).toBeNull();
    expect(endDateAfterDeath(null, '2026-12-03', undefined)).toBeNull();
  });

  it('does not reopen a mandate closed after the death date', () => {
    expect(endDateAfterDeath(null, '2027-02-01', '2026-12-03')).toBe(
      '2027-02-01',
    );
  });
});
