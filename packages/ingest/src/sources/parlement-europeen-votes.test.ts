/**
 * Tests de parlement-europeen-votes.ts : séances et décisions JSON-LD
 * simulées ; vérifie le filtrage des votes nominatifs.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  fetchPlenarySittings,
  fetchRollcallDecisions,
} from './parlement-europeen-votes.js';

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status < 400,
    status,
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

describe('fetchPlenarySittings', () => {
  it('parses the sitting list for a year', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          { activity_id: 'MTG-PL-2025-01-20', activity_date: '2025-01-20' },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchPlenarySittings(fetchFn, 2025);
    expect(result).toEqual([{ id: 'MTG-PL-2025-01-20', date: '2025-01-20' }]);
  });

  it('reads the date published as eli-dl:activity_date for 2019 and before', async () => {
    // Forme relevée sur /meetings?year=2019 le 08/12/2026.
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            activity_id: 'MTG-PL-2019-07-02',
            'eli-dl:activity_date': {
              '@value': '2019-07-02T00:00:00+02:00',
              type: 'xsd:dateTime',
            },
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchPlenarySittings(fetchFn, 2019);
    expect(result).toEqual([{ id: 'MTG-PL-2019-07-02', date: '2019-07-02' }]);
  });

  it('rejects a sitting without any date', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ data: [{ activity_id: 'MTG-PL-2019-07-02' }] }),
      ) as unknown as typeof fetch;
    await expect(fetchPlenarySittings(fetchFn, 2019)).rejects.toThrow();
  });

  it('throws on HTTP error', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse(null, 500)) as unknown as typeof fetch;
    await expect(fetchPlenarySittings(fetchFn, 2025)).rejects.toThrow(
      '/meetings?year=2025 error: 500',
    );
  });
});

describe('fetchRollcallDecisions', () => {
  it('keeps only roll-call votes and maps voter positions by person id', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            activity_id: 'MTG-PL-2025-01-20-DEC-1',
            activity_date: '2025-01-20',
            activity_label: { fr: 'Ordre du jour', en: 'Agenda' },
            decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
            had_voter_for: ['person/1', 'person/2'],
            had_voter_against: ['person/3'],
            had_voter_abstention: ['person/4'],
          },
          {
            activity_id: 'MTG-PL-2025-01-20-DEC-2',
            activity_date: '2025-01-20',
            activity_label: { fr: 'Main levée' },
            decision_method: 'def/ep-decision-methods/VOTE_SHOW_OF_HANDS',
            had_voter_for: ['person/1'],
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchRollcallDecisions(fetchFn, 'MTG-PL-2025-01-20');

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('MTG-PL-2025-01-20-DEC-1');
    expect(result[0].title).toBe('Ordre du jour');
    expect(result[0].votersByPersonId.get('1')).toBe('for');
    expect(result[0].votersByPersonId.get('2')).toBe('for');
    expect(result[0].votersByPersonId.get('3')).toBe('against');
    expect(result[0].votersByPersonId.get('4')).toBe('abstain');
  });

  it('reads votes for under had_voter_favor, as published by the API', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            activity_id: 'MTG-PL-2025-03-31-DEC-174285',
            activity_date: '2025-03-31',
            decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
            had_voter_favor: ['person/10'],
            had_voter_against: ['person/11'],
            had_voter_abstention: ['person/12'],
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchRollcallDecisions(fetchFn, 'MTG-PL-2025-03-31');

    expect(result[0].votersByPersonId.get('10')).toBe('for');
    expect(result[0].votersByPersonId.get('11')).toBe('against');
    expect(result[0].votersByPersonId.get('12')).toBe('abstain');
  });

  it('accepts decision_method as an array and keeps it when it includes a roll-call', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            activity_id: 'MTG-PL-2026-11-23-DEC-201109',
            activity_date: '2026-11-23',
            activity_label: { fr: 'Amendements' },
            decision_method: [
              'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
              'def/ep-decision-methods/VOTE_ELECTRONIC',
            ],
            had_voter_for: ['person/1'],
          },
          {
            activity_id: 'MTG-PL-2026-11-23-DEC-201110',
            activity_date: '2026-11-23',
            activity_label: { fr: 'Main levée' },
            decision_method: 'def/ep-decision-methods/VOTE_HAND',
            had_voter_for: ['person/2'],
          },
          {
            activity_id: 'MTG-PL-2026-11-23-DEC-201111',
            activity_date: '2026-11-23',
            activity_label: { fr: 'Tableau sans nominatif' },
            decision_method: ['def/ep-decision-methods/VOTE_ELECTRONIC'],
            had_voter_for: ['person/3'],
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchRollcallDecisions(fetchFn, 'MTG-PL-2026-11-23');

    expect(result.map((d) => d.id)).toEqual(['MTG-PL-2026-11-23-DEC-201109']);
    expect(result[0].votersByPersonId.get('1')).toBe('for');
  });

  it('returns null, not an empty list, on 404 (no vote or transient API error)', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse(null, 404)) as unknown as typeof fetch;
    const result = await fetchRollcallDecisions(fetchFn, 'MTG-PL-2025-08-01');
    expect(result).toBeNull();
  });

  it('throws on other HTTP errors', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse(null, 500)) as unknown as typeof fetch;
    await expect(
      fetchRollcallDecisions(fetchFn, 'MTG-PL-2025-01-20'),
    ).rejects.toThrow('/decisions error: 500');
  });

  it('falls back to a placeholder title when no label is present', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          {
            activity_id: 'MTG-PL-2025-01-20-DEC-3',
            activity_date: '2025-01-20',
            decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
          },
        ],
      }),
    ) as unknown as typeof fetch;

    const result = await fetchRollcallDecisions(fetchFn, 'MTG-PL-2025-01-20');
    expect(result[0].title).toBe('(sans titre)');
    expect(result[0].votersByPersonId.size).toBe(0);
  });
});
