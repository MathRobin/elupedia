/**
 * Tests d'intégration des inscriptions e-mail (#658, M32T4).
 *
 * Exécutés seulement si `EMAIL_TEST_DATABASE_URL` est définie, et jamais
 * contre la production : cette URL doit pointer vers la branche Neon de dev.
 * Les lignes de test portent le domaine `example.invalid` et un préfixe unique ;
 * toutes les purges de ce fichier sont limitées à ce préfixe (`addressLike`),
 * et les lignes sont supprimées à la fin. Sans la variable, la suite est ignorée.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { createDb } from './db.js';
import {
  emailAddresses,
  emailOptOuts,
  emailSubscriptions,
  EMAIL_SUBSCRIPTION_KINDS,
} from './schema/index.js';
import {
  createEmailSubscription,
  confirmEmailSubscription,
  unsubscribeEmailSubscription,
  listEmailRecipients,
  deleteEmailAddress,
  purgeEmailSubscriptions,
} from './email-subscriptions.js';
import {
  fingerprintEmail,
  hashSubscriptionToken,
} from './email-subscription-utils.js';

const DB_URL = process.env.EMAIL_TEST_DATABASE_URL;
const PREFIX = `test-658-${randomBytes(4).toString('hex')}`;
const CONSENT = '2027-01';
const KEY = 'c'.repeat(40);
const DAY = 86_400_000;
/** Adresse hors du périmètre de la purge : la purge limitée ne doit pas la toucher. */
const HORS = `test-658-hors-${randomBytes(4).toString('hex')}`;

const TEST_NAMES = [
  'a1',
  'a2',
  'a3',
  'opt',
  'both',
  'gone',
  'stale',
  'old',
  'fresh',
];

function addr(name: string): string {
  return `${PREFIX}-${name}@example.invalid`;
}

/** Identifiant de l'inscription liée à un jeton (le jeton n'est jamais relu en base). */
async function subscriptionOf(db: ReturnType<typeof createDb>, token: string) {
  const [row] = await db
    .select({
      id: emailSubscriptions.id,
      kind: emailSubscriptions.kind,
      addressId: emailSubscriptions.addressId,
    })
    .from(emailSubscriptions)
    .where(eq(emailSubscriptions.tokenHash, hashSubscriptionToken(token)));
  return row;
}

describe.runIf(Boolean(DB_URL))('inscriptions e-mail (base de dev)', () => {
  const db = DB_URL ? createDb(DB_URL) : (undefined as never);

  beforeAll(() => {
    process.env.EMAIL_OPT_OUT_KEY = KEY;
  });

  afterAll(async () => {
    await db
      .delete(emailAddresses)
      .where(like(emailAddresses.email, `${PREFIX}%`));
    await db
      .delete(emailAddresses)
      .where(like(emailAddresses.email, `${HORS}%`));
    // Opposition créée par les tests : retirée pour ne rien laisser en base.
    for (const name of TEST_NAMES) {
      for (const kind of EMAIL_SUBSCRIPTION_KINDS) {
        await db
          .delete(emailOptOuts)
          .where(
            eq(
              emailOptOuts.fingerprint,
              fingerprintEmail(addr(name), kind, KEY),
            ),
          );
      }
    }
  });

  it('une demande renvoie un jeton ; l’inscription n’est pas confirmée', async () => {
    const res = await createEmailSubscription(db, {
      email: addr('a1'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
      sourcePath: '/parrainages?x=1',
    });
    expect(res.status).toBe('accepted');
    if (res.status !== 'accepted') return;
    const row = await subscriptionOf(db, res.token);
    const [full] = await db
      .select()
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, row.id));
    expect(full.confirmedAt).toBeNull();
    expect(full.sourcePath).toBe('/parrainages');
    expect(full.tokenHash).not.toBe(res.token);
    expect(
      await listEmailRecipients(db, 'alerte_parrainages'),
    ).not.toContainEqual(expect.objectContaining({ subscriptionId: row.id }));
  });

  it('une seconde demande renouvelle le jeton ; l’ancien ne confirme plus', async () => {
    const first = await createEmailSubscription(db, {
      email: addr('a2'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    const second = await createEmailSubscription(db, {
      email: addr('a2'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (first.status !== 'accepted' || second.status !== 'accepted') {
      throw new Error('demande refusée');
    }
    expect(await confirmEmailSubscription(db, first.token)).toEqual({
      status: 'not_found',
    });
    expect(await confirmEmailSubscription(db, second.token)).toEqual({
      status: 'confirmed',
    });
  });

  it('deux confirmations simultanées : une seule confirme', async () => {
    const res = await createEmailSubscription(db, {
      email: addr('a3'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (res.status !== 'accepted') throw new Error('demande refusée');
    const results = await Promise.all([
      confirmEmailSubscription(db, res.token),
      confirmEmailSubscription(db, res.token),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'already_confirmed',
      'confirmed',
    ]);
  });

  it('un jeton de plus de 7 jours après le consentement est refusé', async () => {
    const res = await createEmailSubscription(db, {
      email: addr('old'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (res.status !== 'accepted') throw new Error('demande refusée');
    const row = await subscriptionOf(db, res.token);
    await db
      .update(emailSubscriptions)
      .set({ consentAt: new Date(Date.now() - 8 * DAY) })
      .where(eq(emailSubscriptions.id, row.id));
    expect(await confirmEmailSubscription(db, res.token)).toEqual({
      status: 'expired',
    });
  });

  it('désinscrire l’alerte ne touche pas la liste d’attente, « tout » touche les deux types', async () => {
    const alerte = await createEmailSubscription(db, {
      email: addr('both'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    const attente = await createEmailSubscription(db, {
      email: addr('both'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'essentiel',
    });
    if (alerte.status !== 'accepted' || attente.status !== 'accepted') {
      throw new Error('demande refusée');
    }
    await confirmEmailSubscription(db, alerte.token);
    await confirmEmailSubscription(db, attente.token);

    expect(await unsubscribeEmailSubscription(db, alerte.token)).toEqual({
      status: 'unsubscribed',
    });
    const alerteRow = await subscriptionOf(db, alerte.token);
    const attenteRow = await subscriptionOf(db, attente.token);
    expect(
      (await listEmailRecipients(db, 'alerte_parrainages')).map(
        (r) => r.subscriptionId,
      ),
    ).not.toContain(alerteRow.id);
    expect(
      (await listEmailRecipients(db, 'liste_attente')).map(
        (r) => r.subscriptionId,
      ),
    ).toContain(attenteRow.id);

    expect(
      await unsubscribeEmailSubscription(db, attente.token, { scope: 'all' }),
    ).toEqual({ status: 'unsubscribed' });
    expect(
      (await listEmailRecipients(db, 'liste_attente')).map(
        (r) => r.subscriptionId,
      ),
    ).not.toContain(attenteRow.id);
  });

  it('rejouer un ancien lien de désinscription ne bloque pas une nouvelle inscription confirmée', async () => {
    const old = await createEmailSubscription(db, {
      email: addr('opt'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'suivi',
    });
    if (old.status !== 'accepted') throw new Error('demande refusée');
    await confirmEmailSubscription(db, old.token);
    await unsubscribeEmailSubscription(db, old.token);

    const again = await createEmailSubscription(db, {
      email: addr('opt'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
    });
    if (again.status !== 'accepted') throw new Error('demande refusée');
    expect(await confirmEmailSubscription(db, again.token)).toEqual({
      status: 'confirmed',
    });
    // Rejeu de l'ancien lien : aucune modification, la confirmation tient.
    expect(await unsubscribeEmailSubscription(db, old.token)).toEqual({
      status: 'already_unsubscribed',
    });
    const recipients = await listEmailRecipients(db, 'liste_attente');
    expect(recipients.some((r) => r.email === addr('opt'))).toBe(true);
  });

  it('la réponse de création ne contient que le statut et le jeton', async () => {
    const active = await createEmailSubscription(db, {
      email: addr('a1'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    expect(Object.keys(active).sort()).toEqual(['status', 'token']);
    expect(active.status).toBe('accepted');
  });

  it('refuse une formule envisagée hors liste d’attente et une adresse invalide', async () => {
    await expect(
      createEmailSubscription(db, {
        email: addr('a3'),
        kind: 'alerte_parrainages',
        consentVersion: CONSENT,
        plannedFormula: 'suivi',
      }),
    ).rejects.toThrow(/réservée à la liste d'attente/);
    expect(
      await createEmailSubscription(db, {
        email: 'pas-une-adresse',
        kind: 'alerte_parrainages',
        consentVersion: CONSENT,
      }),
    ).toEqual({ status: 'invalid_email' });
  });

  it('la base refuse une adresse non normalisée et une formule hors liste d’attente', async () => {
    await expect(
      db
        .insert(emailAddresses)
        .values({ email: `  ${PREFIX}-Brut@example.invalid` }),
    ).rejects.toThrow();
    const [address] = await db
      .select({ id: emailAddresses.id })
      .from(emailAddresses)
      .where(eq(emailAddresses.email, addr('both')));
    await expect(
      db.insert(emailSubscriptions).values({
        addressId: address.id,
        kind: 'alerte_parrainages',
        consentAt: new Date(),
        consentVersion: CONSENT,
        tokenHash: 'a'.repeat(64),
        plannedFormula: 'suivi',
      }),
    ).rejects.toThrow();
  });

  it('purge : une adresse sans inscription n’est supprimée qu’après le délai de grâce', async () => {
    const [old] = await db
      .insert(emailAddresses)
      .values({ email: addr('orph-old') })
      .returning({ id: emailAddresses.id });
    const [fresh] = await db
      .insert(emailAddresses)
      .values({ email: addr('orph-new') })
      .returning({ id: emailAddresses.id });
    await db
      .update(emailAddresses)
      .set({ updatedAt: new Date(Date.now() - 2 * DAY) })
      .where(eq(emailAddresses.id, old.id));

    const report = await purgeEmailSubscriptions(db, {
      addressLike: `${PREFIX}%`,
    });
    expect(report.scope).toBe(`${PREFIX}%`);
    const left = await db
      .select({ id: emailAddresses.id })
      .from(emailAddresses)
      .where(eq(emailAddresses.id, old.id));
    expect(left).toHaveLength(0);
    const kept = await db
      .select({ id: emailAddresses.id })
      .from(emailAddresses)
      .where(eq(emailAddresses.id, fresh.id));
    expect(kept).toHaveLength(1);
  });

  it('purge : un motif hors préfixe de test est refusé', async () => {
    await expect(
      purgeEmailSubscriptions(db, { dryRun: true, addressLike: '%' }),
    ).rejects.toThrow(/test-/);
  });

  it('suppression définitive : adresse et inscriptions supprimées, opposition conservée', async () => {
    const gone = await createEmailSubscription(db, {
      email: addr('gone'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'ne_sait_pas',
    });
    if (gone.status !== 'accepted') throw new Error('demande refusée');
    await confirmEmailSubscription(db, gone.token);
    await unsubscribeEmailSubscription(db, gone.token);
    const result = await deleteEmailAddress(
      db,
      `  ${addr('gone').toUpperCase()} `,
    );
    expect(result).toEqual({ deleted: true, subscriptionsDeleted: 1 });
    expect(await deleteEmailAddress(db, addr('gone'))).toEqual({
      deleted: false,
      subscriptionsDeleted: 0,
    });
    const [optOut] = await db
      .select({ fingerprint: emailOptOuts.fingerprint })
      .from(emailOptOuts)
      .where(
        eq(
          emailOptOuts.fingerprint,
          fingerprintEmail(addr('gone'), 'liste_attente', KEY),
        ),
      );
    expect(optOut).toBeDefined();
  });

  it('purge : une non confirmée expire 7 jours après son consentement, une alerte jamais sans date de dernier envoi', async () => {
    const pending = await createEmailSubscription(db, {
      email: addr('stale'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (pending.status !== 'accepted') throw new Error('demande refusée');
    const row = await subscriptionOf(db, pending.token);
    await db
      .update(emailSubscriptions)
      .set({ consentAt: new Date(Date.now() - 10 * DAY) })
      .where(eq(emailSubscriptions.id, row.id));
    const confirmedAlerte = await createEmailSubscription(db, {
      email: addr('fresh'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (confirmedAlerte.status !== 'accepted')
      throw new Error('demande refusée');
    await confirmEmailSubscription(db, confirmedAlerte.token);
    const alerteRow = await subscriptionOf(db, confirmedAlerte.token);

    const dry = await purgeEmailSubscriptions(db, {
      dryRun: true,
      addressLike: `${PREFIX}%`,
    });
    expect(dry.unconfirmed).toBeGreaterThanOrEqual(1);
    expect(dry.alertePending).toBe(true);
    expect(dry.alerteExpired).toBe(0);

    await purgeEmailSubscriptions(db, {
      dryRun: false,
      addressLike: `${PREFIX}%`,
    });
    const gone = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, row.id));
    expect(gone).toHaveLength(0);
    const kept = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, alerteRow.id));
    expect(kept).toHaveLength(1);
  });

  it('purge : une alerte confirmée expire 30 jours après la date de dernier envoi donnée', async () => {
    const res = await createEmailSubscription(db, {
      email: addr('old'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (res.status !== 'accepted') throw new Error('demande refusée');
    await confirmEmailSubscription(db, res.token);
    const row = await subscriptionOf(db, res.token);
    const lastSend = new Date('2027-04-10T00:00:00Z');

    const before = await purgeEmailSubscriptions(db, {
      dryRun: true,
      addressLike: `${PREFIX}%`,
      alerteLastSendAt: lastSend,
      now: new Date('2027-05-09T23:59:00Z'),
    });
    expect(before.alertePending).toBe(true);
    const after = await purgeEmailSubscriptions(db, {
      dryRun: true,
      addressLike: `${PREFIX}%`,
      alerteLastSendAt: lastSend,
      now: new Date('2027-05-10T00:00:00Z'),
    });
    expect(after.alertePending).toBe(false);
    expect(after.alerteExpired).toBeGreaterThanOrEqual(1);
    // Le rapport ne supprime rien : la ligne de test est encore là.
    const still = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, row.id));
    expect(still).toHaveLength(1);
    // Hors périmètre : une inscription non confirmée et échue, non couverte par le filtre.
    const hors = await createEmailSubscription(db, {
      email: `${HORS}@example.invalid`,
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'suivi',
    });
    if (hors.status !== 'accepted') throw new Error('demande refusée');
    const horsRow = await subscriptionOf(db, hors.token);
    await db
      .update(emailSubscriptions)
      .set({ consentAt: new Date(Date.now() - 10 * DAY) })
      .where(eq(emailSubscriptions.id, horsRow.id));
    // Purge réelle, limitée aux lignes de test : l’alerte part à l’échéance.
    await purgeEmailSubscriptions(db, {
      addressLike: `${PREFIX}%`,
      alerteLastSendAt: lastSend,
      now: new Date('2027-05-10T00:00:00Z'),
    });
    const purged = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, row.id));
    expect(purged).toHaveLength(0);
    const horsAfter = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, horsRow.id));
    expect(horsAfter).toHaveLength(1);
  });
});
