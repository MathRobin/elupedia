/** Tests de utils/rebuild-state.ts (#764) : lecture tolérante, écriture atomique, verrou et péremption. */
import { describe, it, expect, afterEach } from 'vitest';
import {
  existsSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import {
  RebuildLockTimeoutError,
  readRebuildState,
  withRebuildLock,
  writeRebuildState,
} from './rebuild-state.js';

const dir = import.meta.dirname;
const stateFile = resolve(dir, 'test-rebuild-state-lock.json');
const lockFile = `${stateFile}.lock`;

afterEach(() => {
  rmSync(stateFile, { force: true });
  rmSync(lockFile, { force: true });
  for (const name of readdirSync(dir)) {
    if (
      name.startsWith('test-rebuild-state-lock.json.') &&
      name.endsWith('.tmp')
    ) {
      rmSync(resolve(dir, name), { force: true });
    }
  }
});

describe('readRebuildState', () => {
  it('returns an empty state when the file is missing', () => {
    expect(readRebuildState(stateFile)).toEqual({});
  });

  it('returns an empty state when the file is not JSON', () => {
    writeFileSync(stateFile, 'pas du json');
    expect(readRebuildState(stateFile)).toEqual({});
  });

  it('drops invalid dates and keeps valid ones', () => {
    writeFileSync(
      stateFile,
      JSON.stringify({
        lastTriggeredAt: 'pas une date',
        pendingSince: '2026-11-10T10:00:00.000Z',
      }),
    );
    expect(readRebuildState(stateFile)).toEqual({
      pendingSince: '2026-11-10T10:00:00.000Z',
    });
  });
});

describe('writeRebuildState', () => {
  it('writes the state and leaves no temporary file behind', () => {
    writeRebuildState(stateFile, { pendingSince: '2026-11-10T10:00:00.000Z' });
    expect(readRebuildState(stateFile)).toEqual({
      pendingSince: '2026-11-10T10:00:00.000Z',
    });
    const leftovers = readdirSync(dir).filter(
      (name) =>
        name.startsWith('test-rebuild-state-lock.json.') &&
        name.endsWith('.tmp'),
    );
    expect(leftovers).toEqual([]);
  });
});

describe('withRebuildLock', () => {
  it('runs the callbacks one after the other', async () => {
    const events: string[] = [];
    const slow = (label: string) =>
      withRebuildLock(stateFile, async () => {
        events.push(`start ${label}`);
        await new Promise((resolve) => setTimeout(resolve, 30));
        events.push(`end ${label}`);
      });
    await Promise.all([slow('a'), slow('b')]);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b']);
    expect(existsSync(lockFile)).toBe(false);
  });

  it('releases the lock when the callback fails', async () => {
    await expect(
      withRebuildLock(stateFile, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(existsSync(lockFile)).toBe(false);
    await expect(withRebuildLock(stateFile, async () => 'ok')).resolves.toBe(
      'ok',
    );
  });

  it('removes a stale lock left by a dead process', async () => {
    writeFileSync(lockFile, '');
    const old = new Date(Date.now() - 60 * 60_000);
    utimesSync(lockFile, old, old);
    await expect(
      withRebuildLock(stateFile, async () => 'repris'),
    ).resolves.toBe('repris');
    expect(existsSync(lockFile)).toBe(false);
  });

  it('gives up with a timeout error when a fresh lock is held too long', async () => {
    writeFileSync(lockFile, '');
    await expect(
      withRebuildLock(stateFile, async () => 'jamais', {
        waitMs: 300,
        staleMs: 60_000,
      }),
    ).rejects.toBeInstanceOf(RebuildLockTimeoutError);
    // Le verrou d'un autre processus n'est pas retiré.
    expect(existsSync(lockFile)).toBe(true);
  });
});
