/**
 * Garde du rebuild du site déclenché par l'ingestion (#626) : le workflow
 * rebuild-site.yml n'a que workflow_dispatch comme déclencheur, ne déploie que
 * depuis main et reprend la séquence du job deploy de ci.yml. Les DAG passent
 * par GITHUB_REBUILD_TOKEN, plus par le Deploy Hook Vercel. Lit uniquement les
 * fichiers du dépôt : aucun appel réseau, aucun secret. Vérifie aussi que les
 * workflows installent la même version exacte de la CLI Vercel (#709).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

const root = resolve(import.meta.dirname, '..');
const wfPath = join(root, '.github/workflows/rebuild-site.yml');
const wf = load(readFileSync(wfPath, 'utf-8'));
const runs = (job) => job.steps.map((s) => s.run ?? '').join('\n');

describe('rebuild-site.yml (#626)', () => {
  it('existe', () => {
    expect(existsSync(wfPath)).toBe(true);
  });

  it('se lance uniquement par workflow_dispatch, sans inputs', () => {
    expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
    expect(wf.on.workflow_dispatch?.inputs).toBeUndefined();
  });

  it('ne déploie que depuis main et sérialise les rebuilds', () => {
    expect(wf.jobs.rebuild.if).toContain('refs/heads/main');
    expect(wf.concurrency.group).toBe('rebuild-site');
    expect(wf.concurrency['cancel-in-progress']).toBe(false);
  });

  it('a des permissions minimales (lecture du dépôt)', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
  });

  it('reprend la séquence de deploy : pull, build --prod, deploy --prebuilt --prod', () => {
    const text = runs(wf.jobs.rebuild);
    const pull = text.indexOf('vercel pull');
    const build = text.indexOf('vercel build --prod');
    const deploy = text.indexOf('vercel deploy --prebuilt --prod');
    expect(pull).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(pull);
    expect(deploy).toBeGreaterThan(build);
  });

  it('contrôle les migrations en lecture seule avant le build, sans les appliquer', () => {
    const text = runs(wf.jobs.rebuild);
    expect(text).toContain('yarn db:check');
    expect(text).not.toContain('db:migrate');
    expect(text).not.toContain('db:push');
    expect(text.indexOf('yarn db:check')).toBeLessThan(
      text.indexOf('vercel build --prod'),
    );
  });

  it("écrit l'URL de production dans le résumé d'étape", () => {
    expect(runs(wf.jobs.rebuild)).toContain('GITHUB_STEP_SUMMARY');
  });

  it('référence les secrets par leur nom seulement', () => {
    const raw = readFileSync(wfPath, 'utf-8');
    const names = [...raw.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect([...new Set(names)].sort()).toEqual([
      'DATABASE_URL',
      'VERCEL_ORG_ID',
      'VERCEL_PROJECT_ID',
      'VERCEL_TOKEN',
    ]);
  });
});

describe('ci.yml : le job deploy reste sur push vers main', () => {
  const ci = load(
    readFileSync(join(root, '.github/workflows/ci.yml'), 'utf-8'),
  );
  it('deploy ne tourne que sur push main', () => {
    expect(ci.jobs.deploy.if).toBe(
      "github.event_name == 'push' && github.ref == 'refs/heads/main'",
    );
  });
});

describe('dagu-dags : rebuild par GITHUB_REBUILD_TOKEN', () => {
  const dagsDir = join(root, 'dagu-dags');
  const dagFiles = readdirSync(dagsDir).filter((f) => f.endsWith('.yaml'));
  const withRebuild = dagFiles.filter((f) =>
    readFileSync(join(dagsDir, f), 'utf-8').includes('rebuild:site'),
  );

  it('trouve les DAG qui relancent le site', () => {
    expect(withRebuild.length).toBeGreaterThan(20);
  });

  it.each(withRebuild)(
    '%s déclare GITHUB_REBUILD_TOKEN, pas le hook Vercel',
    (file) => {
      const text = readFileSync(join(dagsDir, file), 'utf-8');
      expect(text).not.toContain('VERCEL_DEPLOY_HOOK_URL');
      const dag = load(text);
      const vars = (dag.env ?? []).map((e) => Object.keys(e)[0]);
      if (dag.steps.some((s) => String(s.command).includes('rebuild:site'))) {
        expect(vars).toContain('GITHUB_REBUILD_TOKEN');
      }
    },
  );
});

describe('CLI Vercel épinglée (#709)', () => {
  const wfDir = join(root, '.github/workflows');
  const versions = readdirSync(wfDir).flatMap((f) =>
    [
      ...readFileSync(join(wfDir, f), 'utf-8').matchAll(
        /npm install --global vercel(?:@(\S+))?/g,
      ),
    ].map((m) => m[1] ?? ''),
  );

  it('installe partout la même version exacte', () => {
    expect(versions).toHaveLength(2);
    for (const v of versions) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(new Set(versions).size).toBe(1);
  });
});
