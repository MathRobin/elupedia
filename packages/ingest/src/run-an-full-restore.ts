/**
 * Orchestration de la réparation de `officials.full` (#486) : charge les
 * fiches AN+Sénat avec leur provenance AN, planifie, puis écrit si demandé.
 * Appelé par `main-an-full-restore.ts`. Logique pure dans
 * `upsert/an-full-restore.ts`.
 *
 * Commandes : `yarn --cwd packages/ingest ingest:senat:restore-an-full --dry-run`
 * (liste seule), puis sans `--dry-run` (écrit). DATABASE_URL explicite requise
 * pour la branche visée : voir docs/INGEST.md.
 */
import { and, eq, isNotNull } from 'drizzle-orm';
import { createDb, dataProvenance, officials } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  AN_SOURCE_NAME,
  applyAnFullRestores,
  planAnFullRestores,
  type AnFullRestorePlan,
  type DualOfficialRow,
} from './upsert/an-full-restore.js';

export interface AnFullRestoreOptions {
  dryRun: boolean;
}

export async function runAnFullRestore(
  options: AnFullRestoreOptions,
): Promise<AnFullRestorePlan> {
  const db = createDb();

  const rows = await db
    .select({
      officialId: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      anId: officials.anId,
      senatId: officials.senatId,
      full: officials.full,
      anRaw: dataProvenance.rawData,
      provenanceId: dataProvenance.id,
    })
    .from(officials)
    .leftJoin(
      dataProvenance,
      and(
        eq(dataProvenance.sourceTable, 'officials'),
        eq(dataProvenance.sourceRecordId, officials.anId),
        eq(dataProvenance.sourceName, AN_SOURCE_NAME),
      ),
    )
    .where(and(isNotNull(officials.anId), isNotNull(officials.senatId)));

  const dual: DualOfficialRow[] = rows.map((row) => ({
    officialId: row.officialId,
    firstName: row.firstName,
    lastName: row.lastName,
    anId: row.anId!,
    senatId: row.senatId!,
    full: row.full,
    anRaw: row.anRaw,
    hasAnProvenance: row.provenanceId !== null,
  }));

  const plan = planAnFullRestores(dual);

  logger.info(
    `[AN+Sénat] ${dual.length} fiche(s) avec an_id et senat_id : ${plan.restores.length} à restaurer, ${plan.unchanged} déjà conformes, ${plan.skipped.length} sans JSON AN exploitable`,
  );
  for (const restore of plan.restores) {
    logger.info(
      `  ${options.dryRun ? '[dry-run] restaurerait' : 'restaure'} ${restore.label} (an_id ${restore.anId}, senat_id ${restore.senatId})`,
    );
  }
  for (const skip of plan.skipped) {
    logger.warn(
      `  non touché, pas de provenance AN : ${skip.label} (an_id ${skip.anId})`,
    );
  }

  if (options.dryRun) {
    logger.info('[dry-run] aucune écriture');
    return plan;
  }

  const written = await applyAnFullRestores(db, plan.restores);
  logger.info(`${written} fiche(s) restaurée(s)`);
  return plan;
}
