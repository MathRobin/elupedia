/**
 * Point d'entrée CLI de la réparation des rattachements sénateur ambigus (#617).
 * Voir run-senat-repair-homonymes.ts.
 *
 * Commandes :
 * - `ingest:senat:repair-homonymes` : dry-run, rien n'est écrit (défaut) ;
 * - `... --apply --backup <fichier>` : sauvegarde hors dépôt puis application ;
 * - `... --restore <fichier>` : remet l'état de la sauvegarde (écrit).
 * `--list <fichier>` écrit la liste nominative hors dépôt (fichier neuf).
 * DATABASE_URL doit être passée à la commande : le .env racine pointe vers la prod.
 */
import { logger } from './logger.js';
import {
  runSenatRepairHomonymes,
  runSenatRepairRestore,
} from './run-senat-repair-homonymes.js';

function valueOf(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${flag} attend un chemin de fichier`);
  }
  return value;
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL absente de l'environnement : commande non lancée.",
    );
  }
  const restoreFile = valueOf('--restore');
  const apply = process.argv.includes('--apply');
  if (restoreFile) {
    if (apply || process.argv.includes('--dry-run')) {
      throw new Error('--restore ne se combine pas avec --apply ni --dry-run');
    }
    const count = await runSenatRepairRestore(restoreFile);
    logger.info(`Restauration terminée (${count} entrée(s)).`);
    return;
  }
  const report = await runSenatRepairHomonymes({
    apply,
    backupFile: valueOf('--backup'),
    listFile: valueOf('--list'),
  });
  logger.info(
    `Bilan (${report.mode}) : ${report.mandatesDeleted} mandat(s) à retirer, ${report.merges} fusion(s), ` +
      `${Object.values(report.skipped.byRule).reduce((a, b) => a + b, 0)} cas intact(s).`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    logger.error(`Réparation homonymes sénat failed: ${error}`);
    process.exit(1);
  });
