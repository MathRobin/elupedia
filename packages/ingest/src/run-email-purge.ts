/**
 * Orchestration de `ingest:email:purge` (M32T4, #658) : lit les options de la
 * ligne de commande et lance la purge des inscriptions e-mail. Aucune source
 * externe : seulement la base.
 *
 * Appelants : main-email-purge.ts.
 * Pièges : sans `--announced` ni `--abandoned`, la liste d'attente n'est pas
 * purgée (rapport `waitlistPending`) ; `--dry-run` ne supprime rien. La date
 * d'annonce doit être au format AAAA-MM-JJ. Ne charge pas le `.env` racine.
 */
import { createDb, purgeEmailSubscriptions } from '@elupedia/shared';
import type { EmailPurgeReport } from '@elupedia/shared';
import { logger } from './logger.js';

export const EMAIL_PURGE_USAGE =
  'Usage : ingest:email:purge [--dry-run] [--announced AAAA-MM-JJ] [--abandoned]';

export type EmailPurgeArgs = {
  dryRun: boolean;
  waitlistAnnouncedAt: Date | null;
  waitlistAbandoned: boolean;
};

/** Lit les arguments. Lève une erreur sur une option inconnue ou une date invalide. */
export function parseEmailPurgeArgs(argv: string[]): EmailPurgeArgs {
  const args: EmailPurgeArgs = {
    dryRun: false,
    waitlistAnnouncedAt: null,
    waitlistAbandoned: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--abandoned') {
      args.waitlistAbandoned = true;
    } else if (arg === '--announced') {
      const value = argv[++i];
      if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error('--announced attend une date AAAA-MM-JJ');
      }
      const date = new Date(`${value}T00:00:00Z`);
      if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
      ) {
        throw new Error(`date d'annonce invalide : ${value}`);
      }
      args.waitlistAnnouncedAt = date;
    } else {
      throw new Error(`option inconnue : ${arg}`);
    }
  }
  if (args.waitlistAbandoned && args.waitlistAnnouncedAt) {
    throw new Error('--announced et --abandoned sont incompatibles');
  }
  return args;
}

/** Lance la purge et journalise le rapport. Renvoie le rapport. */
export async function runEmailPurge(
  args: EmailPurgeArgs,
  db: ReturnType<typeof createDb> = createDb(),
): Promise<EmailPurgeReport> {
  const report = await purgeEmailSubscriptions(db, {
    dryRun: args.dryRun,
    waitlistAnnouncedAt: args.waitlistAnnouncedAt,
    waitlistAbandoned: args.waitlistAbandoned,
  });
  logger.info(
    `Purge inscriptions e-mail${report.dryRun ? ' (dry-run, rien supprimé)' : ''} : ` +
      `désinscrites ${report.unsubscribed}, non confirmées ${report.unconfirmed}, ` +
      `alertes expirées ${report.alerteExpired}, liste d'attente ${report.waitlistExpired}, ` +
      `adresses orphelines ${report.orphanAddresses}` +
      (report.waitlistPending
        ? " ; liste d'attente non purgée (ni --announced ni --abandoned)"
        : ''),
  );
  return report;
}
