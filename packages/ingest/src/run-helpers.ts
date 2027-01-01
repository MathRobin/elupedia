/**
 * Briques communes aux orchestrateurs `run-*.ts` : le type StepResult (bilan
 * d'une étape), runStep() qui isole une étape, allFailedError() (étape en
 * erreur quand tout un lot a échoué, #763), exitCodeFor() (code de sortie du
 * main) et printSummary() qui affiche le bilan d'un run.
 *
 * Invariant du package : une étape qui échoue ne doit jamais faire tomber le
 * run — runStep attrape l'erreur et la range dans `StepResult.error`. Le main
 * fixe ensuite son code de sortie avec exitCodeFor() : une étape en erreur
 * fait sortir le processus en 1, donc le DAG en échec (#763).
 */
import { withRetry, type RetryOptions } from './utils/retry.js';

/**
 * Bilan d'une étape d'ingestion. `created` / `updated` sont des compteurs
 * « libres » : chaque étape y range ce qui a du sens pour elle (ex. fiches
 * créées / mandats touchés, ou envoyés / ignorés) — voir le run-*.ts
 * concerné. Ils alimentent utils/change-detector.ts (rebuild si > 0).
 */
export interface StepResult {
  source: string;
  created: number;
  updated: number;
  durationMs: number;
  error?: string;
}

/** Durée lisible pour les logs : « 850ms », « 12.3s », « 4min 5s ». */
export function humanDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return remainingSeconds > 0
    ? `${minutes}min ${remainingSeconds}s`
    : `${minutes}min`;
}

/**
 * Exécute une étape en la protégeant : l'ensemble de `fn` (fetch + upsert)
 * est rejoué par withRetry (3 tentatives par défaut), puis toute erreur
 * résiduelle est convertie en StepResult avec `error` plutôt que propagée.
 *
 * Conséquence : `fn` peut être exécutée plusieurs fois — ses écritures en
 * base doivent être idempotentes (upserts). `durationMs` renvoyé par `fn`
 * est ignoré et remplacé par la durée mesurée ici.
 *
 * `retry` permet à une étape de refuser ce rejeu global : utile quand `fn`
 * rejoue déjà en interne et coûte des minutes, auquel cas la relancer en
 * entier duplique tout le travail sans rien régler (cf. run-wikipedia.ts).
 */
export async function runStep(
  source: string,
  fn: () => Promise<StepResult>,
  retry: RetryOptions = {},
): Promise<StepResult> {
  const start = performance.now();
  try {
    const result = await withRetry(fn, { source, ...retry });
    result.durationMs = Math.round(performance.now() - start);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      source,
      created: 0,
      updated: 0,
      durationMs: Math.round(performance.now() - start),
      error: message,
    };
  }
}

/** Affiche le bilan d'un run (une ligne par étape + total), via `logger`. */
export function printSummary(
  label: string,
  results: StepResult[],
  logger: { info: (msg: string) => void },
): void {
  logger.info(`\n=== ${label} summary ===`);
  const errors = results.filter((result) => result.error);
  for (const result of results) {
    const status = result.error ? `ERROR: ${result.error}` : 'OK';
    logger.info(
      `  ${result.source}: ${result.created} created, ${result.updated} updated — ${status} (${humanDuration(result.durationMs)})`,
    );
  }
  const totalMs = results.reduce((sum, result) => sum + result.durationMs, 0);
  logger.info(
    `\nTotal: ${results.length} sources, ${errors.length} error(s), ${humanDuration(totalMs)}`,
  );
}

/**
 * Erreur d'un lot où chaque élément peut échouer sans faire tomber le run
 * (#763) : une erreur isolée reste consignée, mais si TOUS les éléments du lot
 * ont échoué (source en panne, clé ou quota), l'étape est en erreur. Un lot
 * vide n'est pas une erreur. Fonction pure.
 */
export function allFailedError(
  failed: number,
  total: number,
  label: string,
): string | undefined {
  if (total === 0 || failed < total) return undefined;
  return `${label} : les ${total} élément(s) du lot sont en erreur`;
}

/**
 * Code de sortie d'un `main-*.ts` à partir de ses StepResult : 1 dès qu'une
 * étape porte une erreur, 0 sinon. Le wrapper de DAG (scripts/dagu-step.sh)
 * lit ce code : une étape en erreur fait donc échouer l'ingestion, même si
 * les autres étapes du run ont réussi (#763). À appeler après
 * writeChangeReport, pour que le rapport soit écrit avant la sortie en erreur.
 */
export function exitCodeFor(
  results: readonly Pick<StepResult, 'error'>[],
): 0 | 1 {
  return results.some((result) => result.error) ? 1 : 0;
}
