/**
 * Point d'entrée CLI de la requalification des « missions » AN (#522).
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:missions:requalifier` (ou `--dry-run`) :
 *   liste le plan et les acteurs mixtes, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:missions:requalifier --apply --decided-by <e-mail>` :
 *   écrit une décision `mission_validee` par mandat (`applyMandateCorrection`).
 *
 * Options : `--decided-by <e-mail>` (obligatoire avec `--apply`, pas de valeur par
 * défaut : c'est l'auteur tracé dans `mandate_corrections.decided_by`) ;
 * `--expected <n>` (défaut 407, audit du 18/12/2026) ; `--accepter-ecart` (plan non
 * vide hors tolérance de 5 % accepté) ; `--journal <fichier>` (défaut
 * `.mission-requalification-journal-<horodatage>.json`, un fichier par run, écrit
 * avec `--apply` seulement).
 *
 * Codes de sortie : 0 (dry-run, apply réussi, plan vide), 1 (garde-fou, auteur
 * manquant, jeu AN vide, erreur de lecture), 2 (au moins une décision en erreur).
 *
 * DATABASE_URL doit être passée explicitement dans l'environnement de la commande.
 * Ce script ne charge PAS le `.env` racine (il pointe vers la prod). L'hôte visé
 * est affiché avant toute écriture.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import {
  missionExitCode,
  runMissionRequalification,
} from './run-mission-requalification.js';

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');
const dryRun = argv.includes('--dry-run');
if (apply && dryRun) {
  logger.error(
    '--apply et --dry-run sont incompatibles ; sans flag, le script fait un dry-run.',
  );
  process.exit(1);
}

const valueOf = (flag: string): string | undefined => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};
const expectedRaw = valueOf('--expected') ?? '407';
const expected = Number(expectedRaw);
if (!Number.isInteger(expected) || expected < 0) {
  logger.error(`--expected invalide : ${expectedRaw}`);
  process.exit(1);
}
const decidedBy = valueOf('--decided-by')?.trim();
if (apply && (!decidedBy || !decidedBy.includes('@'))) {
  logger.error(
    '--apply exige --decided-by <e-mail> (auteur tracé dans mandate_corrections.decided_by).',
  );
  process.exit(1);
}
// Journal horodaté par run : un run ultérieur (même vide) n'écrase jamais le précédent.
const journalPath =
  valueOf('--journal') ??
  `.mission-requalification-journal-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;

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
logger.info(
  `Cible : ${host} (${apply ? 'ÉCRITURE --apply' : 'lecture seule, dry-run'})`,
);

runMissionRequalification(createDb(databaseUrl), {
  apply,
  expected,
  acceptSizeDeviation: argv.includes('--accepter-ecart'),
  decidedBy,
  journalPath: apply ? journalPath : undefined,
})
  .then((result) => {
    const code = missionExitCode(result);
    if (code !== 0)
      logger.error(`Décisions en erreur : code de sortie ${code}`);
    process.exit(code);
  })
  .catch((error) => {
    logger.error(`Requalification des missions échouée : ${error}`);
    process.exit(1);
  });
