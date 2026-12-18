/**
 * Point d'entrée CLI de la requalification des « missions » AN (#522).
 *
 * Commandes :
 * - `yarn --cwd packages/ingest ingest:missions:requalifier` (ou `--dry-run`) :
 *   liste le plan, n'écrit rien ;
 * - `yarn --cwd packages/ingest ingest:missions:requalifier --apply` : écrit
 *   une décision `mission_validee` par mandat (`applyMandateCorrection`).
 *
 * Options : `--expected <n>` (défaut 407, audit du 18/12/2026) ;
 * `--accepter-ecart` (lot hors tolérance de 5 % accepté) ; `--journal <fichier>`
 * (défaut `.mission-requalification-journal.json`, écrit avec `--apply` seulement).
 *
 * DATABASE_URL doit être passée explicitement dans l'environnement de la commande.
 * Ce script ne charge PAS le `.env` racine (il pointe vers la prod). L'hôte visé
 * est affiché avant toute écriture.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { runMissionRequalification } from './run-mission-requalification.js';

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
const journalPath =
  valueOf('--journal') ?? '.mission-requalification-journal.json';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  logger.error(
    'DATABASE_URL non définie (passer la base de dev explicitement).',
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
  decidedBy: 'ingest:missions-requalifier (#522)',
  journalPath: apply ? journalPath : undefined,
})
  .then((result) => {
    const errors = result.journal.filter((j) => j.status === 'error').length;
    process.exit(errors > 0 ? 2 : 0);
  })
  .catch((error) => {
    logger.error(`Requalification des missions échouée : ${error}`);
    process.exit(1);
  });
