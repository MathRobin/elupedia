/**
 * Tests de run-parrainages.ts : orchestration sans base ni réseau.
 * Couvre 2027 non publiée (aucun téléchargement, aucune écriture, rapport
 * sans changement), la garde hors dépôt de --list, la liste CSV, le rapport.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  buildParrainagesReport,
  checkOutsideRepo,
  runParrainages,
  selectElections,
  unmatchedListCsv,
  type ParrainagesDeps,
} from './run-parrainages.js';
import {
  fetchParrainages,
  PARRAINAGES_ELECTIONS,
  type ParrainageElection,
  type ParrainageRow,
} from './sources/parrainages.js';

const REPO = '/depot/elupedia';
const USAGE = 'Usage : test';

const ELECTION_2017: ParrainageElection = {
  year: 2017,
  url: 'https://example.com/2017.csv',
  candidateColumn: 'Candidat-e parrainé-e',
};
const ELECTION_2027: ParrainageElection = {
  year: 2027,
  url: null,
  candidateColumn: null,
};

function row(nom: string, extra: Partial<ParrainageRow> = {}): ParrainageRow {
  return {
    civilite: 'M.',
    nom,
    prenom: 'Jean',
    mandat: 'Maire',
    circonscription: 'Commune X',
    departement: 'Aisne',
    candidat: 'CANDIDAT Exemple',
    datePublication: '2017-02-01',
    ...extra,
  };
}

/** Dépendances factices : fetch du fichier et upsert, avec compteurs d'appels. */
function fakeDeps(
  fetchRows: ParrainagesDeps['fetchRows'],
  upsertResult = { created: 2, updated: 1, matched: 1, unmatched: [] },
) {
  const upsert = vi.fn().mockResolvedValue(upsertResult);
  const deps: ParrainagesDeps = { fetchRows, upsert };
  return { deps, upsert };
}

describe('selectElections', () => {
  it('retourne toutes les élections sans année, une seule avec une année', () => {
    expect(selectElections(PARRAINAGES_ELECTIONS, null)).toHaveLength(
      PARRAINAGES_ELECTIONS.length,
    );
    expect(selectElections(PARRAINAGES_ELECTIONS, 2022)).toEqual([
      expect.objectContaining({ year: 2022 }),
    ]);
    expect(selectElections(PARRAINAGES_ELECTIONS, 2099)).toEqual([]);
  });
});

describe('checkOutsideRepo (--list)', () => {
  it('refuse un chemin relatif, même hors dépôt', () => {
    expect(() => checkOutsideRepo('liste.csv', '--list', REPO, USAGE)).toThrow(
      /chemin absolu requis/,
    );
  });

  it('refuse la racine du dépôt et tout chemin qui y est sous-jacent', () => {
    expect(() => checkOutsideRepo(REPO, '--list', REPO, USAGE)).toThrow(
      /hors du dépôt requis/,
    );
    expect(() =>
      checkOutsideRepo(`${REPO}/out/liste.csv`, '--list', REPO, USAGE),
    ).toThrow(/hors du dépôt requis/);
  });

  it('accepte un chemin absolu hors dépôt, y compris un dossier au nom voisin', () => {
    expect(
      checkOutsideRepo('/cle/partagee/liste.csv', '--list', REPO, USAGE),
    ).toBe('/cle/partagee/liste.csv');
    expect(
      checkOutsideRepo(`${REPO}-copie/liste.csv`, '--list', REPO, USAGE),
    ).toBe(`${REPO}-copie/liste.csv`);
  });
});

describe('unmatchedListCsv', () => {
  it('écrit l entête et échappe les guillemets', () => {
    const csv = unmatchedListCsv([row('Dupont', { prenom: 'Ana "Lou"' })]);
    expect(csv.split('\n')[0]).toBe(
      'nom;prenom;mandat;circonscription;departement;candidat;date',
    );
    expect(csv).toContain('"Dupont";"Ana ""Lou""";"Maire"');
    expect(csv.endsWith('\n')).toBe(true);
  });

  it('ne produit que l entête pour une liste vide', () => {
    expect(unmatchedListCsv([])).toBe(
      'nom;prenom;mandat;circonscription;departement;candidat;date\n',
    );
  });
});

describe('runParrainages', () => {
  it('2027 non publiée : aucun téléchargement, aucune écriture, pas d erreur', async () => {
    const mockFetch = vi.fn();
    const { deps, upsert } = fakeDeps((election) =>
      fetchParrainages(election, mockFetch as never),
    );

    const result = await runParrainages([ELECTION_2027], false, deps);

    expect(mockFetch).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(result).toEqual({
      created: 0,
      skipped: 0,
      errors: 0,
      notPublished: true,
      summary: null,
      unmatched: null,
    });
  });

  it('2027 non publiée : le rapport ne déclenche pas de rebuild', async () => {
    const mockFetch = vi.fn();
    const { deps } = fakeDeps((election) =>
      fetchParrainages(election, mockFetch as never),
    );
    const result = await runParrainages(
      PARRAINAGES_ELECTIONS.filter((e) => e.year === 2027),
      false,
      deps,
    );

    const report = buildParrainagesReport({
      year: 2027,
      dryRun: false,
      result,
    });
    expect(report.hasChanges).toBe(false);
    expect(report.notPublished).toBe(true);
    expect(report.totalErrors).toBe(0);
    expect(report.changedSources).toEqual([]);
  });

  it('une élection publiée est traitée, la non publiée ne bloque pas les suivantes', async () => {
    // Lecture réelle pour 2027 (échoue sans téléchargement), factice pour 2017.
    const { deps, upsert } = fakeDeps(
      (election) =>
        election.url === null
          ? fetchParrainages(election)
          : Promise.resolve([row('Dupont')]),
      { created: 1, updated: 0, matched: 1, unmatched: [] },
    );

    const result = await runParrainages(
      [ELECTION_2017, ELECTION_2027],
      false,
      deps,
    );

    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(expect.any(Array), 2017, {
      dryRun: false,
    });
    expect(result.notPublished).toBe(true);
    expect(result.created).toBe(1);
    expect(result.summary).toEqual({
      year: 2017,
      rows: 1,
      matched: 1,
      matchRate: 1,
      unmatched: 0,
    });
  });

  it('une erreur de téléchargement est comptée et n arrête pas la boucle', async () => {
    const { deps, upsert } = fakeDeps((election) => {
      if (election.year === 2017) throw new Error('HTTP 500');
      return Promise.resolve([row('Dupont')]);
    });
    const other: ParrainageElection = {
      year: 2022,
      url: 'https://example.com/2022.csv',
      candidateColumn: 'Candidat',
    };

    const result = await runParrainages([ELECTION_2017, other], false, deps);

    expect(result.errors).toBe(1);
    expect(upsert).toHaveBeenCalledWith(expect.any(Array), 2022, {
      dryRun: false,
    });
  });

  it('transmet dryRun à l upsert et garde la liste des non-rattachés de la dernière élection', async () => {
    const unmatched = [row('Martin')];
    const { deps, upsert } = fakeDeps(async () => [row('Martin')], {
      created: 4,
      updated: 0,
      matched: 0,
      unmatched,
    });

    const result = await runParrainages([ELECTION_2017], true, deps);

    expect(upsert).toHaveBeenCalledWith(expect.any(Array), 2017, {
      dryRun: true,
    });
    expect(result.unmatched).toBe(unmatched);
    expect(result.summary?.matchRate).toBe(0);
  });
});

describe('buildParrainagesReport', () => {
  const base = {
    created: 0,
    skipped: 0,
    errors: 0,
    notPublished: false,
    summary: null,
    unmatched: null,
  };

  it('créations réelles : hasChanges vrai, created reporté', () => {
    const report = buildParrainagesReport({
      year: 2022,
      dryRun: false,
      result: { ...base, created: 3, skipped: 10 },
    });
    expect(report.hasChanges).toBe(true);
    expect(report.totalCreated).toBe(3);
    expect(report.totalUpdated).toBe(0);
    expect(report.skippedExisting).toBe(10);
    expect(report.wouldCreate).toBeNull();
    expect(report.changedSources).toEqual(['parrainages-2022']);
  });

  it('lignes déjà présentes seulement : hasChanges faux (pas de rebuild à vide)', () => {
    const report = buildParrainagesReport({
      year: 2022,
      dryRun: false,
      result: { ...base, skipped: 13427 },
    });
    expect(report.hasChanges).toBe(false);
    expect(report.totalUpdated).toBe(0);
    expect(report.skippedExisting).toBe(13427);
  });

  it('dry-run : rien de créé dans le rapport, le prévu part dans wouldCreate', () => {
    const report = buildParrainagesReport({
      year: 2022,
      dryRun: true,
      result: { ...base, created: 5 },
    });
    expect(report.hasChanges).toBe(false);
    expect(report.totalCreated).toBe(0);
    expect(report.wouldCreate).toBe(5);
    expect(report.dryRun).toBe(true);
  });

  it('erreurs : reportées sans créer de changement', () => {
    const report = buildParrainagesReport({
      year: null,
      dryRun: false,
      result: { ...base, errors: 2 },
    });
    expect(report.totalErrors).toBe(2);
    expect(report.hasChanges).toBe(false);
    expect(report.year).toBeNull();
  });
});
