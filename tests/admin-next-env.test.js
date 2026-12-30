import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  mergeEnvFiles,
  parseEnvContent,
  loadAdminEnv,
} from '../packages/admin/scripts/env-merge.mjs';

const repo = resolve(import.meta.dirname, '..');
const adminScripts = resolve(repo, 'packages/admin/scripts');

// Tout se passe dans un dossier temporaire avec des fichiers factices : aucun
// vrai .env n'est lu ni modifié, aucun port n'est ouvert (#447).
let base;
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'admin-env-'));
});
afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

/**
 * Crée un monorepo factice : `.env` racine, `packages/admin/.env` (optionnel),
 * copies des scripts de l'admin, et un `next` factice qui affiche les
 * variables reçues. Renvoie le dossier scripts de la copie.
 */
function fakeRepo(name, { rootEnv, packageEnv }) {
  const top = join(base, name);
  const scripts = join(top, 'packages/admin/scripts');
  mkdirSync(scripts, { recursive: true });
  if (rootEnv !== undefined) writeFileSync(join(top, '.env'), rootEnv);
  if (packageEnv !== undefined) {
    writeFileSync(join(top, 'packages/admin/.env'), packageEnv);
  }
  for (const f of ['next.mjs', 'env-merge.mjs', 'set-password.mjs']) {
    writeFileSync(
      join(scripts, f),
      readFileSync(join(adminScripts, f), 'utf8'),
    );
  }
  const nextDir = join(top, 'packages/admin/node_modules/next');
  mkdirSync(join(nextDir, 'dist/bin'), { recursive: true });
  writeFileSync(
    join(nextDir, 'package.json'),
    JSON.stringify({ name: 'next', version: '0.0.0' }),
  );
  writeFileSync(
    join(nextDir, 'dist/bin/next'),
    "console.log('DATABASE_URL=' + (process.env.DATABASE_URL ?? '<absente>'));\n" +
      "console.log('AUTH_SECRET=' + (process.env.AUTH_SECRET ?? '<absente>'));\n",
  );
  // dépendances de set-password : le dépôt réel, lecture seule
  symlinkSync(resolve(repo, 'node_modules'), join(top, 'node_modules'), 'dir');
  return scripts;
}

/** Lance le lanceur factice et renvoie les variables vues par `next`. */
function runLauncher(scripts, shellEnv = {}) {
  const res = spawnSync(
    process.execPath,
    [join(scripts, 'next.mjs'), 'dev', '--webpack', '--port', '3001'],
    {
      env: { PATH: process.env.PATH, ...shellEnv },
      encoding: 'utf8',
    },
  );
  expect(res.status).toBe(0);
  const seen = {};
  for (const line of res.stdout.split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) seen[m[1]] = m[2];
  }
  return seen;
}

describe('parseEnvContent (#447)', () => {
  it('première occurrence gagnante dans un même fichier', () => {
    expect(parseEnvContent('A=1\nA=2\n').get('A')).toBe('1');
  });

  it('ignore les lignes qui ne sont pas CLE=valeur', () => {
    expect([...parseEnvContent('# commentaire\n\nB=2\n').keys()]).toEqual([
      'B',
    ]);
  });

  it('retire les guillemets simples ou doubles, accepte export', () => {
    const vars = parseEnvContent(`A="d"\nB='s'\nexport C=x\n`);
    expect(vars.get('A')).toBe('d');
    expect(vars.get('B')).toBe('s');
    expect(vars.get('C')).toBe('x');
  });

  it('un commentaire en fin de ligne reste dans la valeur (comportement documenté)', () => {
    expect(parseEnvContent('A=val # note\n').get('A')).toBe('val # note');
  });
});

describe('mergeEnvFiles (#447)', () => {
  it('prend une variable présente seulement à la racine', () => {
    expect(
      mergeEnvFiles({ rootContent: 'DATABASE_URL=racine\n', env: {} }),
    ).toEqual({ DATABASE_URL: 'racine' });
  });

  it('prend une variable présente seulement dans le paquet', () => {
    expect(
      mergeEnvFiles({ packageContent: 'DATABASE_URL=paquet\n', env: {} }),
    ).toEqual({ DATABASE_URL: 'paquet' });
  });

  it('dans les deux fichiers, le paquet gagne', () => {
    expect(
      mergeEnvFiles({
        rootContent: 'DATABASE_URL=racine\nAUTH_SECRET=s-racine\n',
        packageContent: 'DATABASE_URL=paquet\n',
        env: {},
      }),
    ).toEqual({ DATABASE_URL: 'paquet', AUTH_SECRET: 's-racine' });
  });

  it("déjà dans l'environnement, l'environnement gagne sur les deux fichiers", () => {
    const out = mergeEnvFiles({
      rootContent: 'DATABASE_URL=racine\nAUTH_SECRET=s-racine\n',
      packageContent: 'DATABASE_URL=paquet\nAUTH_TRUST_HOST=true\n',
      env: { DATABASE_URL: 'shell' },
    });
    expect(out).toEqual({ AUTH_SECRET: 's-racine', AUTH_TRUST_HOST: 'true' });
  });

  it('une valeur vide dans le paquet ne remplace pas la racine', () => {
    expect(
      mergeEnvFiles({
        rootContent: 'DATABASE_URL=racine\n',
        packageContent: 'DATABASE_URL=\n',
        env: {},
      }),
    ).toEqual({ DATABASE_URL: 'racine' });
  });

  it('une valeur vide dans le paquet seul ne pose rien', () => {
    expect(
      mergeEnvFiles({ packageContent: 'DATABASE_URL=\n', env: {} }),
    ).toEqual({});
  });

  it('aucun fichier : rien à poser', () => {
    expect(mergeEnvFiles({ env: {} })).toEqual({});
  });
});

describe('loadAdminEnv : câblage des chemins (#447)', () => {
  it('lit packages/admin/.env en priorité sur la racine', () => {
    const scripts = fakeRepo('wire-both', {
      rootEnv: 'DATABASE_URL=racine\nAUTH_SECRET=s\n',
      packageEnv: 'DATABASE_URL=paquet\n',
    });
    expect(loadAdminEnv(scripts, {})).toEqual({
      DATABASE_URL: 'paquet',
      AUTH_SECRET: 's',
    });
  });

  it('sans fichier du paquet, tout vient de la racine', () => {
    const scripts = fakeRepo('wire-root-only', {
      rootEnv: 'DATABASE_URL=racine\n',
    });
    expect(loadAdminEnv(scripts, {})).toEqual({ DATABASE_URL: 'racine' });
  });
});

describe('lanceur scripts/next.mjs et set-password (#447)', () => {
  it('next reçoit les variables du paquet quand il existe', () => {
    const scripts = fakeRepo('launch-pkg', {
      rootEnv: 'DATABASE_URL=racine\nAUTH_SECRET=s\n',
      packageEnv: 'DATABASE_URL=paquet\n',
    });
    const seen = runLauncher(scripts);
    expect(seen.DATABASE_URL).toBe('paquet');
    expect(seen.AUTH_SECRET).toBe('s');
  });

  it('next reçoit la racine sans fichier du paquet', () => {
    const scripts = fakeRepo('launch-root', {
      rootEnv: 'DATABASE_URL=racine\n',
    });
    expect(runLauncher(scripts).DATABASE_URL).toBe('racine');
  });

  it("l'environnement du shell l'emporte sur les deux fichiers", () => {
    const scripts = fakeRepo('launch-shell', {
      rootEnv: 'DATABASE_URL=racine\n',
      packageEnv: 'DATABASE_URL=paquet\n',
    });
    expect(runLauncher(scripts, { DATABASE_URL: 'shell' }).DATABASE_URL).toBe(
      'shell',
    );
  });

  it('une valeur vide dans le paquet garde la racine côté next', () => {
    const scripts = fakeRepo('launch-empty', {
      rootEnv: 'DATABASE_URL=racine\n',
      packageEnv: 'DATABASE_URL=\n',
    });
    expect(runLauncher(scripts).DATABASE_URL).toBe('racine');
  });

  it('set-password lit le paquet : DATABASE_URL seulement dans packages/admin/.env est vue', () => {
    const scripts = fakeRepo('setpw-pkg', {
      rootEnv: '',
      packageEnv: 'DATABASE_URL=postgres://paquet-factice\n',
    });
    // stdin vide : le script s'arrête avant toute écriture en base
    const res = spawnSync(
      process.execPath,
      [join(scripts, 'set-password.mjs'), 'compte@example.test'],
      { env: { PATH: process.env.PATH }, input: '', encoding: 'utf8' },
    );
    // passé le contrôle de DATABASE_URL, le script demande le mot de passe ;
    // sans terminal, il s'arrête sur « Saisie impossible »
    expect(res.stderr).not.toContain('DATABASE_URL absente');
    expect(res.stderr).toContain('Saisie impossible');
  });

  it('set-password signale une DATABASE_URL absente partout', () => {
    const scripts = fakeRepo('setpw-none', { rootEnv: '' });
    const res = spawnSync(
      process.execPath,
      [join(scripts, 'set-password.mjs'), 'compte@example.test'],
      { env: { PATH: process.env.PATH }, input: '', encoding: 'utf8' },
    );
    expect(res.stderr).toContain('DATABASE_URL absente');
  });
});
