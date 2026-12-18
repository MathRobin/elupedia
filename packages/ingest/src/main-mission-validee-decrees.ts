/**
 * Point d'entrée CLI de la requalification des 10 corrections « information
 * fausse » en « mission validée » (#535). One-shot, hors DAG.
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets` (ou `--dry-run`) :
 *   classe les 10 entrées et liste le plan, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets --apply [--backup <fichier>]` :
 *   sauvegarde l'état des entrées à écrire, puis les requalifie (idempotent) ;
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets --restore <fichier>` :
 *   rétablit l'état d'une sauvegarde pour les entrées requalifiées.
 *
 * Options : `--backup <fichier>` (défaut `mission-validee-decrees-backup-<date>.json`,
 * écrit avec `--apply` seulement) ; `--restore <fichier>` (incompatible avec
 * `--apply`).
 *
 * Codes de sortie : 0 (dry-run, apply, restore réussis, ou rien à faire),
 * 1 (argument invalide, entrée inattendue, erreur de lecture ou d'écriture).
 *
 * DATABASE_URL doit être passée explicitement dans l'environnement de la commande.
 * Ce script ne charge PAS le `.env` racine (il pointe vers la prod). L'hôte visé
 * est affiché avant toute écriture.
 */
import { parseArgs } from 'node:util';
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { runMissionValideeDecrees } from './run-mission-validee-decrees.js';

const { values } = parseArgs({
  options: {
    apply: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    backup: { type: 'string' },
    restore: { type: 'string' },
  },
});

if (values.apply && values['dry-run']) {
  logger.error(
    '--apply et --dry-run sont incompatibles ; sans flag, le script fait un dry-run.',
  );
  process.exit(1);
}
if (values.apply && values.restore) {
  logger.error('--apply et --restore sont incompatibles.');
  process.exit(1);
}

const mode = values.apply ? 'apply' : values.restore ? 'restore' : 'dry-run';
const backupPath =
  values.backup ??
  `mission-validee-decrees-backup-${new Date().toISOString().slice(0, 10)}.json`;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  logger.error(
    'DATABASE_URL non définie (passer la base visée explicitement).',
  );
  process.exit(1);
}
let host: string;
try {
  host = new URL(databaseUrl).hostname;
} catch {
  logger.error('DATABASE_URL invalide.');
  process.exit(1);
}
logger.info(`Cible : ${host} (mode ${mode})`);

runMissionValideeDecrees(createDb(databaseUrl), {
  mode,
  backupPath: mode === 'apply' ? backupPath : undefined,
  restorePath: values.restore,
})
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(
      `Requalification des décrets échouée : ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
