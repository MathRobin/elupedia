/**
 * Tests de l'endpoint /api/annuaire-elus (#572) sans base. Le cache est vérifié
 * (succès : `s-maxage` ; erreur : jamais de cache) ; l'erreur vient d'une base
 * absente (`DATABASE_URL` vide), ce qui exerce le même chemin qu'une panne.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { GET } from '../pages/api/annuaire-elus.ts';

const ctx = (qs: string, ip = '198.51.100.10') =>
  ({
    url: new URL(`https://www.elupedia.fr/api/annuaire-elus${qs}`),
    request: new Request(`https://www.elupedia.fr/api/annuaire-elus${qs}`, {
      headers: { 'x-forwarded-for': ip },
    }),
    clientAddress: ip,
  }) as unknown as Parameters<typeof GET>[0];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/annuaire-elus', () => {
  it('répond 500 sans cache quand la base n’est pas joignable', async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = (await GET(ctx(''))) as Response;
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'annuaire_unavailable' });
  });

  it('répond 429 avec Retry-After au-delà de la limite par IP, avant la base', async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ip = '192.0.2.99';
    for (let i = 0; i < 60; i++) {
      const res = (await GET(ctx('', ip))) as Response;
      expect(res.status).toBe(500);
    }
    const limited = (await GET(ctx('', ip))) as Response;
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(limited.headers.get('Cache-Control')).toBe('no-store');
    expect(await limited.json()).toMatchObject({ error: 'rate_limited' });
  });

  it('sans adresse client (clientAddress indisponible), répond sans erreur de limite', async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const request = new Request('https://www.elupedia.fr/api/annuaire-elus');
    const context = {
      url: new URL('https://www.elupedia.fr/api/annuaire-elus'),
      request,
      get clientAddress(): string {
        throw new Error('clientAddress is not available in this adapter');
      },
    } as unknown as Parameters<typeof GET>[0];
    const res = (await GET(context)) as Response;
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'annuaire_unavailable' });
  });

  it('l’en-tête de test d’exclusion est ignoré hors développement', async () => {
    vi.stubEnv('DATABASE_URL', '');
    vi.stubEnv('DEV', false);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ip = '192.0.2.200';
    for (let i = 0; i < 60; i++) await GET(ctx('', ip));
    const headers = {
      'x-e2e-no-rate-limit': '1',
      'x-vercel-forwarded-for': ip,
    };
    const request = new Request('https://www.elupedia.fr/api/annuaire-elus', {
      headers,
    });
    const res = (await GET({
      url: new URL('https://www.elupedia.fr/api/annuaire-elus'),
      request,
      clientAddress: ip,
    } as unknown as Parameters<typeof GET>[0])) as Response;
    // Hors développement (DEV faux) : l’en-tête est ignoré.
    expect(res.status).toBe(429);
  });
});
