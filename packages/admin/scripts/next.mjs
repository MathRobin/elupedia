/**
 * Lance `next` avec les variables d'environnement de l'admin : celles du
 * `.env` de la racine du monorepo (DATABASE_URL, AUTH_SECRET…), comme les
 * autres workspaces, sauf surcharge par un `packages/admin/.env` propre (#447).
 * `node --env-file` ne convient pas : Next relance node en propageant les
 * options dans NODE_OPTIONS, où `--env-file` est interdit.
 *
 * Ordre de priorité (lecture et fusion dans `env-merge.mjs`) : variable déjà
 * présente dans l'environnement, puis `packages/admin/.env`, puis `.env` de la
 * racine. Les processus lancés par l'admin (jobs shorts, daemon) héritent de
 * ces variables. Next lit aussi lui-même `packages/admin/.env.local` et
 * `.env.development`, sans pouvoir remplacer une variable déjà posée ici.
 *
 * Usage : node scripts/next.mjs dev --webpack --port 3001
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAdminEnv } from './env-merge.mjs';

const here = dirname(fileURLToPath(import.meta.url));

Object.assign(process.env, loadAdminEnv(here));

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
