/**
 * Tests du chemin `--apply` de la requalification (#522) : garde-fou de taille,
 * auteur obligatoire, jeu AN vide, journal, codes de sortie, second passage.
 * Base et AN simulés (deps injectées) : aucune écriture réelle.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  missionExitCode,
  runMissionRequalification,
  type MissionRunDeps,
} from './run-mission-requalification.js';
import type { MandateCorrectionInput } from './upsert/mandate-corrections.js';
import type { GovernmentMandateRow } from './upsert/mission-requalification.js';
import type { MinistereLine } from './sources/assemblee-nationale.js';

const DB = {} as NeonHttpDatabase; // jamais utilisé : deps simulées
const AUTHOR = 'mathieu@example.test';

/** N acteurs, chacun avec un mandat ministre et une ligne « en mission » à la même date. */
function fixture(n: number): {
  lines: MinistereLine[];
  mandates: GovernmentMandateRow[];
} {
  const lines: MinistereLine[] = [];
  const mandates: GovernmentMandateRow[] = [];
  for (let i = 0; i < n; i++) {
    const anId = `PA${1000 + i}`;
    const date = `2018-0${(i % 9) + 1}-01`;
    lines.push({ anId, libQualite: 'en mission', dateDebut: date });
    mandates.push({
      mandateId: `m-${i}`,
      officialId: `off-${i}`,
      anId,
      type: 'ministre',
      startDate: date,
      endDate: null,
    });
  }
  return { lines, mandates };
}

/** Faux état : les mandats appliqués sortent du périmètre, comme en base. */
function fakeDeps(
  lines: MinistereLine[],
  mandates: GovernmentMandateRow[],
  opts: { failOn?: string } = {},
): {
  deps: MissionRunDeps;
  calls: MandateCorrectionInput[];
  current: () => GovernmentMandateRow[];
} {
  let current = [...mandates];
  const corrected = new Set<string>();
  const calls: MandateCorrectionInput[] = [];
  const deps: MissionRunDeps = {
    fetchLines: async () => ({ actorCount: 10, lines }),
    loadState: async () => ({
      mandates: current,
      corrected: new Set(corrected),
    }),
    applyDecision: async (input) => {
      calls.push(input);
      if (input.mandateId === opts.failOn) throw new Error('refus simulé');
      corrected.add(input.mandateId);
      current = current.filter((m) => m.mandateId !== input.mandateId);
    },
  };
  return { deps, calls, current: () => current };
}

describe('runMissionRequalification : chemin --apply', () => {
  let tmp: string;
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'mission-requalif-'));
  });

  it('dry-run : ne touche jamais à la base', async () => {
    const { lines, mandates } = fixture(3);
    const { deps, calls } = fakeDeps(lines, mandates);
    const result = await runMissionRequalification(
      DB,
      { apply: false, expected: 3 },
      deps,
    );
    expect(result.plan.items).toHaveLength(3);
    expect(calls).toEqual([]);
    expect(missionExitCode(result)).toBe(0);
  });

  it('apply : une décision mission_validee par mandat, auteur tracé, journal écrit', async () => {
    const { lines, mandates } = fixture(3);
    const { deps, calls } = fakeDeps(lines, mandates);
    const journalPath = join(tmp, 'journal.json');
    const result = await runMissionRequalification(
      DB,
      { apply: true, expected: 3, decidedBy: AUTHOR, journalPath },
      deps,
    );
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.decision === 'mission_validee')).toBe(true);
    expect(calls.every((c) => c.decidedBy === AUTHOR)).toBe(true);
    expect(missionExitCode(result)).toBe(0);
    const journal = JSON.parse(await readFile(journalPath, 'utf-8'));
    expect(journal.decidedBy).toBe(AUTHOR);
    expect(journal.entries).toHaveLength(3);
    expect(
      journal.entries.every((e: { status: string }) => e.status === 'applied'),
    ).toBe(true);
  });

  it('refuse --apply sans auteur, sans rien appeler', async () => {
    const { lines, mandates } = fixture(2);
    const { deps, calls } = fakeDeps(lines, mandates);
    await expect(
      runMissionRequalification(DB, { apply: true, expected: 2 }, deps),
    ).rejects.toThrow('--decided-by');
    expect(calls).toEqual([]);
  });

  it('garde-fou : refuse un plan non vide hors tolérance, sans rien écrire', async () => {
    const { lines, mandates } = fixture(10);
    const { deps, calls } = fakeDeps(lines, mandates);
    await expect(
      runMissionRequalification(
        DB,
        { apply: true, expected: 407, decidedBy: AUTHOR },
        deps,
      ),
    ).rejects.toThrow('--accepter-ecart');
    expect(calls).toEqual([]);
  });

  it('garde-fou : --accepter-ecart lève le refus', async () => {
    const { lines, mandates } = fixture(10);
    const { deps, calls } = fakeDeps(lines, mandates);
    const result = await runMissionRequalification(
      DB,
      {
        apply: true,
        expected: 407,
        decidedBy: AUTHOR,
        acceptSizeDeviation: true,
      },
      deps,
    );
    expect(calls).toHaveLength(10);
    expect(missionExitCode(result)).toBe(0);
  });

  it('second passage : plan vide, sortie 0 sans --accepter-ecart, aucun appel', async () => {
    const { lines, mandates } = fixture(3);
    const { deps } = fakeDeps(lines, mandates);
    await runMissionRequalification(
      DB,
      { apply: true, expected: 3, decidedBy: AUTHOR },
      deps,
    );
    const { deps: again, calls } = fakeDeps(lines, []);
    const result = await runMissionRequalification(
      DB,
      { apply: true, expected: 407, decidedBy: AUTHOR },
      again,
    );
    expect(result.plan.items).toEqual([]);
    expect(calls).toEqual([]);
    expect(missionExitCode(result)).toBe(0);
  });

  it('une erreur sur une décision : journal « error », sortie 2, les autres passent', async () => {
    const { lines, mandates } = fixture(3);
    const { deps, calls } = fakeDeps(lines, mandates, { failOn: 'm-1' });
    const journalPath = join(tmp, 'journal.json');
    const result = await runMissionRequalification(
      DB,
      { apply: true, expected: 3, decidedBy: AUTHOR, journalPath },
      deps,
    );
    expect(calls).toHaveLength(3);
    const errors = result.journal.filter((e) => e.status === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0].mandateId).toBe('m-1');
    expect(missionExitCode(result)).toBe(2);
    const journal = JSON.parse(await readFile(journalPath, 'utf-8'));
    expect(journal.entries.map((e: { status: string }) => e.status)).toEqual([
      'applied',
      'error',
      'applied',
    ]);
  });

  it('jeu AN sans aucun acteur : erreur explicite, rien écrit', async () => {
    const { deps, calls } = fakeDeps([], []);
    deps.fetchLines = async () => ({ actorCount: 0, lines: [] });
    await expect(
      runMissionRequalification(DB, { apply: false, expected: 407 }, deps),
    ).rejects.toThrow('aucun acteur lu');
    expect(calls).toEqual([]);
  });
});

describe('journal incrémental', () => {
  it('le fichier existe dès le début et reflète les décisions déjà écrites pendant le lot', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'mission-journal-'));
    const journalPath = join(tmp, 'journal.json');
    const { lines, mandates } = fixture(3);
    const seenBeforeEach: number[] = [];
    const { deps } = fakeDeps(lines, mandates);
    const inner = deps.applyDecision!;
    deps.applyDecision = async (input) => {
      const current = JSON.parse(await readFile(journalPath, 'utf-8'));
      seenBeforeEach.push(current.entries.length);
      await inner(input);
    };
    await runMissionRequalification(
      DB,
      { apply: true, expected: 3, decidedBy: AUTHOR, journalPath },
      deps,
    );
    // Avant la 1re décision : 0 entrée ; avant la 2e : 1 ; avant la 3e : 2.
    expect(seenBeforeEach).toEqual([0, 1, 2]);
    const final = JSON.parse(await readFile(journalPath, 'utf-8'));
    expect(final.entries).toHaveLength(3);
  });
});
