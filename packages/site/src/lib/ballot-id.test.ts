/**
 * Validation de l'id de scrutin (`lib/ballot-id.ts`) et comportement des deux
 * endpoints qui lisent un scrutin par id (`/api/og/scrutin/{id}.png`,
 * `/api/oembed`) : 404 sans requête pour un id invalide, 404 pour un scrutin
 * absent, réponse normale sinon. La base et le rendu PNG sont simulés.
 *
 * La page `/scrutins/[id]` (.astro) n'est pas rendue ici : la même garde y est
 * vérifiée par chaîne exacte dans tests/site-ballot-page.test.js.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIContext } from 'astro';
import { isBallotId } from './ballot-id';

const VALID_ID = '3f2b8c1e-9a4d-4e6b-8f1a-2c3d4e5f6a7b';
const INVALID_IDS = ['abc', '-1', '1.5', 'null', 'undefined', '', '42'];

// --- Base simulée ------------------------------------------------------------
// Chaque `select()` consomme le prochain jeu de lignes de `queue`. La chaîne
// est « thenable » pour couvrir les requêtes avec et sans `.limit()`.
let queue: unknown[][] = [];
const select = vi.fn(() => {
  const rows = queue.shift() ?? [];
  const chain = {
    from: () => chain,
    where: () => chain,
    limit: () => Promise.resolve(rows),
    then: (resolve: (value: unknown[]) => unknown) => resolve(rows),
  };
  return chain;
});

vi.mock('./db.js', () => ({ getDb: () => ({ select }) }));
vi.mock('./og.js', () => ({
  renderOgImage: vi.fn(async () => Buffer.from('png')),
}));

const { GET: ogGet } = await import('../pages/api/og/scrutin/[id].png');
const { GET: oembedGet } = await import('../pages/api/oembed');

function ogRequest(id: string | undefined) {
  return ogGet({ params: { id } } as unknown as APIContext);
}

function oembedRequest(id: string) {
  const target = encodeURIComponent(`https://www.elupedia.fr/scrutins/${id}`);
  const url = new URL(`https://www.elupedia.fr/api/oembed?url=${target}`);
  return oembedGet({ url } as unknown as APIContext);
}

beforeEach(() => {
  queue = [];
  select.mockClear();
});

describe('isBallotId', () => {
  it.each(INVALID_IDS)('rejette %j', (id) => {
    expect(isBallotId(id)).toBe(false);
  });

  it('rejette undefined et null', () => {
    expect(isBallotId(undefined)).toBe(false);
    expect(isBallotId(null)).toBe(false);
  });

  it('accepte un UUID, en minuscules comme en majuscules', () => {
    expect(isBallotId(VALID_ID)).toBe(true);
    expect(isBallotId(VALID_ID.toUpperCase())).toBe(true);
  });
});

describe('GET /api/og/scrutin/{id}.png', () => {
  it.each(INVALID_IDS)('404 sans requête pour l’id %j', async (id) => {
    const response = await ogRequest(id);
    expect(response.status).toBe(404);
    expect(select).not.toHaveBeenCalled();
  });

  it('404 pour un scrutin inexistant', async () => {
    queue = [[]];
    const response = await ogRequest(VALID_ID);
    expect(response.status).toBe(404);
  });

  it('200 image PNG pour un scrutin existant', async () => {
    queue = [
      [
        {
          id: VALID_ID,
          title: 'Projet de loi',
          date: '2026-11-03',
          type: 'ordinaire',
        },
      ],
      [{ position: 'for' }, { position: 'against' }],
    ];
    const response = await ogRequest(VALID_ID);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
  });
});

describe('GET /api/oembed (scrutin)', () => {
  it.each(INVALID_IDS.filter((id) => id !== ''))(
    '404 sans requête pour l’id %j',
    async (id) => {
      const response = await oembedRequest(id);
      expect(response.status).toBe(404);
      expect(select).not.toHaveBeenCalled();
    },
  );

  it('404 pour un scrutin inexistant', async () => {
    queue = [[]];
    const response = await oembedRequest(VALID_ID);
    expect(response.status).toBe(404);
  });

  it('200 pour un scrutin existant', async () => {
    queue = [
      [
        {
          id: VALID_ID,
          title: 'Projet de loi',
          date: '2026-11-03',
          type: 'ordinaire',
        },
      ],
    ];
    const response = await oembedRequest(VALID_ID);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.html).toContain(`/scrutins/${VALID_ID}`);
  });
});
