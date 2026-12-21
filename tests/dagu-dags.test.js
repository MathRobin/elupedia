/**
 * Garde des DAG Dagu (#518) : l'ingestion ne passe plus par GitHub Actions
 * (seul .github/workflows/ci.yml existe), donc un DAG ne doit citer ni un
 * workflow disparu, ni un fichier du dépôt qui n'existe plus. Vérifie aussi le
 * câblage de l'étape `ingestion-senat-seats` dans ingest-senat.yaml (#511, #517).
 * Lit uniquement les fichiers du dépôt : aucun appel réseau, aucune base.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

const root = resolve(import.meta.dirname, '..');
const dagsDir = join(root, 'dagu-dags');
const dagFiles = readdirSync(dagsDir).filter((f) => f.endsWith('.yaml'));

// Chemins du dépôt cités par un DAG (workflows, docs, scripts, packages).
const REPO_PATH = /(?:\.github\/workflows|docs|scripts|packages)\/[\w./-]*\w/g;

describe('dagu-dags : références à des fichiers du dépôt', () => {
  it('trouve des DAG à contrôler', () => {
    expect(dagFiles.length).toBeGreaterThan(20);
  });

  it.each(dagFiles)('%s ne cite que des fichiers qui existent', (file) => {
    const text = readFileSync(join(dagsDir, file), 'utf-8');
    const cited = [...new Set(text.match(REPO_PATH) ?? [])];
    const missing = cited.filter((p) => !existsSync(join(root, p)));
    expect(missing).toEqual([]);
  });

  it('aucun DAG ne cite un workflow GitHub autre que ci.yml', () => {
    const workflows = readdirSync(join(root, '.github/workflows'));
    expect(workflows.filter((w) => /^ingest/.test(w))).toEqual([]);
    for (const file of dagFiles) {
      const text = readFileSync(join(dagsDir, file), 'utf-8');
      expect(text, file).not.toMatch(/Généré automatiquement/);
      expect(text, file).not.toMatch(/\.github\/workflows\/ingest/);
    }
  });
});

describe('ingest-conseillers-municipaux.yaml (#566)', () => {
  const dag = load(
    readFileSync(join(dagsDir, 'ingest-conseillers-municipaux.yaml'), 'utf-8'),
  );
  const step = (name) => dag.steps.find((s) => s.name === name);

  it('cron trimestriel 12:00 UTC, documenté dans INGESTION-SCHEDULE.md', () => {
    expect(dag.schedule).toBe('0 12 15 1,4,7,10 *');
    const doc = readFileSync(join(root, 'docs/INGESTION-SCHEDULE.md'), 'utf-8');
    expect(doc).toContain('dagu-dags/ingest-conseillers-municipaux.yaml');
    expect(doc).toContain('0 12 15 1,4,7,10 *');
  });

  it('délai maximal de 30 min et aucune reprise automatique', () => {
    expect(dag.timeout_sec).toBe(1800);
    expect(dag.retryPolicy).toBeUndefined();
    for (const s of dag.steps) expect(s.retryPolicy, s.name).toBeUndefined();
  });

  it('les clés du DAG et de ses étapes sont en snake_case (Dagu refuse timeoutSec, #566)', () => {
    // Dagu 2.18.1 rejette les clés camelCase (« use snake_case keys »).
    const camel = /^[a-z]+[A-Z]/;
    const topLevel = Object.keys(dag).filter((k) => camel.test(k));
    expect(topLevel).toEqual([]);
    for (const s of dag.steps) {
      expect(
        Object.keys(s).filter((k) => camel.test(k)),
        s.name,
      ).toEqual([]);
    }
  });

  it('ingestion puis relance du site (rebuild-site, #562)', () => {
    expect(dag.steps.map((s) => s.name)).toEqual([
      'git-pull',
      'enable-corepack',
      'install-dependencies',
      'ingestion-conseillers-municipaux',
      'rebuild-site',
    ]);
    expect(step('ingestion-conseillers-municipaux').command).toBe(
      'yarn --cwd packages/ingest ingest:conseillers-municipaux',
    );
    expect(step('ingestion-conseillers-municipaux').depends).toEqual([
      'install-dependencies',
    ]);
    expect(step('rebuild-site').command).toBe(
      'yarn --cwd packages/ingest rebuild:site --report ingest-report-conseillers-municipaux.json',
    );
    expect(step('rebuild-site').depends).toEqual([
      'ingestion-conseillers-municipaux',
    ]);
  });

  it('le run écrit le rapport de changements attendu', () => {
    const main = readFileSync(
      join(root, 'packages/ingest/src/main-conseillers-municipaux.ts'),
      'utf-8',
    );
    expect(main).toContain("'ingest-report-conseillers-municipaux.json'");
  });

  it("DATABASE_URL vient de l'environnement du DAG", () => {
    const vars = dag.env.map((e) => Object.keys(e)[0]);
    expect(vars).toContain('DATABASE_URL');
  });
});

describe('ingest-senat.yaml : étape ingestion-senat-seats', () => {
  const dag = load(readFileSync(join(dagsDir, 'ingest-senat.yaml'), 'utf-8'));
  const step = (name) => dag.steps.find((s) => s.name === name);

  it('lance ingest:senat:seats, sans --accept-large-change, après ingestion-senat', () => {
    const seats = step('ingestion-senat-seats');
    expect(seats).toBeDefined();
    expect(seats.command).toBe('yarn --cwd packages/ingest ingest:senat:seats');
    expect(seats.depends).toEqual(['ingestion-senat']);
    expect(seats.continue_on).toBeUndefined();
  });

  it('le script ingest:senat:seats existe dans packages/ingest', () => {
    const pkg = JSON.parse(
      readFileSync(join(root, 'packages/ingest/package.json'), 'utf-8'),
    );
    expect(pkg.scripts['ingest:senat:seats']).toBeDefined();
  });

  it("DATABASE_URL vient de l'environnement du DAG (le script ne charge pas .env)", () => {
    const vars = dag.env.map((e) => Object.keys(e)[0]);
    expect(vars).toContain('DATABASE_URL');
  });
});
