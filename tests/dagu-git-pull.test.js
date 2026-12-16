/**
 * Tests de scripts/dagu-git-pull.sh (ticket #490, option A) sur des dépôts temporaires :
 * un « origin » bare, un « work » qui pousse, et un « checkout » qui joue le rôle de
 * /usr/airporting/elupedia. Aucun test ne touche au vrai checkout de Dagu.
 * Garde aussi l'alignement : chaque dagu-dags/*.yaml appelle ce script pour git-pull.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const script = resolve(root, 'scripts/dagu-git-pull.sh');

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf-8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} : ${r.stderr}`);
  return r.stdout.trim();
}

function runScript(checkout, lock) {
  const r = spawnSync('bash', [script], {
    cwd: checkout,
    env: { ...gitEnv, ELUPEDIA_GIT_PULL_LOCK: lock },
    encoding: 'utf-8',
  });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

describe('scripts/dagu-git-pull.sh (#490)', () => {
  let tmp;
  let origin;
  let work;
  let checkout;
  let lock;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'git-pull-test-'));
    origin = join(tmp, 'origin.git');
    work = join(tmp, 'work');
    checkout = join(tmp, 'checkout');
    lock = join(tmp, 'lock');
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
    git(tmp, 'init', '-q', '-b', 'main', work);
    mkdirSync(join(work, 'packages/admin'), { recursive: true });
    writeFileSync(join(work, 'packages/admin/AGENTS.md'), 'v1\n');
    writeFileSync(join(work, 'a.txt'), 'a1\n');
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'init');
    git(work, 'remote', 'add', 'origin', origin);
    git(work, 'push', '-q', 'origin', 'main');
    git(tmp, 'clone', '-q', origin, checkout);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  function advance(file, content) {
    mkdirSync(join(work, file, '..'), { recursive: true });
    writeFileSync(join(work, file), content);
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', `avance ${file}`);
    git(work, 'push', '-q', 'origin', 'main');
  }

  const originMain = () => git(origin, 'rev-parse', 'main');
  const headOf = (dir) => git(dir, 'rev-parse', 'HEAD');
  const read = (rel) => readFileSync(join(checkout, rel), 'utf-8');

  it('avance en fast-forward quand le checkout est propre', () => {
    advance('a.txt', 'a2\n');
    const r = runScript(checkout, lock);
    expect(r.status).toBe(0);
    expect(headOf(checkout)).toBe(originMain());
  });

  it('restaure un fichier modifié à l’identique d’origin/main', () => {
    advance('packages/admin/AGENTS.md', 'v2\n');
    writeFileSync(join(checkout, 'packages/admin/AGENTS.md'), 'v2\n');
    const r = runScript(checkout, lock);
    expect(r.status).toBe(0);
    expect(read('packages/admin/AGENTS.md')).toBe('v2\n');
    expect(headOf(checkout)).toBe(originMain());
  });

  it('arrête le DAG et nomme le fichier quand la modification diffère', () => {
    advance('packages/admin/AGENTS.md', 'v2\n');
    writeFileSync(join(checkout, 'packages/admin/AGENTS.md'), 'local\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('packages/admin/AGENTS.md');
    expect(read('packages/admin/AGENTS.md')).toBe('local\n');
  });

  it('ne restaure rien si un autre fichier bloque (aucun changement partiel)', () => {
    advance('a.txt', 'a2\n');
    advance('packages/admin/AGENTS.md', 'v2\n');
    writeFileSync(join(checkout, 'a.txt'), 'a2\n');
    writeFileSync(join(checkout, 'packages/admin/AGENTS.md'), 'local\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('packages/admin/AGENTS.md');
    expect(r.output).not.toMatch(/^ {2}a\.txt$/m);
    expect(read('a.txt')).toBe('a2\n');
  });

  it('refuse un checkout hors main', () => {
    git(checkout, 'switch', '-q', '-c', 'feat/x');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('main');
  });

  it('refuse un historique divergent sans rien réécrire', () => {
    advance('a.txt', 'a2\n');
    writeFileSync(join(checkout, 'local.txt'), 'local\n');
    git(checkout, 'add', 'local.txt');
    git(checkout, 'commit', '-q', '-m', 'local');
    const before = headOf(checkout);
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('divergent');
    expect(headOf(checkout)).toBe(before);
  });
});

describe('DAGs Dagu (#490)', () => {
  it('chaque DAG appelle le script partagé pour git-pull', () => {
    const dir = join(root, 'dagu-dags');
    const files = readdirSync(dir).filter((f) => f.endsWith('.yaml'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const content = readFileSync(join(dir, f), 'utf-8');
      expect(content, f).toContain('command: bash scripts/dagu-git-pull.sh');
      expect(content, f).not.toContain('git merge --ff-only');
    }
  });
});
