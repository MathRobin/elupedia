/**
 * Tests de lib/shorts-jobs.ts sans processus ni disque : `spawn` et les accès
 * fichiers sont remplacés par des doubles qui font échouer le test s'ils sont
 * appelés. Vérifie la validation à l'exécution du `kind` reçu du navigateur
 * (tableau, objet et noms hérités refusés, car ils se convertiraient en clé de
 * SHORT_JOBS), que startShortJob la refait avant tout effet, et que seule la
 * regénération du script, payante, est marquée réservée aux admins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const io = vi.hoisted(() => ({
  spawn: vi.fn(() => {
    throw new Error('spawn ne doit pas être appelé');
  }),
  mkdir: vi.fn(async () => {
    throw new Error('mkdir ne doit pas être appelé');
  }),
  writeFile: vi.fn(async () => {
    throw new Error('writeFile ne doit pas être appelé');
  }),
  readFile: vi.fn(async () => {
    throw new Error('ENOENT');
  }),
}));

vi.mock('node:child_process', () => ({ spawn: io.spawn }));
vi.mock('node:fs/promises', () => ({
  mkdir: io.mkdir,
  readFile: io.readFile,
  writeFile: io.writeFile,
}));
vi.mock('./shorts-files', () => ({
  shortsOutputDir: () => '/chemin/inexistant/out',
}));

import {
  SHORT_JOBS,
  parseShortJobKind,
  startShortJob,
  type ShortJobKind,
} from './shorts-jobs';

const ID = '123e4567-e89b-42d3-a456-426614174000';

// Valeurs qui se convertissent en 'rescript' quand on indexe SHORT_JOBS.
const DISGUISED: Array<[string, unknown]> = [
  ['un tableau', ['rescript']],
  ['un tableau imbriqué', [['rescript']]],
  ['un objet String', Object('rescript')],
  ['un objet avec toString', { toString: () => 'rescript' }],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_LOCAL_MACHINE', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('parseShortJobKind', () => {
  it('accepte chaque clé de SHORT_JOBS', () => {
    for (const kind of Object.keys(SHORT_JOBS)) {
      expect(parseShortJobKind(kind)).toBe(kind);
    }
  });

  it.each(DISGUISED)(
    'refuse %s qui se lirait comme rescript',
    (_label, kind) => {
      expect(() => parseShortJobKind(kind)).toThrow('Commande inconnue');
    },
  );

  it('refuse les valeurs absentes, les nombres et les noms hérités', () => {
    for (const kind of [
      undefined,
      null,
      42,
      '',
      'Rescript',
      'rescript ',
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
    ]) {
      expect(() => parseShortJobKind(kind), String(kind)).toThrow(
        'Commande inconnue',
      );
    }
  });
});

describe('SHORT_JOBS', () => {
  it('seule la regénération du script est réservée aux admins', () => {
    const adminOnly = Object.entries(SHORT_JOBS)
      .filter(([, job]) => job.adminOnly)
      .map(([kind]) => kind);
    expect(adminOnly).toEqual(['rescript']);
  });
});

describe('startShortJob', () => {
  it.each(DISGUISED)(
    'refuse %s avant tout processus ou écriture',
    async (_label, kind) => {
      await expect(startShortJob(ID, kind as ShortJobKind)).rejects.toThrow(
        'Commande inconnue',
      );
      expect(io.spawn).not.toHaveBeenCalled();
      expect(io.mkdir).not.toHaveBeenCalled();
      expect(io.writeFile).not.toHaveBeenCalled();
    },
  );
});
