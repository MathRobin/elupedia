/**
 * Helpers purs des inscriptions e-mail (alerte parrainages, liste d'attente),
 * #658 (M32T4) : normalisation de l'adresse et du chemin d'origine, jeton
 * aléatoire et son empreinte, empreinte HMAC de la liste d'opposition, durées
 * de conservation.
 *
 * Appelants : packages/shared/src/email-subscriptions.ts (fonctions de base),
 * et à terme les routes du site (#662, #659) et l'admin (#664).
 *
 * Pièges :
 * - `normalizeEmail` ne fait que trim et minuscules : la contrainte SQL
 *   `email_addresses_normalized_check` compare avec `lower(btrim(...))`. Un
 *   écart de casse sur des caractères non ASCII est possible entre JS et
 *   Postgres ; ne pas élargir la validation sans tester.
 * - La clé `EMAIL_OPT_OUT_KEY` n'est jamais écrite dans le dépôt ni en base.
 *   Sans elle, `fingerprintEmail` lève une erreur : aucune désinscription ni
 *   confirmation ne peut alors s'exécuter, ce qui est voulu.
 * - Le jeton n'est jamais stocké en clair : seule son empreinte SHA-256 va en base.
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

/** Durées de conservation décidées par Mathieu le 2027-01-01 (M32T4). */
export const EMAIL_RETENTION = {
  /** Inscription non confirmée : supprimée après ce nombre de jours. */
  unconfirmedDays: 7,
  /** Alerte parrainages : supprimée après ce nombre de jours sans envoi. */
  alerteAfterLastSendDays: 30,
  /** Liste d'attente : supprimée après ce nombre de mois suivant l'annonce. */
  waitlistMonthsAfterAnnouncement: 12,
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
 * Empreinte de la liste d'opposition : HMAC-SHA256 de l'adresse normalisée.
 * `key` vient de `getEmailOptOutKey()` ; elle ne doit jamais être une valeur
 * codée en dur.
 */
export function fingerprintEmail(email: string, key: string): string {
  const normalized = normalizeEmail(email);
  if (normalized === null) {
    throw new Error('fingerprintEmail : adresse invalide');
  }
  if (key.length < OPT_OUT_KEY_MIN_LENGTH) {
    throw new Error('fingerprintEmail : clé HMAC trop courte');
  }
  return createHmac('sha256', key).update(normalized).digest('hex');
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

/**
 * Dates limites de la purge, calculées à partir de l'instant courant et de
 * la date d'annonce de la liste d'attente (`null` si pas encore annoncée).
 * Une inscription dont la date est antérieure à la limite est expirée.
 */
export function emailPurgeCutoffs(
  now: Date,
  waitlistAnnouncedAt: Date | null,
): {
  unconfirmedBefore: Date;
  alerteBefore: Date;
  waitlistExpiredAt: Date | null;
} {
  const unconfirmedBefore = new Date(
    now.getTime() - EMAIL_RETENTION.unconfirmedDays * 86_400_000,
  );
  const alerteBefore = new Date(
    now.getTime() - EMAIL_RETENTION.alerteAfterLastSendDays * 86_400_000,
  );
  let waitlistExpiredAt: Date | null = null;
  if (waitlistAnnouncedAt) {
    waitlistExpiredAt = new Date(waitlistAnnouncedAt.getTime());
    waitlistExpiredAt.setUTCMonth(
      waitlistExpiredAt.getUTCMonth() +
        EMAIL_RETENTION.waitlistMonthsAfterAnnouncement,
    );
  }
  return { unconfirmedBefore, alerteBefore, waitlistExpiredAt };
}
