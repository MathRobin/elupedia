/**
 * Helpers purs des inscriptions e-mail (alerte parrainages, liste d'attente),
 * #658 (M32T4) : normalisation de l'adresse et du chemin d'origine, jeton
 * aléatoire et son empreinte, empreinte HMAC de la liste d'opposition par
 * type, durées de conservation, masquage des erreurs de base.
 *
 * Appelants : packages/shared/src/email-subscriptions.ts (fonctions de base),
 * et à terme les routes du site (#662, #659) ; l'admin (#664) les utilise déjà.
 *
 * Pièges :
 * - `normalizeEmail` ne fait que trim et minuscules : la contrainte SQL
 *   `email_addresses_normalized_check` compare avec `lower(btrim(...))`. Un
 *   écart de casse sur des caractères non ASCII est possible entre JS et
 *   Postgres ; ne pas élargir la validation sans tester.
 * - La clé `EMAIL_OPT_OUT_KEY` n'est jamais écrite dans le dépôt ni en base.
 *   Sans elle, `getEmailOptOutKey` lève une erreur : aucune désinscription,
 *   confirmation ni liste de destinataires ne peut alors s'exécuter, ce qui
 *   est voulu (pas de repli silencieux).
 * - L'empreinte d'opposition inclut le type : une désinscription de l'alerte
 *   ne bloque pas la liste d'attente, et réciproquement (choix de l'agent,
 *   à valider par Mathieu). Changer cette règle change toutes les empreintes.
 * - Le jeton n'est jamais stocké en clair : seule son empreinte SHA-256 va en base.
 * - Les erreurs de base peuvent contenir les paramètres de la requête (adresse,
 *   jeton) : `masqueErreurBase` les remplace par un message sans détail ni cause.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

/** Longueur maximale d'une adresse (RFC 5321) et d'un chemin d'origine. */
export const EMAIL_MAX_LENGTH = 320;
export const SOURCE_PATH_MAX_LENGTH = 200;

/** Nom de la variable d'environnement de la clé HMAC (valeur hors dépôt). */
export const EMAIL_OPT_OUT_KEY_ENV = 'EMAIL_OPT_OUT_KEY';
const OPT_OUT_KEY_MIN_LENGTH = 32;

/** Octets aléatoires du jeton : 32 octets, soit 256 bits (minimum exigé : 128). */
const TOKEN_BYTES = 32;

const DAY_MS = 86_400_000;

/**
 * Durées de conservation décidées par Mathieu le 2027-01-01 (M32T4).
 * Le ticket ne fixe pas de durée pour les désinscrites : elles sont purgées
 * à la purge suivante (choix de l'agent, à valider par Mathieu).
 */
export const EMAIL_RETENTION = {
  /** Inscription non confirmée : supprimée, et lien refusé, après ce nombre de jours suivant le consentement. */
  unconfirmedDays: 7,
  /** Alerte parrainages : supprimée 30 jours après la date de dernier envoi de la campagne (fournie explicitement). */
  alerteDaysAfterLastSend: 30,
  /** Liste d'attente : supprimée après ce nombre de mois suivant l'annonce. */
  waitlistMonthsAfterAnnouncement: 12,
  /**
   * Adresse sans inscription : supprimée seulement si elle n'a pas été touchée
   * depuis ce nombre d'heures. Évite qu'une purge efface une adresse dont une
   * demande est en cours (choix technique de l'agent : la base HTTP n'a pas de transaction).
   */
  orphanGraceHours: 24,
} as const;

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalise une adresse saisie : espaces retirés, minuscules. Renvoie `null`
 * si le résultat n'a pas la forme `local@domaine.tld` ou dépasse 320 caractères.
 */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX_LENGTH) return null;
  return EMAIL_SHAPE.test(email) ? email : null;
}

/**
 * Chemin d'origine seul : on retire query et ancre, on exige un chemin
 * absolu. Renvoie `null` si le résultat est vide, invalide ou trop long.
 */
export function normalizeSourcePath(
  raw: string | null | undefined,
): string | null {
  if (raw == null) return null;
  const path = raw.split(/[?#]/, 1)[0].trim();
  if (!path.startsWith('/') || path.length > SOURCE_PATH_MAX_LENGTH)
    return null;
  return path;
}

/** Jeton de confirmation et de désinscription, en base64url (256 bits). */
export function generateSubscriptionToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** Empreinte SHA-256 hexadécimale du jeton : c'est elle qui est stockée. */
export function hashSubscriptionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Empreinte de la liste d'opposition pour un type : HMAC-SHA256 de l'adresse
 * normalisée, précédée du type (séparés par un saut de ligne, qui ne peut pas
 * figurer dans une adresse normalisée). `key` vient de `getEmailOptOutKey()`.
 */
export function fingerprintEmail(
  email: string,
  kind: string,
  key: string,
): string {
  const normalized = normalizeEmail(email);
  if (normalized === null) {
    throw new Error('fingerprintEmail : adresse invalide');
  }
  if (key.length < OPT_OUT_KEY_MIN_LENGTH) {
    throw new Error('fingerprintEmail : clé HMAC trop courte');
  }
  return createHmac('sha256', key)
    .update(`${kind}\n${normalized}`)
    .digest('hex');
}

/**
 * Lit la clé HMAC dans l'environnement. Lève une erreur si elle est absente
 * ou trop courte (moins de 32 caractères).
 */
export function getEmailOptOutKey(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const key = env[EMAIL_OPT_OUT_KEY_ENV];
  if (!key) {
    throw new Error(`${EMAIL_OPT_OUT_KEY_ENV} absente de l'environnement`);
  }
  if (key.length < OPT_OUT_KEY_MIN_LENGTH) {
    throw new Error(
      `${EMAIL_OPT_OUT_KEY_ENV} trop courte (minimum ${OPT_OUT_KEY_MIN_LENGTH} caractères)`,
    );
  }
  return key;
}

/** Vrai si une inscription non confirmée ne peut plus être confirmée (délai dépassé). */
export function isConfirmationExpired(consentAt: Date, now: Date): boolean {
  return (
    now.getTime() - consentAt.getTime() >=
    EMAIL_RETENTION.unconfirmedDays * DAY_MS
  );
}

/**
 * Dates limites de la purge. `alerteLastSendAt` et `waitlistAnnouncedAt` sont
 * fournies explicitement par l'opérateur (options de la commande) ; `null`
 * signifie que la règle correspondante ne purge rien.
 */
export function emailPurgeCutoffs(
  now: Date,
  alerteLastSendAt: Date | null,
  waitlistAnnouncedAt: Date | null,
): {
  unconfirmedBefore: Date;
  alerteExpiredAt: Date | null;
  waitlistExpiredAt: Date | null;
  orphanBefore: Date;
} {
  const orphanBefore = new Date(
    now.getTime() - EMAIL_RETENTION.orphanGraceHours * 3_600_000,
  );
  const unconfirmedBefore = new Date(
    now.getTime() - EMAIL_RETENTION.unconfirmedDays * DAY_MS,
  );
  let alerteExpiredAt: Date | null = null;
  if (alerteLastSendAt) {
    alerteExpiredAt = new Date(
      alerteLastSendAt.getTime() +
        EMAIL_RETENTION.alerteDaysAfterLastSend * DAY_MS,
    );
  }
  let waitlistExpiredAt: Date | null = null;
  if (waitlistAnnouncedAt) {
    waitlistExpiredAt = new Date(waitlistAnnouncedAt.getTime());
    waitlistExpiredAt.setUTCMonth(
      waitlistExpiredAt.getUTCMonth() +
        EMAIL_RETENTION.waitlistMonthsAfterAnnouncement,
    );
  }
  return {
    unconfirmedBefore,
    alerteExpiredAt,
    waitlistExpiredAt,
    orphanBefore,
  };
}

/**
 * Message d'erreur de base sans détail : le message et la cause d'une erreur
 * Drizzle contiennent la requête et ses paramètres (adresse, jeton).
 */
export function masqueErreurBase(operation: string): Error {
  return new Error(
    `${operation} : erreur de base de données (détail masqué, il peut contenir une adresse ou un jeton)`,
  );
}
