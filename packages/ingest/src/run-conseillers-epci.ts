/**
 * Orchestration de l'ingestion des conseillers communautaires (EPCI, RNE) :
 * une seule étape `conseillers-epci`. Lecture par `sources/rne-conseillers-epci.ts`
 * (dans `withRetry`), écriture par `upsert/conseillers-epci.ts`. La connexion
 * vient de `createDb()` (DATABASE_URL).
 *
 * Appelants : `main-conseillers-epci.ts` (commande `ingest:conseillers-epci`),
 * lui-même lancé par dagu-dags/ingest-conseillers-epci.yaml, et `run.ts`
 * (orchestrateur du run complet, `yarn --cwd packages/ingest ingest`, lancé par main.ts).
 * Piège : le bilan range dans `created` les officials créés et dans `updated`
 * les mandats créés (`r.mandates`) ; les mises à jour, fins de mandat et
 * doublons (`updated`, `ended`, `skipped` de l'upsert) ne remontent pas ici.
 */
import { createDb } from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import { fetchRneConseillersEpci } from './sources/rne-conseillers-epci.js';
import { upsertConseillersEpci } from './upsert/conseillers-epci.js';

export async function runConseillersEpci(
  enabledSteps?: Set<string>,
): Promise<StepResult[]> {
  const enabled = (name: string) => !enabledSteps || enabledSteps.has(name);
  const db = createDb();
  const results: StepResult[] = [];

  logger.info('=== Ingestion Conseillers communautaires started ===\n');

  if (enabled('conseillers-epci')) {
    logger.info('[1/1] RNE conseillers communautaires...');
    results.push(
      await runStep('conseillers-epci', async () => {
        const conseillers = await withRetry(() => fetchRneConseillersEpci(), {
          source: 'rne-conseillers-epci',
        });
        const r = await upsertConseillersEpci(db, conseillers);
        return {
          source: 'conseillers-epci',
          created: r.officials,
          updated: r.mandates,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary('Ingestion Conseillers communautaires', results, logger);
  return results;
}
