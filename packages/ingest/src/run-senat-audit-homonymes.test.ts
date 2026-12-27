/**
 * Tests du calcul pur de l'audit des homonymes sénat (#609). Données fictives,
 * sans base ni réseau.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

describe('auditSenatHomonyms', () => {
  it('compte les clés partagées, les mandats sénateur et les députés clos à la date de début', async () => {
    const { auditSenatHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const report = auditSenatHomonyms(
      [
        {
          id: 'a',
          firstName: 'Jean',
          lastName: 'Exemple',
          birthDate: '1970-01-01',
          anId: null,
          senatId: null,
        },
        {
          id: 'b',
          firstName: 'Jean',
          lastName: 'Exemple',
          birthDate: null,
          anId: null,
          senatId: 'S-1',
        },
        {
          id: 'c',
          firstName: 'Marie',
          lastName: 'Fictive',
          birthDate: null,
          anId: 'AN-9',
          senatId: null,
        },
        {
          id: 'd',
          firstName: 'Paul',
          lastName: 'Unique',
          birthDate: null,
          anId: null,
          senatId: null,
        },
      ],
      [
        {
          id: 'm1',
          officialId: 'a',
          type: 'depute',
          startDate: '2017-06-21',
          endDate: '2026-10-01',
        },
        {
          id: 'm2',
          officialId: 'b',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm3',
          officialId: 'c',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm4',
          officialId: 'd',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
        {
          id: 'm5',
          officialId: 'd',
          type: 'senateur',
          startDate: '2020-10-01',
          endDate: '2026-10-01',
        },
      ],
    );
    expect(report.officialsTotal).toBe(4);
    expect(report.sharedKeys).toBe(1);
    expect(report.officialsInSharedKeys).toBe(2);
    expect(report.sharedKeysWithSourceId).toBe(1);
    expect(report.senateurActiveTotal).toBe(3);
    expect(report.senateurActiveOnSharedKey).toBe(1);
    expect(report.senateur2026Total).toBe(3);
    expect(report.senateur2026OnSharedKey).toBe(1);
    expect(report.deputeClosedAtStart).toBe(1);
    expect(report.deputeClosedAtStartOnSharedKey).toBe(1);
    expect(report.sharedCases.map((c) => c.officialId)).toEqual(['a', 'b']);
  });

  it('ne signale aucun cas quand toutes les clés sont uniques', async () => {
    const { auditSenatHomonyms } =
      await import('./run-senat-audit-homonymes.js');
    const report = auditSenatHomonyms(
      [
        {
          id: 'd',
          firstName: 'Paul',
          lastName: 'Unique',
          birthDate: null,
          anId: null,
          senatId: null,
        },
      ],
      [
        {
          id: 'm4',
          officialId: 'd',
          type: 'senateur',
          startDate: '2026-10-01',
          endDate: null,
        },
      ],
    );
    expect(report.sharedKeys).toBe(0);
    expect(report.senateurActiveOnSharedKey).toBe(0);
    expect(report.sharedCases).toEqual([]);
  });
});
