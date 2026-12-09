/**
 * Tests de listPendingLinks (actions.ts) sans base réelle : la base et la
 * session sont remplacées par des doubles. Vérifie que la file part triée par
 * prénom puis nom de l'élu, en collation française, quel que soit l'ordre
 * renvoyé par la base. Vérifie aussi que chaque ligne reçoit les liens publiés
 * de son élu (lecture seule), et que la lecture des publiés n'a lieu que si la
 * file n'est pas vide.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  pending: [] as Array<Record<string, unknown>>,
  published: [] as Array<Record<string, unknown>>,
  selectCalls: 0,
}));

vi.mock('@elupedia/shared', () => ({
  createDb: () => ({
    // Pas de `update` dans le double : toute écriture ferait échouer le test.
    select: () => {
      db.selectCalls += 1;
      return {
        from: () => ({
          // Première requête : liens en attente, jointure sur les élus.
          innerJoin: () => ({
            where: async () => db.pending.map((row) => ({ ...row })),
          }),
          // Seconde requête : liens publiés (pas de jointure).
          where: async () => db.published.map((row) => ({ ...row })),
        }),
      };
    },
  }),
  externalLinks: { id: 'id', status: 'status', officialId: 'official_id' },
  officials: { id: 'id' },
}));

vi.mock('@/lib/auth', () => ({
  auth: async () => ({ user: { role: 'moderator' } }),
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

import { listPendingLinks } from './actions';

function pendingRow(
  id: string,
  officialId: string,
  firstName: string,
  lastName: string,
  slug: string | null,
) {
  return {
    id,
    officialId,
    officialSlug: slug,
    platform: 'instagram',
    url: `https://example.test/${id}`,
    source: 'gnews',
    capturedAt: null,
    officialFirstName: firstName,
    officialLastName: lastName,
  };
}

describe('listPendingLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.pending = [
      pendingRow('l-3', 'o-3', 'Jean', 'Fabre', 'fabre-jean'),
      pendingRow('l-1', 'o-1', 'Zoé', 'Dupont', null),
      pendingRow('l-4', 'o-4', 'Marine', 'Le Pen', 'le-pen'),
      pendingRow('l-2', 'o-2', 'Léa', 'Élise', 'elise'),
      pendingRow('l-5', 'o-5', 'Nicolas', 'Dupont-Aignan', 'dupont-aignan'),
    ];
    db.published = [];
    db.selectCalls = 0;
  });

  it('renvoie la file triée par prénom puis nom de l’élu, accents et composés compris', async () => {
    const links = await listPendingLinks();

    expect(
      links.map((l) => `${l.officialFirstName} ${l.officialLastName}`),
    ).toEqual([
      'Jean Fabre',
      'Léa Élise',
      'Marine Le Pen',
      'Nicolas Dupont-Aignan',
      'Zoé Dupont',
    ]);
  });

  it('joint à chaque élu de la file ses liens publiés, triés par plateforme puis URL', async () => {
    db.published = [
      {
        id: 'p-2',
        officialId: 'o-3',
        platform: 'instagram',
        url: 'https://instagram.test/jean-b',
      },
      {
        id: 'p-1',
        officialId: 'o-3',
        platform: 'instagram',
        url: 'https://instagram.test/jean-a',
      },
      {
        id: 'p-3',
        officialId: 'o-3',
        platform: 'youtube',
        url: 'https://youtube.test/jean',
      },
      // Élu absent de la file : la requête ne le renverrait pas, le tri non
      // plus ; le regroupement l'ignore de toute façon.
      {
        id: 'p-9',
        officialId: 'o-9',
        platform: 'tiktok',
        url: 'https://tiktok.test/hors-file',
      },
    ];

    const links = await listPendingLinks();
    const jean = links.find((l) => l.officialLastName === 'Fabre');
    const zoe = links.find((l) => l.officialLastName === 'Dupont');

    expect(jean?.publishedLinks.map((l) => l.id)).toEqual([
      'p-1',
      'p-2',
      'p-3',
    ]);
    expect(zoe?.publishedLinks).toEqual([]);
    expect(
      links.flatMap((l) => l.publishedLinks.map((p) => p.id)),
    ).not.toContain('p-9');
  });

  it('ne lit pas les liens publiés quand la file est vide', async () => {
    db.pending = [];

    const links = await listPendingLinks();

    expect(links).toEqual([]);
    expect(db.selectCalls).toBe(1);
  });
});
