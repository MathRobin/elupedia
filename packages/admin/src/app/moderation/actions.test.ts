/**
 * Tests de listPendingLinks (actions.ts) sans base réelle : la base et la
 * session sont remplacées par des doubles. Vérifie que la file part triée par
 * nom puis prénom de l'élu, en collation française, quel que soit l'ordre
 * renvoyé par la base.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const pendingRows = vi.hoisted(() => [
  {
    id: 'l-3',
    officialId: 'o-3',
    officialSlug: 'fabre-jean',
    platform: 'instagram',
    url: 'https://example.test/3',
    source: 'gnews',
    capturedAt: null,
    officialFirstName: 'Jean',
    officialLastName: 'Fabre',
  },
  {
    id: 'l-1',
    officialId: 'o-1',
    officialSlug: null,
    platform: 'youtube',
    url: 'https://example.test/1',
    source: 'gnews',
    capturedAt: null,
    officialFirstName: 'Zoé',
    officialLastName: 'Dupont',
  },
  {
    id: 'l-4',
    officialId: 'o-4',
    officialSlug: 'le-pen',
    platform: 'tiktok',
    url: 'https://example.test/4',
    source: 'gnews',
    capturedAt: null,
    officialFirstName: 'Marine',
    officialLastName: 'Le Pen',
  },
  {
    id: 'l-2',
    officialId: 'o-2',
    officialSlug: 'elise',
    platform: 'facebook',
    url: 'https://example.test/2',
    source: 'gnews',
    capturedAt: null,
    officialFirstName: 'Léa',
    officialLastName: 'Élise',
  },
  {
    id: 'l-5',
    officialId: 'o-5',
    officialSlug: 'dupont-aignan',
    platform: 'linkedin',
    url: 'https://example.test/5',
    source: 'gnews',
    capturedAt: null,
    officialFirstName: 'Nicolas',
    officialLastName: 'Dupont-Aignan',
  },
]);

vi.mock('@elupedia/shared', () => ({
  createDb: () => ({
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async () => pendingRows.map((row) => ({ ...row })),
        }),
      }),
    }),
  }),
  externalLinks: { id: 'id', status: 'status' },
  officials: { id: 'id' },
}));

vi.mock('@/lib/auth', () => ({
  auth: async () => ({ user: { role: 'moderator' } }),
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

import { listPendingLinks } from './actions';

describe('listPendingLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renvoie la file triée par nom puis prénom de l’élu, accents et composés compris', async () => {
    const links = await listPendingLinks();

    expect(
      links.map((l) => `${l.officialLastName} ${l.officialFirstName}`),
    ).toEqual([
      'Dupont Zoé',
      'Dupont-Aignan Nicolas',
      'Élise Léa',
      'Fabre Jean',
      'Le Pen Marine',
    ]);
  });
});
