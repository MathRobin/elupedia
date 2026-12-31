/**
 * Orchestration de l'ingestion des conseillers municipaux : lit l'export RNE
 * (~510 000 lignes, ~65 Mo) puis crée/met à jour fiches et mandats
 * `conseiller_municipal`.
 *
 * Convention du package : les `run-*.ts` portent la logique testable — pas
 * de parsing d'arguments, pas de process.exit() — et sont lancés par le
 * `main-*.ts` du même nom (`yarn --cwd packages/ingest ingest:conseillers-municipaux`).
 * Écrit aussi les mandats `adjoint_maire` (#561), dans la même passe.
 * Volontairement absent de run.ts (run complet) : l'étape est lourde et
 * relève de son propre calendrier, comme les conseillers communautaires.
 *
 * Mode `dryRun` : télécharge, parse et dédoublonne, journalise les volumes
 * (lignes, lignes rejetées, personnes, communes, fonctions, adjoints par rang
 * et libellés d'adjoint non reconnus) sans ouvrir de connexion DB ni rien
 * écrire. Sinon ouvre sa propre connexion via createDb() ; l'étape passe
 * par runStep() (fetch + upsert rejoués en cas d'échec, erreur consignée
 * dans le StepResult).
 */
import { createDb } from '@elupedia/shared';

import { logger } from './logger.js';
import { withRetry } from './utils/retry.js';
import { type StepResult, runStep, printSummary } from './run-helpers.js';
import {
  ADJOINT_RANK_UNKNOWN,
  fetchRneConseillersMunicipaux,
  parseAdjointRank,
  type RejectedRow,
  type RneConseillerMunicipal,
} from './sources/rne-conseillers-municipaux.js';
import {
  dedupeConseillers,
  officialKey,
  upsertConseillersMunicipaux,
} from './upsert/conseillers-municipaux.js';
import { targetFingerprint } from './utils/checkpoint.js';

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
  /** Adjoints lus dans les lignes valides du fichier (avant dédoublonnage). */
  adjoints: AdjointStats;
}

export interface AdjointStats {
  /** Lignes dont le libellé désigne un adjoint, rang lisible ou non. */
  total: number;
  /** Nombre d'adjoints par rang (1er, 2e, …), rangs présents seulement. */
  byRank: Record<number, number>;
  /** Lignes d'adjoint dont le rang n'a pas été lu (comptées, pas écrites en rang). */
  unknownRank: number;
  /** Premiers libellés distincts non reconnus (10 au plus). */
  unknownLabelExamples: string[];
}

/** Nombre maximal d'exemples de libellés d'adjoint non reconnus journalisés. */
const UNKNOWN_ADJOINT_EXAMPLES = 10;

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

  const adjoints: AdjointStats = {
    total: 0,
    byRank: {},
    unknownRank: 0,
    unknownLabelExamples: [],
  };
  const unknownLabels = new Set<string>();
  for (const row of rows) {
    const rank = parseAdjointRank(row.functionLabel);
    if (rank === null) continue;
    adjoints.total++;
    if (rank === ADJOINT_RANK_UNKNOWN) {
      adjoints.unknownRank++;
      const label = row.functionLabel.trim();
      if (
        unknownLabels.size < UNKNOWN_ADJOINT_EXAMPLES &&
        !unknownLabels.has(label)
      ) {
        unknownLabels.add(label);
      }
    } else {
      adjoints.byRank[rank] = (adjoints.byRank[rank] ?? 0) + 1;
    }
  }
  adjoints.unknownLabelExamples = [...unknownLabels];

  return {
    rows: rows.length,
    mandates: unique.length,
    persons: persons.size,
    rejected: rejected.length,
    communes: communes.size,
    functions,
    adjoints,
  };
}

/**
 * Journalise les adjoints du dry-run : total, répartition par rang, et les
 * libellés d'adjoint non reconnus (comptés, jamais bloquants).
 */
export function logDryRunAdjoints(adjoints: AdjointStats): void {
  const byRank = Object.keys(adjoints.byRank)
    .map(Number)
    .sort((a, b) => a - b)
    .map((rank) => `${rank}e:${adjoints.byRank[rank]}`)
    .join(' ');
  logger.info(
    `  Adjoints : ${adjoints.total} lignes (répartition par rang : ${byRank || 'aucune'})`,
  );
  logger.info(
    `  Adjoints au rang non reconnu : ${adjoints.unknownRank} lignes`,
  );
  if (adjoints.unknownRank > 0) {
    logger.warn(
      `  Libellés d'adjoint non reconnus (${adjoints.unknownLabelExamples.length} premiers distincts) : ${JSON.stringify(adjoints.unknownLabelExamples)}`,
    );
  }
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
          logDryRunAdjoints(stats.adjoints);
          return {
            source: 'conseillers-municipaux',
            created: 0,
            updated: 0,
            durationMs: 0,
          };
        }

        const databaseUrl = process.env.DATABASE_URL;
        if (!databaseUrl) {
          throw new Error('DATABASE_URL is not set');
        }
        const db = createDb(databaseUrl);
        // Empreinte de la base cible (hôte + nom, sans identifiants) : le
        // checkpoint ne se reprend que sur la même base.
        const upsert = await upsertConseillersMunicipaux(db, conseillers, {
          rejected,
          targetId: targetFingerprint(databaseUrl),
        });
        // created = officials créés + mandats et adjoints créés (insertions,
        // historisations incluses) ; updated = mandats et adjoints touchés en
        // place, réouverts ou clos (conseillers et adjoints, #561). La somme
        // created + updated reste celle d'avant : hasChanges ne change pas.
        const createdMandates = upsert.mandates - upsert.mandatesUpdated;
        const createdAdjoints =
          upsert.adjointCreated + upsert.adjointHistorized;
        const updatedAdjoints =
          upsert.adjointReopened + upsert.adjointUpdated + upsert.adjointEnded;
        return {
          source: 'conseillers-municipaux',
          created: upsert.officials + createdMandates + createdAdjoints,
          updated: upsert.mandatesUpdated + updatedAdjoints,
          durationMs: 0,
        };
      }),
    );
  }

  printSummary('Ingestion Conseillers municipaux', results, logger);
  return results;
}
