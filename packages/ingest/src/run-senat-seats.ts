/**
 * Orchestration de l'ingestion des places des sénateurs dans l'hémicycle
 * (#511, PR 2) : lit senateurs.json (sources/senat-seats.ts), calcule le plan
 * (upsert/senat-seats.ts), puis l'applique sauf en dry-run. Testable sans
 * processus : pas de process.exit(), pas de parsing d'arguments.
 *
 * Hors DAG : ce script n'est pas branché dans `ingest:senat` ni dans dagu-dags/
 * (branchement hebdomadaire en attente de validation, docs/INGEST.md).
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { fetchSenateSeats } from './sources/senat-seats.js';
import {
  applySenateSeats,
  planSenateSeats,
  type SenatSeatsReport,
} from './upsert/senat-seats.js';

export interface RunSenatSeatsOptions {
  dryRun: boolean;
  /** Connexion injectée (tests) ; sinon createDb() lit DATABASE_URL. */
  db?: ReturnType<typeof createDb>;
  fetchFn?: typeof fetch;
}

export async function runSenatSeats(
  options: RunSenatSeatsOptions,
): Promise<SenatSeatsReport> {
  const db = options.db ?? createDb();
  logger.info(
    `=== Sénat : places dans l'hémicycle ${options.dryRun ? '(dry-run, rien ne sera écrit)' : ''} ===`,
  );

  const parsed = await fetchSenateSeats(options.fetchFn);
  for (const rejet of parsed.rejected) {
    logger.warn(
      `  rejeté : matricule ${rejet.matricule ?? '(absent)'}, siège ${String(rejet.siege)} : ${rejet.reason}`,
    );
  }

  const { plan, report } = await planSenateSeats(db, parsed);
  logger.info(
    `  ${report.valid} places valides : ${report.attached} rattachées, ${report.unattached} sans fiche (non rattachées), ${report.rejected} rejetées`,
  );
  logger.info(
    `  plan : ${report.inserted} insérées, ${report.deleted} supprimées, ${report.unchanged} inchangées`,
  );

  if (!options.dryRun) {
    await applySenateSeats(db, plan, new Date());
    logger.info('  écrit en base');
  }
  return report;
}
