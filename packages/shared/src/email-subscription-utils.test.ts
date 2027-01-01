import { describe, it, expect } from 'vitest';
import {
  normalizeEmail,
  normalizeSourcePath,
  generateSubscriptionToken,
  hashSubscriptionToken,
  fingerprintEmail,
  getEmailOptOutKey,
  emailPurgeCutoffs,
} from './email-subscription-utils.js';

const KEY = 'k'.repeat(32);

describe('normalizeEmail', () => {
  it('met en minuscules et retire les espaces', () => {
    expect(normalizeEmail('  Marie.Dupont@Example.COM ')).toBe(
      'marie.dupont@example.com',
    );
  });

  it('refuse une forme invalide ou vide', () => {
    expect(normalizeEmail('')).toBeNull();
    expect(normalizeEmail('pas-une-adresse')).toBeNull();
    expect(normalizeEmail('a b@example.com')).toBeNull();
    expect(normalizeEmail('a@b')).toBeNull();
  });

  it('refuse plus de 320 caractères', () => {
    const long = `${'a'.repeat(316)}@x.fr`;
    expect(normalizeEmail(long)).toBeNull();
  });
});

describe('normalizeSourcePath', () => {
  it('garde le chemin seul, sans paramètres ni ancre', () => {
    expect(normalizeSourcePath('/parrainages?utm=x#haut')).toBe('/parrainages');
  });

  it('refuse un chemin relatif, vide ou absent', () => {
    expect(normalizeSourcePath('parrainages')).toBeNull();
    expect(normalizeSourcePath('')).toBeNull();
    expect(normalizeSourcePath(null)).toBeNull();
    expect(normalizeSourcePath(undefined)).toBeNull();
  });

  it('refuse plus de 200 caractères', () => {
    expect(normalizeSourcePath(`/${'a'.repeat(200)}`)).toBeNull();
  });
});

describe('jeton d’inscription', () => {
  it('fait au moins 128 bits et change à chaque appel', () => {
    const a = generateSubscriptionToken();
    const b = generateSubscriptionToken();
    expect(a).not.toBe(b);
    // base64url de 32 octets : 43 caractères, soit 256 bits.
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('l’empreinte est un SHA-256 hexadécimal stable, différent du jeton', () => {
    const token = 'jeton-de-test';
    const hash = hashSubscriptionToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashSubscriptionToken(token));
    expect(hash).not.toContain(token);
  });
});

describe('empreinte de la liste d’opposition', () => {
  it('ignore la casse et les espaces : même empreinte', () => {
    expect(fingerprintEmail('Exemple@Test.fr', KEY)).toBe(
      fingerprintEmail('  exemple@test.fr ', KEY),
    );
  });

  it('dépend de la clé : une autre clé donne une autre empreinte', () => {
    expect(fingerprintEmail('exemple@test.fr', KEY)).not.toBe(
      fingerprintEmail('exemple@test.fr', 'autre'.repeat(8)),
    );
  });

  it('ne ressemble pas à un SHA-256 simple de l’adresse', () => {
    const simple = hashSubscriptionToken('exemple@test.fr');
    expect(fingerprintEmail('exemple@test.fr', KEY)).not.toBe(simple);
  });

  it('refuse une clé trop courte ou une adresse invalide', () => {
    expect(() => fingerprintEmail('exemple@test.fr', 'court')).toThrow(
      /trop courte/,
    );
    expect(() => fingerprintEmail('pas-une-adresse', KEY)).toThrow(
      /adresse invalide/,
    );
  });
});

describe('getEmailOptOutKey', () => {
  it('lit la clé dans l’environnement fourni', () => {
    expect(getEmailOptOutKey({ EMAIL_OPT_OUT_KEY: KEY })).toBe(KEY);
  });

  it('lève une erreur si la clé est absente ou trop courte', () => {
    expect(() => getEmailOptOutKey({})).toThrow(/absente/);
    expect(() => getEmailOptOutKey({ EMAIL_OPT_OUT_KEY: 'court' })).toThrow(
      /trop courte/,
    );
  });
});

describe('emailPurgeCutoffs', () => {
  const now = new Date('2027-06-15T12:00:00Z');

  it('non confirmée : 7 jours ; alerte : 30 jours', () => {
    const c = emailPurgeCutoffs(now, null);
    expect(c.unconfirmedBefore.toISOString()).toBe('2027-06-08T12:00:00.000Z');
    expect(c.alerteBefore.toISOString()).toBe('2027-05-16T12:00:00.000Z');
  });

  it('liste d’attente : pas de limite tant que l’offre n’est pas annoncée', () => {
    expect(emailPurgeCutoffs(now, null).waitlistExpiredAt).toBeNull();
  });

  it('liste d’attente : 12 mois après l’annonce', () => {
    const c = emailPurgeCutoffs(now, new Date('2027-03-01T00:00:00Z'));
    expect(c.waitlistExpiredAt?.toISOString()).toBe('2028-03-01T00:00:00.000Z');
  });
});
