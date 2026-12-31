// Garde-fou : le projet Vercel de l'admin (Root Directory packages/admin, en pause)
// ne doit pas créer de déploiement Git sur chaque PR, sinon le contrôle « Vercel »
// échoue en « Deployment was blocked ». Le site (racine packages/site, sans dépôt
// Git connecté) ne doit pas lire ce réglage : pas de vercel.json dans packages/site.
// Appelants : vitest racine. À retirer à la réactivation de l'admin (docs/ADMIN-VERCEL.md).
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

describe('Vercel admin : pas de déploiement Git tant que le projet est en pause', () => {
  const adminConfig = JSON.parse(
    readFileSync(resolve(root, 'packages/admin/vercel.json'), 'utf-8'),
  );

  it('désactive les déploiements Git du projet admin', () => {
    expect(adminConfig.git?.deploymentEnabled).toBe(false);
  });

  it('ne touche pas au build et à l’ignore de l’admin', () => {
    expect(adminConfig.buildCommand).toBe(
      'node scripts/next.mjs build --webpack',
    );
    expect(adminConfig.ignoreCommand).toContain('git diff --quiet HEAD^ HEAD');
  });

  it('le site ne lit pas de vercel.json de packages/site', () => {
    expect(existsSync(resolve(root, 'packages/site/vercel.json'))).toBe(false);
  });
});
