/**
 * Point d'entrée CLI de la requalification des 10 corrections « information
 * fausse » en « mission validée » (#535). One-shot, hors DAG.
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets` (ou `--dry-run`) :
 *   classe les 10 entrées et liste le plan, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets --apply --backup <fichier>` :
 *   sauvegarde les pré-états des entrées à écrire, puis les requalifie (idempotent) ;
 * - `yarn --cwd packages/ingest ingest:missions:valider-decrets --restore <fichier>` :
 *   rétablit l'état d'une sauvegarde pour les entrées requalifiées.
 *
 * Options : `--backup <fichier>` (défaut `mission-validee-decrees-backup-<date>.json`
 * dans le répertoire courant, écrit avec `--apply` seulement ; ne doit pas exister,
 * sinon refus) ; `--restore <fichier>` (incompatible avec `--apply` et `--dry-run`,
 * la restauration écrit).
 *
 * Codes de sortie : 0 (dry-run, apply, restore réussis, ou rien à faire),
 * 1 (argument invalide, entrée inattendue, sauvegarde existante, erreur de
 * lecture ou d'écriture).
 *
 * DATABASE_URL doit être passée explicitement dans l'environnement de la commande.
 * Ce script ne charge PAS le `.env` racine (il pointe vers la prod). L'hôte visé
 * est affiché avant toute écriture. Les sauvegardes contiennent des ids de
 * mandats et d'élus : elles sont gitignorées, ne pas les committer.
 */
import { parseArgs } from 'node:util';
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  parseDecreeMode,
  runMissionValideeDecrees,
  type DecreeRunMode,
} from './run-mission-validee-decrees.js';

function fail(message: string): never {
  logger.error(message);
  process.exit(1);
}

let values: {
  apply?: boolean;
  'dry-run'?: boolean;
  backup?: string;
  restore?: string;
};
let mode: DecreeRunMode;
try {
  ({ values } = parseArgs({
    options: {
      apply: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      backup: { type: 'string' },
      restore: { type: 'string' },
    },
  }));
  mode = parseDecreeMode(values);
} catch (error) {
  fail(
    `Arguments invalides : ${error instanceof Error ? error.message : String(error)}`,
  );
}

const backupPath =
  values.backup ??
  `mission-validee-decrees-backup-${new Date().toISOString().slice(0, 10)}.json`;

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  fail('DATABASE_URL non définie (passer la base visée explicitement).');
}
let host: string;
try {
  host = new URL(databaseUrl!).hostname;
} catch {
  fail('DATABASE_URL invalide.');
}
logger.info(`Cible : ${host} (mode ${mode})`);

runMissionValideeDecrees(createDb(databaseUrl!), {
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
