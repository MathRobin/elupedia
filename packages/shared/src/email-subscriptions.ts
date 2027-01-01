/**
 * Fonctions de base des inscriptions e-mail (alerte parrainages, liste
 * d'attente), #658 (M32T4) : création, confirmation, désinscription, liste des
 * destinataires, suppression définitive d'une adresse, purge selon les durées
 * de conservation. Ni formulaire ni envoi ici : les routes (#662, #659), la
 * page d'administration (#664) et le DAG appellent ces fonctions.
 *
 * Fonctions exportées, utilisées par les tickets suivants :
 * - `createEmailSubscription` : inscription non confirmée, renvoie le jeton
 *   en clair une seule fois (à mettre dans le lien de confirmation).
 * - `confirmEmailSubscription` : confirme par jeton, retire l'opposition.
 * - `unsubscribeEmailSubscription` : désinscrit l'adresse de tous ses types
 *   et l'inscrit dans `email_opt_outs`.
 * - `listEmailRecipients` : la seule fonction qui rend des destinataires
 *   (confirmées, non désinscrites, non opposées).
 * - `recordEmailSubscriptionSent` : à appeler après chaque envoi (alerte).
 * - `deleteEmailAddress` : suppression définitive d'une adresse et de ses inscriptions.
 * - `purgeEmailSubscriptions` : purge selon `EMAIL_RETENTION`, avec `dryRun`.
 *
 * Appelants : packages/ingest/src/run-email-purge.ts ; à venir : #662, #659, #664.
 *
 * Pièges :
 * - Le driver Neon HTTP n'a pas de transactions : chaque fonction enchaîne
 *   des requêtes. Un échec entre deux requêtes laisse un état partiel, sans
 *   donnée inventée ; la création renvoie une erreur si deux requêtes se
 *   croisent sur la même adresse (index unique partiel).
 * - Le jeton n'est rendu qu'à la création : il n'est jamais relu.
 * - Désinscrire vaut pour tous les types de l'adresse (opposition globale).
 *   Une nouvelle inscription confirmée retire l'opposition, car c'est un
 *   consentement neuf de la personne.
 * - Les désinscriptions et les non confirmées sont supprimées à la purge ; la
 *   liste d'opposition, elle, n'est jamais purgée.
 * - Les requêtes de destinataires chargent toute la liste d'opposition en
 *   mémoire pour la comparer par empreinte (petite table attendue).
 */
import { and, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { createDb } from './db.js';
import {
  emailAddresses,
  emailOptOuts,
  emailSubscriptions,
  type EmailPlannedFormula,
  type EmailSubscriptionKind,
  EMAIL_SUBSCRIPTION_KINDS,
  EMAIL_PLANNED_FORMULAS,
} from './schema/index.js';
import {
  emailPurgeCutoffs,
  fingerprintEmail,
  generateSubscriptionToken,
  getEmailOptOutKey,
  hashSubscriptionToken,
  normalizeEmail,
  normalizeSourcePath,
} from './email-subscription-utils.js';

type Db = ReturnType<typeof createDb>;

export type CreateEmailSubscriptionInput = {
  email: string;
  kind: EmailSubscriptionKind;
  /** Version du texte de consentement affiché (ex. `2027-01`). */
  consentVersion: string;
  /** Page d'origine ; les paramètres et l'ancre sont retirés. */
  sourcePath?: string | null;
  /** Formule envisagée, liste d'attente seulement, facultative. */
  plannedFormula?: EmailPlannedFormula | null;
  now?: Date;
};

export type CreateEmailSubscriptionResult =
  | { status: 'created'; token: string; subscriptionId: string }
  /** Une inscription non confirmée existait : nouveau jeton et nouveau consentement. */
  | { status: 'pending_renewed'; token: string; subscriptionId: string }
  /** Déjà confirmée : aucune modification. */
  | { status: 'already_active' }
  | { status: 'invalid_email' };

/**
 * Crée une inscription non confirmée pour une adresse et un type. L'adresse
 * est créée si besoin. Si une inscription non confirmée existe déjà pour ce
 * type, elle reçoit un nouveau jeton et un nouveau consentement (l'ancien
 * lien cesse de marcher).
 *
 * Lève une erreur si `plannedFormula` est donnée pour un autre type que la
 * liste d'attente, ou si `consentVersion` est vide.
 */
export async function createEmailSubscription(
  db: Db,
  input: CreateEmailSubscriptionInput,
): Promise<CreateEmailSubscriptionResult> {
  const email = normalizeEmail(input.email);
  if (email === null) return { status: 'invalid_email' };
  if (!(EMAIL_SUBSCRIPTION_KINDS as readonly string[]).includes(input.kind)) {
    throw new Error(`type d'inscription inconnu : ${input.kind}`);
  }
  if (input.plannedFormula) {
    if (input.kind !== 'liste_attente') {
      throw new Error("formule envisagée réservée à la liste d'attente");
    }
    if (
      !(EMAIL_PLANNED_FORMULAS as readonly string[]).includes(
        input.plannedFormula,
      )
    ) {
      throw new Error(`formule inconnue : ${input.plannedFormula}`);
    }
  }
  if (input.consentVersion.trim().length === 0) {
    throw new Error('version du consentement manquante');
  }

  const now = input.now ?? new Date();
  const token = generateSubscriptionToken();
  const tokenHash = hashSubscriptionToken(token);
  const sourcePath = normalizeSourcePath(input.sourcePath);
  const plannedFormula = input.plannedFormula ?? null;

  await db
    .insert(emailAddresses)
    .values({ email })
    .onConflictDoNothing({ target: emailAddresses.email });
  const [address] = await db
    .select({ id: emailAddresses.id })
    .from(emailAddresses)
    .where(eq(emailAddresses.email, email))
    .limit(1);

  const [active] = await db
    .select({
      id: emailSubscriptions.id,
      confirmedAt: emailSubscriptions.confirmedAt,
    })
    .from(emailSubscriptions)
    .where(
      and(
        eq(emailSubscriptions.addressId, address.id),
        eq(emailSubscriptions.kind, input.kind),
        isNull(emailSubscriptions.unsubscribedAt),
      ),
    )
    .limit(1);

  if (active && active.confirmedAt) {
    return { status: 'already_active' };
  }
  if (active) {
    await db
      .update(emailSubscriptions)
      .set({
        tokenHash,
        consentAt: now,
        consentVersion: input.consentVersion,
        sourcePath,
        plannedFormula,
        updatedAt: now,
      })
      .where(eq(emailSubscriptions.id, active.id));
    return { status: 'pending_renewed', token, subscriptionId: active.id };
  }

  const [row] = await db
    .insert(emailSubscriptions)
    .values({
      addressId: address.id,
      kind: input.kind,
      consentAt: now,
      consentVersion: input.consentVersion,
      tokenHash,
      sourcePath,
      plannedFormula,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: emailSubscriptions.id });
  return { status: 'created', token, subscriptionId: row.id };
}

export type ConfirmEmailSubscriptionResult = {
  status: 'confirmed' | 'already_confirmed' | 'unsubscribed' | 'not_found';
};

/**
 * Confirme l'inscription liée au jeton. Retire l'adresse de la liste
 * d'opposition : la personne se réinscrit d'elle-même.
 */
export async function confirmEmailSubscription(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<ConfirmEmailSubscriptionResult> {
  const key = getEmailOptOutKey();
  const [row] = await db
    .select({
      id: emailSubscriptions.id,
      addressId: emailSubscriptions.addressId,
      confirmedAt: emailSubscriptions.confirmedAt,
      unsubscribedAt: emailSubscriptions.unsubscribedAt,
    })
    .from(emailSubscriptions)
    .where(eq(emailSubscriptions.tokenHash, hashSubscriptionToken(token)))
    .limit(1);
  if (!row) return { status: 'not_found' };
  if (row.unsubscribedAt) return { status: 'unsubscribed' };
  if (row.confirmedAt) return { status: 'already_confirmed' };

  const [address] = await db
    .select({ email: emailAddresses.email })
    .from(emailAddresses)
    .where(eq(emailAddresses.id, row.addressId))
    .limit(1);

  await db
    .update(emailSubscriptions)
    .set({ confirmedAt: now, updatedAt: now })
    .where(
      and(
        eq(emailSubscriptions.id, row.id),
        isNull(emailSubscriptions.confirmedAt),
      ),
    );
  await db
    .delete(emailOptOuts)
    .where(eq(emailOptOuts.fingerprint, fingerprintEmail(address.email, key)));
  return { status: 'confirmed' };
}

export type UnsubscribeEmailSubscriptionResult = {
  status: 'unsubscribed' | 'already_unsubscribed' | 'not_found';
};

/**
 * Désinscrit l'adresse liée au jeton de tous ses types actifs et ajoute son
 * empreinte à la liste d'opposition. Idempotent.
 */
export async function unsubscribeEmailSubscription(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<UnsubscribeEmailSubscriptionResult> {
  const key = getEmailOptOutKey();
  const [row] = await db
    .select({ addressId: emailSubscriptions.addressId })
    .from(emailSubscriptions)
    .where(eq(emailSubscriptions.tokenHash, hashSubscriptionToken(token)))
    .limit(1);
  if (!row) return { status: 'not_found' };

  const [address] = await db
    .select({ email: emailAddresses.email })
    .from(emailAddresses)
    .where(eq(emailAddresses.id, row.addressId))
    .limit(1);

  const updated = await db
    .update(emailSubscriptions)
    .set({ unsubscribedAt: now, updatedAt: now })
    .where(
      and(
        eq(emailSubscriptions.addressId, row.addressId),
        isNull(emailSubscriptions.unsubscribedAt),
      ),
    )
    .returning({ id: emailSubscriptions.id });
  await db
    .insert(emailOptOuts)
    .values({
      fingerprint: fingerprintEmail(address.email, key),
      createdAt: now,
    })
    .onConflictDoNothing({ target: emailOptOuts.fingerprint });

  return {
    status: updated.length > 0 ? 'unsubscribed' : 'already_unsubscribed',
  };
}

export type EmailRecipient = {
  subscriptionId: string;
  email: string;
};

/**
 * Destinataires d'un type : inscriptions confirmées, non désinscrites, dont
 * l'adresse n'est pas dans la liste d'opposition. C'est la seule fonction qui
 * rend des destinataires : une inscription non confirmée ne reçoit que
 * l'e-mail de confirmation, envoyé hors de cette fonction.
 */
export async function listEmailRecipients(
  db: Db,
  kind: EmailSubscriptionKind,
): Promise<EmailRecipient[]> {
  const key = getEmailOptOutKey();
  const rows = await db
    .select({
      subscriptionId: emailSubscriptions.id,
      email: emailAddresses.email,
    })
    .from(emailSubscriptions)
    .innerJoin(
      emailAddresses,
      eq(emailAddresses.id, emailSubscriptions.addressId),
    )
    .where(
      and(
        eq(emailSubscriptions.kind, kind),
        isNotNull(emailSubscriptions.confirmedAt),
        isNull(emailSubscriptions.unsubscribedAt),
      ),
    );
  const optOuts = new Set(
    (
      await db
        .select({ fingerprint: emailOptOuts.fingerprint })
        .from(emailOptOuts)
    ).map((r) => r.fingerprint),
  );
  return rows.filter((r) => !optOuts.has(fingerprintEmail(r.email, key)));
}

/** Enregistre l'envoi d'un e-mail pour ces inscriptions (date du dernier envoi). */
export async function recordEmailSubscriptionSent(
  db: Db,
  subscriptionIds: string[],
  now: Date = new Date(),
): Promise<void> {
  if (subscriptionIds.length === 0) return;
  await db
    .update(emailSubscriptions)
    .set({ lastSentAt: now, updatedAt: now })
    .where(inArray(emailSubscriptions.id, subscriptionIds));
}

export type DeleteEmailAddressResult = {
  deleted: boolean;
  subscriptionsDeleted: number;
};

/**
 * Suppression définitive d'une adresse et de toutes ses inscriptions (cascade).
 * La liste d'opposition n'est pas touchée : l'opposition reste honorée.
 */
export async function deleteEmailAddress(
  db: Db,
  rawEmail: string,
): Promise<DeleteEmailAddressResult> {
  const email = normalizeEmail(rawEmail);
  if (email === null) return { deleted: false, subscriptionsDeleted: 0 };
  const [address] = await db
    .select({ id: emailAddresses.id })
    .from(emailAddresses)
    .where(eq(emailAddresses.email, email))
    .limit(1);
  if (!address) return { deleted: false, subscriptionsDeleted: 0 };

  const subs = await db
    .select({ id: emailSubscriptions.id })
    .from(emailSubscriptions)
    .where(eq(emailSubscriptions.addressId, address.id));
  await db.delete(emailAddresses).where(eq(emailAddresses.id, address.id));
  return { deleted: true, subscriptionsDeleted: subs.length };
}

export type EmailPurgeOptions = {
  now?: Date;
  /** Compte sans supprimer. */
  dryRun?: boolean;
  /** Date d'annonce d'ouverture de l'offre ; `null` tant qu'elle n'est pas annoncée. */
  waitlistAnnouncedAt?: Date | null;
  /** Offre abandonnée : toute la liste d'attente est supprimée. */
  waitlistAbandoned?: boolean;
};

export type EmailPurgeReport = {
  dryRun: boolean;
  /** Inscriptions désinscrites, supprimées. */
  unsubscribed: number;
  /** Inscriptions non confirmées de plus de 7 jours. */
  unconfirmed: number;
  /** Alertes sans envoi depuis 30 jours (ou confirmées depuis 30 jours sans envoi). */
  alerteExpired: number;
  /** Liste d'attente : offre abandonnée ou 12 mois après l'annonce. */
  waitlistExpired: number;
  /** La liste d'attente n'a pas été purgée : ni annonce ni abandon renseignés. */
  waitlistPending: boolean;
  /** Adresses sans aucune inscription restante. */
  orphanAddresses: number;
};

/**
 * Purge des inscriptions selon `EMAIL_RETENTION` (M32T4). Les catégories sont
 * exclusives et appliquées dans l'ordre : désinscrites, non confirmées,
 * alertes expirées, liste d'attente. Le mode `dryRun` utilise les mêmes
 * critères que la suppression. La liste d'opposition n'est jamais purgée.
 */
export async function purgeEmailSubscriptions(
  db: Db,
  options: EmailPurgeOptions = {},
): Promise<EmailPurgeReport> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? false;
  const announced = options.waitlistAnnouncedAt ?? null;
  const abandoned = options.waitlistAbandoned ?? false;
  const cutoffs = emailPurgeCutoffs(now, announced);
  const waitlistDue =
    abandoned ||
    (cutoffs.waitlistExpiredAt !== null && now >= cutoffs.waitlistExpiredAt);

  // Chaque règle est entre parenthèses : `and` lie plus fort que `or`.
  const unsubscribedRule = sql`(${emailSubscriptions.unsubscribedAt} is not null)`;
  const unconfirmedRule = sql`(${emailSubscriptions.confirmedAt} is null and ${emailSubscriptions.createdAt} < ${cutoffs.unconfirmedBefore})`;
  const alerteRule = sql`(${emailSubscriptions.kind} = 'alerte_parrainages' and ${emailSubscriptions.confirmedAt} is not null and coalesce(${emailSubscriptions.lastSentAt}, ${emailSubscriptions.confirmedAt}) < ${cutoffs.alerteBefore})`;
  const waitlistRule = waitlistDue
    ? sql`(${emailSubscriptions.kind} = 'liste_attente')`
    : sql`(false)`;

  // Catégories exclusives : chaque règle exclut les précédentes.
  const unsubscribedOnly = unsubscribedRule;
  const unconfirmedOnly = sql`(${unconfirmedRule} and not ${unsubscribedRule})`;
  const alerteOnly = sql`(${alerteRule} and not (${unsubscribedRule} or ${unconfirmedRule}))`;
  const waitlistOnly = sql`(${waitlistRule} and not (${unsubscribedRule} or ${unconfirmedRule} or ${alerteRule}))`;
  const anyExpired = sql`(${unsubscribedRule} or ${unconfirmedRule} or ${alerteRule} or ${waitlistRule})`;

  const steps = [
    { key: 'unsubscribed', where: unsubscribedOnly },
    { key: 'unconfirmed', where: unconfirmedOnly },
    { key: 'alerteExpired', where: alerteOnly },
    { key: 'waitlistExpired', where: waitlistOnly },
  ] as const;

  const counts: Record<(typeof steps)[number]['key'], number> = {
    unsubscribed: 0,
    unconfirmed: 0,
    alerteExpired: 0,
    waitlistExpired: 0,
  };
  for (const step of steps) {
    if (dryRun) {
      const [row] = await db
        .select({ n: count() })
        .from(emailSubscriptions)
        .where(step.where);
      counts[step.key] = row.n;
    } else {
      const deleted = await db
        .delete(emailSubscriptions)
        .where(step.where)
        .returning({ id: emailSubscriptions.id });
      counts[step.key] = deleted.length;
    }
  }

  // Adresse sans inscription restante : on compte les inscriptions qui
  // resteraient (non expirées). En mode réel, les expirées sont déjà supprimées.
  const orphanWhere = sql`not exists (select 1 from ${emailSubscriptions} where ${emailSubscriptions.addressId} = ${emailAddresses.id} and not (${anyExpired}))`;
  let orphanAddresses: number;
  if (dryRun) {
    const [row] = await db
      .select({ n: count() })
      .from(emailAddresses)
      .where(orphanWhere);
    orphanAddresses = row.n;
  } else {
    const deleted = await db
      .delete(emailAddresses)
      .where(orphanWhere)
      .returning({ id: emailAddresses.id });
    orphanAddresses = deleted.length;
  }

  return {
    dryRun,
    unsubscribed: counts.unsubscribed,
    unconfirmed: counts.unconfirmed,
    alerteExpired: counts.alerteExpired,
    waitlistExpired: counts.waitlistExpired,
    waitlistPending: !waitlistDue,
    orphanAddresses,
  };
}
