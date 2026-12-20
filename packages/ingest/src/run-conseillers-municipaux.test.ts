// Tests de run-conseillers-municipaux : statistiques du --dry-run et garantie
// qu'aucune connexion DB n'est ouverte en dry-run.
import { describe, it, expect, vi } from 'vitest';
import type { RneConseillerMunicipal } from './sources/rne-conseillers-municipaux.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const createDb = vi.fn();
vi.mock('@elupedia/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@elupedia/shared')>()),
  createDb: () => createDb(),
}));

const rows: RneConseillerMunicipal[] = [
  {
    departmentCode: '01',
    departmentName: 'Ain',
    communeCode: '01033',
    communeName: 'Valserhône',
    lastName: 'OLLIET',
    firstName: 'Anne-Laure',
    gender: 'F',
    birthDate: '1969-03-15',
    mandateStartDate: '2026-03-15',
    functionLabel: 'Maire',
    functionStartDate: '2026-03-23',
  },
  {
    departmentCode: '01',
    departmentName: 'Ain',
    communeCode: '01033',
    communeName: 'Valserhône',
    lastName: 'OLLIET',
    firstName: 'Anne-Laure',
    gender: 'F',
    birthDate: '1969-03-15',
    mandateStartDate: '2026-03-15',
    functionLabel: 'Maire délégué',
    functionStartDate: '2026-03-23',
  },
  {
    departmentCode: '01',
    departmentName: 'Ain',
    communeCode: '01001',
    communeName: 'Abergement',
    lastName: 'BOUILLOUX',
    firstName: 'Delphine',
    gender: 'F',
    birthDate: '1977-08-02',
    mandateStartDate: '2026-03-15',
    functionLabel: '2ème adjoint au Maire',
    functionStartDate: '2026-03-20',
  },
  {
    departmentCode: '01',
    departmentName: 'Ain',
    communeCode: '01001',
    communeName: 'Abergement',
    lastName: 'CASSAN',
    firstName: 'Pierre',
    gender: 'M',
    birthDate: '1976-04-08',
    mandateStartDate: '2026-03-15',
    functionLabel: '',
    functionStartDate: '',
  },
];

describe('computeStats', () => {
  it('counts rows, deduplicated mandates, persons, communes and functions', async () => {
    const { computeStats } = await import('./run-conseillers-municipaux.js');
    const stats = computeStats(rows);
    expect(stats).toMatchObject({
      rows: 4,
      mandates: 3,
      persons: 3,
      communes: 2,
    });
    expect(stats.functions['adjoint au Maire']).toBe(1);
    expect(stats.functions['(aucune)']).toBe(1);
  });

  it('counts persons with normalized names, like the upsert key', async () => {
    const { computeStats } = await import('./run-conseillers-municipaux.js');
    // Même personne, graphie différente (accent, tiret, casse) : une seule fiche
    // à l'écriture, donc une seule personne en dry-run.
    const stats = computeStats([
      {
        ...rows[3],
        communeCode: '01001',
        firstName: 'Anne-Laure',
        lastName: 'ÉLU',
      },
      {
        ...rows[3],
        communeCode: '01002',
        firstName: 'anne laure',
        lastName: 'Elu',
      },
    ]);
    expect(stats.mandates).toBe(2);
    expect(stats.persons).toBe(1);
  });

  it('counts adjoints by rank, unknown ranks and their examples', async () => {
    const { computeStats } = await import('./run-conseillers-municipaux.js');
    const base = rows[0];
    const adjoint = (lastName: string, functionLabel: string) => ({
      ...base,
      lastName,
      functionLabel,
    });
    const stats = computeStats([
      adjoint('A', '1er adjoint au Maire'),
      adjoint('B', '2ème adjoint au Maire'),
      adjoint('C', '2eme adjointe au maire'),
      adjoint('D', 'Adjoint au Maire'),
      adjoint('E', 'Adjoint au Maire'),
      adjoint('F', 'Maire délégué'),
      adjoint('G', 'Maire'),
      adjoint('H', ''),
    ]);
    expect(stats.adjoints).toEqual({
      total: 5,
      byRank: { 1: 1, 2: 2 },
      unknownRank: 2,
      unknownLabelExamples: ['Adjoint au Maire'],
    });
  });

  it('caps the unknown-rank examples at ten distinct labels', async () => {
    const { computeStats } = await import('./run-conseillers-municipaux.js');
    const base = rows[0];
    const stats = computeStats(
      Array.from({ length: 12 }, (_, i) => ({
        ...base,
        lastName: 'N' + i,
        functionLabel: 'Adjoint ' + i + ' bis',
      })),
    );
    expect(stats.adjoints.unknownRank).toBe(12);
    expect(stats.adjoints.unknownLabelExamples).toHaveLength(10);
    expect(stats.adjoints.unknownLabelExamples[0]).toBe('Adjoint 0 bis');
  });

  it('reports the number of rejected lines', async () => {
    const { computeStats } = await import('./run-conseillers-municipaux.js');
    const rejected = [
      {
        reason: 'short' as const,
        communeCode: '',
        lastName: '',
        firstName: '',
      },
    ];
    expect(computeStats(rows, rejected).rejected).toBe(1);
  });
});

describe('runConseillersMunicipaux --dry-run', () => {
  it('fetches and parses without opening a DB connection', async () => {
    const header = 'h;h;h;h;h;h;h;h;h;h;h;h;h;h;h;h';
    const lines = [
      header,
      "01;Ain;;;01001;L'Abergement;ARMANDO;Chantal;F;1972-06-02;37;X;2026-03-15;;;FR",
    ].join('\r\n');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue({ ok: true, text: () => Promise.resolve(lines) }),
    );
    const { runConseillersMunicipaux } =
      await import('./run-conseillers-municipaux.js');

    const results = await runConseillersMunicipaux(undefined, { dryRun: true });

    expect(results).toHaveLength(1);
    expect(results[0].error).toBeUndefined();
    expect(createDb).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
