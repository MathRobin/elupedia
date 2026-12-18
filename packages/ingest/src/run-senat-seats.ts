/**
 * Orchestration de l'ingestion des places des sénateurs dans l'hémicycle
 * (#511, PR 2) : lit senateurs.json (sources/senat-seats.ts), calcule le plan
 * (upsert/senat-seats.ts), puis l'applique sauf en dry-run. Testable sans
 * processus : pas de process.exit(), pas de parsing d'arguments.
 *
 * Garde-fous (upsert/senat-seats.ts) : un rattachement insuffisant (moins de
 * 300) bloque toujours l'écriture ; un changement massif (plus de 20 suppressions
 * et plus de 10 % des lignes) est refusé sauf `acceptLargeChange`
 * (`--accept-large-change`, renouvellement sénatorial). En dry-run, les garde-fous
 * sont seulement journalisés, sans lever d'erreur.
 *
 * Hors DAG : ce script n'est pas branché dans `ingest:senat` ni dans dagu-dags/
 * (branchement hebdomadaire en attente de validation, docs/INGEST.md).
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { fetchSenateSeats } from './sources/senat-seats.js';
import {
  applySenateSeats,
  blockingProblem,
  largeChangeProblem,
  planSenateSeats,
  type SenatSeatsReport,
} from './upsert/senat-seats.js';

export interface RunSenatSeatsOptions {
  dryRun: boolean;
  /** Connexion injectée (tests) ; sinon createDb() lit DATABASE_URL. */
  db?: ReturnType<typeof createDb>;
  fetchFn?: typeof fetch;
  /** Autorise un changement massif (renouvellement sénatorial), voir largeChangeProblem. */
  acceptLargeChange?: boolean;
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

  // Garde-fous : un problème bloquant interrompt l'écriture ; un changement
  // massif ne passe qu'avec --accept-large-change. En dry-run, on signale seulement.
  const fatal = blockingProblem(report);
  if (fatal) {
    if (!options.dryRun) throw new Error(fatal);
    logger.error(`  ${fatal}`);
  }
  const large = largeChangeProblem(report);
  if (large) {
    if (!options.dryRun && !options.acceptLargeChange) throw new Error(large);
    logger.warn(
      `  ${large}${options.acceptLargeChange ? ` (accepté : --accept-large-change)` : ''}`,
    );
  }

  if (!options.dryRun) {
    await applySenateSeats(db, plan, new Date());
    logger.info('  écrit en base');
  }
  return report;
}
