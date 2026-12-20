/**
 * Tests de targetFingerprint : empreinte de la base cible d'un checkpoint.
 * Vérifie qu'elle dépend de l'hôte et du nom de base, jamais des identifiants
 * ni de la chaîne de connexion en clair.
 */
import { describe, it, expect } from 'vitest';
import { targetFingerprint } from './checkpoint.js';

const DEV =
  'postgresql://user_a:secret-dev@ep-dev-1-pooler.neon.tech/neondb?sslmode=require';
const DEV_OTHER_PASSWORD =
  'postgresql://user_b:other-pass@ep-dev-1-pooler.neon.tech/neondb?sslmode=require';
const PROD =
  'postgresql://user_a:secret-prod@ep-prod-9-pooler.neon.tech/neondb?sslmode=require';

describe('targetFingerprint', () => {
  it('is stable for the same host and database, whatever the credentials', () => {
    expect(targetFingerprint(DEV)).toBe(targetFingerprint(DEV_OTHER_PASSWORD));
  });

  it('differs between two target hosts', () => {
    expect(targetFingerprint(DEV)).not.toBe(targetFingerprint(PROD));
  });

  it('differs between two database names on the same host', () => {
    const other = DEV.replace('/neondb', '/autre');
    expect(targetFingerprint(DEV)).not.toBe(targetFingerprint(other));
  });

  it('exposes neither the host nor the password', () => {
    const fp = targetFingerprint(DEV);
    expect(fp).toMatch(/^[0-9a-f]{16}$/);
    expect(fp).not.toContain('ep-dev');
    expect(fp).not.toContain('secret');
  });

  it('rejects an invalid URL', () => {
    expect(() => targetFingerprint('pas une url')).toThrow();
  });
});
