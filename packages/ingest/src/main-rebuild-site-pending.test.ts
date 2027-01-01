/**
 * Tests de la CLI rebuild:site:pending (#764) : codes de sortie (#763) et
 * fichier d'état illisible signalé dans le journal. Lancée en processus avec un
 * dossier de travail temporaire, pour que le fichier d'état soit le sien. Aucun
 * jeton, donc aucun appel réseau.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pendingExitCode } from './utils/deploy-hook.js';

const mainFile = resolve(import.meta.dirname, 'main-rebuild-site-pending.ts');
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Lance la CLI dans un dossier vide (état propre), sans jeton. */
function runCli(state?: string) {
  const cwd = mkdtempSync(join(import.meta.dirname, 'test-pending-cli-'));
  dirs.push(cwd);
  if (state !== undefined)
    writeFileSync(join(cwd, '.rebuild-site-state.json'), state);
  const result = spawnSync(process.execPath, ['--import', 'tsx', mainFile], {
    cwd,
    encoding: 'utf-8',
    env: { ...process.env, GITHUB_REBUILD_TOKEN: '' },
    timeout: 60_000,
  });
  const stateAfter = existsSync(join(cwd, '.rebuild-site-state.json'))
    ? readFileSync(join(cwd, '.rebuild-site-state.json'), 'utf-8')
    : undefined;
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    stateAfter,
  };
}

describe('pendingExitCode (#763 : un échec se voit dans Dagu)', () => {
  it('sort en 1 pour une demande échue qui ne peut pas partir', () => {
    expect(pendingExitCode('no_token')).toBe(1);
    expect(pendingExitCode('failed')).toBe(1);
  });
  it('sort en 0 sans demande ou pour une demande pas encore échue', () => {
    expect(pendingExitCode('no_changes')).toBe(0);
    expect(pendingExitCode('throttled')).toBe(0);
    expect(pendingExitCode('triggered')).toBe(0);
  });
});

describe('rebuild:site:pending (CLI)', () => {
  it('sans état : sort en 0, sans créer de fichier', () => {
    const run = runCli();
    expect(run.status).toBe(0);
    expect(run.stateAfter).toBeUndefined();
  }, 60_000);

  it('demande pas encore échue : sort en 0 et garde la demande', () => {
    const state = JSON.stringify({
      lastTriggeredAt: new Date().toISOString(),
      pendingSince: new Date().toISOString(),
    });
    const run = runCli(state);
    expect(run.status).toBe(0);
    expect(run.stateAfter).toBe(state);
  }, 60_000);

  it('demande échue sans jeton : sort en 1 et reste en attente', () => {
    const state = JSON.stringify({
      lastTriggeredAt: '2020-01-01T00:00:00.000Z',
      pendingSince: '2020-01-01T00:05:00.000Z',
    });
    const run = runCli(state);
    expect(run.status).toBe(1);
    expect(run.output).toContain('GITHUB_REBUILD_TOKEN absent');
    expect(JSON.parse(run.stateAfter ?? '{}').pendingSince).toBe(
      '2020-01-01T00:05:00.000Z',
    );
  }, 60_000);

  it('état illisible : avertissement dans le journal, sortie 0', () => {
    const run = runCli('{pas du json');
    expect(run.status).toBe(0);
    expect(run.output).toContain("fichier d'état illisible");
  }, 60_000);
});
