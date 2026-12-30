/** Tests de utils/deploy-hook.ts : décision pure et dispatch du workflow rebuild-site avec fichiers temporaires. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { writeFileSync, unlinkSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { shouldTriggerRebuild, triggerSiteRebuild } from './deploy-hook.js';

const dir = import.meta.dirname;
const reportPath = resolve(dir, 'test-rebuild-report.json');
const statePath = resolve(dir, 'test-rebuild-state.json');
const report = (hasChanges: boolean) => ({
  hasChanges,
  totalCreated: hasChanges ? 1 : 0,
  totalUpdated: 0,
  totalErrors: 0,
  changedSources: hasChanges ? ['x'] : [],
});

afterEach(() => {
  for (const path of [reportPath, statePath]) {
    try {
      unlinkSync(path);
    } catch {
      // ignore
    }
  }
});

describe('shouldTriggerRebuild', () => {
  const now = new Date('2026-11-10T10:00:00Z');
  it('does nothing without changes, even with unreadable reports', () => {
    expect(shouldTriggerRebuild([null, report(false)], null, now)).toBe(
      'no_changes',
    );
  });
  it('triggers on changes when nothing was triggered recently', () => {
    expect(shouldTriggerRebuild([report(true)], null, now)).toBe('triggered');
    expect(
      shouldTriggerRebuild(
        [report(true)],
        new Date('2026-11-10T09:00:00Z'),
        now,
      ),
    ).toBe('triggered');
  });
  it('throttles when a trigger is more recent than the minimum interval', () => {
    expect(
      shouldTriggerRebuild(
        [report(true)],
        new Date('2026-11-10T09:50:00Z'),
        now,
      ),
    ).toBe('throttled');
  });
});

describe('triggerSiteRebuild', () => {
  const token = 'github_pat_TEST_ONLY';
  const dispatchUrl =
    'https://api.github.com/repos/MathRobin/elupedia/actions/workflows/rebuild-site.yml/dispatches';

  it('dispatches rebuild-site.yml on main and records the time', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: fetchFn as unknown as typeof fetch,
      stateFile: statePath,
      now: new Date('2026-11-10T10:00:00Z'),
    });
    expect(outcome).toBe('triggered');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(dispatchUrl);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${token}`);
    expect(JSON.parse(init.body)).toEqual({ ref: 'main' });
    expect(JSON.parse(readFileSync(statePath, 'utf-8'))).toEqual({
      lastTriggeredAt: '2026-11-10T10:00:00.000Z',
    });
  });

  it('skips without a token and never throws on a network failure', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token: undefined,
        stateFile: statePath,
      }),
    ).toBe('no_token');
    const failing = vi.fn().mockRejectedValue(new Error('fetch failed'));
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token,
        fetchFn: failing as unknown as typeof fetch,
        stateFile: statePath,
      }),
    ).toBe('failed');
    expect(existsSync(statePath)).toBe(false);
  });

  it('reports failed and keeps no state when GitHub refuses the dispatch', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const refused = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token,
        fetchFn: refused as unknown as typeof fetch,
        stateFile: statePath,
      }),
    ).toBe('failed');
    expect(existsSync(statePath)).toBe(false);
  });

  it('never logs the token', async () => {
    const { logger } = await import('../logger.js');
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const refused = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: refused as unknown as typeof fetch,
      stateFile: statePath,
    });
    const logged = JSON.stringify(
      [logger.info, logger.warn, logger.error].map(
        (fn) => vi.mocked(fn).mock.calls,
      ),
    );
    expect(logged).not.toContain(token);
  });
});
