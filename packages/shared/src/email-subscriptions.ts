/**
 * Fonctions de base des inscriptions e-mail (alerte parrainages, liste
 * d'attente), #658 (M32T4) : création, confirmation, désinscription (par type
 * ou pour tous les types), liste des destinataires, suppression définitive
 * d'une adresse, purge selon les durées de conservation. Ni formulaire ni
 * envoi ici : les routes (#662, #659) et le DAG appellent ces fonctions ; la
 * page d'administration (#664) les appelle aussi, via ses actions serveur.
 *
 * Fonctions exportées, utilisées par les tickets suivants :
 * - `createEmailSubscription` : réponse identique pour toute adresse valide ;
 *   renvoie le jeton (à mettre dans le lien de confirmation), qui ne sert que
 *   si une inscription a été créée ou renouvelée.
 * - `confirmEmailSubscription` : confirme par jeton, retire l'opposition de ce type.
 * - `unsubscribeEmailSubscription` : désinscrit le type du jeton (défaut) ou
 *   tous les types de l'adresse (`scope: 'all'`), et l'inscrit dans la liste
 *   d'opposition pour ces types.
 * - `listEmailRecipients` : la seule fonction qui rend des destinataires
 *   (confirmées, non désinscrites, non opposées pour ce type).
 * - `recordEmailSubscriptionSent` : à appeler après chaque envoi (information).
 * - `deleteEmailAddress` : suppression définitive d'une adresse et de ses inscriptions.
 * - `purgeEmailSubscriptions` : purge selon `EMAIL_RETENTION`, avec `dryRun`
 *   (et `addressLike`, réservé aux tests, qui limite le périmètre).
 *
 * Appelants : packages/ingest/src/run-email-purge.ts ; packages/admin/src/app/inscriptions/actions.ts
 * (#664) ; à venir : #662, #659.
 *
 * Import : `@elupedia/shared/src/email-subscriptions.js` (hors `index.ts`, car
 * le module utilise `node:crypto` : ne jamais l'importer depuis le code du site).
 *
 * Pièges :
 * - Le driver Neon HTTP n'a pas de transactions : chaque fonction enchaîne
 *   des requêtes. Un échec entre deux requêtes laisse un état partiel, sans
 *   donnée inventée.
 * - Le jeton n'est rendu qu'à la création : il n'est jamais relu. Une adresse
 *   déjà active pour ce type reçoit un jeton inutilisable et rien n'est modifié :
 *   le route doit donc répondre et envoyer le même message dans les deux cas,
 *   sinon la réponse révèle l'inscription.
 * - Les erreurs de base sont rendues sans détail (`masqueErreurBase`) : leur
 *   message contient les paramètres (adresse, jeton).
 * - Une adresse sans inscription n'est purgée qu'après 24 heures sans demande
 *   (`updated_at` est rafraîchi à chaque demande) : pas de course avec une demande.
 * - La purge des alertes n'agit qu'avec une date de dernier envoi donnée
 *   explicitement ; sans elle, aucune alerte n'est purgée.
 * - Une désinscription n'écrit dans la liste d'opposition que si elle change
 *   quelque chose : rejouer un vieux lien ne défait pas une inscription neuve.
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
  isConfirmationExpired,
  masqueErreurBase,
  normalizeEmail,
  normalizeSourcePath,
} from './email-subscription-utils.js';

type Db = ReturnType<typeof createDb>;

/** Relance une fois une création qui se heurte à une requête concurrente. */
const CREATE_ATTEMPTS = 3;

/** Exécute une opération de base et remplace toute erreur par un message sans détail. */
async function sansDetail<T>(
  operation: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch {
    throw masqueErreurBase(operation);
  }
}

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
  /**
   * Réponse identique pour toute adresse valide, inscrite ou non. `token` est
   * à mettre dans le lien de confirmation ; il ne correspond à une inscription
   * que si celle-ci vient d'être créée ou renouvelée.
   */
  { status: 'accepted'; token: string } | { status: 'invalid_email' };

/**
 * Demande d'inscription pour une adresse et un type. Crée l'adresse si besoin.
 * Si l'inscription du type est non confirmée, elle reçoit un nouveau jeton et
 * un nouveau consentement (l'ancien lien cesse de marcher). Si elle est
 * confirmée, rien ne change.
 *
 * Lève une erreur si `plannedFormula` est donnée pour un autre type que la
 * liste d'attente, si `consentVersion` est vide, ou si la clé HMAC est absente
 * (échec avant tout envoi de lien).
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
  getEmailOptOutKey();

  const now = input.now ?? new Date();
  const token = generateSubscriptionToken();
  await sansDetail('createEmailSubscription', () =>
    enregistrerDemande(db, { ...input, email }, token, now),
  );
  return { status: 'accepted', token };
}

async function enregistrerDemande(
  db: Db,
  input: CreateEmailSubscriptionInput & { email: string },
  token: string,
  now: Date,
): Promise<void> {
  const tokenHash = hashSubscriptionToken(token);
  const sourcePath = normalizeSourcePath(input.sourcePath);
  const plannedFormula = input.plannedFormula ?? null;

  for (let attempt = 1; attempt <= CREATE_ATTEMPTS; attempt++) {
    await db
      .insert(emailAddresses)
      .values({ email: input.email })
      .onConflictDoNothing({ target: emailAddresses.email });
    // Rafraîchit l'adresse : la purge ne supprime pas une adresse touchée depuis
    // moins de `orphanGraceHours`. Si une purge l'a supprimée entre-temps, rien
    // n'est mis à jour : on recommence.
    const [address] = await db
      .update(emailAddresses)
      .set({ updatedAt: now })
      .where(eq(emailAddresses.email, input.email))
      .returning({ id: emailAddresses.id });
    if (!address) continue;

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

    if (active) {
      // Confirmée : rien ne change. Non confirmée : nouveau jeton et consentement.
      if (!active.confirmedAt) {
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
          .where(
            and(
              eq(emailSubscriptions.id, active.id),
              isNull(emailSubscriptions.confirmedAt),
            ),
          );
      }
      return;
    }

    const inserted = await db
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
      .onConflictDoNothing()
      .returning({ id: emailSubscriptions.id });
    if (inserted.length > 0) return;
    // Conflit : une requête concurrente vient d'inscrire cette adresse pour ce
    // type. Nouvelle lecture : elle tombe sur le cas « active ».
  }
  throw new Error('inscription e-mail : conflit persistant');
}

export type ConfirmEmailSubscriptionResult = {
  status:
    | 'confirmed'
    /** Déjà confirmée, ou confirmée à l'instant par une requête concurrente. */
    | 'already_confirmed'
    | 'unsubscribed'
    /** Délai de confirmation dépassé (voir `EMAIL_RETENTION.unconfirmedDays`). */
    | 'expired'
    | 'not_found';
};

/**
 * Confirme l'inscription liée au jeton. Retire l'adresse de la liste
 * d'opposition pour ce type : la personne se réinscrit d'elle-même.
 */
export async function confirmEmailSubscription(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<ConfirmEmailSubscriptionResult> {
  const key = getEmailOptOutKey();
  return sansDetail('confirmEmailSubscription', async () => {
    const [row] = await db
      .select({
        id: emailSubscriptions.id,
        addressId: emailSubscriptions.addressId,
        kind: emailSubscriptions.kind,
        consentAt: emailSubscriptions.consentAt,
        confirmedAt: emailSubscriptions.confirmedAt,
        unsubscribedAt: emailSubscriptions.unsubscribedAt,
      })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.tokenHash, hashSubscriptionToken(token)))
      .limit(1);
    if (!row) return { status: 'not_found' as const };
    if (row.unsubscribedAt) return { status: 'unsubscribed' as const };
    if (row.confirmedAt) return { status: 'already_confirmed' as const };
    if (isConfirmationExpired(row.consentAt, now)) {
      return { status: 'expired' as const };
    }

    const [address] = await db
      .select({ email: emailAddresses.email })
      .from(emailAddresses)
      .where(eq(emailAddresses.id, row.addressId))
      .limit(1);

    const confirmed = await db
      .update(emailSubscriptions)
      .set({ confirmedAt: now, updatedAt: now })
      .where(
        and(
          eq(emailSubscriptions.id, row.id),
          isNull(emailSubscriptions.confirmedAt),
          isNull(emailSubscriptions.unsubscribedAt),
        ),
      )
      .returning({ id: emailSubscriptions.id });
    if (confirmed.length === 0) return { status: 'already_confirmed' as const };

    await db
      .delete(emailOptOuts)
      .where(
        eq(
          emailOptOuts.fingerprint,
          fingerprintEmail(address.email, row.kind, key),
        ),
      );
    return { status: 'confirmed' as const };
  });
}

export type UnsubscribeScope = 'kind' | 'all';

export type UnsubscribeEmailSubscriptionOptions = {
  /** `kind` (défaut) : le type du jeton seulement. `all` : tous les types de l'adresse. */
  scope?: UnsubscribeScope;
  now?: Date;
};

export type UnsubscribeEmailSubscriptionResult = {
  status: 'unsubscribed' | 'already_unsubscribed' | 'not_found';
};

/**
 * Désinscrit l'inscription liée au jeton (son type), ou toutes celles de
 * l'adresse si `scope` vaut `all`. Ajoute l'empreinte de chaque type concerné
 * à la liste d'opposition, seulement si quelque chose a changé. Idempotent.
 */
export async function unsubscribeEmailSubscription(
  db: Db,
  token: string,
  options: UnsubscribeEmailSubscriptionOptions = {},
): Promise<UnsubscribeEmailSubscriptionResult> {
  const key = getEmailOptOutKey();
  const scope = options.scope ?? 'kind';
  const now = options.now ?? new Date();
  return sansDetail('unsubscribeEmailSubscription', async () => {
    const [row] = await db
      .select({
        id: emailSubscriptions.id,
        addressId: emailSubscriptions.addressId,
        kind: emailSubscriptions.kind,
      })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.tokenHash, hashSubscriptionToken(token)))
      .limit(1);
    if (!row) return { status: 'not_found' as const };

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
          scope === 'all'
            ? eq(emailSubscriptions.addressId, row.addressId)
            : eq(emailSubscriptions.id, row.id),
          isNull(emailSubscriptions.unsubscribedAt),
        ),
      )
      .returning({ id: emailSubscriptions.id });

    if (updated.length === 0) {
      return { status: 'already_unsubscribed' as const };
    }
    const kinds: readonly string[] =
      scope === 'all' ? EMAIL_SUBSCRIPTION_KINDS : [row.kind];
    for (const kind of kinds) {
      await db
        .insert(emailOptOuts)
        .values({
          fingerprint: fingerprintEmail(address.email, kind, key),
          createdAt: now,
        })
        .onConflictDoNothing({ target: emailOptOuts.fingerprint });
    }
    return { status: 'unsubscribed' as const };
  });
}

export type EmailRecipient = {
  subscriptionId: string;
  email: string;
};

/**
 * Destinataires d'un type : inscriptions confirmées, non désinscrites, dont
 * l'adresse n'est pas dans la liste d'opposition pour ce type. C'est la seule
 * fonction qui rend des destinataires : une inscription non confirmée ne
 * reçoit que l'e-mail de confirmation, envoyé hors de cette fonction.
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
  return rows.filter((r) => !optOuts.has(fingerprintEmail(r.email, kind, key)));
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
  return sansDetail('deleteEmailAddress', async () => {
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
  });
}

export type EmailPurgeOptions = {
  now?: Date;
  /** Compte sans supprimer. */
  dryRun?: boolean;
  /**
   * Date du dernier envoi de la campagne d'alerte, donnée explicitement.
   * `null` (défaut) : aucune alerte n'est purgée.
   */
  alerteLastSendAt?: Date | null;
  /** Date d'annonce d'ouverture de l'offre ; `null` tant qu'elle n'est pas annoncée. */
  waitlistAnnouncedAt?: Date | null;
  /** Offre abandonnée : toute la liste d'attente est supprimée. */
  waitlistAbandoned?: boolean;
  /**
   * Motif LIKE sur l'adresse, réservé aux tests d'intégration : la purge ne
   * touche alors que les adresses qui correspondent. Doit commencer par
   * `test-` sinon la fonction lève une erreur. La commande
   * `ingest:email:purge` ne le passe jamais. Le rapport indique le périmètre
   * (`scope`).
   */
  addressLike?: string;
};

export type EmailPurgeReport = {
  dryRun: boolean;
  /** Périmètre : `toutes les adresses`, ou le motif de test (`addressLike`). */
  scope: string;
  /** Inscriptions désinscrites, supprimées. */
  unsubscribed: number;
  /** Inscriptions non confirmées dont le délai de confirmation est dépassé. */
  unconfirmed: number;
  /** Alertes confirmées, 30 jours après la date de dernier envoi donnée. */
  alerteExpired: number;
  /** Liste d'attente : offre abandonnée ou 12 mois après l'annonce. */
  waitlistExpired: number;
  /** Les alertes ne sont pas purgées : pas de date de dernier envoi, ou délai non échu. */
  alertePending: boolean;
  /** La liste d'attente n'est pas purgée : ni annonce ni abandon, ou délai non échu. */
  waitlistPending: boolean;
  /** Adresses sans aucune inscription restante. */
  orphanAddresses: number;
};

/**
 * Purge des inscriptions selon `EMAIL_RETENTION`. Les catégories sont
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
  const cutoffs = emailPurgeCutoffs(
    now,
    options.alerteLastSendAt ?? null,
    options.waitlistAnnouncedAt ?? null,
  );
  const alerteDue =
    cutoffs.alerteExpiredAt !== null && now >= cutoffs.alerteExpiredAt;
  const waitlistDue =
    options.waitlistAbandoned === true ||
    (cutoffs.waitlistExpiredAt !== null && now >= cutoffs.waitlistExpiredAt);

  // Chaque règle est entre parenthèses : `and` lie plus fort que `or`.
  const unsubscribedRule = sql`(${emailSubscriptions.unsubscribedAt} is not null)`;
  const unconfirmedRule = sql`(${emailSubscriptions.confirmedAt} is null and ${emailSubscriptions.consentAt} < ${cutoffs.unconfirmedBefore})`;
  const alerteRule = alerteDue
    ? sql`(${emailSubscriptions.kind} = 'alerte_parrainages' and ${emailSubscriptions.confirmedAt} is not null)`
    : sql`(false)`;
  const waitlistRule = waitlistDue
    ? sql`(${emailSubscriptions.kind} = 'liste_attente')`
    : sql`(false)`;

  // Catégories exclusives : chaque règle exclut les précédentes.
  const unsubscribedOnly = unsubscribedRule;
  const unconfirmedOnly = sql`(${unconfirmedRule} and not ${unsubscribedRule})`;
  const alerteOnly = sql`(${alerteRule} and not (${unsubscribedRule} or ${unconfirmedRule}))`;
  const waitlistOnly = sql`(${waitlistRule} and not (${unsubscribedRule} or ${unconfirmedRule} or ${alerteRule}))`;
  const anyExpired = sql`(${unsubscribedRule} or ${unconfirmedRule} or ${alerteRule} or ${waitlistRule})`;

  // Périmètre optionnel (tests) : adresses correspondant à `addressLike`.
  if (
    options.addressLike !== undefined &&
    !options.addressLike.startsWith('test-')
  ) {
    throw new Error('purge : addressLike doit commencer par « test- »');
  }
  const scopeSubs = options.addressLike
    ? sql`${emailSubscriptions.addressId} in (select ${emailAddresses.id} from ${emailAddresses} where ${emailAddresses.email} like ${options.addressLike})`
    : sql`true`;
  const scopeAddresses = options.addressLike
    ? sql`${emailAddresses.email} like ${options.addressLike}`
    : sql`true`;

  const steps = [
    { key: 'unsubscribed', where: sql`(${unsubscribedOnly}) and ${scopeSubs}` },
    { key: 'unconfirmed', where: sql`(${unconfirmedOnly}) and ${scopeSubs}` },
    { key: 'alerteExpired', where: sql`(${alerteOnly}) and ${scopeSubs}` },
    { key: 'waitlistExpired', where: sql`(${waitlistOnly}) and ${scopeSubs}` },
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
  // Grâce : une adresse touchée depuis moins de `orphanGraceHours` reste (demande en cours).
  const orphanWhere = sql`(not exists (select 1 from ${emailSubscriptions} where ${emailSubscriptions.addressId} = ${emailAddresses.id} and not (${anyExpired}))) and ${emailAddresses.updatedAt} < ${cutoffs.orphanBefore} and ${scopeAddresses}`;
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
    scope: options.addressLike ?? 'toutes les adresses',
    unsubscribed: counts.unsubscribed,
    unconfirmed: counts.unconfirmed,
    alerteExpired: counts.alerteExpired,
    waitlistExpired: counts.waitlistExpired,
    alertePending: !alerteDue,
    waitlistPending: !waitlistDue,
    orphanAddresses,
  };
}
