/** Tests de utils/deploy-hook.ts : décision pure, demande en attente (#764) et dispatch du workflow rebuild-site avec fichiers temporaires. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  flushPendingRebuild,
  shouldTriggerRebuild,
  triggerSiteRebuild,
} from './deploy-hook.js';

const dir = import.meta.dirname;
const reportPath = resolve(dir, 'test-rebuild-report.json');
const statePath = resolve(dir, 'test-rebuild-state.json');
const lockPath = `${statePath}.lock`;
const token = 'github_pat_TEST_ONLY';
const report = (hasChanges: boolean) => ({
  hasChanges,
  totalCreated: hasChanges ? 1 : 0,
  totalUpdated: 0,
  totalErrors: 0,
  changedSources: hasChanges ? ['x'] : [],
});
const readState = () => JSON.parse(readFileSync(statePath, 'utf-8'));
const writeState = (state: object) =>
  writeFileSync(statePath, JSON.stringify(state));
const dispatchOk = () => vi.fn().mockResolvedValue({ ok: true, status: 204 });

afterEach(() => {
  for (const path of [reportPath, statePath, lockPath]) {
    rmSync(path, { force: true });
  }
});

describe('shouldTriggerRebuild', () => {
  const now = new Date('2026-11-10T10:00:00Z');
  it('does nothing without a pending request', () => {
    expect(shouldTriggerRebuild(false, null, now)).toBe('no_changes');
    expect(
      shouldTriggerRebuild(false, new Date('2026-11-10T09:00:00Z'), now),
    ).toBe('no_changes');
  });
  it('triggers a pending request when nothing was triggered recently', () => {
    expect(shouldTriggerRebuild(true, null, now)).toBe('triggered');
    expect(
      shouldTriggerRebuild(true, new Date('2026-11-10T09:00:00Z'), now),
    ).toBe('triggered');
  });
  it('throttles while the last trigger is younger than the minimum interval', () => {
    expect(
      shouldTriggerRebuild(true, new Date('2026-11-10T09:50:00Z'), now),
    ).toBe('throttled');
  });
  it('triggers exactly at the minimum interval', () => {
    expect(
      shouldTriggerRebuild(true, new Date('2026-11-10T09:40:00Z'), now),
    ).toBe('triggered');
  });
});

describe('triggerSiteRebuild', () => {
  const dispatchUrl =
    'https://api.github.com/repos/MathRobin/elupedia/actions/workflows/rebuild-site.yml/dispatches';

  it('dispatches rebuild-site.yml on main and records the time', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const fetchFn = dispatchOk();
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn,
      stateFile: statePath,
      now: new Date('2026-11-10T10:00:00Z'),
      runId: null,
    });
    expect(outcome).toBe('triggered');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(dispatchUrl);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${token}`);
    expect(JSON.parse(init.body)).toEqual({ ref: 'main' });
    expect(readState()).toEqual({
      lastTriggeredAt: '2026-11-10T10:00:00.000Z',
    });
    expect(existsSync(lockPath)).toBe(false);
  });

  it('does not call GitHub and writes no state without changes', async () => {
    writeFileSync(reportPath, JSON.stringify(report(false)));
    const fetchFn = dispatchOk();
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath, '/absent/report.json'],
        token,
        fetchFn,
        stateFile: statePath,
        runId: null,
      }),
    ).toBe('no_changes');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(existsSync(statePath)).toBe(false);
  });

  it('keeps the request pending without a token, and never throws', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const now = new Date('2026-11-10T10:00:00Z');
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token: undefined,
        stateFile: statePath,
        now,
        runId: null,
      }),
    ).toBe('no_token');
    expect(readState()).toEqual({ pendingSince: now.toISOString() });
  });

  it('keeps the request pending when the network fails, and never throws', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const now = new Date('2026-11-10T10:00:00Z');
    const failing = vi.fn().mockRejectedValue(new Error('fetch failed'));
    expect(
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token,
        fetchFn: failing as unknown as typeof fetch,
        stateFile: statePath,
        now,
        runId: null,
      }),
    ).toBe('failed');
    expect(readState()).toEqual({ pendingSince: now.toISOString() });
  });

  it.each([401, 403, 404, 422])(
    'returns failed on a %i answer from GitHub, keeps the request, without logging the token',
    async (status) => {
      const { logger } = await import('../logger.js');
      vi.mocked(logger.error).mockClear();
      writeFileSync(reportPath, JSON.stringify(report(true)));
      const refused = vi.fn().mockResolvedValue({ ok: false, status });
      expect(
        await triggerSiteRebuild({
          reportFiles: [reportPath],
          token,
          fetchFn: refused as unknown as typeof fetch,
          stateFile: statePath,
          runId: null,
        }),
      ).toBe('failed');
      expect(readState()).toHaveProperty('pendingSince');
      expect(readState()).not.toHaveProperty('lastTriggeredAt');
      const errors = JSON.stringify(vi.mocked(logger.error).mock.calls);
      expect(errors).toContain(String(status));
      expect(errors).not.toContain(token);
    },
  );

  it('never logs the token, on success or failure', async () => {
    const { logger } = await import('../logger.js');
    const logged = () =>
      JSON.stringify(
        [logger.info, logger.warn, logger.error].map(
          (fn) => vi.mocked(fn).mock.calls,
        ),
      );
    writeFileSync(reportPath, JSON.stringify(report(true)));
    vi.mocked(logger.info).mockClear();
    vi.mocked(logger.warn).mockClear();
    vi.mocked(logger.error).mockClear();
    await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: dispatchOk(),
      stateFile: statePath,
      runId: null,
    });
    expect(logged()).not.toContain(token);
    rmSync(statePath, { force: true });
    const refused = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: refused as unknown as typeof fetch,
      stateFile: statePath,
      runId: null,
    });
    expect(logged()).not.toContain(token);
  });
});

describe('demande trop rapprochée (#764)', () => {
  const recent = '2026-11-10T09:50:00Z';

  it('keeps a throttled request pending instead of dropping it', async () => {
    writeState({ lastTriggeredAt: recent });
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const fetchFn = dispatchOk();
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn,
      stateFile: statePath,
      now: new Date('2026-11-10T10:00:00Z'),
      runId: null,
    });
    expect(outcome).toBe('throttled');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(readState()).toEqual({
      lastTriggeredAt: recent,
      pendingSince: '2026-11-10T10:00:00.000Z',
    });
  });

  it('runs the pending request once the interval has passed', async () => {
    writeState({
      lastTriggeredAt: recent,
      pendingSince: '2026-11-10T10:00:00.000Z',
    });
    const fetchFn = dispatchOk();
    const outcome = await flushPendingRebuild({
      token,
      fetchFn,
      stateFile: statePath,
      now: new Date('2026-11-10T10:15:00Z'),
    });
    expect(outcome).toBe('triggered');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(readState()).toEqual({
      lastTriggeredAt: '2026-11-10T10:15:00.000Z',
    });
  });

  it('keeps waiting during the interval, without calling GitHub', async () => {
    writeState({
      lastTriggeredAt: recent,
      pendingSince: '2026-11-10T09:55:00.000Z',
    });
    const fetchFn = dispatchOk();
    expect(
      await flushPendingRebuild({
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date('2026-11-10T10:05:00Z'),
      }),
    ).toBe('throttled');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(readState()).toEqual({
      lastTriggeredAt: recent,
      pendingSince: '2026-11-10T09:55:00.000Z',
    });
  });

  it('collapses several requests into a single rebuild', async () => {
    writeState({ lastTriggeredAt: recent });
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const fetchFn = dispatchOk();
    for (const minute of ['10:00', '10:03', '10:07']) {
      await triggerSiteRebuild({
        reportFiles: [reportPath],
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date(`2026-11-10T${minute}:00Z`),
        runId: null,
      });
    }
    expect(readState().pendingSince).toBe('2026-11-10T10:00:00.000Z');
    expect(fetchFn).not.toHaveBeenCalled();
    await flushPendingRebuild({
      token,
      fetchFn,
      stateFile: statePath,
      now: new Date('2026-11-10T10:20:00Z'),
    });
    await flushPendingRebuild({
      token,
      fetchFn,
      stateFile: statePath,
      now: new Date('2026-11-10T10:30:00Z'),
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does nothing when no request is pending', async () => {
    const fetchFn = dispatchOk();
    expect(
      await flushPendingRebuild({
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date('2026-11-10T10:00:00Z'),
      }),
    ).toBe('no_changes');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(existsSync(statePath)).toBe(false);
  });

  it('keeps the pending request after a failed dispatch, then retries it', async () => {
    writeState({
      lastTriggeredAt: '2026-11-10T09:00:00Z',
      pendingSince: '2026-11-10T09:30:00.000Z',
    });
    const refused = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    expect(
      await flushPendingRebuild({
        token,
        fetchFn: refused as unknown as typeof fetch,
        stateFile: statePath,
        now: new Date('2026-11-10T10:00:00Z'),
      }),
    ).toBe('failed');
    expect(readState()).toEqual({
      lastTriggeredAt: '2026-11-10T09:00:00Z',
      pendingSince: '2026-11-10T09:30:00.000Z',
    });
    const fetchFn = dispatchOk();
    expect(
      await flushPendingRebuild({
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date('2026-11-10T10:10:00Z'),
      }),
    ).toBe('triggered');
    expect(readState()).toEqual({
      lastTriggeredAt: '2026-11-10T10:10:00.000Z',
    });
  });

  it('survives a restart: a state file written earlier is enough to run the request', async () => {
    // Simule un redémarrage : l'état vient du disque, aucun objet en mémoire.
    writeState({
      lastTriggeredAt: recent,
      pendingSince: '2026-11-10T09:55:00.000Z',
    });
    const fetchFn = dispatchOk();
    expect(
      await flushPendingRebuild({
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date('2026-11-10T10:30:00Z'),
      }),
    ).toBe('triggered');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('ignores a pending request recorded in a corrupted state file', async () => {
    writeFileSync(statePath, '{pas du json');
    const fetchFn = dispatchOk();
    expect(
      await flushPendingRebuild({
        token,
        fetchFn,
        stateFile: statePath,
        now: new Date('2026-11-10T10:00:00Z'),
      }),
    ).toBe('no_changes');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('triggerSiteRebuild, rapports d un autre run (#763)', () => {
  const dispatchFetch = () => dispatchOk();

  it('ignores a report written by another DAG run', async () => {
    writeFileSync(
      reportPath,
      JSON.stringify({ ...report(true), runId: 'ANCIEN_RUN' }),
    );
    const fetchFn = dispatchFetch();
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn,
      stateFile: statePath,
      runId: 'RUN_COURANT',
    });
    expect(outcome).toBe('no_changes');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('ignores a report without runId when a run is known', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: dispatchFetch(),
      stateFile: statePath,
      runId: 'RUN_COURANT',
    });
    expect(outcome).toBe('no_changes');
  });

  it('accepts the report of the current run', async () => {
    writeFileSync(
      reportPath,
      JSON.stringify({ ...report(true), runId: 'RUN_COURANT' }),
    );
    const fetchFn = dispatchFetch();
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn,
      stateFile: statePath,
      runId: 'RUN_COURANT',
    });
    expect(outcome).toBe('triggered');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('accepts any report outside Dagu (no run id)', async () => {
    writeFileSync(reportPath, JSON.stringify(report(true)));
    const outcome = await triggerSiteRebuild({
      reportFiles: [reportPath],
      token,
      fetchFn: dispatchFetch(),
      stateFile: statePath,
      runId: null,
    });
    expect(outcome).toBe('triggered');
  });
});
