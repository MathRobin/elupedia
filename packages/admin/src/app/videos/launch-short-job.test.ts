/**
 * Tests de launchShortJob ([id]/actions.ts) sans base, session ni processus :
 * la session, la base et le lancement des tâches sont remplacés par des
 * doubles ; la vraie table SHORT_JOBS et le vrai validateur de `kind` sont
 * utilisés. Vérifie que le rôle requis se lit dans la table (regénération du
 * script = admin seul) et qu'un `kind` qui n'est pas une chaîne (tableau,
 * objet) ne contourne pas ce contrôle en se convertissant en 'rescript'.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShortJobKind } from '@/lib/shorts-jobs';

const state = vi.hoisted(() => ({
  role: undefined as string | undefined,
  start: vi.fn(),
}));

vi.mock('drizzle-orm', () => ({ eq: () => ({}) }));
vi.mock('@elupedia/shared', () => ({
  createDb: () => ({}),
  videoShorts: {},
  envValue: () => undefined,
}));
vi.mock('@elupedia/shorts/src/review.js', () => ({
  reopenShort: vi.fn(),
  reviewShort: vi.fn(),
}));
vi.mock('@elupedia/shorts/src/publish.js', () => ({ publishShorts: vi.fn() }));
vi.mock('@elupedia/shorts/src/youtube.js', () => ({
  createYoutubeUploader: vi.fn(),
  refreshAccessToken: vi.fn(),
}));
vi.mock('@elupedia/shorts/src/facts-drift.js', () => ({
  factsDrift: vi.fn(),
  formatDrift: vi.fn(),
}));
vi.mock('@elupedia/shorts/src/script-facts.js', () => ({
  loadShortFacts: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({
  auth: async () => ({ user: { role: state.role } }),
}));
vi.mock('@/lib/runtime', () => ({
  hasLocalMachine: () => true,
  NO_LOCAL_MACHINE_MESSAGE: 'indisponible',
}));
vi.mock('@/lib/shorts-files', () => ({
  shortsOutputDir: () => '/chemin/inexistant/out',
}));
vi.mock('@/lib/shorts-jobs', async () => {
  const real = await vi.importActual<typeof import('@/lib/shorts-jobs')>(
    '../../lib/shorts-jobs',
  );
  return {
    ...real,
    startShortJob: state.start,
    readShortJob: async () => null,
    readShortJobLog: async () => '',
  };
});

import { launchShortJob } from './[id]/actions';

const ID = '123e4567-e89b-42d3-a456-426614174000';

// Valeurs qui se convertissent en 'rescript' quand on indexe SHORT_JOBS.
const DISGUISED: Array<[string, unknown]> = [
  ['un tableau', ['rescript']],
  ['un tableau imbriqué', [['rescript']]],
  ['un objet String', Object('rescript')],
  ['un objet avec toString', { toString: () => 'rescript' }],
];

beforeEach(() => {
  state.role = undefined;
  state.start.mockClear();
});

describe('launchShortJob', () => {
  it('un modérateur lance une tâche ordinaire', async () => {
    state.role = 'moderator';
    await launchShortJob(ID, 'make');
    expect(state.start).toHaveBeenCalledWith(ID, 'make');
  });

  it('un admin lance la regénération du script', async () => {
    state.role = 'admin';
    await launchShortJob(ID, 'rescript');
    expect(state.start).toHaveBeenCalledWith(ID, 'rescript');
  });

  it('un modérateur ne lance pas la regénération du script', async () => {
    state.role = 'moderator';
    await expect(launchShortJob(ID, 'rescript')).rejects.toThrow('Forbidden');
    expect(state.start).not.toHaveBeenCalled();
  });

  it('sans session, aucune tâche ne part', async () => {
    await expect(launchShortJob(ID, 'make')).rejects.toThrow('Forbidden');
    expect(state.start).not.toHaveBeenCalled();
  });

  it.each(DISGUISED)(
    'un modérateur ne contourne pas le rôle admin avec %s',
    async (_label, kind) => {
      state.role = 'moderator';
      await expect(launchShortJob(ID, kind as ShortJobKind)).rejects.toThrow(
        'Commande inconnue',
      );
      expect(state.start).not.toHaveBeenCalled();
    },
  );

  it.each(DISGUISED)(
    'même un admin ne lance rien avec %s',
    async (_label, kind) => {
      state.role = 'admin';
      await expect(launchShortJob(ID, kind as ShortJobKind)).rejects.toThrow(
        'Commande inconnue',
      );
      expect(state.start).not.toHaveBeenCalled();
    },
  );

  it('refuse un nom hérité de Object.prototype', async () => {
    state.role = 'admin';
    await expect(
      launchShortJob(ID, 'constructor' as ShortJobKind),
    ).rejects.toThrow('Commande inconnue');
    expect(state.start).not.toHaveBeenCalled();
  });
});
