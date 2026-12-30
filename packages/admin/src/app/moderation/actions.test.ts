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
  // Ligne lue par id (lookup de replaceLink).
  linkById: [] as Array<Record<string, unknown>>,
  selectCalls: 0,
  // Conditions passées à `.where(...)`, dans l'ordre des requêtes.
  wheres: [] as unknown[],
  // Écritures passées à `db.batch([...])`, une entrée par appel.
  batches: [] as Array<
    Array<{ table: string; values: unknown; cond: unknown }>
  >,
  // Résultats renvoyés par `db.batch`, un par requête (null : défaut).
  batchResults: null as null | unknown[][],
}));

// `eq`, `and` et `inArray` enregistrent leurs arguments : les tests lisent
// ainsi la condition réellement construite pour chaque requête.
vi.mock('drizzle-orm', () => ({
  eq: (column: string, value: unknown) => ({ op: 'eq', column, value }),
  and: (...conds: unknown[]) => ({ op: 'and', conds }),
  inArray: (column: string, values: unknown[]) => ({
    op: 'inArray',
    column,
    values,
  }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    op: 'sql',
    text: strings.join('?'),
    values,
  }),
}));

vi.mock('@elupedia/shared', () => ({
  createDb: () => ({
    // Les écritures ne passent que par `batch` : `update` renvoie une requête
    // décrite, que `batch` enregistre sans l'exécuter.
    update: (table: { name: string }) => ({
      set: (values: unknown) => ({
        where: (cond: unknown) => {
          const query = { table: table.name, values, cond };
          return {
            ...query,
            returning: (selection: unknown) => ({
              ...query,
              returning: selection,
            }),
          };
        },
      }),
    }),
    batch: async (
      queries: Array<{ table: string; values: unknown; cond: unknown }>,
    ) => {
      db.batches.push(queries);
      if (db.batchResults) return db.batchResults;
      // Par défaut : la publication touche une ligne, le rejet n'en touche pas.
      return queries.map((_, i) => (i === 0 ? [{ id: 'l-new' }] : []));
    },
    select: () => {
      db.selectCalls += 1;
      return {
        from: () => ({
          // Première requête : liens en attente, jointure sur les élus.
          innerJoin: () => ({
            where: async (cond: unknown) => {
              db.wheres.push(cond);
              return db.pending.map((row) => ({ ...row }));
            },
          }),
          // Lookup d'un lien par id (replaceLink), ou seconde requête :
          // liens publiés (pas de jointure).
          where: async (cond: unknown) => {
            db.wheres.push(cond);
            const c = cond as { op?: string; column?: string };
            if (c.op === 'eq' && c.column === 'id') {
              return db.linkById.map((row) => ({ ...row }));
            }
            return db.published.map((row) => ({ ...row }));
          },
        }),
      };
    },
  }),
  externalLinks: {
    name: 'external_links',
    id: 'id',
    status: 'status',
    officialId: 'official_id',
    platform: 'platform',
  },
  officials: { id: 'id' },
}));

vi.mock('@/lib/auth', () => ({
  auth: async () => ({ user: { role: 'moderator' } }),
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

import { listPendingLinks, replaceLink } from './actions';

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
    db.linkById = [];
    db.selectCalls = 0;
    db.wheres = [];
    db.batches = [];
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
      // Élu absent de la file : la condition `inArray` ci-dessous l'exclut
      // (test « filtre de la seconde requête »), et le regroupement l'ignore.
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

  it('filtre la seconde requête sur status = published et les officialIds de la file, sans élu hors file', async () => {
    db.published = [
      {
        id: 'p-9',
        officialId: 'o-9',
        platform: 'tiktok',
        url: 'https://tiktok.test/hors-file',
      },
    ];

    await listPendingLinks();

    // Ordre des requêtes : 1 = liens en attente, 2 = liens publiés.
    expect(db.wheres).toHaveLength(2);
    const publishedCond = db.wheres[1] as {
      op: string;
      conds: Array<{
        op: string;
        column: string;
        value?: unknown;
        values?: unknown[];
      }>;
    };
    expect(publishedCond.op).toBe('and');
    expect(publishedCond.conds).toHaveLength(2);

    const [statusCond, idsCond] = publishedCond.conds;
    expect(statusCond).toEqual({
      op: 'eq',
      column: 'status',
      value: 'published',
    });
    expect(idsCond.op).toBe('inArray');
    expect(idsCond.column).toBe('official_id');
    expect([...(idsCond.values ?? [])].sort()).toEqual([
      'o-1',
      'o-2',
      'o-3',
      'o-4',
      'o-5',
    ]);
    expect(idsCond.values).not.toContain('o-9');
  });
});

describe('replaceLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.linkById = [
      { officialId: 'o-3', platform: 'instagram', status: 'pending' },
    ];
    db.batches = [];
    db.batchResults = null;
  });

  it('publie le lien en attente et rejette les publiés de même élu et plateforme, dans un seul batch', async () => {
    await replaceLink('l-new');

    expect(db.batches).toHaveLength(1);
    const [publish, reject] = db.batches[0] as Array<{
      table: string;
      values: unknown;
      cond: unknown;
    }>;

    expect(publish.table).toBe('external_links');
    expect(publish.values).toEqual({ status: 'published' });
    expect(publish.cond).toEqual({
      op: 'and',
      conds: [
        { op: 'eq', column: 'id', value: 'l-new' },
        { op: 'eq', column: 'status', value: 'pending' },
      ],
    });

    expect(reject.table).toBe('external_links');
    expect(reject.values).toEqual({ status: 'rejected' });
    expect(reject.cond).toEqual({
      op: 'and',
      conds: [
        { op: 'eq', column: 'official_id', value: 'o-3' },
        { op: 'eq', column: 'platform', value: 'instagram' },
        { op: 'eq', column: 'status', value: 'published' },
        expect.objectContaining({ op: 'sql' }),
      ],
    });
  });

  it('ne rejette aucun publié si la publication ne touche aucune ligne, et échoue', async () => {
    // Le lien a été rejeté ou supprimé entre la lecture et l'écriture.
    db.batchResults = [[], []];

    await expect(replaceLink('l-new')).rejects.toThrow('Lien déjà traité');
    // Le rejet est conditionné à la publication faite dans la même transaction.
    const reject = db.batches[0][1] as {
      cond: { conds: Array<{ op: string }> };
    };
    expect(reject.cond.conds.map((c) => c.op)).toContain('sql');
  });

  it('garde la plateforme du lien en attente : seuls les publiés de cette plateforme sont rejetés', async () => {
    db.linkById = [
      { officialId: 'o-3', platform: 'youtube', status: 'pending' },
    ];

    await replaceLink('l-new');

    const reject = db.batches[0][1] as { cond: { conds: unknown[] } };
    expect(reject.cond.conds).toContainEqual({
      op: 'eq',
      column: 'platform',
      value: 'youtube',
    });
    expect(reject.cond.conds).not.toContainEqual({
      op: 'eq',
      column: 'platform',
      value: 'instagram',
    });
  });

  it('ne supprime jamais de lien : seules des mises à jour de status partent dans le batch', async () => {
    await replaceLink('l-new');

    // Aucun `delete` dans le double : on vérifie la forme des écritures.
    for (const query of db.batches[0] as Array<{ values: unknown }>) {
      expect(['published', 'rejected']).toContain(
        (query.values as { status: string }).status,
      );
    }
  });

  it('refuse un lien qui n’est plus en attente, sans rien écrire', async () => {
    db.linkById = [
      { officialId: 'o-3', platform: 'instagram', status: 'rejected' },
    ];

    await expect(replaceLink('l-new')).rejects.toThrow('Lien déjà traité');
    expect(db.batches).toHaveLength(0);
  });

  it('refuse un lien introuvable, sans rien écrire', async () => {
    db.linkById = [];

    await expect(replaceLink('l-absent')).rejects.toThrow('Lien introuvable');
    expect(db.batches).toHaveLength(0);
  });
});
