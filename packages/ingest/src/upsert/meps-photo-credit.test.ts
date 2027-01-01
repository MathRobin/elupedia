/**
 * Tests de la photo d'un eurodéputé quand le crédit Commons existe déjà (#727) :
 * l'UPDATE porte la règle de remise à zéro du crédit (photoCreditResetFor) dans
 * la même écriture que `photo_url`. Base simulée ; exemples fictifs.
 */
import { describe, it, expect } from 'vitest';
import { resolveMepOfficial } from './meps.js';

function fakeDb(existing: Array<Record<string, unknown>>) {
  const sets: Array<Record<string, unknown>> = [];
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => existing,
          then: undefined,
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return { where: async () => undefined };
      },
    }),
  };
  return { db: db as never, sets };
}

const mep = {
  id: '197000',
  familyName: 'Exemple',
  givenName: 'Ada',
  politicalGroup: null,
};

describe('resolveMepOfficial : crédit photo', () => {
  it('pose la règle de remise à zéro du crédit dans le même UPDATE que photo_url', async () => {
    const { db, sets } = fakeDb([
      {
        id: 'o1',
        birthDate: null,
        photoUrl:
          'https://commons.wikimedia.org/wiki/Special:FilePath/Ancienne.jpg',
      },
    ]);
    await resolveMepOfficial(db, mep, { birthDate: null });
    expect(sets).toHaveLength(1);
    expect(sets[0]).toHaveProperty('photoUrl');
    expect(sets[0]).toHaveProperty('photoCreditAuthor');
    expect(sets[0]).toHaveProperty('photoCreditLicense');
    expect(sets[0]).toHaveProperty('photoCreditLicenseUrl');
    expect(sets[0]).toHaveProperty('photoCreditSourceUrl');
  });

  it('garde la photo existante et son crédit quand photo_url ne change pas', async () => {
    const { db, sets } = fakeDb([
      {
        id: 'o1',
        birthDate: null,
        photoUrl: 'https://www.europarl.europa.eu/mepphoto/197000.jpg',
      },
    ]);
    await resolveMepOfficial(db, mep, { birthDate: null });
    expect(sets[0].photoUrl).toBe(
      'https://www.europarl.europa.eu/mepphoto/197000.jpg',
    );
    expect(sets[0]).toHaveProperty('photoCreditAuthor');
  });
});
