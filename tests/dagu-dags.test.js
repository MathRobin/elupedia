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
    expect(workflows).toEqual(['ci.yml']);
    for (const file of dagFiles) {
      const text = readFileSync(join(dagsDir, file), 'utf-8');
      expect(text, file).not.toMatch(/Généré automatiquement/);
      expect(text, file).not.toMatch(/\.github\/workflows\/ingest/);
    }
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

  it('rebuild-site et le recensement des doublons dépendent de ingestion-senat, pas des places', () => {
    // État actuel : un échec de ingestion-senat-seats ne saute pas rebuild-site
    // (il ne bloque que ses propres dépendants, ici aucun). À revoir si le site
    // doit attendre les places avant de se reconstruire.
    expect(step('rebuild-site').depends).toEqual(['ingestion-senat']);
    expect(step('merge-duplicate-officials').depends).toEqual([
      'ingestion-senat',
    ]);
  });
});
