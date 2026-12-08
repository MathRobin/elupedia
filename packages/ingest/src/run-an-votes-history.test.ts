/**
 * Tests de run-an-votes-history.ts : sources et upsert mockés, aucune base
 * ni réseau. Vérifie le dry-run (pas de connexion), le passage des libellés
 * de groupes à l'upsert, l'isolement d'une législature en échec et le refus
 * des législatures non historiques.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@elupedia/shared', () => ({ createDb: vi.fn(() => ({ db: true })) }));
vi.mock('./utils/retry.js', () => ({
  withRetry: (fn: () => Promise<unknown>) => fn(),
}));
vi.mock('./sources/an-scrutins.js', () => ({
  HISTORICAL_LEGISLATURES: [14, 15, 16],
  fetchScrutins: vi.fn(),
}));
vi.mock('./sources/assemblee-nationale.js', () => ({
  fetchOrganeLabels: vi.fn(),
}));
vi.mock('./upsert/an-votes.js', () => ({ upsertAnVotes: vi.fn() }));

import { createDb } from '@elupedia/shared';
import { fetchScrutins, type Scrutin } from './sources/an-scrutins.js';
import { fetchOrganeLabels } from './sources/assemblee-nationale.js';
import { upsertAnVotes } from './upsert/an-votes.js';
import {
  runAnVotesHistory,
  summarizeScrutins,
} from './run-an-votes-history.js';

const scrutin = (uid: string, date: string, refs: string[]): Scrutin => ({
  uid,
  numero: '1',
  titre: 'titre',
  date,
  type: 'ordinaire',
  sort: 'adopté',
  dossierRef: null,
  requestedBy: null,
  votants: refs.map((acteurRef) => ({
    acteurRef,
    position: 'pour',
    seatNumber: null,
    groupOrganeRef: 'PO1',
  })),
  groupPositions: [
    {
      organeRef: 'PO1',
      positionMajoritaire: 'pour',
      memberCount: 2,
      votesFor: 2,
      votesAgainst: 0,
      votesAbstain: 0,
      votesAbsent: 0,
    },
    {
      organeRef: 'PO2',
      positionMajoritaire: 'contre',
      memberCount: 1,
      votesFor: 0,
      votesAgainst: 1,
      votesAbstain: 0,
      votesAbsent: 0,
    },
  ],
});

const labels = new Map([['PO1', 'Groupe un (G1)']]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchOrganeLabels).mockResolvedValue(labels);
  vi.mocked(fetchScrutins).mockResolvedValue([
    scrutin('VTANR5L15V1', '2017-07-04', ['PA1', 'PA2']),
  ]);
  vi.mocked(upsertAnVotes).mockResolvedValue({ created: 3, updated: 0 });
});

describe('summarizeScrutins', () => {
  it('compte scrutins, votes, votants distincts, bornes de dates et groupes sans libellé', () => {
    const summary = summarizeScrutins(
      [
        scrutin('A', '2018-01-02', ['PA1', 'PA2']),
        scrutin('B', '2017-07-04', ['PA1']),
      ],
      labels,
    );
    expect(summary).toEqual({
      scrutins: 2,
      votes: 3,
      voters: 2,
      firstDate: '2017-07-04',
      lastDate: '2018-01-02',
      unlabelledGroups: ['PO2'],
    });
  });
});

describe('runAnVotesHistory', () => {
  it('dry-run : parse chaque législature sans ouvrir de connexion ni écrire', async () => {
    const results = await runAnVotesHistory({ dryRun: true });

    expect(createDb).not.toHaveBeenCalled();
    expect(upsertAnVotes).not.toHaveBeenCalled();
    expect(vi.mocked(fetchScrutins).mock.calls.map((call) => call[1])).toEqual([
      14, 15, 16,
    ]);
    expect(results.map((r) => r.source)).toEqual([
      'votes-l14',
      'votes-l15',
      'votes-l16',
    ]);
  });

  it('passe les libellés de groupes AMO30 à l’upsert', async () => {
    const results = await runAnVotesHistory({ legislatures: [15] });

    expect(upsertAnVotes).toHaveBeenCalledWith(
      { db: true },
      expect.any(Array),
      { groupLabels: labels },
    );
    expect(results).toEqual([
      expect.objectContaining({ source: 'votes-l15', created: 3, updated: 0 }),
    ]);
  });

  it('une législature en échec n’empêche pas les suivantes', async () => {
    vi.mocked(fetchScrutins)
      .mockRejectedValueOnce(new Error('archive illisible'))
      .mockResolvedValue([]);

    const results = await runAnVotesHistory({ legislatures: [14, 15] });

    expect(results[0].error).toMatch(/archive illisible/);
    expect(results[1].error).toBeUndefined();
  });

  it('refuse la législature en cours et les législatures inconnues', async () => {
    await expect(runAnVotesHistory({ legislatures: [17] })).rejects.toThrow(
      /ingest:an/,
    );
    await expect(runAnVotesHistory({ legislatures: [12] })).rejects.toThrow();
    expect(fetchScrutins).not.toHaveBeenCalled();
  });
});
