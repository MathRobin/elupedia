/**
 * Orchestration de l'ingestion des conseillers municipaux : lit l'export RNE
 * (~510 000 lignes, ~65 Mo) puis crée/met à jour fiches et mandats
 * `conseiller_municipal`.
 *
 * Convention du package : les `run-*.ts` portent la logique testable — pas
 * de parsing d'arguments, pas de process.exit() — et sont lancés par le
 * `main-*.ts` du même nom (`yarn --cwd packages/ingest ingest:conseillers-municipaux`).
 * Volontairement absent de run.ts (run complet) : l'étape est lourde et
 * relève de son propre calendrier, comme les conseillers communautaires.
 *
 * Mode `dryRun` : télécharge, parse et dédoublonne, journalise les volumes
 * (lignes, lignes rejetées, personnes, communes, fonctions) sans ouvrir de connexion DB ni
 * rien écrire. Sinon ouvre sa propre connexion via createDb() ; l'étape passe
 * par runStep() (fetch + upsert rejoués en cas d'échec, erreur consignée
 * dans le StepResult).
 */
import { createDb } from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  fetchRneConseillersMunicipaux,
  type RejectedRow,
  type RneConseillerMunicipal,
} from './sources/rne-conseillers-municipaux.js';
import {
  dedupeConseillers,
  officialKey,
  upsertConseillersMunicipaux,
} from './upsert/conseillers-municipaux.js';

export interface ConseillersMunicipauxStats {
  /** Lignes valides du fichier, avant dédoublonnage. */
  rows: number;
  /** Couples (personne, commune) distincts : mandats qui seraient écrits. */
  mandates: number;
  /** Personnes distinctes (prénom, nom normalisés, naissance), comme à l'écriture. */
  persons: number;
  /** Lignes écartées du fichier (trop courtes ou champ clé vide). */
  rejected: number;
  communes: number;
  /** Répartition par fonction (« adjoint au Maire » regroupe tous les rangs). */
  functions: Record<string, number>;
}

/** Volumes d'un fichier parsé, sans écriture (utilisé par --dry-run). */
export function computeStats(
  rows: RneConseillerMunicipal[],
  rejected: RejectedRow[] = [],
): ConseillersMunicipauxStats {
  const unique = dedupeConseillers(rows);
  const persons = new Set<string>();
  const communes = new Set<string>();
  const functions: Record<string, number> = {};
  for (const row of unique) {
    persons.add(officialKey(row.firstName, row.lastName, row.birthDate));
    communes.add(row.communeCode);
    const label =
      row.functionLabel.replace(/^\d+\s*(er|ère|ème|e)\s+/i, '') || '(aucune)';
    functions[label] = (functions[label] ?? 0) + 1;
  }
  return {
    rows: rows.length,
    mandates: unique.length,
    persons: persons.size,
    rejected: rejected.length,
    communes: communes.size,
    functions,
  };
}

export async function runConseillersMunicipaux(
  enabledSteps?: Set<string>,
  options: { dryRun?: boolean } = {},
): Promise<StepResult[]> {
  const enabled = (name: string) => !enabledSteps || enabledSteps.has(name);
  const results: StepResult[] = [];

  logger.info(
    `=== Ingestion Conseillers municipaux started${options.dryRun ? ' (dry-run : aucune écriture)' : ''} ===\n`,
  );

  if (enabled('conseillers-municipaux')) {
    logger.info('[1/1] RNE conseillers municipaux...');
    results.push(
      await runStep('conseillers-municipaux', async () => {
        const { rows: conseillers, rejected } = await withRetry(
          () => fetchRneConseillersMunicipaux(),
          { source: 'rne-conseillers-municipaux' },
        );

        if (options.dryRun) {
          const stats = computeStats(conseillers, rejected);
          logger.info(
            `  Dry-run : ${stats.rows} lignes, ${stats.mandates} mandats après dédoublonnage, ${stats.persons} personnes, ${stats.communes} communes, ${stats.rejected} lignes rejetées`,
          );
          logger.info(`  Fonctions : ${JSON.stringify(stats.functions)}`);
          return {
            source: 'conseillers-municipaux',
            created: 0,
            updated: 0,
            durationMs: 0,
          };
        }

        const db = createDb();
        const upsert = await upsertConseillersMunicipaux(db, conseillers, {
          rejected,
        });
        // created = fiches officials créées, updated = mandats touchés.
        return {
          source: 'conseillers-municipaux',
          created: upsert.officials,
          updated: upsert.mandates,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary('Ingestion Conseillers municipaux', results, logger);
  return results;
}
