/**
 * Tests de runStep (run-helpers.ts) : l'erreur d'une étape ne tombe pas le
 * run, et une étape peut refuser le rejeu global. Ce second point n'est pas
 * cosmétique : l'étape wikipedia rejoue déjà ses tranches en interne, et la
 * relancer en entier réinterroge Wikidata pendant dix minutes pour buter sur
 * la même tranche (constaté le 03/12/2026).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  runStep,
  humanDuration,
  exitCodeFor,
  allFailedError,
  type StepResult,
} from './run-helpers.js';

const ok = (source: string): StepResult => ({
  source,
  created: 1,
  updated: 0,
  durationMs: 0,
});

describe('runStep', () => {
  it('returns the step result and measures its duration', async () => {
    const result = await runStep('test', () => Promise.resolve(ok('test')));
    expect(result.created).toBe(1);
    expect(result.error).toBeUndefined();
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('turns a failing step into a StepResult instead of throwing', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    const result = await runStep('test', fn, { maxAttempts: 1 });
    expect(result.error).toBe('boom');
    expect(result.created).toBe(0);
  });

  it('replays the whole step by default', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce(ok('test'));
    const result = await runStep('test', fn, { baseDelayMs: 1 });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(result.error).toBeUndefined();
  });

  it('runs the step once when it refuses the global replay', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('deterministic'));
    await runStep('test', fn, { maxAttempts: 1 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('humanDuration', () => {
  it('scales from milliseconds to minutes', () => {
    expect(humanDuration(850)).toBe('850ms');
    expect(humanDuration(12_300)).toBe('12.3s');
    expect(humanDuration(245_000)).toBe('4min 5s');
    expect(humanDuration(240_000)).toBe('4min');
  });
});

describe('exitCodeFor', () => {
  it('returns 0 when no step carries an error', () => {
    expect(exitCodeFor([ok('a'), ok('b')])).toBe(0);
    expect(exitCodeFor([])).toBe(0);
  });

  it('returns 1 as soon as one step carries an error, even if the others passed', () => {
    expect(exitCodeFor([ok('a'), { ...ok('b'), error: 'boom' }])).toBe(1);
  });
});

describe('allFailedError (#763)', () => {
  it('ne signale rien tant qu’un élément du lot a réussi', () => {
    expect(allFailedError(0, 10, 'presse')).toBeUndefined();
    expect(allFailedError(9, 10, 'presse')).toBeUndefined();
  });

  it('signale une erreur quand tout le lot a échoué', () => {
    expect(allFailedError(10, 10, 'presse')).toBe(
      'presse : les 10 élément(s) du lot sont en erreur',
    );
    expect(allFailedError(1, 1, 'presse')).toBeDefined();
  });

  it('ne signale rien pour un lot vide', () => {
    expect(allFailedError(0, 0, 'presse')).toBeUndefined();
  });
});
