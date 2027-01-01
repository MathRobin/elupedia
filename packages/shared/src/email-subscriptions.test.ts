/**
 * Tests d'intégration des inscriptions e-mail (#658, M32T4).
 *
 * Exécutés seulement si `EMAIL_TEST_DATABASE_URL` est définie, et jamais
 * contre la production : cette URL doit pointer vers la branche Neon de dev.
 * Les lignes de test portent le domaine `example.com` et un préfixe unique,
 * et sont supprimées à la fin. Sans la variable, la suite est ignorée.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq, like, sql } from 'drizzle-orm';
import { createDb } from './db.js';
import {
  emailAddresses,
  emailOptOuts,
  emailSubscriptions,
} from './schema/index.js';
import {
  createEmailSubscription,
  confirmEmailSubscription,
  unsubscribeEmailSubscription,
  listEmailRecipients,
  recordEmailSubscriptionSent,
  deleteEmailAddress,
  purgeEmailSubscriptions,
} from './email-subscriptions.js';
import { fingerprintEmail } from './email-subscription-utils.js';

const DB_URL = process.env.EMAIL_TEST_DATABASE_URL;
const PREFIX = `test-658-${randomBytes(4).toString('hex')}`;
const CONSENT = '2027-01';
const KEY = 'c'.repeat(40);

const TEST_NAMES = [
  'a1',
  'a2',
  'a3',
  'opt',
  'both',
  'f1',
  'gone',
  'sent',
  'old',
  'stale',
  'fresh',
];

function addr(name: string): string {
  return `${PREFIX}-${name}@example.com`;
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
    // Opposition créée par les tests : retirée pour ne rien laisser en base.
    for (const name of TEST_NAMES) {
      await db
        .delete(emailOptOuts)
        .where(eq(emailOptOuts.fingerprint, fingerprintEmail(addr(name), KEY)));
    }
  });

  it('crée une inscription non confirmée et renvoie le jeton une seule fois', async () => {
    const res = await createEmailSubscription(db, {
      email: addr('a1'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
      sourcePath: '/parrainages?x=1',
    });
    expect(res.status).toBe('created');
    if (res.status !== 'created') return;
    const [row] = await db
      .select()
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, res.subscriptionId));
    expect(row.confirmedAt).toBeNull();
    expect(row.sourcePath).toBe('/parrainages');
    expect(row.tokenHash).not.toBe(res.token);
  });

  it('une inscription non confirmée ne figure pas dans les destinataires', async () => {
    const recipients = await listEmailRecipients(db, 'alerte_parrainages');
    expect(recipients.some((r) => r.email === addr('a1'))).toBe(false);
  });

  it('une seconde demande non confirmée renouvelle le jeton ; l’ancien ne confirme plus', async () => {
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
    expect(first.status).toBe('created');
    expect(second.status).toBe('pending_renewed');
    if (first.status !== 'created' || second.status !== 'pending_renewed')
      return;
    expect(await confirmEmailSubscription(db, first.token)).toEqual({
      status: 'not_found',
    });
    expect(await confirmEmailSubscription(db, second.token)).toEqual({
      status: 'confirmed',
    });
    expect(await confirmEmailSubscription(db, second.token)).toEqual({
      status: 'already_confirmed',
    });
  });

  it('une adresse confirmée est destinataire, puis ne l’est plus après désinscription', async () => {
    const created = await createEmailSubscription(db, {
      email: addr('a3'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (created.status !== 'created') throw new Error('création inattendue');
    await confirmEmailSubscription(db, created.token);
    let recipients = await listEmailRecipients(db, 'alerte_parrainages');
    expect(recipients.some((r) => r.email === addr('a3'))).toBe(true);

    expect(await unsubscribeEmailSubscription(db, created.token)).toEqual({
      status: 'unsubscribed',
    });
    expect(await unsubscribeEmailSubscription(db, created.token)).toEqual({
      status: 'already_unsubscribed',
    });
    recipients = await listEmailRecipients(db, 'alerte_parrainages');
    expect(recipients.some((r) => r.email === addr('a3'))).toBe(false);
    expect(await confirmEmailSubscription(db, created.token)).toEqual({
      status: 'unsubscribed',
    });
  });

  it('une désinscription ajoute l’empreinte à la liste d’opposition, sans adresse', async () => {
    const created = await createEmailSubscription(db, {
      email: addr('opt'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'suivi',
    });
    if (created.status !== 'created') throw new Error('création inattendue');
    await confirmEmailSubscription(db, created.token);
    await unsubscribeEmailSubscription(db, created.token);
    const [optOut] = await db
      .select()
      .from(emailOptOuts)
      .where(eq(emailOptOuts.fingerprint, fingerprintEmail(addr('opt'), KEY)));
    expect(optOut.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(optOut)).toEqual(['fingerprint', 'createdAt']);
  });

  it('une personne désinscrite qui s’inscrit à nouveau d’elle-même peut le faire', async () => {
    const again = await createEmailSubscription(db, {
      email: addr('opt'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
    });
    expect(again.status).toBe('created');
    if (again.status !== 'created') return;
    expect(await confirmEmailSubscription(db, again.token)).toEqual({
      status: 'confirmed',
    });
    const recipients = await listEmailRecipients(db, 'liste_attente');
    expect(recipients.some((r) => r.email === addr('opt'))).toBe(true);
  });

  it('une même adresse porte les deux types, une seule inscription active par type', async () => {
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
    expect(alerte.status).toBe('created');
    expect(attente.status).toBe('created');
    if (alerte.status !== 'created') return;
    await confirmEmailSubscription(db, alerte.token);
    const again = await createEmailSubscription(db, {
      email: addr('both'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    expect(again.status).toBe('already_active');
  });

  it('refuse une formule envisagée hors liste d’attente et une adresse invalide', async () => {
    await expect(
      createEmailSubscription(db, {
        email: addr('f1'),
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
        .values({ email: `  ${PREFIX}-Brut@example.com` }),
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

  it('envoi : la date du dernier envoi est enregistrée', async () => {
    const created = await createEmailSubscription(db, {
      email: addr('sent'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (created.status !== 'created') throw new Error('création inattendue');
    await confirmEmailSubscription(db, created.token);
    const sentAt = new Date('2027-02-01T10:00:00Z');
    await recordEmailSubscriptionSent(db, [created.subscriptionId], sentAt);
    const [row] = await db
      .select({ lastSentAt: emailSubscriptions.lastSentAt })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, created.subscriptionId));
    expect(row.lastSentAt?.toISOString()).toBe(sentAt.toISOString());
  });

  it('suppression définitive : adresse et inscriptions supprimées, opposition conservée', async () => {
    const gone = await createEmailSubscription(db, {
      email: addr('gone'),
      kind: 'liste_attente',
      consentVersion: CONSENT,
      plannedFormula: 'ne_sait_pas',
    });
    if (gone.status !== 'created') throw new Error('création inattendue');
    await confirmEmailSubscription(db, gone.token);
    await unsubscribeEmailSubscription(db, gone.token);
    const result = await deleteEmailAddress(
      db,
      `  ${addr('gone').toUpperCase()} `,
    );
    expect(result).toEqual({ deleted: true, subscriptionsDeleted: 1 });
    const left = await db
      .select({ id: emailAddresses.id })
      .from(emailAddresses)
      .where(eq(emailAddresses.email, addr('gone')));
    expect(left).toHaveLength(0);
    expect(await deleteEmailAddress(db, addr('gone'))).toEqual({
      deleted: false,
      subscriptionsDeleted: 0,
    });
    const [optOut] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(emailOptOuts)
      .where(eq(emailOptOuts.fingerprint, fingerprintEmail(addr('gone'), KEY)));
    expect(optOut.n).toBe(1);
    await db
      .delete(emailOptOuts)
      .where(eq(emailOptOuts.fingerprint, fingerprintEmail(addr('gone'), KEY)));
  });

  it('purge : compte sans supprimer en dry-run, puis supprime les expirées', async () => {
    const pending = await createEmailSubscription(db, {
      email: addr('old'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (pending.status !== 'created') throw new Error('création inattendue');
    // Date de création repoussée de 10 jours : une non confirmée expire.
    await db
      .update(emailSubscriptions)
      .set({ createdAt: new Date(Date.now() - 10 * 86_400_000) })
      .where(eq(emailSubscriptions.id, pending.subscriptionId));

    const dry = await purgeEmailSubscriptions(db, { dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.unconfirmed).toBeGreaterThanOrEqual(1);
    const stillThere = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, pending.subscriptionId));
    expect(stillThere).toHaveLength(1);

    const applied = await purgeEmailSubscriptions(db, {
      dryRun: false,
      waitlistAbandoned: false,
    });
    expect(applied.unconfirmed).toBe(dry.unconfirmed);
    const gone = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, pending.subscriptionId));
    expect(gone).toHaveLength(0);
  });

  it('purge : une alerte confirmée sans envoi depuis 30 jours est expirée, une autre non', async () => {
    const stale = await createEmailSubscription(db, {
      email: addr('stale'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    const fresh = await createEmailSubscription(db, {
      email: addr('fresh'),
      kind: 'alerte_parrainages',
      consentVersion: CONSENT,
    });
    if (stale.status !== 'created' || fresh.status !== 'created') {
      throw new Error('création inattendue');
    }
    await confirmEmailSubscription(db, stale.token);
    await confirmEmailSubscription(db, fresh.token);
    const now = new Date();
    await recordEmailSubscriptionSent(
      db,
      [stale.subscriptionId],
      new Date(now.getTime() - 40 * 86_400_000),
    );
    await recordEmailSubscriptionSent(db, [fresh.subscriptionId], now);

    const report = await purgeEmailSubscriptions(db, { dryRun: true, now });
    expect(report.alerteExpired).toBeGreaterThanOrEqual(1);
    const [staleRow] = await db
      .select({ id: emailSubscriptions.id })
      .from(emailSubscriptions)
      .where(eq(emailSubscriptions.id, stale.subscriptionId));
    expect(staleRow).toBeDefined();
    await db
      .delete(emailSubscriptions)
      .where(eq(emailSubscriptions.id, stale.subscriptionId));
    await db
      .delete(emailSubscriptions)
      .where(eq(emailSubscriptions.id, fresh.subscriptionId));
  });
});
