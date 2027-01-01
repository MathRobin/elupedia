/**
 * Point d'entrée CLI du rattrapage du crédit des photos Wikimedia Commons (#727).
 * Voir run-photo-credits.ts.
 *
 * Commandes :
 * - `ingest:photos:credits` : dry-run, rien n'est écrit (défaut) ;
 * - `... --apply --backup <fichier>` : sauvegarde hors dépôt, puis écriture ;
 * - `... --restore <fichier>` : remet l'état de la sauvegarde (écrit) ;
 * - `--limit <n>` : au plus n fiches (échantillon).
 * DATABASE_URL doit être passée à la commande : le .env racine pointe vers la prod.
 */
import { createDb } from '@elupedia/shared';
import { logger } from './logger.js';
import { runPhotoCredits } from './run-photo-credits.js';

function valueOf(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} attend une valeur`);
  }
  return value;
}

function limitOf(): number | null {
  const raw = valueOf('--limit');
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error('--limit attend un entier positif');
  }
  return n;
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL absente de l'environnement : commande non lancée.",
    );
  }
  const apply = process.argv.includes('--apply');
  const restoreFile = valueOf('--restore');
  if (restoreFile && (apply || process.argv.includes('--dry-run'))) {
    throw new Error('--restore ne se combine pas avec --apply ni --dry-run');
  }
  const report = await runPhotoCredits(createDb(), {
    apply,
    backupFile: valueOf('--backup'),
    restoreFile,
    limit: limitOf(),
  });
  logger.info(
    `Bilan (${report.mode}) : ${report.candidates} fiche(s) lue(s), ${report.written} écrite(s).`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Rattrapage des crédits photo failed: ${error}`);
    process.exit(1);
  });
