/**
 * Tests de la route d'export CSV de la liste d'attente (route.ts) : refus sans
 * session (401) ou pour un modérateur (403) sans lecture de base, en-têtes
 * `no-store` et CSV protégé pour un admin, 503 si la table est absente. La
 * session est remplacée ; la base est factice (requêtes servies dans l'ordre
 * de chargerInscriptions). Adresse fictive `.invalid`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as unknown,
  /** Réponses des requêtes dans l'ordre (une erreur lève). */
  reponses: [] as unknown[],
  requetes: 0,
}));

vi.mock('@/lib/auth', () => ({ auth: async () => state.session }));

vi.mock('@elupedia/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@elupedia/shared')>()),
  createDb: () => ({
    select: () => {
      const b: Record<string, unknown> = {};
      for (const m of ['from', 'where', 'groupBy', 'innerJoin', 'orderBy']) {
        b[m] = () => b;
      }
      b.then = (
        resolve: (v: unknown) => unknown,
        reject: (e: unknown) => unknown,
      ) => {
        state.requetes += 1;
        const r = state.reponses.shift();
        const p = r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
        return p.then(resolve, reject);
      };
      return b;
    },
  }),
}));

import { GET } from './route';

describe('GET /api/inscriptions/liste-attente', () => {
  beforeEach(() => {
    state.reponses = [];
    state.requetes = 0;
  });

  it('répond 401 sans session, sans lecture de base', async () => {
    state.session = null;
    const reponse = await GET();
    expect(reponse.status).toBe(401);
    expect(reponse.headers.get('Cache-Control')).toBe('no-store');
    expect(state.requetes).toBe(0);
  });

  it('répond 403 pour un modérateur, sans lecture de base', async () => {
    state.session = { user: { role: 'moderator' } };
    const reponse = await GET();
    expect(reponse.status).toBe(403);
    expect(state.requetes).toBe(0);
  });

  it('exporte le CSV pour un admin, sans cache, en pièce jointe', async () => {
    state.session = { user: { role: 'admin' } };
    state.reponses = [
      [{ kind: 'liste_attente', nombre: 1 }],
      [],
      [{ formule: null, nombre: 1 }],
      [
        {
          email: '=tableur@exemple.invalid',
          confirmedAt: new Date('2027-01-05T10:00:00Z'),
          plannedFormula: null,
          sourcePath: null,
        },
      ],
    ];
    const reponse = await GET();
    expect(reponse.status).toBe(200);
    expect(reponse.headers.get('Cache-Control')).toBe('no-store');
    expect(reponse.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(reponse.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="liste-attente-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const corps = await reponse.text();
    expect(corps).toContain(
      "'=tableur@exemple.invalid;2027-01-05T10:00:00.000Z;Non renseignée;",
    );
  });

  it('répond 503 avec un message clair quand la table est absente', async () => {
    state.session = { user: { role: 'admin' } };
    state.reponses = [
      Object.assign(new Error('relation absente'), { code: '42P01' }),
    ];
    const reponse = await GET();
    expect(reponse.status).toBe(503);
    expect(reponse.headers.get('Cache-Control')).toBe('no-store');
    expect(await reponse.text()).toContain('migration 0064');
  });
});
