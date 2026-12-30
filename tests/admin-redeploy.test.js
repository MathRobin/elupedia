/**
 * Garde du redéploiement de l'admin local : le DAG `redeploy-admin`, le script
 * `scripts/admin-redeploy.sh`, l'unité systemd et la règle sudoers doivent rester
 * cohérents (nom du service, port, commande de redémarrage autorisée), puis exerce
 * la logique du script sur un dépôt git temporaire avec des commandes factices
 * (yarn, sudo, curl, sleep, systemctl, ss, ps, mv, et tar dans un cas) : aucun appel réseau,
 * aucun vrai service. Le second
 * bloc lance bash, git et flock (Linux), écrit dans un dossier temporaire et tue
 * un groupe de processus pour simuler un timeout du DAG.
 * Le DAG n'a pas de `schedule` : il ne part qu'au lancement manuel (validation).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { dirname, join, resolve } from 'node:path';
import { load } from 'js-yaml';

const root = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

describe('redeploy-admin', () => {
  const dag = load(read('dagu-dags/redeploy-admin.yaml'));

  it('DAG : git-pull puis build conditionnel, sans schedule (lancement manuel = validation)', () => {
    expect(dag.schedule).toBeUndefined();
    expect(dag.steps.map((s) => s.name)).toEqual([
      'git-pull',
      'enable-corepack',
      'redeploy',
    ]);
    expect(dag.steps[0].command).toBe('bash scripts/dagu-git-pull.sh');
    expect(dag.steps[2].command).toBe('bash scripts/admin-redeploy.sh');
  });

  it('le script redémarre le service que la règle sudoers autorise', () => {
    const script = read('scripts/admin-redeploy.sh');
    const sudoers = read('scripts/systemd/elupedia-admin.sudoers');
    expect(script).toContain('service="${ADMIN_SERVICE:-elupedia-admin}"');
    expect(script).toContain('sudo -n systemctl restart "$service"');
    expect(sudoers).toContain(
      'NOPASSWD: /usr/bin/systemctl restart elupedia-admin',
    );
  });

  it("l'unité sert le build de production sur le port contrôlé par le script", () => {
    const unit = read('scripts/systemd/elupedia-admin.service');
    const script = read('scripts/admin-redeploy.sh');
    expect(unit).toContain('scripts/next.mjs start --port 3001');
    expect(script).toContain('ADMIN_URL:-http://127.0.0.1:3001');
    expect(unit).not.toMatch(/next\.mjs dev/);
  });

  it("l'unité n'écoute que sur la boucle locale", () => {
    const unit = read('scripts/systemd/elupedia-admin.service');
    expect(unit).toMatch(
      /ExecStart=.*scripts\/next\.mjs start --port 3001 --hostname 127\.0\.0\.1$/m,
    );
  });

  it("l'unité pose AUTH_TRUST_HOST pour Auth.js (sinon UntrustedHost sur localhost:3001)", () => {
    const unit = read('scripts/systemd/elupedia-admin.service');
    expect(unit).toMatch(/^Environment=AUTH_TRUST_HOST=true$/m);
  });

  it("l'état du redéploiement est ignoré par git", () => {
    expect(read('.gitignore')).toContain('.admin-deploy/');
  });
});

/**
 * Logique du script : dépôt git temporaire, `yarn`, `sudo`, `curl`, `sleep`, `systemctl`,
 * `ss`, `ps` et `mv` factices placés en tête du PATH. Les appels de yarn, sudo et curl sont
 * journalisés dans calls.log (systemctl, ss, ps et mv ne le sont pas).
 * Pilotage : FAKE_YARN_FAIL=build (le build échoue), FAKE_CURL_FAIL=1 (le contrôle échoue),
 * FAKE_YARN_HANG=1 (le build ne finit pas), FAKE_YARN_BG=1 (yarn laisse un enfant en arrière-plan),
 * FAKE_ACTIVE, FAKE_MAINPID, FAKE_PORT_PID, FAKE_PORT_NONE, FAKE_PORT_EXTRA, FAKE_PORT_NOUSERS,
 * FAKE_SS_FAIL=1 (ss en erreur), FAKE_PS (contrôle du service), FAKE_PS_FAIL=1 (ps en échec),
 * FAKE_MV_FAIL=restore|all|heritee (mise en place de la sauvegarde échouée, ou renommage du
 * next-ecarte hérité en échec).
 */
describe('scripts/admin-redeploy.sh (logique)', () => {
  const script = join(root, 'scripts/admin-redeploy.sh');
  let dir, repo, bin, state;
  const realMv = execFileSync('which', ['mv'], { encoding: 'utf-8' }).trim();

  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf-8' }).trim();
  const commit = (file, content) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), content);
    git('add', '-A');
    git('commit', '-qm', `change ${file}`);
    return git('rev-parse', 'HEAD');
  };
  const run = (env = {}) => {
    try {
      const out = execFileSync('bash', [script], {
        cwd: repo,
        encoding: 'utf-8',
        stdio: 'pipe',
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          ADMIN_DEPLOY_DIR: state,
          ADMIN_HEALTH_TRIES: '2',
          CALLS: join(dir, 'calls.log'),
          ...env,
        },
      });
      return { code: 0, out };
    } catch (e) {
      return { code: e.status, out: `${e.stdout}${e.stderr}` };
    }
  };
  const calls = () =>
    existsSync(join(dir, 'calls.log'))
      ? readFileSync(join(dir, 'calls.log'), 'utf-8').trim().split('\n')
      : [];
  const resetCalls = () => rmSync(join(dir, 'calls.log'), { force: true });
  const readState = (f) => {
    try {
      return readFileSync(join(state, f), 'utf-8').trim();
    } catch {
      return '';
    }
  };
  const fake = (name, body) => {
    const f = join(bin, name);
    writeFileSync(f, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(f, 0o755);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'admin-redeploy-'));
    repo = join(dir, 'repo');
    bin = join(dir, 'bin');
    state = join(dir, 'state');
    mkdirSync(repo);
    mkdirSync(bin);
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@example.org');
    git('config', 'user.name', 't');
    fake(
      'yarn',
      `echo "yarn $*" >>"$CALLS"
if [ "\${FAKE_YARN_BG:-}" = 1 ]; then ( /bin/sleep 3 >/dev/null 2>&1 & ); fi
if [ "$1" = "--cwd" ] && [ "\${FAKE_YARN_HANG:-}" = 1 ]; then rm -rf packages/admin/.next; mkdir -p packages/admin/.next; echo partial >packages/admin/.next/id; echo x >"$CALLS.hang"; exec /bin/sleep 30; fi
if [ "$1" = "--cwd" ] && [ "\${FAKE_YARN_FAIL:-}" = build ]; then rm -rf packages/admin/.next; exit 1; fi
if [ "$1" = "--cwd" ]; then rm -rf packages/admin/.next; mkdir -p packages/admin/.next; echo new >packages/admin/.next/id; fi`,
    );
    fake('sudo', 'echo "sudo $*" >>"$CALLS"');
    fake('sleep', 'true');
    fake(
      'curl',
      'echo "curl $*" >>"$CALLS"; [ "${FAKE_CURL_FAIL:-}" = 1 ] && exit 22; exit 0',
    );
    // Contrôle du service : pas de journalisation dans CALLS (les tests comptent les appels sudo/yarn).
    // FAKE_ACTIVE=0 : unité inactive ; FAKE_MAINPID : MainPID (défaut 4242) ;
    // FAKE_PORT_PID : PID à l'écoute sur le port (défaut 4242) ; FAKE_PORT_NONE=1 : rien à l'écoute ;
    // FAKE_PORT_EXTRA=pid : second listener [::1]:3001 attribué à ce PID ; FAKE_PORT_NOUSERS=1 :
    // listener sans champ users: (PID non visible) ;
    // FAKE_PS="pid:ppid ..." : filiation lue par `ps -o ppid= -p`.
    fake(
      'systemctl',
      `case "$1" in
  is-active) [ "\${FAKE_ACTIVE:-1}" = 1 ] ;;
  show) echo "\${FAKE_MAINPID:-4242}" ;;
  *) exit 0 ;;
esac`,
    );
    fake(
      'ss',
      `[ "\${FAKE_SS_FAIL:-}" = 1 ] && exit 2
[ "\${FAKE_PORT_NONE:-}" = 1 ] && exit 0
if [ "\${FAKE_PORT_NOUSERS:-}" = 1 ]; then printf 'LISTEN 0 511 127.0.0.1:3001 0.0.0.0:*\\n'; exit 0; fi
printf 'LISTEN 0 511 127.0.0.1:3001 0.0.0.0:* users:(("next-server",pid=%s,fd=21))\\n' "\${FAKE_PORT_PID:-4242}"
if [ -n "\${FAKE_PORT_EXTRA:-}" ]; then printf 'LISTEN 0 511 [::1]:3001 [::]:* users:(("node",pid=%s,fd=22))\\n' "$FAKE_PORT_EXTRA"; fi
exit 0`,
    );
    fake(
      'ps',
      `[ "\${FAKE_PS_FAIL:-}" = 1 ] && exit 1
for e in \${FAKE_PS:-}; do
  if [ "\${e%%:*}" = "$4" ]; then echo "\${e#*:}"; exit 0; fi
done
exit 1`,
    );
    // FAKE_MV_FAIL=restore : échoue la mise en place de la sauvegarde (depuis restore-tmp) ;
    // FAKE_MV_FAIL=all : échoue aussi le retour de l'ancien .next (destination packages/admin/.next) ;
    // FAKE_MV_FAIL=heritee : échoue le renommage du next-ecarte hérité (vers next-ecarte.<horodatage>).
    fake(
      'mv',
      `dst=""; src=""
for a in "$@"; do src="$dst"; dst="$a"; done
case "\${FAKE_MV_FAIL:-}" in
  restore) case "$src" in *restore-tmp*) [ "$dst" = packages/admin/.next ] && exit 1 ;; esac ;;
  all) [ "$dst" = packages/admin/.next ] && exit 1 ;;
  heritee) case "$src" in *next-ecarte) case "$dst" in *next-ecarte.*) exit 1 ;; esac ;; esac ;;
esac
exec ${realMv} "$@"`,
    );
    mkdirSync(join(repo, 'packages/admin/.next'), { recursive: true });
    writeFileSync(join(repo, 'packages/admin/.next/id'), 'old');
    writeFileSync(join(repo, '.gitignore'), '.next/\n');
    commit('packages/admin/a.txt', '1');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('premier passage (aucun état) : install, build, restart, contrôle, commit noté', () => {
    const head = git('rev-parse', 'HEAD');
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(calls().map((c) => c.split(' ')[0])).toEqual([
      'yarn',
      'yarn',
      'sudo',
      'curl',
    ]);
    expect(calls()).toContain('sudo -n systemctl restart elupedia-admin');
    expect(calls().some((c) => c.includes('--max-time 5'))).toBe(true);
    expect(readState('deployed')).toBe(head);
  });

  it('même commit : rien à faire', () => {
    expect(run().code).toBe(0);
    resetCalls();
    const r = run();
    expect(r.code).toBe(0);
    expect(r.out).toContain('à jour');
    expect(calls()).toEqual([]);
  });

  it("commit qui ne touche pas l'admin : noté sans rebuild", () => {
    run();
    resetCalls();
    const head = commit('docs/note.md', 'x');
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('pas de rebuild');
    expect(calls()).toEqual([]);
    expect(readState('deployed')).toBe(head);
  });

  it("commit qui touche l'admin : rebuild et restart", () => {
    run();
    resetCalls();
    const head = commit('packages/admin/b.txt', '2');
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(calls().some((c) => c.startsWith('sudo'))).toBe(true);
    expect(readState('deployed')).toBe(head);
  });

  it('build en échec : ancien .next restauré, commit noté, pas de rebuild au lancement suivant', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_YARN_FAIL: 'build' });
    expect(r.code).toBe(1);
    expect(readFileSync(join(repo, 'packages/admin/.next/id'), 'utf-8')).toBe(
      'old',
    );
    expect(readState('failed')).toBe(before);
    expect(readState('deployed')).toBe('');
    // restart sur l'ancienne version, une seule fois
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(1);
    resetCalls();
    const again = run();
    expect(again.code).toBe(1);
    expect(again.out).toContain('a déjà échoué');
    expect(calls()).toEqual([]);
  });

  it('contrôle /login en échec : retour à l’ancien .next, restart, commit noté', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_CURL_FAIL: '1' });
    expect(r.code).toBe(1);
    expect(readFileSync(join(repo, 'packages/admin/.next/id'), 'utf-8')).toBe(
      'old',
    );
    expect(readState('failed')).toBe(before);
    expect(readState('deployed')).toBe('');
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
  });

  it('unité inactive alors que /login répond : échec nommé, restauration, deployed non écrit', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_ACTIVE: '0' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('non active');
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
  });

  it('port tenu par un processus étranger à l’unité, /login répond : échec nommé', () => {
    const before = git('rev-parse', 'HEAD');
    // 9999 a pour parent 555, parent 1 : ni le MainPID (4242) ni un de ses descendants
    const r = run({ FAKE_PORT_PID: '9999', FAKE_PS: '9999:555 555:1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain("hors de l'unité");
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
  });

  it('next-server enfant du lanceur (MainPID) : contrôle réussi', () => {
    const head = git('rev-parse', 'HEAD');
    const r = run({ FAKE_PORT_PID: '4243', FAKE_PS: '4243:4242' });
    expect(r.code, r.out).toBe(0);
    expect(readState('deployed')).toBe(head);
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(1);
  });

  it('rien à l’écoute sur le port : échec nommé', () => {
    const r = run({ FAKE_PORT_NONE: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain("aucun processus à l'écoute");
    expect(readState('deployed')).toBe('');
  });

  it('ss en erreur : message propre, pas de « aucun processus à l’écoute », deployed non écrit', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_SS_FAIL: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('ss a échoué');
    expect(r.out).not.toContain("aucun processus à l'écoute");
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
  });

  it('ps en échec pour le PID à l’écoute : motif de filiation illisible, pas « hors de l’unité »', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_PORT_PID: '9999', FAKE_PS_FAIL: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('filiation du processus 9999 illisible');
    expect(r.out).not.toContain("hors de l'unité");
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
  });

  it('second listener [::1] d’un PID étranger, après un listener de l’unité : échec nommé', () => {
    const before = git('rev-parse', 'HEAD');
    // le premier listener est dans l'unité ; le second (IPv6) a pour parent 555, parent 1
    const r = run({ FAKE_PORT_EXTRA: '9999', FAKE_PS: '9999:555 555:1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain("hors de l'unité");
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
  });

  it('deux listeners (IPv4 et IPv6) tous deux dans l’unité : contrôle réussi', () => {
    const head = git('rev-parse', 'HEAD');
    const r = run({ FAKE_PORT_EXTRA: '4243', FAKE_PS: '4243:4242' });
    expect(r.code, r.out).toBe(0);
    expect(readState('deployed')).toBe(head);
  });

  it('listener sans PID visible (autre utilisateur) : message distinct, échec', () => {
    const before = git('rev-parse', 'HEAD');
    const r = run({ FAKE_PORT_NOUSERS: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('sans PID visible');
    expect(r.out).not.toContain("aucun processus à l'écoute");
    expect(readState('deployed')).toBe('');
    expect(readState('failed')).toBe(before);
    expect(nextId()).toBe('old');
  });

  it('unité sans MainPID : échec nommé', () => {
    const r = run({ FAKE_MAINPID: '0' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('sans processus principal');
    expect(readState('deployed')).toBe('');
  });

  it('mise en place de la sauvegarde échouée : l’ancien .next est rétabli, pas perdu', () => {
    // .next courant = 'current', sauvegarde valide = 'current' aussi : seul le mv d'installation échoue
    writeFileSync(join(repo, 'packages/admin/.next/id'), 'current');
    mkdirSync(state, { recursive: true });
    execFileSync('tar', [
      '-C',
      join(repo, 'packages/admin'),
      '-cf',
      join(state, 'next-prev.tar'),
      '.next',
    ]);
    const r = run({ FAKE_MV_FAIL: 'restore' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('restauration de .next impossible');
    expect(r.out).toContain('.next laissé en place');
    expect(nextId()).toBe('current');
    expect(existsSync(join(state, 'next-ecarte'))).toBe(false);
    // la sauvegarde reste pour une reprise à la main
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(true);
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(0);
  });

  it('mise en place et retour échoués : l’ancien .next reste dans next-ecarte, le message le dit', () => {
    writeFileSync(join(repo, 'packages/admin/.next/id'), 'current');
    mkdirSync(state, { recursive: true });
    execFileSync('tar', [
      '-C',
      join(repo, 'packages/admin'),
      '-cf',
      join(state, 'next-prev.tar'),
      '.next',
    ]);
    const r = run({ FAKE_MV_FAIL: 'all' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('ancien .next non rétabli');
    expect(r.out).toContain(join(state, 'next-ecarte'));
    expect(existsSync(join(repo, 'packages/admin/.next'))).toBe(false);
    expect(readFileSync(join(state, 'next-ecarte', 'id'), 'utf-8')).toBe(
      'current',
    );
  });

  it('next-ecarte hérité : jamais supprimé, renommé en next-ecarte.<horodatage> et signalé', () => {
    writeFileSync(join(repo, 'packages/admin/.next/id'), 'current');
    mkdirSync(state, { recursive: true });
    execFileSync('tar', [
      '-C',
      join(repo, 'packages/admin'),
      '-cf',
      join(state, 'next-prev.tar'),
      '.next',
    ]);
    mkdirSync(join(state, 'next-ecarte'));
    writeFileSync(join(state, 'next-ecarte', 'id'), 'inherited');
    // passage 1 : la mise en place échoue, la sauvegarde reste en place
    const first = run({ FAKE_MV_FAIL: 'restore' });
    expect(first.code).toBe(1);
    expect(first.out).toContain('copie précédente de .next conservée dans');
    expect(nextId()).toBe('current');
    // passage 2 : la copie d'origine existe toujours, sous son nom horodaté
    const second = run();
    expect(second.code, second.out).toBe(0);
    const gardes = readdirSync(state).filter((f) =>
      f.startsWith('next-ecarte.'),
    );
    expect(gardes).toHaveLength(1);
    expect(readFileSync(join(state, gardes[0], 'id'), 'utf-8')).toBe(
      'inherited',
    );
  });

  it('next-ecarte hérité non renommable : échec, .next intact, sauvegarde et copie héritée conservées', () => {
    writeFileSync(join(repo, 'packages/admin/.next/id'), 'current');
    mkdirSync(state, { recursive: true });
    execFileSync('tar', [
      '-C',
      join(repo, 'packages/admin'),
      '-cf',
      join(state, 'next-prev.tar'),
      '.next',
    ]);
    mkdirSync(join(state, 'next-ecarte'));
    writeFileSync(join(state, 'next-ecarte', 'id'), 'inherited');
    const r = run({ FAKE_MV_FAIL: 'heritee' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('next-ecarte hérité non déplacé');
    expect(r.out).not.toContain('copie précédente de .next conservée');
    expect(nextId()).toBe('current');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(true);
    expect(readFileSync(join(state, 'next-ecarte', 'id'), 'utf-8')).toBe(
      'inherited',
    );
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(0);
  });

  it('un nouveau commit après un échec relance le build', () => {
    run({ FAKE_YARN_FAIL: 'build' });
    resetCalls();
    const head = commit('packages/admin/c.txt', '3');
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(readState('deployed')).toBe(head);
    expect(readState('failed')).toBe('');
  });

  it('verrou : un second passage simultané sort sans rien faire', () => {
    mkdirSync(state, { recursive: true });
    const holder = spawn(
      'bash',
      ['-c', `exec 8>"${join(state, 'lock')}"; flock 8; exec /bin/sleep 5`],
      { detached: true },
    );
    try {
      // laisse au processus le temps de prendre le verrou
      execFileSync('bash', [
        '-c',
        `for i in $(seq 1 50); do flock -n "${join(state, 'lock')}" true 2>/dev/null || exit 0; sleep 0.1; done; exit 1`,
      ]);
      const r = run();
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain('autre passage');
      expect(calls()).toEqual([]);
    } finally {
      process.kill(-holder.pid, 'SIGKILL');
    }
  });

  it('le verrou n’est pas hérité par yarn : un enfant resté en arrière-plan ne bloque pas', () => {
    const r = run({ FAKE_YARN_BG: '1' });
    expect(r.code, r.out).toBe(0);
    // yarn a laissé un `sleep 3` vivant (sortie redirigée : run() n'attend pas) ;
    // le verrou doit pourtant être libre tout de suite.
    execFileSync('flock', ['-n', join(state, 'lock'), 'true']);
  });

  // Lance le script sur un build qui ne finit pas, attend que .next soit écrasé, puis
  // envoie `signal` au groupe de processus (Dagu tue le groupe). Renvoie le code de sortie.
  const runInterrupted = async (signal, { scriptOnly = false } = {}) => {
    const hung = join(dir, 'calls.log.hang');
    rmSync(hung, { force: true });
    const child = spawn('bash', [script], {
      cwd: repo,
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        ADMIN_DEPLOY_DIR: state,
        ADMIN_HEALTH_TRIES: '2',
        CALLS: join(dir, 'calls.log'),
        FAKE_YARN_HANG: '1',
      },
    });
    const exited = new Promise((res) =>
      child.on('exit', (code, sig) => res({ code, sig })),
    );
    try {
      // attend que le build factice ait écrasé .next (marqueur écrit par le faux yarn)
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !existsSync(hung)) await sleep(50);
      process.kill(scriptOnly ? child.pid : -child.pid, signal);
      const res = await exited;
      let alive = true;
      try {
        process.kill(-child.pid, 0);
      } catch {
        alive = false;
      }
      return { ...res, alive };
    } finally {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // groupe déjà terminé
      }
    }
  };
  const nextId = () =>
    readFileSync(join(repo, 'packages/admin/.next/id'), 'utf-8').trim();

  it('interruption (TERM) pendant le build : ancien .next restauré, restart, aucun échec noté', async () => {
    const { code } = await runInterrupted('SIGTERM');
    expect(code).toBe(143);
    expect(nextId()).toBe('old');
    expect(readState('failed')).toBe('');
    expect(readState('deployed')).toBe('');
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(1);
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
  });

  it('TERM reçu par le seul script : le build est tué tout de suite, ancien .next restauré', async () => {
    const { code, alive } = await runInterrupted('SIGTERM', {
      scriptOnly: true,
    });
    expect(code).toBe(143);
    expect(alive).toBe(false);
    expect(nextId()).toBe('old');
    expect(readState('failed')).toBe('');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
  });

  it('timeout (SIGKILL, sans trap) : le lancement suivant restaure la sauvegarde et relance', async () => {
    const { sig } = await runInterrupted('SIGKILL');
    expect(sig).toBe('SIGKILL');
    // .next est partiel, la sauvegarde est restée
    expect(nextId()).toBe('partial');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(true);
    resetCalls();
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('interrompu');
    // restauration (restart sur l'ancien .next), puis nouvelle tentative qui aboutit
    expect(nextId()).toBe('new');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
    expect(calls().filter((c) => c.startsWith('sudo'))).toHaveLength(2);
    expect(readState('deployed')).toBe(git('rev-parse', 'HEAD'));
  });

  it('sauvegarde périmée (passage tué après la note deployed) : supprimée sans toucher au .next neuf', () => {
    const head = git('rev-parse', 'HEAD');
    expect(run().code).toBe(0);
    resetCalls();
    writeFileSync(join(state, 'next-prev.tar'), 'pas une archive');
    writeFileSync(join(state, 'attempts'), `${head} 1\n`);
    expect(nextId()).toBe('new');
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain('sauvegarde périmée');
    expect(nextId()).toBe('new');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
    expect(existsSync(join(state, 'attempts'))).toBe(false);
    expect(calls()).toEqual([]);
  });

  it('trois tentatives interrompues sur le même commit : commit noté en échec, plus de build', async () => {
    const head = git('rev-parse', 'HEAD');
    for (let i = 0; i < 3; i++) {
      const { sig } = await runInterrupted('SIGKILL');
      expect(sig, `tentative ${i + 1}`).toBe('SIGKILL');
    }
    resetCalls();
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain('3 tentatives');
    expect(readState('failed')).toBe(head);
    expect(nextId()).toBe('old');
    expect(calls().some((c) => c.startsWith('yarn'))).toBe(false);
  });

  it('sauvegarde illisible : sortie en erreur sans écraser la sauvegarde ni redémarrer', () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'next-prev.tar'), 'pas une archive');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain('restauration de .next impossible');
    expect(r.out).toContain("n'est pas remplacé");
    expect(r.out).toContain('ce passage ne redémarre pas le service');
    expect(readState('next-prev.tar')).toBe('pas une archive');
    expect(nextId()).toBe('old');
    expect(calls()).toEqual([]);
  });

  it('sauvegarde impossible (tar en échec) : aucun build, aucune archive partielle, .next intact', () => {
    fake('tar', 'exit 1');
    const r = run();
    expect(r.code).toBe(1);
    expect(r.out).toContain('sauvegarde de .next impossible');
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
    expect(existsSync(join(state, 'next-prev.tar.tmp'))).toBe(false);
    expect(nextId()).toBe('old');
    expect(calls()).toEqual([]);
    // le passage suivant, tar rétabli, ne trouve aucune « sauvegarde » à restaurer
    rmSync(join(bin, 'tar'));
    const again = run();
    expect(again.code, again.out).toBe(0);
    expect(again.out).not.toContain('interrompu');
  });

  it('échec : la sauvegarde est supprimée après restauration', () => {
    const r = run({ FAKE_YARN_FAIL: 'build' });
    expect(r.code).toBe(1);
    expect(existsSync(join(state, 'next-prev.tar'))).toBe(false);
  });
});
