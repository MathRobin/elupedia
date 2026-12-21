/**
 * Tests de listUsers (actions.ts) sans base ni session réelles : `auth` et
 * `createDb` sont remplacés. Le double de base simule la projection de
 * `select(champs)` : sans colonnes demandées il renvoie la ligne complète de
 * `users` (hachage bcrypt compris), comme le ferait un `select()` nu.
 * Vérifie que le résultat n'expose que id, email, role et createdAt, donc ni
 * `passwordHash` ni les autres colonnes, puisque le retour d'une action
 * serveur part jusqu'au navigateur ; et le refus pour un non-admin, sans
 * aucune lecture de base.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as unknown,
  selectCalls: 0,
  /** Lignes complètes de `users`, telles que la base les stocke. */
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/auth', () => ({
  auth: async () => state.session,
}));

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

vi.mock('@elupedia/shared', () => ({
  createDb: () => ({
    select: (fields?: Record<string, string>) => {
      state.selectCalls += 1;
      return {
        // `fields` associe un nom de sortie à une colonne ; ici la colonne est
        // la propriété de la ligne (voir `users` ci-dessous).
        from: async () =>
          state.rows.map((row) =>
            fields
              ? Object.fromEntries(
                  Object.entries(fields).map(([key, column]) => [
                    key,
                    row[column],
                  ]),
                )
              : { ...row },
          ),
      };
    },
  }),
  users: {
    id: 'id',
    name: 'name',
    email: 'email',
    emailVerified: 'emailVerified',
    image: 'image',
    passwordHash: 'passwordHash',
    role: 'role',
    createdAt: 'createdAt',
  },
}));

import { listUsers } from './actions';

const created = new Date('2026-01-02T03:04:05Z');

describe('listUsers', () => {
  beforeEach(() => {
    state.session = { user: { role: 'admin' } };
    state.selectCalls = 0;
    state.rows = [
      {
        id: 'u-1',
        name: 'Alice',
        email: 'alice@example.test',
        emailVerified: created,
        image: 'https://example.test/alice.png',
        passwordHash: 'fake-hash-alice',
        role: 'admin',
        createdAt: created,
      },
      {
        id: 'u-2',
        name: null,
        email: 'bob@example.test',
        emailVerified: null,
        image: null,
        passwordHash: null,
        role: 'moderator',
        createdAt: created,
      },
    ];
  });

  it('ne renvoie que id, email, role et createdAt, jamais le hachage du mot de passe', async () => {
    const data = await listUsers();

    expect(data).toEqual([
      {
        id: 'u-1',
        email: 'alice@example.test',
        role: 'admin',
        createdAt: created,
      },
      {
        id: 'u-2',
        email: 'bob@example.test',
        role: 'moderator',
        createdAt: created,
      },
    ]);
    for (const row of data) {
      expect(Object.keys(row).sort()).toEqual([
        'createdAt',
        'email',
        'id',
        'role',
      ]);
      expect(row).not.toHaveProperty('passwordHash');
    }
    expect(JSON.stringify(data)).not.toContain('fake-hash');
  });

  it.each([
    ['un modérateur', { user: { role: 'moderator' } }],
    ['une session sans rôle', { user: {} }],
    ['aucune session', null],
  ])('refuse %s sans lire la base', async (_label, session) => {
    state.session = session;

    await expect(listUsers()).rejects.toThrow('Forbidden');
    expect(state.selectCalls).toBe(0);
  });
});
