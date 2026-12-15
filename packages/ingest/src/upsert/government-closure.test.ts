import { describe, it, expect } from 'vitest';
import { planGovernmentChanges } from './government-closure.js';
import type { ExistingMandate, SourceMandate } from './mandate-match.js';

const ministreOuvert: ExistingMandate = {
  id: 'gov-open',
  type: 'ministre',
  startDate: '2025-10-13',
  endDate: null,
  department: null,
};

describe('planGovernmentChanges — fermetures', () => {
  it('proposes closing an open government mandate that the source no longer contains', () => {
    const r = planGovernmentChanges([ministreOuvert], []);
    expect(r.closures.map((m) => m.id)).toEqual(['gov-open']);
    expect(r.openings).toEqual([]);
  });

  it('proposes closing it when the source only has a different government type', () => {
    const r = planGovernmentChanges(
      [ministreOuvert],
      [{ type: 'premier_ministre', mandat_debut: '2025-10-11' }],
    );
    expect(r.closures.map((m) => m.id)).toEqual(['gov-open']);
  });

  it('keeps an open government mandate the source still lists with the same start date', () => {
    const r = planGovernmentChanges(
      [ministreOuvert],
      [{ type: 'ministre', mandat_debut: '2025-10-13' }],
    );
    expect(r.closures).toEqual([]);
  });

  it('keeps an open government mandate matched by the ongoing rule when the start date differs', () => {
    const r = planGovernmentChanges(
      [ministreOuvert],
      [{ type: 'ministre', mandat_debut: '2025-10-14' }],
    );
    expect(r.closures).toEqual([]);
  });

  it('proposes closing at the published end date when the source closes an open mandate it matches', () => {
    const r = planGovernmentChanges(
      [ministreOuvert],
      [
        {
          type: 'ministre',
          mandat_debut: '2025-10-13',
          mandat_fin: '2026-02-21',
        },
      ],
    );
    expect(r.closures).toEqual([]);
    expect(r.endDates).toEqual([
      { mandate: ministreOuvert, proposedDate: '2026-02-21' },
    ]);
    expect(r.openings).toEqual([]);
  });

  it('does not mutate the open mandate when a published end date is proposed', () => {
    const existing = [{ ...ministreOuvert }];
    planGovernmentChanges(existing, [
      {
        type: 'ministre',
        mandat_debut: '2025-10-13',
        mandat_fin: '2026-02-21',
      },
    ]);
    expect(existing).toEqual([ministreOuvert]);
  });

  it('ignores mandates that are already closed in the database', () => {
    const closed: ExistingMandate = {
      ...ministreOuvert,
      id: 'gov-closed',
      endDate: '2025-09-09',
    };
    expect(planGovernmentChanges([closed], []).closures).toEqual([]);
  });

  it('never proposes changes on parliamentary or local mandates', () => {
    const depute: ExistingMandate = {
      id: 'dep-open',
      type: 'depute',
      startDate: '2022-06-21',
      endDate: null,
      department: 'Gironde',
    };
    expect(planGovernmentChanges([depute], [])).toEqual({
      closures: [],
      endDates: [],
      openings: [],
    });
  });

  it('proposes closing only the absent government mandate among several', () => {
    const premier: ExistingMandate = {
      id: 'pm-open',
      type: 'premier_ministre',
      startDate: '2025-10-11',
      endDate: null,
      department: null,
    };
    const r = planGovernmentChanges(
      [ministreOuvert, premier],
      [{ type: 'premier_ministre', mandat_debut: '2025-10-11' }],
    );
    expect(r.closures.map((m) => m.id)).toEqual(['gov-open']);
  });

  it('does not mutate its input', () => {
    const existing = [{ ...ministreOuvert }];
    const source: SourceMandate[] = [
      { type: 'ministre', mandat_debut: '2025-10-14' },
    ];
    planGovernmentChanges(existing, source);
    expect(existing).toEqual([ministreOuvert]);
  });
});

describe('planGovernmentChanges — règle A (renouvellement)', () => {
  const closed2023: ExistingMandate = {
    id: 'gov-2023',
    type: 'ministre',
    startDate: '2023-01-01',
    endDate: '2024-01-01',
    department: null,
  };
  const open2026: ExistingMandate = {
    id: 'gov-2026',
    type: 'ministre',
    startDate: '2026-01-01',
    endDate: null,
    department: null,
  };

  it('protects an open ministerial mandate when the source publishes an ongoing mandate of the same type', () => {
    // La source republie le ministre de 2023 (clos en base) comme « en cours » :
    // le mandat ouvert de 2026 n'est pas proposé en fermeture.
    const r = planGovernmentChanges(
      [closed2023, open2026],
      [{ type: 'ministre', mandat_debut: '2023-01-01' }],
    );
    expect(r.closures).toEqual([]);
  });

  it('still proposes closing when the source has no ongoing mandate of that type', () => {
    const r = planGovernmentChanges(
      [closed2023, open2026],
      [
        {
          type: 'ministre',
          mandat_debut: '2023-01-01',
          mandat_fin: '2024-01-01',
        },
      ],
    );
    expect(r.closures.map((m) => m.id)).toEqual(['gov-2026']);
  });
});

describe('planGovernmentChanges — réouvertures', () => {
  it('proposes reopening a mandate the database closed while the source publishes it ongoing', () => {
    const closed: ExistingMandate = {
      id: 'gov-closed',
      type: 'ministre',
      startDate: '2024-01-12',
      endDate: '2024-09-05',
      department: null,
    };
    const r = planGovernmentChanges(
      [closed],
      [{ type: 'ministre', mandat_debut: '2024-01-12' }],
    );
    expect(r.openings.map((m) => m.id)).toEqual(['gov-closed']);
    expect(r.closures).toEqual([]);
  });

  it('proposes no reopening when a renewal keeps the closure', () => {
    const closed2023: ExistingMandate = {
      id: 'gov-2023',
      type: 'ministre',
      startDate: '2023-01-01',
      endDate: '2024-01-01',
      department: null,
    };
    const open2026: ExistingMandate = {
      id: 'gov-2026',
      type: 'ministre',
      startDate: '2026-01-01',
      endDate: null,
      department: null,
    };
    const r = planGovernmentChanges(
      [closed2023, open2026],
      [{ type: 'ministre', mandat_debut: '2023-01-01' }],
    );
    expect(r.openings).toEqual([]);
  });
});
