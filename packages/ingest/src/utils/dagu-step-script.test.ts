/**
 * Tests de scripts/dagu-step.sh (#763) : le wrapper rend le code de la
 * commande, note « nom code » dans le dossier de suivi du run, et le verdict
 * (utils/dagu-steps.ts) lit ce même fichier. Lancé avec un dossier temporaire
 * (DAGU_STEPS_DIR) et un DAG_RUN_ID de test.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { failingSteps, readStepRecords, stepsFileFor } from './dagu-steps.js';

const wrapper = resolve(
  import.meta.dirname,
  '../../../../scripts/dagu-step.sh',
);
let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** Lance le wrapper dans un dossier de suivi commun au test. */
function run(
  steps: string,
  args: string[],
  runId: string | undefined,
): number | null {
  const env: NodeJS.ProcessEnv = { ...process.env, DAGU_STEPS_DIR: steps };
  delete env.DAG_RUN_ID;
  if (runId !== undefined) env.DAG_RUN_ID = runId;
  return spawnSync('bash', [wrapper, ...args], { env, encoding: 'utf-8' })
    .status;
}

function stepsDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'dagu-step-script-'));
  return dir;
}

describe('scripts/dagu-step.sh', () => {
  it('returns the exit code of the wrapped command and records it', () => {
    const steps = stepsDir();
    expect(run(steps, ['etape-ok', 'true'], 'RUN_A')).toBe(0);
    expect(readFileSync(join(steps, 'RUN_A'), 'utf-8')).toBe('etape-ok 0\n');
  });

  it('propagates a failure and records its code', () => {
    const steps = stepsDir();
    expect(run(steps, ['etape-ko', 'sh', '-c', 'exit 3'], 'RUN_B')).toBe(3);
    expect(readStepRecords(join(steps, 'RUN_B'))?.get('etape-ko')).toBe(3);
  });

  it('keys the record on the manual run when DAG_RUN_ID is unset', () => {
    const steps = stepsDir();
    run(steps, ['seul', 'true'], undefined);
    expect(existsSync(join(steps, 'manuel'))).toBe(true);
  });

  it('is read back by the verdict rules: a failed step is listed', () => {
    const steps = stepsDir();
    run(steps, ['ingest-a', 'false'], 'RUN_C');
    run(steps, ['ingest-b', 'true'], 'RUN_C');
    const records = readStepRecords(stepsFileFor('RUN_C', steps));
    expect(failingSteps(['ingest-a', 'ingest-b'], records)).toEqual([
      'ingest-a',
    ]);
  });

  it('refuses a call without a command', () => {
    expect(run(stepsDir(), ['seulement-un-nom'], 'RUN_D')).toBe(2);
  });
});
