/**
 * Garde du redéploiement de l'admin local : le DAG `redeploy-admin`, le script
 * `scripts/admin-redeploy.sh`, l'unité systemd et la règle sudoers doivent rester
 * cohérents (nom du service, port, commande de redémarrage autorisée). Lit les
 * fichiers du dépôt uniquement : aucun appel réseau, aucun service.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

const root = resolve(import.meta.dirname, '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

describe('redeploy-admin', () => {
  const dag = load(read('dagu-dags/redeploy-admin.yaml'));

  it('DAG : git-pull puis build conditionnel, cron toutes les 5 min', () => {
    expect(dag.schedule).toBe('*/5 * * * *');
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

  it("l'état du redéploiement est ignoré par git", () => {
    expect(read('.gitignore')).toContain('.admin-deploy/');
  });
});
