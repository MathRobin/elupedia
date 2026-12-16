/**
 * Tests de scripts/dagu-git-pull.sh (ticket #490, option A) sur des dépôts temporaires :
 * un « origin » bare, un « work » qui pousse, et un « checkout » qui joue le rôle de
 * /usr/airporting/elupedia. Aucun test ne touche au vrai checkout de Dagu.
 * Indépendant de la config git de l'utilisateur (GIT_CONFIG_GLOBAL=/dev/null, pas de
 * signature). Les tests de verrou sont sautés si `flock` est absent.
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
  renameSync,
  unlinkSync,
  chmodSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const script = resolve(root, 'scripts/dagu-git-pull.sh');

// Environnement isolé : pas de config globale/système, pas de GIT_DIR hérité d'un hook.
const gitEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};
delete gitEnv.GIT_DIR;
delete gitEnv.GIT_WORK_TREE;
delete gitEnv.GIT_INDEX_FILE;

const hasFlock =
  spawnSync('sh', ['-c', 'command -v flock'], { encoding: 'utf-8' }).status ===
  0;

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    env: gitEnv,
    encoding: 'utf-8',
  });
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

// Fichiers listés par le script : lignes « <fichier> : <motif> » sous le message d'erreur.
function listedFiles(output) {
  return output
    .split('\n')
    .map((l) => l.match(/^ {2}(.+?) : /))
    .filter(Boolean)
    .map((m) => m[1]);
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

  it('arrête le DAG et nomme le fichier quand le contenu diffère', () => {
    advance('packages/admin/AGENTS.md', 'v2\n');
    writeFileSync(join(checkout, 'packages/admin/AGENTS.md'), 'local\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output)).toEqual(['packages/admin/AGENTS.md']);
    expect(r.output).toContain('contenu différent');
    expect(read('packages/admin/AGENTS.md')).toBe('local\n');
  });

  it('ne restaure rien si un autre fichier bloque (aucun changement partiel)', () => {
    advance('a.txt', 'a2\n');
    advance('packages/admin/AGENTS.md', 'v2\n');
    writeFileSync(join(checkout, 'a.txt'), 'a2\n');
    writeFileSync(join(checkout, 'packages/admin/AGENTS.md'), 'local\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output)).toEqual(['packages/admin/AGENTS.md']);
    expect(read('a.txt')).toBe('a2\n');
    expect(headOf(checkout)).not.toBe(originMain());
  });

  it('restaure un fichier staged identique à origin/main', () => {
    advance('a.txt', 'a2\n');
    writeFileSync(join(checkout, 'a.txt'), 'a2\n');
    git(checkout, 'add', 'a.txt');
    const r = runScript(checkout, lock);
    expect(r.status).toBe(0);
    expect(headOf(checkout)).toBe(originMain());
    expect(git(checkout, 'diff', '--cached', '--name-only')).toBe('');
  });

  it('refuse un fichier staged différent d’origin/main, même si l’arbre est identique', () => {
    advance('a.txt', 'a2\n');
    writeFileSync(join(checkout, 'a.txt'), 'x\n');
    git(checkout, 'add', 'a.txt');
    writeFileSync(join(checkout, 'a.txt'), 'a2\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output)).toEqual(['a.txt']);
    expect(git(checkout, 'diff', '--cached', '--name-only')).toBe('a.txt');
  });

  it('nomme les deux chemins d’un renommage local', () => {
    renameSync(join(checkout, 'a.txt'), join(checkout, 'b.txt'));
    git(checkout, 'add', '-A');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output).sort()).toEqual(['a.txt', 'b.txt']);
    expect(readFileSync(join(checkout, 'b.txt'), 'utf-8')).toBe('a1\n');
  });

  it('signale un fichier suivi supprimé localement sans le restaurer', () => {
    unlinkSync(join(checkout, 'a.txt'));
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output)).toEqual(['a.txt']);
    expect(r.output).toContain('supprimé localement');
    expect(() => readFileSync(join(checkout, 'a.txt'))).toThrow();
  });

  it('distingue un changement de mode seul d’un changement de contenu', () => {
    chmodSync(join(checkout, 'a.txt'), 0o755);
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(listedFiles(r.output)).toEqual(['a.txt']);
    expect(r.output).toContain('mode seul modifié');
  });

  it('nomme le fichier non suivi qui bloque le fast-forward', () => {
    advance('new.txt', 'n\n');
    writeFileSync(join(checkout, 'new.txt'), 'local\n');
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toMatch(/Fichiers non suivis qui bloquent[^\n]*new\.txt/);
    expect(read('new.txt')).toBe('local\n');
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

  it('refuse un HEAD en avance sur origin/main, sans rien réécrire', () => {
    writeFileSync(join(checkout, 'local.txt'), 'local\n');
    git(checkout, 'add', 'local.txt');
    git(checkout, 'commit', '-q', '-m', 'local');
    const before = headOf(checkout);
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('en avance de 1 commit');
    expect(headOf(checkout)).toBe(before);
  });

  it('garde le message de git quand le fetch échoue', () => {
    git(checkout, 'remote', 'set-url', 'origin', join(tmp, 'absent.git'));
    const r = runScript(checkout, lock);
    expect(r.status).not.toBe(0);
    expect(r.output).toContain('fetch de origin/main impossible');
    expect(r.output).toMatch(/fatal/i);
  });

  it.skipIf(!hasFlock)('attend le verrou tenu par un autre DAG', () => {
    // Un autre processus tient le verrou une seconde ; le script doit attendre, puis réussir.
    advance('a.txt', 'a2\n');
    const holder = `flock '${lock}' sleep 1 & sleep 0.2; exec bash '${script}'`;
    const started = Date.now();
    const r = spawnSync('sh', ['-c', holder], {
      cwd: checkout,
      env: { ...gitEnv, ELUPEDIA_GIT_PULL_LOCK: lock },
      encoding: 'utf-8',
    });
    expect(r.status).toBe(0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect(headOf(checkout)).toBe(originMain());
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
