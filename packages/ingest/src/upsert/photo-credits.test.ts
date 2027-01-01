/**
 * Tests du rattrapage des crédits photo (#727) : plan (ce qui changerait),
 * lecture de la sauvegarde, refus d'une sauvegarde dans le dépôt.
 * Exemples fictifs uniquement.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import {
  planCreditUpdates,
  parseCreditBackup,
  planRestore,
  assertBackupOutsideRepo,
  type CreditBackup,
  type CreditCandidate,
  type CreditValues,
} from './photo-credits.js';
import type { CommonsCredit } from '@elupedia/shared';

const CREDIT: CommonsCredit = {
  author: 'Auteur Fictif',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test_un.jpg',
};

function candidate(
  id: string,
  fileName: string,
  extra: Partial<CreditCandidate> = {},
): CreditCandidate {
  return {
    id,
    photoUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${fileName}?width=400`,
    photoCreditAuthor: null,
    photoCreditLicense: null,
    photoCreditLicenseUrl: null,
    photoCreditSourceUrl: null,
    ...extra,
  };
}

describe('planCreditUpdates', () => {
  it('prévoit l’écriture du crédit lu sur Commons', () => {
    const plan = planCreditUpdates(
      [candidate('1', 'Test_un.jpg')],
      new Map([['Test_un.jpg', CREDIT]]),
      [],
    );
    expect(plan.updates).toEqual([
      {
        id: '1',
        previous: {
          photoCreditAuthor: null,
          photoCreditLicense: null,
          photoCreditLicenseUrl: null,
          photoCreditSourceUrl: null,
        },
        next: {
          photoCreditAuthor: 'Auteur Fictif',
          photoCreditLicense: 'CC BY-SA 4.0',
          photoCreditLicenseUrl:
            'https://creativecommons.org/licenses/by-sa/4.0',
          photoCreditSourceUrl:
            'https://commons.wikimedia.org/wiki/File:Test_un.jpg',
        },
      },
    ]);
  });

  it('ne prévoit rien si le crédit est déjà à jour', () => {
    const current = candidate('1', 'Test_un.jpg', {
      photoCreditAuthor: 'Auteur Fictif',
      photoCreditLicense: 'CC BY-SA 4.0',
      photoCreditLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      photoCreditSourceUrl:
        'https://commons.wikimedia.org/wiki/File:Test_un.jpg',
    });
    const plan = planCreditUpdates(
      [current],
      new Map([['Test_un.jpg', CREDIT]]),
      [],
    );
    expect(plan.updates).toEqual([]);
  });

  it('compte à part les fichiers absents et les lots en échec', () => {
    const plan = planCreditUpdates(
      [candidate('1', 'Absent.jpg'), candidate('2', 'Panne.jpg')],
      new Map(),
      ['Panne.jpg'],
    );
    expect(plan.updates).toEqual([]);
    expect(plan.skipped).toEqual({
      noFileName: 0,
      missingOnCommons: 1,
      batchFailed: 1,
    });
  });

  it('compte les crédits sans auteur ou sans licence sans les nommer', () => {
    const plan = planCreditUpdates(
      [candidate('1', 'Sans_auteur.jpg')],
      new Map([
        ['Sans_auteur.jpg', { ...CREDIT, author: null, licenseUrl: null }],
      ]),
      [],
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.withoutAuthor).toBe(1);
    expect(plan.withoutLicense).toBe(0);
  });

  it('compte une URL sans nom de fichier exploitable', () => {
    const plan = planCreditUpdates(
      [
        {
          ...candidate('1', 'x.jpg'),
          photoUrl: 'https://commons.wikimedia.org/',
        },
      ],
      new Map(),
      [],
    );
    expect(plan.skipped.noFileName).toBe(1);
  });
});

describe('parseCreditBackup', () => {
  const valid = JSON.stringify({
    kind: 'photo-credits',
    createdAt: '2027-01-01T00:00:00.000Z',
    entries: [
      {
        id: '1',
        previous: {
          photoCreditAuthor: null,
          photoCreditLicense: null,
          photoCreditLicenseUrl: null,
          photoCreditSourceUrl: null,
        },
        next: {
          photoCreditAuthor: 'Auteur Fictif',
          photoCreditLicense: 'CC BY-SA 4.0',
          photoCreditLicenseUrl:
            'https://creativecommons.org/licenses/by-sa/4.0',
          photoCreditSourceUrl:
            'https://commons.wikimedia.org/wiki/File:Test_un.jpg',
        },
      },
    ],
  });

  it('accepte une sauvegarde bien formée', () => {
    expect(parseCreditBackup(valid).entries).toHaveLength(1);
  });

  it('refuse un JSON invalide', () => {
    expect(() => parseCreditBackup('{pas du json')).toThrow(/JSON invalide/);
  });

  it('refuse une sauvegarde d’un autre type', () => {
    expect(() =>
      parseCreditBackup(JSON.stringify({ kind: 'autre', entries: [] })),
    ).toThrow(/photo-credits/);
  });

  it('refuse une valeur qui n’est ni texte ni null', () => {
    const bad = JSON.stringify({
      kind: 'photo-credits',
      entries: [
        {
          id: '1',
          previous: { photoCreditAuthor: 42 },
          next: { photoCreditAuthor: null },
        },
      ],
    });
    expect(() => parseCreditBackup(bad)).toThrow(/photoCreditAuthor/);
  });

  it('refuse une sauvegarde sans valeurs écrites (format sans « next »)', () => {
    const old = JSON.stringify({
      kind: 'photo-credits',
      entries: [{ id: '1', previous: { photoCreditAuthor: null } }],
    });
    expect(() => parseCreditBackup(old)).toThrow(/sans valeurs écrites/);
  });
});

describe('planRestore', () => {
  const PREVIOUS: CreditValues = {
    photoCreditAuthor: null,
    photoCreditLicense: null,
    photoCreditLicenseUrl: null,
    photoCreditSourceUrl: null,
  };
  const NEXT: CreditValues = {
    photoCreditAuthor: 'Auteur Fictif',
    photoCreditLicense: 'CC BY-SA 4.0',
    photoCreditLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    photoCreditSourceUrl:
      'https://commons.wikimedia.org/wiki/File:Test_deux.jpg',
  };
  const backup: CreditBackup = {
    kind: 'photo-credits',
    createdAt: '2027-01-01T00:00:00.000Z',
    entries: [
      { id: 'a', previous: PREVIOUS, next: NEXT },
      { id: 'b', previous: PREVIOUS, next: NEXT },
      { id: 'c', previous: PREVIOUS, next: NEXT },
    ],
  };

  it('remet l’état d’avant quand la fiche porte encore la valeur écrite', () => {
    const plan = planRestore(
      backup,
      new Map([
        ['a', NEXT],
        ['b', NEXT],
        ['c', NEXT],
      ]),
    );
    expect(plan.writes.map((w) => w.id)).toEqual(['a', 'b', 'c']);
    expect(plan.writes[0].values).toEqual(PREVIOUS);
    expect(plan.changedSince).toBe(0);
  });

  it('n’écrase pas une valeur changée depuis --apply, ni une fiche absente', () => {
    const changed = { ...NEXT, photoCreditAuthor: 'Autre Fictif' };
    const plan = planRestore(
      backup,
      new Map<string, CreditValues | null>([
        ['a', changed],
        ['b', NEXT],
        ['c', null],
      ]),
    );
    expect(plan.writes.map((w) => w.id)).toEqual(['b']);
    expect(plan.changedSince).toBe(2);
  });
});

describe('assertBackupOutsideRepo', () => {
  const root = resolve('/depot/elupedia');

  it('refuse un fichier dans le dépôt', () => {
    expect(() =>
      assertBackupOutsideRepo('/depot/elupedia/out/sauvegarde.json', root),
    ).toThrow(/hors du dépôt/);
  });

  it('accepte un fichier hors du dépôt', () => {
    expect(() =>
      assertBackupOutsideRepo('/var/sauvegardes/credits.json', root),
    ).not.toThrow();
  });
});
