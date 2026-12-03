/**
 * Tests de withRetry (utils/retry.ts) : succès, rejeu, échec final, délais
 * de backoff (lus dans les messages de log mockés), cas 429, et délai dicté
 * par l'erreur (retryAfterMs, ajouté le 03/12/2026 pour Wikidata).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { withRetry, nextDelayMs, readRetryAfterMs } from './retry.js';
import { logger } from '../logger.js';

describe('withRetry', () => {
  it('returns result on first success', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const result = await withRetry(fn, { source: 'test' });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries on failure and succeeds', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValue('ok');

    const result = await withRetry(fn, {
      source: 'test',
      baseDelayMs: 1,
    });

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws after max attempts', async () => {
    let callCount = 0;
    const fn = vi.fn().mockImplementation(async () => {
      callCount++;
      throw new Error('always fails');
    });

    await expect(
      withRetry(fn, { maxAttempts: 3, baseDelayMs: 1, source: 'test' }),
    ).rejects.toThrow('always fails');

    expect(callCount).toBe(3);
  });

  it('uses exponential backoff delays', async () => {
    const delays: number[] = [];
    vi.mocked(logger.warn).mockImplementation((msg: unknown) => {
      const match = String(msg).match(/retrying in (\d+)ms/);
      if (match) delays.push(Number(match[1]));
    });

    let callCount = 0;
    const fn = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount < 3) throw new Error('fail');
      return 'ok';
    });

    const result = await withRetry(fn, {
      maxAttempts: 3,
      baseDelayMs: 10,
      source: 'test',
    });

    expect(result).toBe('ok');
    expect(delays).toEqual([10, 20]);
  });

  it('uses rateLimitBaseDelayMs instead of baseDelayMs for 429 errors', async () => {
    const delays: number[] = [];
    vi.mocked(logger.warn).mockImplementation((msg: unknown) => {
      const match = String(msg).match(/retrying in (\d+)ms/);
      if (match) delays.push(Number(match[1]));
    });

    let callCount = 0;
    const fn = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount < 3) throw new Error('API error: 429');
      return 'ok';
    });

    const result = await withRetry(fn, {
      maxAttempts: 3,
      baseDelayMs: 10,
      rateLimitBaseDelayMs: 1000,
      source: 'test',
    });

    expect(result).toBe('ok');
    expect(delays).toEqual([1000, 2000]);
  });

  it('prefers the delay carried by the error over the 429 guess', async () => {
    const delays: number[] = [];
    vi.mocked(logger.warn).mockImplementation((msg: unknown) => {
      const match = String(msg).match(/retrying in (\d+)ms/);
      if (match) delays.push(Number(match[1]));
    });

    const error = Object.assign(new Error('rate limited: 429'), {
      retryAfterMs: 11,
    });

    let callCount = 0;
    const fn = vi.fn().mockImplementation(async () => {
      callCount++;
      if (callCount < 3) throw error;
      return 'ok';
    });

    const result = await withRetry(fn, {
      maxAttempts: 3,
      baseDelayMs: 1,
      rateLimitBaseDelayMs: 1000,
      source: 'wikipedia',
    });

    expect(result).toBe('ok');
    expect(delays).toEqual([11, 22]);
  });

  it('includes the reason in the intermediate retry logs', async () => {
    vi.mocked(logger.warn).mockReset();

    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('Wikidata search failed: 503'))
      .mockResolvedValue('ok');

    await withRetry(fn, { baseDelayMs: 1, source: 'wikipedia' });

    expect(vi.mocked(logger.warn).mock.calls[0][0]).toContain(
      'Wikidata search failed: 503',
    );
  });

  it('logs warning on retry and error on final failure', async () => {
    vi.mocked(logger.warn).mockClear();
    vi.mocked(logger.error).mockClear();

    let callCount = 0;
    const fn = vi.fn().mockImplementation(async () => {
      callCount++;
      throw new Error('network down');
    });

    await expect(
      withRetry(fn, {
        maxAttempts: 2,
        baseDelayMs: 1,
        source: 'assemblee-nationale',
      }),
    ).rejects.toThrow('network down');

    expect(callCount).toBe(2);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.warn).mock.calls[0][0]).toContain(
      'assemblee-nationale',
    );
    expect(vi.mocked(logger.warn).mock.calls[0][0]).toContain('attempt 1/2');

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logger.error).mock.calls[0][0]).toContain(
      'failed after 2 attempts',
    );
  });
});

describe('readRetryAfterMs', () => {
  it('reads a positive delay carried by the error', () => {
    expect(
      readRetryAfterMs(Object.assign(new Error('x'), { retryAfterMs: 5000 })),
    ).toBe(5000);
  });

  it('ignores an absent, zero or invalid delay', () => {
    expect(readRetryAfterMs(new Error('x'))).toBeNull();
    expect(
      readRetryAfterMs(Object.assign(new Error('x'), { retryAfterMs: 0 })),
    ).toBeNull();
    expect(
      readRetryAfterMs(
        Object.assign(new Error('x'), { retryAfterMs: Number.NaN }),
      ),
    ).toBeNull();
    expect(readRetryAfterMs('not an error')).toBeNull();
  });
});

describe('nextDelayMs', () => {
  it('doubles the base at each attempt', () => {
    expect(nextDelayMs(new Error('boom'), 1, 100, 1000)).toBe(100);
    expect(nextDelayMs(new Error('boom'), 3, 100, 1000)).toBe(400);
  });

  it('uses the rate limit base for a 429', () => {
    expect(nextDelayMs(new Error('failed: 429'), 1, 100, 1000)).toBe(1000);
  });

  it('a delay carried by the error wins over both bases', () => {
    const error = Object.assign(new Error('failed: 429'), {
      retryAfterMs: 7000,
    });
    expect(nextDelayMs(error, 1, 100, 1000)).toBe(7000);
  });
});
