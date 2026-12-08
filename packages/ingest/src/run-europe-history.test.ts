/**
 * Tests de run-europe-history.ts : bornes des législatures, refus d'une
 * législature non prise en charge, dry-run sans base (fetch simulé).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  legislatureYears,
  runEuropeHistory,
  sittingsInLegislature,
} from './run-europe-history.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const createDb = vi.fn();
vi.mock('@elupedia/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@elupedia/shared')>()),
  createDb: () => createDb(),
}));

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  } as unknown as Response;
}

describe('sittingsInLegislature', () => {
  it('keeps only the sittings within the legislature bounds', () => {
    const sittings = [
      { id: 'MTG-PL-2019-04-18', date: '2019-04-18' }, // législature 8
      { id: 'MTG-PL-2019-07-02', date: '2019-07-02' },
      { id: 'MTG-PL-2024-04-25', date: '2024-04-25' },
      { id: 'MTG-PL-2024-07-16', date: '2024-07-16' }, // législature 10
    ];
    expect(sittingsInLegislature(sittings, 9).map((s) => s.date)).toEqual([
      '2019-07-02',
      '2024-04-25',
    ]);
  });

  it('throws on an unknown legislature', () => {
    expect(() => sittingsInLegislature([], 3)).toThrow('inconnue');
  });
});

describe('legislatureYears', () => {
  it('lists the calendar years of a closed legislature', () => {
    expect(legislatureYears(9)).toEqual([2019, 2020, 2021, 2022, 2023, 2024]);
  });

  it('refuses the legislature in progress', () => {
    expect(() => legislatureYears(10)).toThrow();
  });
});

describe('runEuropeHistory', () => {
  it('refuses a legislature it does not handle', async () => {
    await expect(runEuropeHistory({ legislatures: [10] })).rejects.toThrow(
      'non prise(s) en charge : 10',
    );
  });

  it('counts MEPs and sittings in dry-run without opening the database', async () => {
    const fetchFn = vi.fn((url: string) => {
      if (url.includes('/meps?')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                identifier: '197694',
                familyName: 'Glucksmann',
                givenName: 'Raphaël',
              },
            ],
          }),
        );
      }
      const year = /year=(\d{4})/.exec(url)?.[1] ?? '0000';
      return Promise.resolve(
        jsonResponse({
          data: [
            {
              activity_id: `MTG-PL-${year}-03-10`,
              activity_date: `${year}-03-10`,
            },
            {
              activity_id: `MTG-PL-${year}-09-10`,
              activity_date: `${year}-09-10`,
            },
          ],
        }),
      );
    }) as unknown as typeof fetch;

    const results = await runEuropeHistory({
      legislatures: [9],
      dryRun: true,
      fetchFn,
      rateLimitDelayMs: 0,
    });

    expect(createDb).not.toHaveBeenCalled();
    expect(results.map((r) => r.source)).toEqual([
      'eurodeputes-l9',
      'eurodeputes-votes-l9',
    ]);
    expect(results.every((r) => !r.error)).toBe(true);
    // 6 années de séances + 1 liste d'eurodéputés ; ni détail ni décisions.
    expect(fetchFn).toHaveBeenCalledTimes(7);
    const urls = (
      fetchFn as unknown as ReturnType<typeof vi.fn>
    ).mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes('/decisions'))).toBe(false);
  });
});
