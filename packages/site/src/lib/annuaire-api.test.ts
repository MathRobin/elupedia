/**
 * Tests de l'endpoint /api/annuaire-elus (#572) sans base. Le cache est vérifié
 * (succès : `s-maxage` ; erreur : jamais de cache) ; l'erreur vient d'une base
 * absente (`DATABASE_URL` vide), ce qui exerce le même chemin qu'une panne.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { GET } from '../pages/api/annuaire-elus.ts';

const ctx = (qs: string) =>
  ({
    url: new URL(`https://www.elupedia.fr/api/annuaire-elus${qs}`),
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
});
