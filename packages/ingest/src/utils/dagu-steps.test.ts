/**
 * Tests de utils/dagu-steps.ts : fichier de suivi des étapes d'un DAG-run,
 * lecture des codes, décision « étape en échec » et purge des fichiers
 * orphelins. Fichiers temporaires dans un dossier créé pour le test, supprimé
 * après chaque test.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  existsSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MANUAL_RUN_KEY,
  currentDagRunId,
  failingSteps,
  readStepRecords,
  purgeStaleStepsFiles,
  runKey,
  stepsFileFor,
} from './dagu-steps.js';

let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'dagu-steps-'));
  return dir;
}

describe('currentDagRunId', () => {
  it('reads DAG_RUN_ID and returns null outside Dagu', () => {
    expect(currentDagRunId({ DAG_RUN_ID: 'ABC123' })).toBe('ABC123');
    expect(currentDagRunId({ DAG_RUN_ID: '  ' })).toBeNull();
    expect(currentDagRunId({})).toBeNull();
  });
});

describe('runKey et stepsFileFor', () => {
  it('keeps Dagu run ids as they are', () => {
    expect(runKey('035OuOT7OndZ4Bw3YVYGXv')).toBe('035OuOT7OndZ4Bw3YVYGXv');
  });

  it('never lets a run id leave the steps directory', () => {
    expect(runKey('../etc/x y')).toBe('___etc_x_y');
    expect(stepsFileFor('../../x', '/base')).toBe('/base/______x');
  });

  it('uses the manual key outside Dagu', () => {
    expect(runKey(null)).toBe(MANUAL_RUN_KEY);
    expect(stepsFileFor(null, '/base')).toBe(`/base/${MANUAL_RUN_KEY}`);
  });
});

describe('readStepRecords', () => {
  it('returns null when no record file exists', () => {
    expect(readStepRecords(join(tempDir(), 'absent'))).toBeNull();
  });

  it('reads « nom code » lines, the last write winning, and ignores malformed lines', () => {
    const file = join(tempDir(), 'run');
    writeFileSync(
      file,
      'ingestion-senat 1\nbruit sans code\nseats 0\ningestion-senat 0\n\n',
    );
    const records = readStepRecords(file);
    expect(records?.get('ingestion-senat')).toBe(0);
    expect(records?.get('seats')).toBe(0);
    expect(records?.has('bruit')).toBe(false);
  });
});

describe('failingSteps', () => {
  it('returns nothing when every expected step recorded 0', () => {
    const records = new Map([
      ['a', 0],
      ['b', 0],
    ]);
    expect(failingSteps(['a', 'b'], records)).toEqual([]);
  });

  it('flags a step with a non-zero code', () => {
    const records = new Map([
      ['a', 0],
      ['b', 2],
    ]);
    expect(failingSteps(['a', 'b'], records)).toEqual(['b']);
  });

  it('flags a step that never recorded a code (crash before the wrapper wrote)', () => {
    const records = new Map([['a', 0]]);
    expect(failingSteps(['a', 'b'], records)).toEqual(['b']);
  });

  it('flags every expected step when there is no record file at all', () => {
    expect(failingSteps(['a', 'b'], null)).toEqual(['a', 'b']);
  });

  it('ignores records of steps that were not expected', () => {
    const records = new Map([
      ['a', 0],
      ['autre', 1],
    ]);
    expect(failingSteps(['a'], records)).toEqual([]);
  });
});

describe('purgeStaleStepsFiles', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.parse('2027-01-10T12:00:00Z');

  /** Écrit un fichier de suivi daté de `ageDays` jours. */
  function file(dirPath: string, name: string, ageDays: number): string {
    const path = join(dirPath, name);
    writeFileSync(path, 'a 0\n');
    const when = new Date(now - ageDays * DAY);
    utimesSync(path, when, when);
    return path;
  }

  it('removes only the files older than 7 days', () => {
    const steps = tempDir();
    const old = file(steps, 'RUN_OLD', 8);
    const recent = file(steps, 'RUN_RECENT', 2);
    expect(purgeStaleStepsFiles(steps, now)).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it('leaves subdirectories and names that are not run keys alone', () => {
    const steps = tempDir();
    mkdirSync(join(steps, 'sous-dossier'));
    const odd = file(steps, 'nom.avec.point', 30);
    const sub = join(steps, 'sous-dossier');
    utimesSync(sub, new Date(now - 30 * DAY), new Date(now - 30 * DAY));
    expect(purgeStaleStepsFiles(steps, now)).toBe(0);
    expect(existsSync(odd)).toBe(true);
    expect(existsSync(sub)).toBe(true);
  });

  it('tolerates a missing directory', () => {
    expect(purgeStaleStepsFiles(join(tempDir(), 'absent'), now)).toBe(0);
  });

  it('keeps a record file after it is read, so a Dagu retry finds it', () => {
    const steps = tempDir();
    const path = file(steps, 'RUN_RETRY', 0);
    readStepRecords(path);
    expect(existsSync(path)).toBe(true);
  });
});
