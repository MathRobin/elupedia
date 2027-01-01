/**
 * Tests de `resolveCommuneSlug` (#643) sur une base factice : le flux (quelle
 * table est lue, dans quel ordre, quelles conditions) est vérifié, pas le SQL.
 * `eq` et `and` sont remplacés par des objets lisibles ; la base factice
 * applique ces conditions aux lignes. Exemples fictifs ou codes publics du COG.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('drizzle-orm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return {
    ...actual,
    eq: (column: { name: string }, value: unknown) => ({
      kind: 'eq',
      column: column.name,
      value,
    }),
    and: (...conditions: unknown[]) => ({ kind: 'and', conditions }),
  };
});

const { resolveCommuneSlug } = await import('./communes-queries.js');
const { communes } = await import('./schema/communes.js');

type Row = Record<string, unknown>;
type Condition = {
  kind: string;
  column?: string;
  value?: unknown;
  conditions?: Condition[];
};

function matches(row: Row, condition: Condition): boolean {
  if (condition.kind === 'and') {
    return (condition.conditions ?? []).every((inner) => matches(row, inner));
  }
  return row[condition.column!] === condition.value;
}

/** Base factice : lit les lignes de la table demandée, filtrées par `where`. */
function fakeDb(tables: { communes?: Row[]; redirects?: Row[] }) {
  const reads: string[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) => {
        const name = table === communes ? 'communes' : 'redirects';
        const rows =
          name === 'communes'
            ? (tables.communes ?? [])
            : (tables.redirects ?? []);
        return {
          where: (condition: Condition) => ({
            limit: async () => {
              reads.push(name);
              return rows.filter((row) => matches(row, condition)).slice(0, 1);
            },
          }),
        };
      },
    }),
  };
  return {
    db: db as unknown as Parameters<typeof resolveCommuneSlug>[0],
    reads,
  };
}

const lussan = {
  code_insee: '32221',
  type: 'commune',
  name: 'Lussan',
  slug: '32221-lussan',
};
const delegated = {
  code_insee: '32999',
  type: 'commune_deleguee',
  name: 'Exemple',
  slug: '32999-exemple',
};

describe('resolveCommuneSlug', () => {
  it('rend la commune pour son slug courant', async () => {
    const { db, reads } = fakeDb({ communes: [lussan] });
    const result = await resolveCommuneSlug(db, '32221-lussan');
    expect(result).toMatchObject({
      kind: 'current',
      commune: { slug: '32221-lussan' },
    });
    expect(reads).toEqual(['communes']);
  });

  it('ne touche pas la base pour un slug mal formé', async () => {
    const { db, reads } = fakeDb({ communes: [lussan] });
    expect(await resolveCommuneSlug(db, 'lussan')).toEqual({ kind: 'missing' });
    expect(reads).toEqual([]);
  });

  it('suit un ancien slug vers le slug courant', async () => {
    const { db } = fakeDb({
      communes: [lussan],
      redirects: [
        {
          old_slug: '32221-ancien-nom',
          commune_code: '32221',
          commune_type: 'commune',
        },
      ],
    });
    const result = await resolveCommuneSlug(db, '32221-ancien-nom');
    expect(result).toMatchObject({ kind: 'redirect', slug: '32221-lussan' });
  });

  it('redirige un nom mal écrit derrière un code de commune valide', async () => {
    const { db } = fakeDb({ communes: [lussan] });
    const result = await resolveCommuneSlug(db, '32221-lusan');
    expect(result).toMatchObject({ kind: 'redirect', slug: '32221-lussan' });
  });

  it('redirige la casse, les accents et le code 2A en minuscules vers le slug courant', async () => {
    const ajaccio = {
      code_insee: '2A004',
      type: 'commune',
      name: 'Ajaccio',
      slug: '2A004-ajaccio',
    };
    const { db } = fakeDb({ communes: [lussan, ajaccio] });
    expect(await resolveCommuneSlug(db, '32221-LUSSAN')).toMatchObject({
      kind: 'redirect',
      slug: '32221-lussan',
    });
    expect(await resolveCommuneSlug(db, '32221-lussán')).toMatchObject({
      kind: 'redirect',
      slug: '32221-lussan',
    });
    expect(await resolveCommuneSlug(db, '2a004-ajaccio')).toMatchObject({
      kind: 'redirect',
      slug: '2A004-ajaccio',
    });
  });

  it('ne résout jamais une commune déléguée : 404 pour son code et son slug', async () => {
    const { db } = fakeDb({ communes: [delegated] });
    expect(await resolveCommuneSlug(db, '32999-exemple')).toEqual({
      kind: 'missing',
    });
    expect(await resolveCommuneSlug(db, '32999-autre')).toEqual({
      kind: 'missing',
    });
  });

  it('ignore une redirection vers une déléguée', async () => {
    const { db } = fakeDb({
      communes: [delegated],
      redirects: [
        {
          old_slug: '32999-ancien',
          commune_code: '32999',
          commune_type: 'commune_deleguee',
        },
      ],
    });
    expect(await resolveCommuneSlug(db, '32999-ancien')).toEqual({
      kind: 'missing',
    });
  });

  it('répond missing pour un code inconnu', async () => {
    const { db } = fakeDb({ communes: [lussan] });
    expect(await resolveCommuneSlug(db, '99999-inconnue')).toEqual({
      kind: 'missing',
    });
  });
});
