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

  it('ingestion puis relance du site (rebuild-site, #562), verdict en dernier (#763)', () => {
    expect(dag.steps.map((s) => s.name)).toEqual([
      'git-pull',
      'enable-corepack',
      'install-dependencies',
      'ingestion-conseillers-municipaux',
      'rebuild-site',
      'verdict',
    ]);
    expect(step('ingestion-conseillers-municipaux').command).toBe(
      'bash scripts/dagu-step.sh ingestion-conseillers-municipaux yarn --cwd packages/ingest ingest:conseillers-municipaux',
    );
    expect(step('ingestion-conseillers-municipaux').continue_on).toEqual({
      failure: true,
    });
    expect(step('ingestion-conseillers-municipaux').depends).toEqual([
      'install-dependencies',
    ]);
    expect(step('rebuild-site').command).toBe(
      'yarn --cwd packages/ingest rebuild:site --report ingest-report-conseillers-municipaux.json',
    );
    expect(step('rebuild-site').depends).toEqual([
      'ingestion-conseillers-municipaux',
    ]);
    expect(step('verdict').command).toBe(
      'yarn --cwd packages/ingest dagu:verdict ingestion-conseillers-municipaux',
    );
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
    expect(seats.command).toBe(
      'bash scripts/dagu-step.sh ingestion-senat-seats yarn --cwd packages/ingest ingest:senat:seats',
    );
    expect(seats.depends).toEqual(['ingestion-senat']);
    // Après une erreur de ingestion-senat, les étapes suivantes tournent (#763).
    expect(seats.continue_on).toEqual({ failure: true });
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

// #763 : une étape d'ingestion en erreur fait échouer le DAG, sans empêcher les
// étapes suivantes. Chaque commande d'ingestion passe par le wrapper, avec
// continue_on, et une étape finale dagu:verdict relit le suivi après le rebuild.
describe("ingestion : échec d'une étape fait échouer le DAG (#763)", () => {
  const ingestDags = dagFiles
    .filter((f) => /^ingest-/.test(f))
    .map((f) => ({
      file: f,
      dag: load(readFileSync(join(dagsDir, f), 'utf-8')),
    }))
    .filter(({ dag }) =>
      dag.steps.some((st) =>
        /yarn --cwd packages\/ingest (?!rebuild:site|dagu:verdict)/.test(
          st.command ?? '',
        ),
      ),
    );

  it("trouve les DAG d'ingestion à contrôler", () => {
    expect(ingestDags.length).toBeGreaterThan(20);
  });

  for (const { file, dag } of ingestDags) {
    it(`${file} : chaque commande d'ingestion passe par le wrapper avec continue_on`, () => {
      const raw = dag.steps.filter((st) =>
        /yarn --cwd packages\/ingest (?!rebuild:site|dagu:verdict)/.test(
          st.command ?? '',
        ),
      );
      // Seule exception documentée : merge-duplicate-officials (recensement, continue_on déjà posé).
      for (const st of raw) {
        if (st.name === 'merge-duplicate-officials') continue;
        expect(st.command, st.name).toMatch(
          new RegExp(
            `^bash scripts/dagu-step\\.sh ${st.name} yarn --cwd packages/ingest `,
          ),
        );
        expect(st.continue_on, st.name).toEqual({ failure: true });
      }
    });

    it(`${file} : le verdict est la dernière étape et relit toutes les étapes wrappées`, () => {
      const verdict = dag.steps.find((st) => st.name === 'verdict');
      expect(verdict, 'verdict').toBeDefined();
      expect(dag.steps[dag.steps.length - 1].name).toBe('verdict');
      const wrapped = dag.steps
        .filter((st) => /^bash scripts\/dagu-step\.sh /.test(st.command ?? ''))
        .map((st) => st.name);
      expect(verdict.command).toBe(
        `yarn --cwd packages/ingest dagu:verdict ${wrapped.join(' ')}`,
      );
      // Le verdict attend chaque étape terminale, donc le rebuild et les étapes suivantes.
      const others = dag.steps.filter((st) => st.name !== 'verdict');
      const dependedOn = new Set(others.flatMap((st) => st.depends ?? []));
      const terminals = others
        .map((st) => st.name)
        .filter((n) => !dependedOn.has(n));
      expect([...verdict.depends].sort()).toEqual(
        [...new Set(terminals)].sort(),
      );
    });
  }

  it("git-pull, install-dependencies et corepack restent sans continue_on : tout s'arrête", () => {
    for (const { dag } of ingestDags) {
      for (const name of [
        'git-pull',
        'enable-corepack',
        'install-dependencies',
      ]) {
        const st = dag.steps.find((x) => x.name === name);
        if (st) expect(st.continue_on, `${name}`).toBeUndefined();
      }
    }
  });
});

// #764 : la reprise des reconstructions en attente tourne toutes les 20 min, sans
// attente dans une étape, et suit les conventions #763 (wrapper, continue_on, verdict).
// Exception assumée : pas de git-pull ni d'install-dependencies. Le DAG ne lit et
// n'écrit qu'un fichier d'état ; un git-pull ou un yarn install toutes les 20 min
// dans le checkout partagé pourrait modifier l'arbre pendant une ingestion.
describe('rebuild-site-pending.yaml (#764)', () => {
  const dag = load(
    readFileSync(join(dagsDir, 'rebuild-site-pending.yaml'), 'utf-8'),
  );
  const step = (name) => dag.steps.find((s) => s.name === name);

  it('cron toutes les 20 min, documenté dans INGESTION-SCHEDULE.md', () => {
    expect(dag.schedule).toBe('*/20 * * * *');
    const doc = readFileSync(join(root, 'docs/INGESTION-SCHEDULE.md'), 'utf-8');
    expect(doc).toContain('dagu-dags/rebuild-site-pending.yaml');
    expect(doc).toContain('*/20 * * * *');
  });

  it('délai maximal de 900 s, historique limité à 7 jours, clés snake_case', () => {
    expect(dag.timeout_sec).toBe(900);
    expect(dag.hist_retention_days).toBe(7);
    const camel = /^[a-z]+[A-Z]/;
    expect(Object.keys(dag).filter((k) => camel.test(k))).toEqual([]);
    for (const s of dag.steps) {
      expect(
        Object.keys(s).filter((k) => camel.test(k)),
        s.name,
      ).toEqual([]);
    }
  });

  it('corepack, reprise, verdict en dernier, sans git-pull ni install', () => {
    expect(dag.steps.map((s) => s.name)).toEqual([
      'enable-corepack',
      'rebuild-site-pending',
      'verdict',
    ]);
    expect(step('rebuild-site-pending').depends).toEqual(['enable-corepack']);
  });

  it("aucune étape ne fait de git-pull ni d'install", () => {
    const commands = dag.steps.map((s) => s.command ?? '').join('\n');
    expect(commands).not.toMatch(/dagu-git-pull|yarn install/);
  });

  it('la reprise passe par le wrapper avec continue_on, et le verdict la relit', () => {
    expect(step('rebuild-site-pending').command).toBe(
      'bash scripts/dagu-step.sh rebuild-site-pending yarn --cwd packages/ingest rebuild:site:pending',
    );
    expect(step('rebuild-site-pending').continue_on).toEqual({ failure: true });
    expect(step('verdict').command).toBe(
      'yarn --cwd packages/ingest dagu:verdict rebuild-site-pending',
    );
    expect(step('verdict').depends).toEqual(['rebuild-site-pending']);
  });

  it('corepack reste une étape dure, sans continue_on', () => {
    expect(step('enable-corepack').continue_on).toBeUndefined();
  });

  it("le script rebuild:site:pending existe et le jeton vient de l'environnement du DAG", () => {
    const pkg = JSON.parse(
      readFileSync(join(root, 'packages/ingest/package.json'), 'utf-8'),
    );
    expect(pkg.scripts['rebuild:site:pending']).toContain(
      'src/main-rebuild-site-pending.ts',
    );
    const vars = dag.env.map((e) => Object.keys(e)[0]);
    expect(vars).toContain('GITHUB_REBUILD_TOKEN');
  });
});
