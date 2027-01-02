/**
 * Orchestration de `ingest:email:purge` (M32T4, #658) : lit les options de la
 * ligne de commande et lance la purge des inscriptions e-mail. Aucune source
 * externe : seulement la base.
 *
 * Appelants : main-email-purge.ts. Import de la purge depuis le module direct de
 * shared (hors index, qui n'embarque pas `node:crypto` dans le code navigateur).
 * Pièges : sans `--alerte-last-send`, aucune alerte n'est purgée (rapport
 * `alertePending`) ; sans `--announced` ni `--abandoned`, la liste d'attente
 * n'est pas purgée (rapport `waitlistPending`) ; `--dry-run` ne supprime rien.
 * Les dates doivent être au format AAAA-MM-JJ. Ne charge pas le `.env` racine.
 */
import { createDb } from '@elupedia/shared';
import {
  purgeEmailSubscriptions,
  type EmailPurgeReport,
} from '@elupedia/shared/src/email-subscriptions.js';
import { logger } from './logger.js';

export const EMAIL_PURGE_USAGE =
  'Usage : ingest:email:purge [--dry-run] [--alerte-last-send AAAA-MM-JJ] [--announced AAAA-MM-JJ] [--abandoned]';

export type EmailPurgeArgs = {
  dryRun: boolean;
  /** Date du dernier envoi de la campagne d'alerte ; `null` : aucune alerte purgée. */
  alerteLastSendAt: Date | null;
  waitlistAnnouncedAt: Date | null;
  waitlistAbandoned: boolean;
};

/** Lit une date AAAA-MM-JJ (UTC, minuit). Lève une erreur si elle est mal formée ou impossible. */
function parseDateArg(option: string, value: string | undefined): Date {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${option} attend une date AAAA-MM-JJ`);
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error(`date invalide pour ${option} : ${value}`);
  }
  return date;
}

/** Lit les arguments. Lève une erreur sur une option inconnue ou une date invalide. */
export function parseEmailPurgeArgs(argv: string[]): EmailPurgeArgs {
  const args: EmailPurgeArgs = {
    dryRun: false,
    alerteLastSendAt: null,
    waitlistAnnouncedAt: null,
    waitlistAbandoned: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg === '--abandoned') {
      args.waitlistAbandoned = true;
    } else if (arg === '--alerte-last-send') {
      args.alerteLastSendAt = parseDateArg(arg, argv[++i]);
    } else if (arg === '--announced') {
      args.waitlistAnnouncedAt = parseDateArg(arg, argv[++i]);
    } else {
      throw new Error(`option inconnue : ${arg}`);
    }
  }
  if (args.waitlistAbandoned && args.waitlistAnnouncedAt) {
    throw new Error('--announced et --abandoned sont incompatibles');
  }
  return args;
}

/** Lance la purge et journalise le rapport (compteurs seulement, aucune adresse). Renvoie le rapport. */
export async function runEmailPurge(
  args: EmailPurgeArgs,
  db: ReturnType<typeof createDb> = createDb(),
): Promise<EmailPurgeReport> {
  const report = await purgeEmailSubscriptions(db, {
    dryRun: args.dryRun,
    alerteLastSendAt: args.alerteLastSendAt,
    waitlistAnnouncedAt: args.waitlistAnnouncedAt,
    waitlistAbandoned: args.waitlistAbandoned,
  });
  logger.info(
    `Purge inscriptions e-mail${report.dryRun ? ' (dry-run, rien supprimé)' : ''} : ` +
      `désinscrites ${report.unsubscribed}, non confirmées ${report.unconfirmed}, ` +
      `alertes expirées ${report.alerteExpired}, liste d'attente ${report.waitlistExpired}, ` +
      `adresses orphelines ${report.orphanAddresses}` +
      (report.alertePending
        ? ' ; alertes non purgées (pas de --alerte-last-send, ou délai non échu)'
        : '') +
      (report.waitlistPending
        ? " ; liste d'attente non purgée (ni --announced ni --abandoned, ou délai non échu)"
        : ''),
  );
  return report;
}
