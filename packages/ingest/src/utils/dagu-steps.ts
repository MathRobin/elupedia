/**
 * Suivi des étapes d'ingestion dans un DAG Dagu (#763) : une étape en erreur
 * doit faire échouer le DAG, sans empêcher les étapes suivantes de tourner.
 *
 * Mécanisme : chaque commande d'ingestion passe par `scripts/dagu-step.sh`,
 * qui note « nom code » dans `packages/ingest/.dagu-steps/<DAG_RUN_ID>` puis
 * sort avec le même code. L'étape a `continue_on: failure`, donc les étapes
 * suivantes tournent ; Dagu, seul, finirait « partiellement réussi ». L'étape
 * finale `dagu:verdict` (main-dagu-verdict.ts) relit ce fichier et sort en 1
 * si une étape listée a échoué ou n'a rien noté : le DAG est alors en échec.
 * Le fichier n'est pas supprimé à la lecture : un retry Dagu (même DAG_RUN_ID)
 * ne rejoue que les étapes échouées, et il doit retrouver les codes déjà notés.
 * Les fichiers de plus de 7 jours (runs interrompus) sont purgés par le verdict.
 *
 * Hors Dagu (pas de DAG_RUN_ID), la clé est « manuel ». Ce module est partagé
 * par main-dagu-verdict.ts, change-detector.ts (identifiant du run dans les
 * rapports) et deploy-hook.ts (rapport d'un autre run ignoré). Le wrapper
 * shell doit garder le même dossier et le même nettoyage de l'identifiant.
 */
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Dossier des fichiers de run, relatif à packages/ingest (gitignoré). */
export const STEPS_DIR = fileURLToPath(
  new URL('../../.dagu-steps', import.meta.url),
);

/** Clé utilisée hors Dagu (lancement à la main d'un DAG ou d'un main). */
export const MANUAL_RUN_KEY = 'manuel';

/** Identifiant du DAG-run courant, null hors Dagu. */
export function currentDagRunId(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const id = env.DAG_RUN_ID?.trim();
  return id ? id : null;
}

/** Nom de fichier pour un run : seuls [A-Za-z0-9_-] (comme le wrapper shell). */
export function runKey(runId: string | null): string {
  return (runId ?? MANUAL_RUN_KEY).replace(/[^A-Za-z0-9_-]/g, '_');
}

/** Chemin du fichier de suivi d'un run. */
export function stepsFileFor(
  runId: string | null,
  dir: string = STEPS_DIR,
): string {
  return join(dir, runKey(runId));
}

/**
 * Lit les lignes « nom code » (une par étape, la dernière écriture l'emporte).
 * Les lignes mal formées sont ignorées. Retourne null si le fichier manque.
 */
export function readStepRecords(file: string): Map<string, number> | null {
  if (!existsSync(file)) return null;
  const records = new Map<string, number>();
  for (const line of readFileSync(file, 'utf-8').split('\n')) {
    const match = /^(\S+) (-?\d+)$/.exec(line.trim());
    if (match) records.set(match[1], Number(match[2]));
  }
  return records;
}

/**
 * Étapes attendues qui ne valent pas 0 : absentes du suivi (l'étape n'a pas
 * tourné jusqu'au bout, ou le wrapper n'a pas écrit) ou de code non nul.
 * Fonction pure.
 */
export function failingSteps(
  expected: readonly string[],
  records: ReadonlyMap<string, number> | null,
): string[] {
  return expected.filter((name) => records?.get(name) !== 0);
}

/** Âge au-delà duquel un fichier de suivi orphelin est purgé. */
export const STEPS_MAX_AGE_DAYS = 7;

/** Nom de fichier d'un run, tel que produit par runKey. */
const RUN_FILE_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * Supprime les fichiers de suivi de plus de `maxAgeDays` jours dans `dir`
 * (runs interrompus avant le verdict). Ne touche qu'aux fichiers directs du
 * dossier dont le nom est une clé de run, jamais aux sous-dossiers ni aux
 * autres fichiers. Retourne le nombre de fichiers supprimés ; dossier absent = 0.
 */
export function purgeStaleStepsFiles(
  dir: string = STEPS_DIR,
  now: number = Date.now(),
  maxAgeDays: number = STEPS_MAX_AGE_DAYS,
): number {
  if (!existsSync(dir)) return 0;
  const limit = now - maxAgeDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !RUN_FILE_NAME.test(entry.name)) continue;
    const path = join(dir, entry.name);
    if (statSync(path).mtimeMs < limit) {
      rmSync(path, { force: true });
      removed++;
    }
  }
  return removed;
}
