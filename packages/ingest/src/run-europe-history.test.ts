/**
 * Tests de run-europe-history.ts : bornes des législatures, refus d'une
 * législature non prise en charge, dry-run sans base (fetch simulé).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  formatRcvMappingReport,
  legislatureYears,
  rcvDecisionId,
  rcvVotesToDecisions,
  runEuropeHistory,
  sittingsInLegislature,
} from './run-europe-history.js';
import { logger } from './logger.js';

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

  it('covers 2014 to 2019 for legislature 8', () => {
    expect(legislatureYears(8)).toEqual([2014, 2015, 2016, 2017, 2018, 2019]);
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

describe('rcvVotesToDecisions', () => {
  it('keeps only linked French voters, under their public id, with a stable key', () => {
    const decisions = rcvVotesToDecisions(
      8,
      [
        {
          rank: 2,
          date: '2016-01-20',
          title: 'B8-0044/2016',
          voters: [
            { mepId: '5916', printedName: 'Mélenchon', position: 'against' },
            { mepId: '5682', printedName: 'Ali', position: 'for' },
          ],
        },
      ],
      new Map([['5916', '96742']]),
    );
    expect(decisions).toHaveLength(1);
    expect(decisions[0]!.id).toBe('rcv8-2016-01-20-2');
    expect(rcvDecisionId(8, '2016-01-20', 2)).toBe('rcv8-2016-01-20-2');
    expect([...decisions[0]!.votersByPersonId]).toEqual([['96742', 'against']]);
  });
});

describe('formatRcvMappingReport', () => {
  it('names every doubtful case', () => {
    const lines = formatRcvMappingReport({
      byMepId: new Map([['5916', '96742']]),
      ambiguous: [
        { mepId: '9', printedName: 'Le Pen', candidates: ['1', '2'] },
      ],
      outOfWindow: [],
      partialNameLinks: [],
      reissuedMepIds: [{ europarlId: '96884', mepIds: ['6055', '7016'] }],
      conflicts: [],
      unmatched: [],
    });
    expect(lines.join('\n')).toContain('ambigu, non rattaché : « Le Pen »');
    expect(lines.join('\n')).toContain('6055, 7016 → 96884');
  });
});

describe('runEuropeHistory, legislature 8 (RCV files)', () => {
  const RCV_XML = `<PV.RollCallVoteResults><RollCallVote.Result Identifier="63115" Date="2016-01-20 12:53:17"><RollCallVote.Description.Text>A8-0370/2015 - Vote unique</RollCallVote.Description.Text><Result.For Number="2"><Result.PoliticalGroup.List Identifier="GUE/NGL"><PoliticalGroup.Member.Name MepId="5916">Mélenchon</PoliticalGroup.Member.Name></Result.PoliticalGroup.List><Result.PoliticalGroup.List Identifier="ALDE"><PoliticalGroup.Member.Name MepId="5682">Ali</PoliticalGroup.Member.Name></Result.PoliticalGroup.List></Result.For></RollCallVote.Result></PV.RollCallVoteResults>`;

  it('reads MEPs, RCV files and logs the MepId mapping in dry-run, without database', async () => {
    const fetchFn = vi.fn((url: string) => {
      if (url.includes('/meps?')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                identifier: '96742',
                familyName: 'Mélenchon',
                givenName: 'Jean-Luc',
              },
            ],
          }),
        );
      }
      if (url.includes('/meps/96742')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                identifier: '96742',
                bday: '1951-08-19',
                hasMembership: [
                  {
                    organization: 'org/ep-8',
                    role: 'def/ep-roles/MEMBER_PARLIAMENT',
                    memberDuring: {
                      startDate: '2014-07-01',
                      endDate: '2017-06-18',
                    },
                  },
                ],
              },
            ],
          }),
        );
      }
      if (url.includes('/meetings?year=2016')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              { activity_id: 'MTG-PL-2016-01-18', activity_date: '2016-01-18' },
              { activity_id: 'MTG-PL-2016-01-20', activity_date: '2016-01-20' },
            ],
          }),
        );
      }
      if (url.includes('/meetings?year=')) {
        return Promise.resolve(jsonResponse({ data: [] }));
      }
      if (url.includes('PV-8-2016-01-18-RCV')) {
        return Promise.resolve({ ok: false, status: 404 } as Response);
      }
      if (url.includes('/plenary-session-documents/PV-8-2016-01-20-RCV')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                is_realized_by: [
                  {
                    is_embodied_by: [
                      {
                        is_exemplified_by:
                          'distribution/x/PV-8-2016-01-20-RCV-FNL_fr.xml',
                      },
                    ],
                  },
                ],
              },
            ],
          }),
        );
      }
      if (url.endsWith('_fr.xml')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(RCV_XML),
        } as unknown as Response);
      }
      return Promise.reject(new Error(`URL inattendue : ${url}`));
    }) as unknown as typeof fetch;

    const results = await runEuropeHistory({
      legislatures: [8],
      dryRun: true,
      fetchFn,
      rateLimitDelayMs: 0,
    });

    expect(createDb).not.toHaveBeenCalled();
    expect(results.map((r) => [r.source, r.error])).toEqual([
      ['eurodeputes-l8', undefined],
      ['eurodeputes-votes-l8', undefined],
    ]);
    const logged = (logger.info as ReturnType<typeof vi.fn>).mock.calls
      .map((call) => String(call[0]))
      .join('\n');
    expect(logged).toContain(
      '1 séances avec fichier RCV, 1 scrutins nominatifs',
    );
    expect(logged).toContain(
      'correspondance MepId : 1 MepId rattachés, 0 eurodéputé(s) français sans MepId',
    );
  });
});
