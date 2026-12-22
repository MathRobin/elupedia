/**
 * Droits des actions serveur de /programmes (actions.ts) : chaque action
 * exportée accepte `admin` et `moderator`, et refuse (`Forbidden`) tout autre
 * rôle, une session absente ou une session sans e-mail, avant toute lecture ou
 * écriture de base. Décision #592 (option A) : les modérateurs gardent la
 * saisie ; la doc (docs/DOMAINS.md, section admin) reprend ce périmètre.
 * Sans base ni session réelles : `auth` et `createDb` sont remplacés, le reste
 * de `@elupedia/shared` (enums lus par validation.ts) reste réel. La liste des
 * actions attendues est figée : une action ajoutée sans cas ici fait échouer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const dbCalls: string[] = [];
  // Double de base : toute lecture ou écriture est comptée, et renvoie [].
  function chain(): unknown {
    return new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => void) => resolve([]);
          }
          return () => chain();
        },
      },
    );
  }
  const db = {
    select: () => {
      dbCalls.push('select');
      return chain();
    },
    insert: () => {
      dbCalls.push('insert');
      return chain();
    },
    update: () => {
      dbCalls.push('update');
      return chain();
    },
    batch: () => {
      dbCalls.push('batch');
      return Promise.resolve([]);
    },
  };
  return { session: null as unknown, dbCalls, db };
});

vi.mock('@/lib/auth', () => ({
  auth: async () => state.session,
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => undefined,
}));

vi.mock('@elupedia/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@elupedia/shared')>()),
  createDb: () => state.db,
}));

import * as actions from './actions';

const ID = '11111111-1111-4111-8111-111111111111';

const ACTIONS: Record<string, () => Promise<unknown>> = {
  listElections: () => actions.listElections(),
  listThemes: () => actions.listThemes(),
  listCandidates: () => actions.listCandidates(ID),
  listProposals: () => actions.listProposals(ID),
  listProposalRevisions: () => actions.listProposalRevisions(ID),
  createCandidate: () => actions.createCandidate({}),
  updateCandidate: () => actions.updateCandidate(ID, {}),
  createProposal: () => actions.createProposal({}),
  updateProposal: () => actions.updateProposal(ID, {}),
  setProposalStatus: () => actions.setProposalStatus(ID, 'published'),
};

const ACCEPTED: Record<string, unknown> = {
  admin: { user: { email: 'admin@example.test', role: 'admin' } },
  moderator: { user: { email: 'moderateur@example.test', role: 'moderator' } },
};

const REFUSED: [string, unknown][] = [
  ['session absente', null],
  ['rôle inconnu', { user: { email: 'lecteur@example.test', role: 'viewer' } }],
  ['sans rôle', { user: { email: 'sans-role@example.test' } }],
  ['e-mail absent (admin)', { user: { role: 'admin' } }],
  ['e-mail vide (moderator)', { user: { email: '', role: 'moderator' } }],
];

/** Message de l'erreur levée par l'action, ou null si elle a abouti. */
async function outcome(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

beforeEach(() => {
  state.dbCalls.length = 0;
  state.session = null;
});

describe('actions de /programmes : périmètre figé', () => {
  it('couvre exactement les actions exportées par actions.ts', () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(ACTIONS).sort());
  });
});

describe.each(Object.keys(ACTIONS))('%s', (name) => {
  it.each(Object.keys(ACCEPTED))('accepte le rôle %s', async (role) => {
    state.session = ACCEPTED[role];
    expect(await outcome(ACTIONS[name])).not.toBe('Forbidden');
  });

  it.each(REFUSED)('refuse : %s', async (_label, session) => {
    state.session = session;
    expect(await outcome(ACTIONS[name])).toBe('Forbidden');
    expect(state.dbCalls).toEqual([]);
  });
});
