/**
 * Tests du callback `jwt` de lib/auth.ts sans base ni Auth.js réels : `next-auth`
 * est remplacé par un double qui capture la configuration, la base par un
 * double qui renvoie les lignes de `users` fixées par chaque test. Vérifie que
 * le compte est relu à chaque appel, par id : rôle rafraîchi, session terminée
 * (`null`) pour un compte supprimé, sans mot de passe, au mot de passe
 * redéfini depuis la connexion ou porteur d'un jeton sans `pwv`.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { compare } from 'bcryptjs';

// `compare` est surchargé (variante callback) : le typage promis du mock est fixé ici.
const compareMock = compare as unknown as Mock<
  (data: string, hash: string) => Promise<boolean>
>;

type AuthorizeCallback = (
  credentials: Record<string, unknown>,
) => Promise<Record<string, unknown> | null>;

type JwtCallback = (args: {
  token: Record<string, unknown>;
  user?: { id: string; email: string };
}) => Promise<Record<string, unknown> | null>;

interface UserRow {
  role: string;
  passwordHash: string | null;
}

const state = vi.hoisted(() => ({
  jwt: null as unknown,
  authorize: null as unknown,
  hashCalls: [] as unknown[][],
  rows: [] as unknown[],
  // Conditions passées à `.where(...)`, dans l'ordre des requêtes.
  wheres: [] as unknown[],
}));

vi.mock('next-auth', () => ({
  default: (config: {
    callbacks: { jwt: unknown };
    providers: { authorize: unknown }[];
  }) => {
    state.jwt = config.callbacks.jwt;
    state.authorize = config.providers[0].authorize;
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() };
  },
}));
vi.mock('next-auth/providers/credentials', () => ({
  default: (options: unknown) => options,
}));
vi.mock('@auth/drizzle-adapter', () => ({ DrizzleAdapter: () => ({}) }));
vi.mock('bcryptjs', () => ({
  compare: vi.fn(),
  // Appels de `hash` consignés à part : le module calcule le hash factice au
  // chargement, avant tout `beforeEach`.
  hash: vi.fn(async (...args: unknown[]) => {
    state.hashCalls.push(args);
    return '$2b$12$hash-factice-de-test';
  }),
}));
vi.mock('drizzle-orm', () => ({
  eq: (column: string, value: unknown) => ({ op: 'eq', column, value }),
  sql: () => ({}),
}));
vi.mock('@elupedia/shared', () => ({
  createDb: () => ({
    // Pas d'`update` ni de `delete` dans le double : toute écriture ferait
    // échouer le test.
    select: () => ({
      from: () => ({
        where: (cond: unknown) => {
          state.wheres.push(cond);
          return { limit: async () => state.rows };
        },
      }),
    }),
  }),
  users: {
    id: 'id',
    email: 'email',
    role: 'role',
    passwordHash: 'password_hash',
  },
  accounts: {},
  verificationTokens: {},
}));

import './auth';

// Faux hash bcrypt : seule sa valeur compte, le callback ne le déchiffre pas.
const HASH = '$2b$12$hash-de-test-initial';
const OTHER_HASH = '$2b$12$hash-de-test-redefini';
const SIGN_IN_USER = { id: 'u-1', email: 'admin@example.test' };

function jwt(): JwtCallback {
  return state.jwt as JwtCallback;
}

function setRows(...rows: UserRow[]) {
  state.rows = rows;
}

// Jeton tel que l'a émis la connexion, relu ensuite par les appels suivants.
async function signIn(): Promise<Record<string, unknown>> {
  const token = await jwt()({
    token: { sub: SIGN_IN_USER.id, email: SIGN_IN_USER.email },
    user: SIGN_IN_USER,
  });
  if (token === null) throw new Error('connexion refusée');
  return token;
}

describe('callbacks.jwt', () => {
  beforeEach(() => {
    state.rows = [];
    state.wheres = [];
    setRows({ role: 'admin', passwordHash: HASH });
  });

  it('à la connexion, pose le rôle et une empreinte du mot de passe, pas le hash', async () => {
    const token = await signIn();

    expect(token.role).toBe('admin');
    expect(typeof token.pwv).toBe('string');
    expect(JSON.stringify(token)).not.toContain(HASH);
  });

  it('relit le compte par id, à la connexion comme ensuite', async () => {
    const token = await signIn();
    await jwt()({ token });

    expect(state.wheres).toEqual([
      { op: 'eq', column: 'id', value: 'u-1' },
      { op: 'eq', column: 'id', value: 'u-1' },
    ]);
  });

  it('garde la session tant que le compte et le mot de passe sont inchangés', async () => {
    const token = await signIn();

    const next = await jwt()({ token });

    expect(next).not.toBeNull();
    expect(next?.role).toBe('admin');
  });

  it('rafraîchit le rôle : une rétrogradation prend effet à l’appel suivant', async () => {
    const token = await signIn();
    setRows({ role: 'moderator', passwordHash: HASH });

    const next = await jwt()({ token });

    expect(next?.role).toBe('moderator');
  });

  it('termine la session d’un compte supprimé', async () => {
    const token = await signIn();
    setRows();

    expect(await jwt()({ token })).toBeNull();
  });

  it('termine la session quand le mot de passe a été redéfini', async () => {
    const token = await signIn();
    setRows({ role: 'admin', passwordHash: OTHER_HASH });

    expect(await jwt()({ token })).toBeNull();
  });

  it('termine la session d’un compte dont le mot de passe a été retiré', async () => {
    const token = await signIn();
    setRows({ role: 'admin', passwordHash: null });

    expect(await jwt()({ token })).toBeNull();
  });

  it('refuse un jeton émis avant `pwv` (sans empreinte)', async () => {
    const legacy = { sub: 'u-1', email: SIGN_IN_USER.email, role: 'admin' };

    expect(await jwt()({ token: legacy })).toBeNull();
  });

  it('refuse un jeton sans identifiant de compte, sans interroger la base', async () => {
    expect(await jwt()({ token: { role: 'admin', pwv: 'x' } })).toBeNull();
    expect(state.wheres).toEqual([]);
  });

  it('refuse une connexion dont le compte a disparu entre-temps', async () => {
    setRows();

    const token = await jwt()({
      token: { sub: SIGN_IN_USER.id },
      user: SIGN_IN_USER,
    });

    expect(token).toBeNull();
  });
});

describe('authorize et hash factice', () => {
  function authorize(): AuthorizeCallback {
    return state.authorize as AuthorizeCallback;
  }

  it('calcule le hash factice au chargement, à coût 12', () => {
    expect(state.hashCalls).toContainEqual(['mot-de-passe-factice', 12]);
  });

  it('compare toujours, contre le hash factice, pour un email inconnu', async () => {
    setRows();
    compareMock.mockClear();
    compareMock.mockResolvedValueOnce(false);

    const result = await authorize()({
      email: 'inconnu@example.test',
      password: 'mot-de-passe',
    });

    expect(result).toBeNull();
    expect(compareMock).toHaveBeenCalledTimes(1);
    expect(compareMock).toHaveBeenCalledWith(
      'mot-de-passe',
      '$2b$12$hash-factice-de-test',
    );
  });

  it('refuse un compte sans hash même si la comparaison réussit', async () => {
    setRows({ role: 'admin', passwordHash: null });
    compareMock.mockClear();
    compareMock.mockResolvedValueOnce(true);

    const result = await authorize()({
      email: SIGN_IN_USER.email,
      password: 'mot-de-passe',
    });

    expect(result).toBeNull();
    expect(compareMock).toHaveBeenCalledWith(
      'mot-de-passe',
      '$2b$12$hash-factice-de-test',
    );
  });
});
