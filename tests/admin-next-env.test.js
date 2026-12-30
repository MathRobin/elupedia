import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  mergeEnvFiles,
  parseEnvContent,
} from '../packages/admin/scripts/env-merge.mjs';

// Fichiers d'environnement factices, créés dans un dossier temporaire : aucun
// vrai .env n'est lu ni modifié (#447).
let dir;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'admin-env-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function fakeFile(name, content) {
  const path = join(dir, name);
  writeFileSync(path, content);
  return readFileSync(path, 'utf8');
}

describe('mergeEnvFiles (#447)', () => {
  it('prend une variable présente seulement à la racine', () => {
    const out = mergeEnvFiles({
      rootContent: 'DATABASE_URL=racine\n',
      packageContent: '',
      env: {},
    });
    expect(out).toEqual({ DATABASE_URL: 'racine' });
  });

  it('prend une variable présente seulement dans le paquet', () => {
    const out = mergeEnvFiles({
      rootContent: '',
      packageContent: 'DATABASE_URL=paquet\n',
      env: {},
    });
    expect(out).toEqual({ DATABASE_URL: 'paquet' });
  });

  it('dans les deux fichiers, le paquet gagne', () => {
    const out = mergeEnvFiles({
      rootContent: 'DATABASE_URL=racine\nAUTH_SECRET=s-racine\n',
      packageContent: 'DATABASE_URL=paquet\n',
      env: {},
    });
    expect(out).toEqual({ DATABASE_URL: 'paquet', AUTH_SECRET: 's-racine' });
  });

  it("déjà dans l'environnement, l'environnement gagne sur les deux fichiers", () => {
    const out = mergeEnvFiles({
      rootContent: 'DATABASE_URL=racine\nAUTH_SECRET=s-racine\n',
      packageContent: 'DATABASE_URL=paquet\nAUTH_TRUST_HOST=true\n',
      env: { DATABASE_URL: 'shell' },
    });
    expect(out).toEqual({ AUTH_SECRET: 's-racine', AUTH_TRUST_HOST: 'true' });
    expect('DATABASE_URL' in out).toBe(false);
  });

  it('fichier du paquet absent : comportement inchangé, tout vient de la racine', () => {
    const out = mergeEnvFiles({
      rootContent: 'DATABASE_URL=racine\nAUTH_SECRET=s\n',
      env: {},
    });
    expect(out).toEqual({ DATABASE_URL: 'racine', AUTH_SECRET: 's' });
  });

  it('aucun fichier : rien à poser', () => {
    expect(mergeEnvFiles({ env: {} })).toEqual({});
  });

  it('retire les guillemets simples ou doubles', () => {
    const out = mergeEnvFiles({
      rootContent: '',
      packageContent: `A="double"\nB='simple'\nC=sans\n`,
      env: {},
    });
    expect(out).toEqual({ A: 'double', B: 'simple', C: 'sans' });
  });

  it('accepte la ligne préfixée par export', () => {
    const out = mergeEnvFiles({
      rootContent: 'export DATABASE_URL=postgres://x\n',
      env: {},
    });
    expect(out).toEqual({ DATABASE_URL: 'postgres://x' });
  });

  it('lit des fichiers factices écrits dans un dossier temporaire', () => {
    const rootContent = fakeFile('root.env', 'DATABASE_URL="racine"\n');
    const packageContent = fakeFile(
      'package.env',
      "export DATABASE_URL='paquet'\n",
    );
    const out = mergeEnvFiles({ rootContent, packageContent, env: {} });
    expect(out).toEqual({ DATABASE_URL: 'paquet' });
  });
});

describe('parseEnvContent (#447)', () => {
  it('première occurrence gagnante dans un même fichier', () => {
    const vars = parseEnvContent('A=1\nA=2\n');
    expect(vars.get('A')).toBe('1');
  });

  it('ignore les lignes qui ne sont pas CLE=valeur', () => {
    const vars = parseEnvContent('# commentaire\n\nB=2\n');
    expect([...vars.keys()]).toEqual(['B']);
  });
});

describe('scripts/next.mjs utilise la fusion (#447)', () => {
  it('importe mergeEnvFiles et lit le .env du paquet', () => {
    const src = readFileSync(
      resolve(import.meta.dirname, '..', 'packages/admin/scripts/next.mjs'),
      'utf8',
    );
    expect(src).toMatch(/import \{ mergeEnvFiles \} from '\.\/env-merge\.mjs'/);
    expect(src).toMatch(/resolve\(here, '\.\.', '\.env'\)/);
  });
});
