/** Tests de utils/rebuild-state.ts (#764) : lecture tolérante, écriture atomique, verrou, péremption et processus concurrents. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { spawn } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from '../logger.js';
import {
  RebuildLockTimeoutError,
  readRebuildState,
  withRebuildLock,
  writeRebuildState,
} from './rebuild-state.js';

const dir = import.meta.dirname;
const stateFile = resolve(dir, 'test-rebuild-state-lock.json');
const lockFile = `${stateFile}.lock`;
const reapFile = `${lockFile}.reap`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ageFile = (file: string, ms: number) => {
  const old = new Date(Date.now() - ms);
  utimesSync(file, old, old);
};

afterEach(() => {
  rmSync(stateFile, { force: true });
  rmSync(lockFile, { force: true });
  rmSync(reapFile, { force: true });
  vi.mocked(logger.warn).mockClear();
  for (const name of readdirSync(dir)) {
    if (
      name.startsWith('test-rebuild-state-lock.json.') &&
      (name.endsWith('.tmp') || name.endsWith('.aside'))
    ) {
      rmSync(resolve(dir, name), { force: true });
    }
  }
});

describe('readRebuildState', () => {
  it('returns an empty state when the file is missing, without a warning', () => {
    expect(readRebuildState(stateFile)).toEqual({});
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('warns in the log and returns an empty state when the file is not JSON', () => {
    writeFileSync(stateFile, 'pas du json');
    expect(readRebuildState(stateFile)).toEqual({});
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("fichier d'état illisible"),
    );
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
        await sleep(30);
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
    writeFileSync(lockFile, 'mort:1');
    ageFile(lockFile, 60 * 60_000);
    await expect(
      withRebuildLock(stateFile, async () => 'repris'),
    ).resolves.toBe('repris');
    expect(existsSync(lockFile)).toBe(false);
    expect(existsSync(reapFile)).toBe(false);
  });

  it('recovers when the reaper died holding the .reap lock (#764 revue 2)', async () => {
    writeFileSync(lockFile, 'mort:1');
    ageFile(lockFile, 60 * 60_000);
    writeFileSync(reapFile, 'mort-reaper:1');
    ageFile(reapFile, 60_000);
    await expect(
      withRebuildLock(stateFile, async () => 'repris'),
    ).resolves.toBe('repris');
    expect(existsSync(lockFile)).toBe(false);
    expect(existsSync(reapFile)).toBe(false);
  });

  it('gives up with a timeout error when a fresh lock is held too long', async () => {
    writeFileSync(lockFile, 'autre:1');
    await expect(
      withRebuildLock(stateFile, async () => 'jamais', {
        waitMs: 300,
        staleMs: 60_000,
      }),
    ).rejects.toBeInstanceOf(RebuildLockTimeoutError);
    // Le verrou d'un autre processus n'est pas retiré.
    expect(readFileSync(lockFile, 'utf-8')).toBe('autre:1');
  });

  it('a holder whose lock was reaped does not remove its successor lock (#764 relecture)', async () => {
    const opts = { waitMs: 5000, staleMs: 200 };
    let releaseA!: () => void;
    const gateA = new Promise<void>((resolve) => (releaseA = resolve));
    const a = withRebuildLock(
      stateFile,
      async () => {
        await gateA;
      },
      opts,
    );
    // A tient le verrou, puis devient périmé (processus lent).
    ageFile(lockFile, 1000);

    const events: string[] = [];
    let releaseB!: () => void;
    const gateB = new Promise<void>((resolve) => (releaseB = resolve));
    const b = withRebuildLock(
      stateFile,
      async () => {
        events.push('B in');
        await gateB;
        events.push('B out');
      },
      opts,
    );
    while (!events.includes('B in')) await sleep(10);

    const ownerB = readFileSync(lockFile, 'utf-8');
    releaseA();
    await a;
    // A sort : le verrou de B doit rester en place.
    expect(readFileSync(lockFile, 'utf-8')).toBe(ownerB);

    // Un troisième processus ne doit pas entrer pendant que B tient le verrou.
    await expect(
      withRebuildLock(stateFile, async () => 'intrus', {
        waitMs: 300,
        staleMs: 60_000,
      }),
    ).rejects.toBeInstanceOf(RebuildLockTimeoutError);

    releaseB();
    await b;
    expect(events).toEqual(['B in', 'B out']);
    expect(existsSync(lockFile)).toBe(false);
  });
});

/** Lance N processus qui entrent chacun une fois dans la section protégée. */
function runProcesses(count: number, log: string): Promise<number[]> {
  const moduleUrl = pathToFileURL(resolve(dir, 'rebuild-state.ts')).href;
  const code = `
    const { appendFileSync } = await import('node:fs');
    const { withRebuildLock } = await import(${JSON.stringify(moduleUrl)});
    await withRebuildLock(${JSON.stringify(stateFile)}, async () => {
      appendFileSync(${JSON.stringify(log)}, 'enter ' + process.pid + '\\n');
      await new Promise((r) => setTimeout(r, 30));
      appendFileSync(${JSON.stringify(log)}, 'exit ' + process.pid + '\\n');
    }, { waitMs: 60000 });
  `;
  return Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<number>((resolve, reject) => {
          const child = spawn(
            process.execPath,
            ['--import', 'tsx', '--input-type=module', '-e', code],
            { stdio: ['ignore', 'ignore', 'pipe'] },
          );
          let stderr = '';
          child.stderr.on('data', (chunk) => (stderr += chunk));
          child.on('error', reject);
          child.on('exit', (status) => {
            if (status === 0) resolve(0);
            else
              reject(new Error(`processus en échec (${status}) : ${stderr}`));
          });
        }),
    ),
  );
}

describe('withRebuildLock, vrais processus concurrents (#764)', () => {
  it('six processus entrent un par un, aussi quand le verrou est périmé au départ', async () => {
    const log = resolve(dir, 'test-rebuild-state-lock.json.log');
    writeFileSync(lockFile, 'mort:1');
    ageFile(lockFile, 60 * 60_000);
    try {
      await runProcesses(6, log);
      const lines = readFileSync(log, 'utf-8').trim().split('\n');
      expect(lines).toHaveLength(12);
      // Alternance stricte : « enter » puis « exit » du même processus, sans recouvrement.
      for (let i = 0; i < lines.length; i += 2) {
        const [enter, enterPid] = lines[i].split(' ');
        const [exit, exitPid] = lines[i + 1].split(' ');
        expect(enter).toBe('enter');
        expect(exit).toBe('exit');
        expect(exitPid).toBe(enterPid);
      }
      expect(existsSync(lockFile)).toBe(false);
    } finally {
      rmSync(log, { force: true });
    }
  }, 90_000);
});
