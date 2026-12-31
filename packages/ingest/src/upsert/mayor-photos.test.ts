/**
 * Tests de la pose des photos de maires avec leur crédit Commons (#727) :
 * le crédit est écrit avec la photo, une fiche déjà photographiée n'est pas
 * touchée, et un échec de lecture des crédits laisse la photo sans crédit.
 * Base et Commons simulés, exemples fictifs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CommonsCredit } from '@elupedia/shared';

const fetchCommonsCredits = vi.fn();
vi.mock('../sources/commons-credits.js', () => ({
  fetchCommonsCredits: (...args: unknown[]) => fetchCommonsCredits(...args),
}));

import { upsertMayorPhotos } from './mayor-photos.js';
import type { WikidataMayorPhoto } from '../sources/wikidata-mayor-photos.js';

const CREDIT: CommonsCredit = {
  author: 'Auteur Fictif',
  license: 'CC0',
  licenseUrl: null,
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Maire_test.jpg',
};

/** Base simulée : une lecture (maires en poste) et des écritures enregistrées. */
function fakeDb(mayors: Array<Record<string, unknown>>) {
  const sets: Array<{ values: Record<string, unknown> }> = [];
  const db = {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async () => mayors,
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        sets.push({ values });
        return { where: async () => undefined };
      },
    }),
  };
  return { db: db as never, sets };
}

const photo = (
  name: string,
  file: string,
  communeCode: string,
): WikidataMayorPhoto => ({
  qid: `Q${name.length}`,
  name,
  birthDate: '1960-01-01',
  imageUrl: `https://commons.wikimedia.org/wiki/Special:FilePath/${file}`,
  communeQid: 'Q1',
  communeName: 'Commune fictive',
  communeCode,
});

const mayor = (
  id: string,
  firstName: string,
  lastName: string,
  photoUrl: string | null,
) => ({
  id,
  firstName,
  lastName,
  birthDate: null,
  photoUrl,
  communeCode: '01001',
});

describe('upsertMayorPhotos : crédit Commons', () => {
  beforeEach(() => {
    fetchCommonsCredits.mockReset();
  });

  it('écrit la photo et son crédit ensemble', async () => {
    fetchCommonsCredits.mockResolvedValue({
      credits: new Map([['Maire_test.jpg', CREDIT]]),
      missing: [],
      failedFiles: [],
    });
    const { db, sets } = fakeDb([mayor('m1', 'Jean', 'Exemple', null)]);

    const result = await upsertMayorPhotos(db, [
      photo('Jean Exemple', 'Maire_test.jpg', '01001'),
    ]);

    expect(result.updated).toBe(1);
    expect(sets).toHaveLength(1);
    expect(sets[0].values).toMatchObject({
      photoUrl:
        'https://commons.wikimedia.org/wiki/Special:FilePath/Maire_test.jpg?width=400',
      photoCreditAuthor: 'Auteur Fictif',
      photoCreditLicense: 'CC0',
      photoCreditLicenseUrl: null,
      photoCreditSourceUrl:
        'https://commons.wikimedia.org/wiki/File:Maire_test.jpg',
    });
    expect(fetchCommonsCredits).toHaveBeenCalledTimes(1);
    expect(fetchCommonsCredits.mock.calls[0][0]).toEqual(['Maire_test.jpg']);
  });

  it('ne touche pas une fiche qui a déjà une photo', async () => {
    fetchCommonsCredits.mockResolvedValue({
      credits: new Map(),
      missing: [],
      failedFiles: [],
    });
    const { db, sets } = fakeDb([
      mayor('m1', 'Jean', 'Exemple', 'https://www.senat.fr/a.jpg'),
    ]);

    const result = await upsertMayorPhotos(db, [
      photo('Jean Exemple', 'Maire_test.jpg', '01001'),
    ]);

    expect(result.updated).toBe(0);
    expect(sets).toHaveLength(0);
    expect(result.report.conflicts).toHaveLength(1);
  });

  it('pose la photo sans crédit si la lecture Commons échoue', async () => {
    fetchCommonsCredits.mockRejectedValue(new Error('réseau coupé'));
    const { db, sets } = fakeDb([mayor('m1', 'Jean', 'Exemple', null)]);

    const result = await upsertMayorPhotos(db, [
      photo('Jean Exemple', 'Maire_test.jpg', '01001'),
    ]);

    expect(result.updated).toBe(1);
    expect(sets[0].values).toMatchObject({
      photoCreditAuthor: null,
      photoCreditLicense: null,
      photoCreditLicenseUrl: null,
      photoCreditSourceUrl: null,
    });
  });

  it('laisse le crédit vide pour un fichier absent de Commons', async () => {
    fetchCommonsCredits.mockResolvedValue({
      credits: new Map(),
      missing: ['Maire_test.jpg'],
      failedFiles: [],
    });
    const { db, sets } = fakeDb([mayor('m1', 'Jean', 'Exemple', null)]);

    await upsertMayorPhotos(db, [
      photo('Jean Exemple', 'Maire_test.jpg', '01001'),
    ]);

    expect(sets[0].values.photoCreditLicense).toBeNull();
    expect(sets[0].values.photoCreditAuthor).toBeNull();
  });
});
