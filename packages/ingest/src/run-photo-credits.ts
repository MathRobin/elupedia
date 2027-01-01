/**
 * Orchestration du rattrapage du crédit des photos Commons (#727).
 *
 * Lit les fiches dont la photo est Commons (`upsert/photo-credits.ts`), lit leur
 * crédit par lots (`sources/commons-credits.ts`), puis :
 * - dry-run (défaut) : compte ce qui changerait, n'écrit rien ;
 * - `--apply --backup <fichier>` : écrit d'abord la sauvegarde (valeurs
 *   avant écriture, fichier neuf hors du dépôt), puis pose le crédit ;
 * - `--restore <fichier>` : remet les valeurs d'avant `--apply`, fiche par fiche,
 *   seulement si la fiche porte encore la valeur écrite par `--apply` (une
 *   valeur changée depuis n'est pas écrasée) ;
 * `--limit <n>` borne le nombre de fiches lues (échantillon) dans les trois modes.
 *
 * Commande : `yarn --cwd packages/ingest ingest:photos:credits` (main-photo-credits.ts).
 * Pièges : la liste des fiches n'est jamais journalisée (identifiants d'élus) ;
 * seuls des compteurs sortent. Relancer `--apply` après une interruption est sûr :
 * une fiche déjà à jour n'est pas réécrite.
 */
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { commonsFileNameFromUrl } from '@elupedia/shared';
import { logger } from './logger.js';
import { fetchCommonsCredits } from './sources/commons-credits.js';
import {
  assertBackupOutsideRepo,
  planCreditUpdates,
  readCreditBackup,
  restoreCredits,
  selectCommonsCreditRows,
  writeCredit,
  writeCreditBackup,
  type CreditPlan,
} from './upsert/photo-credits.js';

export interface PhotoCreditsOptions {
  apply: boolean;
  backupFile?: string;
  restoreFile?: string;
  /** Nombre maximal de fiches lues ; null : toutes. */
  limit: number | null;
}

export interface PhotoCreditsReport {
  mode: 'dry-run' | 'apply' | 'restore';
  candidates: number;
  creditsRead: number;
  /** Restauration : fiches laissées telles quelles (valeur changée depuis --apply, ou fiche absente). */
  changedSince?: number;
  plan?: Pick<CreditPlan, 'skipped' | 'withoutAuthor' | 'withoutLicense'> & {
    updates: number;
  };
  written: number;
}

/** Résumé du plan, sans aucun identifiant ni nom : compteurs seulement. */
function logPlan(
  plan: CreditPlan,
  candidates: number,
  creditsRead: number,
): void {
  logger.info(
    `Crédits photo : ${candidates} fiche(s) à photo Commons, ${creditsRead} fichier(s) avec crédit lu sur Commons`,
  );
  logger.info(
    `  à écrire : ${plan.updates.length} (sans auteur : ${plan.withoutAuthor}, sans licence : ${plan.withoutLicense})`,
  );
  logger.info(
    `  laissées : fichier absent de Commons ${plan.skipped.missingOnCommons}, lot en échec ${plan.skipped.batchFailed}, nom de fichier inexploitable ${plan.skipped.noFileName}`,
  );
}

export async function runPhotoCredits(
  db: NeonHttpDatabase,
  options: PhotoCreditsOptions,
): Promise<PhotoCreditsReport> {
  if (options.apply) {
    if (!options.backupFile) {
      throw new Error('--apply exige --backup <fichier hors dépôt>.');
    }
    assertBackupOutsideRepo(options.backupFile);
  }

  if (options.restoreFile) {
    const backup = readCreditBackup(options.restoreFile);
    const { restored, changedSince } = await restoreCredits(db, backup);
    logger.info(
      `Restauration : ${restored} fiche(s) remise(s) dans l'état de la sauvegarde.`,
    );
    logger.info(
      `  laissées : valeur changée depuis --apply ou fiche absente ${changedSince}`,
    );
    return {
      mode: 'restore',
      candidates: 0,
      creditsRead: 0,
      changedSince,
      written: restored,
    };
  }

  const candidates = await selectCommonsCreditRows(db, options.limit);
  const fileNames = [
    ...new Set(
      candidates
        .map((c) => commonsFileNameFromUrl(c.photoUrl))
        .filter((n): n is string => n !== null),
    ),
  ];
  const result = await fetchCommonsCredits(fileNames);
  const plan = planCreditUpdates(
    candidates,
    result.credits,
    result.failedFiles,
  );
  logPlan(plan, candidates.length, result.credits.size);

  const mode = options.apply ? 'apply' : 'dry-run';
  const report: PhotoCreditsReport = {
    mode,
    candidates: candidates.length,
    creditsRead: result.credits.size,
    plan: {
      updates: plan.updates.length,
      skipped: plan.skipped,
      withoutAuthor: plan.withoutAuthor,
      withoutLicense: plan.withoutLicense,
    },
    written: 0,
  };

  if (!options.apply) {
    logger.info("Dry-run : rien n'est écrit (--apply pour écrire).");
    return report;
  }

  writeCreditBackup(options.backupFile!, plan.updates);
  logger.info(`Sauvegarde écrite : ${plan.updates.length} entrée(s).`);

  for (const update of plan.updates) {
    await writeCredit(db, update.id, update.next);
    report.written++;
  }
  logger.info(`Crédits écrits : ${report.written}.`);
  return report;
}
