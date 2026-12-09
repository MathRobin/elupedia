/**
 * Ingestion one-shot des questions écrites et au gouvernement des législatures
 * AN passées (14 à 16, 2012-2024), comme l'étape `parliamentary-activity` de
 * run-an.ts mais pour des archives figées.
 *
 * Pourquoi à part : les passes régulières ne lisent que la 17e. Les archives
 * des législatures passées ne changent plus : à relancer seulement si l'AN les
 * republie.
 *
 * Étapes : une étape `questions-l{N}` par législature, isolée par runStep (une
 * législature en échec n'empêche pas les suivantes). Upsert idempotent : une
 * ligne n'est réécrite que si un champ a changé. Un député sans fiche
 * (`officials.an_id`) est ignoré par l'upsert.
 *
 * `dryRun` : télécharge et parse sans ouvrir de connexion à la base ; journalise
 * le volume par législature. Lancé par main-an-questions-history.ts.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  fetchActivitiesForLegislature,
  HISTORICAL_QUESTIONS_LEGISLATURES,
  type DeputeActivity,
} from './sources/an-activite.js';
import { upsertParliamentaryActivity } from './upsert/parliamentary-activity.js';

export interface AnQuestionsHistoryOptions {
  /** Législatures à ingérer ; toutes celles de HISTORICAL_QUESTIONS_LEGISLATURES par défaut. */
  legislatures?: readonly number[];
  dryRun?: boolean;
  fetchFn?: typeof fetch;
}

/** Bilan d'une archive parsée, pour le dry-run et les logs. */
export function summarizeActivities(activities: readonly DeputeActivity[]): {
  deputes: number;
  items: number;
} {
  return {
    deputes: activities.length,
    items: activities.reduce(
      (total, depute) => total + depute.activities.length,
      0,
    ),
  };
}

export async function runAnQuestionsHistory(
  options: AnQuestionsHistoryOptions = {},
): Promise<StepResult[]> {
  const legislatures =
    options.legislatures ?? HISTORICAL_QUESTIONS_LEGISLATURES;
  const fetchFn = options.fetchFn ?? fetch;
  const invalid = legislatures.filter(
    (legislature) =>
      !(HISTORICAL_QUESTIONS_LEGISLATURES as readonly number[]).includes(
        legislature,
      ),
  );
  if (invalid.length > 0) {
    throw new Error(
      `Législature(s) non prise(s) en charge : ${invalid.join(', ')} (disponibles : ${HISTORICAL_QUESTIONS_LEGISLATURES.join(', ')})`,
    );
  }

  const db = options.dryRun ? null : createDb();
  const results: StepResult[] = [];

  for (const legislature of legislatures) {
    const source = `questions-l${legislature}`;
    logger.info(`=== Questions de la législature ${legislature} ===`);
    results.push(
      await runStep(source, async () => {
        const activities = await withRetry(
          () => fetchActivitiesForLegislature(legislature, fetchFn),
          { source: `an-questions-l${legislature}` },
        );
        const summary = summarizeActivities(activities);
        logger.info(
          `  ${summary.items} questions pour ${summary.deputes} députés`,
        );

        if (!db) {
          return { source, created: 0, updated: 0, durationMs: 0 };
        }
        const upsert = await upsertParliamentaryActivity(db, activities);
        return {
          source,
          created: upsert.created,
          updated: upsert.updated,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary(
    options.dryRun
      ? 'Questions AN historiques (dry-run, rien écrit)'
      : 'Questions AN historiques',
    results,
    logger,
  );
  return results;
}
