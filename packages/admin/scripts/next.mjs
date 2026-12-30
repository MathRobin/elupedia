/**
 * Lance `next` avec les variables d'environnement de l'admin : celles du
 * `.env` de la racine du monorepo (DATABASE_URL, AUTH_SECRET…), comme les
 * autres workspaces, sauf surcharge par un `packages/admin/.env` propre (#447).
 * `node --env-file` ne convient pas : Next relance node en propageant les
 * options dans NODE_OPTIONS, où `--env-file` est interdit.
 *
 * Ordre de priorité (fusion dans `env-merge.mjs`) : variable déjà présente dans
 * l'environnement, puis `packages/admin/.env`, puis `.env` de la racine. Un
 * `packages/admin/.env` absent ou lien symbolique vers la racine ne change rien.
 *
 * Usage : node scripts/next.mjs dev --webpack --port 3001
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeEnvFiles } from './env-merge.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function readOptional(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    // fichier absent : pas de variables venant de ce fichier
    return '';
  }
}

const merged = mergeEnvFiles({
  rootContent: readOptional(resolve(here, '..', '..', '..', '.env')),
  packageContent: readOptional(resolve(here, '..', '.env')),
  env: process.env,
});
Object.assign(process.env, merged);

const require = createRequire(import.meta.url);
const nextBin = resolve(
  dirname(require.resolve('next/package.json')),
  'dist/bin/next',
);
const result = spawnSync(
  process.execPath,
  [nextBin, ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    cwd: resolve(here, '..'),
  },
);
process.exit(result.status ?? 1);
