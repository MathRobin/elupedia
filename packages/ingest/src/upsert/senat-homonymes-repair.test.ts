/**
 * Tests de la planification de réparation des rattachements sénateur (#617) :
 * règles « mandat-erroné » et « doublon », cas ignorés. Données fictives, sans base.
 */
import { describe, it, expect } from 'vitest';
import {
  daysBetween,
  planSenatHomonymRepair,
  type RepairMandate,
  type RepairOfficial,
  type RepairSenator,
} from './senat-homonymes-repair.js';

const off = (
  id: string,
  birthDate: string | null,
  extra: Partial<RepairOfficial> = {},
): RepairOfficial => ({
  id,
  firstName: 'Jean',
  lastName: 'Durand',
  birthDate,
  anId: null,
  europarlId: null,
  senatId: null,
  slug: `slug-${id}`,
  ...extra,
});
const sen = (
  id: string,
  officialId: string,
  startDate: string,
  endDate: string | null = null,
): RepairMandate => ({
  id: `m-${id}`,
  officialId,
  type: 'senateur',
  startDate,
  endDate,
});
const senator = (
  matricule: string,
  birthDate: string | null,
  active = true,
): RepairSenator => ({
  matricule,
  lastName: 'Durand',
  firstName: 'Jean',
  birthDate,
  active,
});

describe('daysBetween', () => {
  it('compte les jours en valeur absolue', () => {
    expect(daysBetween('1980-06-14', '1980-06-13')).toBe(1);
    expect(daysBetween('1980-06-13', '1980-06-16')).toBe(3);
  });
});

describe('planSenatHomonymRepair, règle « mandat-erroné »', () => {
  it('retire le mandat sénateur ouvert porté par une fiche sans matricule à naissance discordante', () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01'), sen('g', 'G', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(),
    );
    expect(plan.mandateDeletions).toEqual([
      {
        rule: 'mandat-erroné',
        officialId: 'F',
        officialSlug: 'slug-F',
        mandateIds: ['m-f'],
      },
    ]);
    expect(plan.merges).toEqual([]);
  });

  it("ne retire rien si la fiche au matricule n'a pas de mandat sénateur ouvert", () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(),
    );
    expect(plan.mandateDeletions).toEqual([]);
    expect(plan.skipped).toEqual([
      expect.objectContaining({
        rule: 'mandat-erroné',
        officialId: 'F',
        reason: 'pas de mandat sénateur ouvert sur la fiche au matricule',
      }),
    ]);
  });

  it('ignore un mandat référencé par une correction ou une proposition', () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01'), sen('g', 'G', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(['m-f']),
    );
    expect(plan.mandateDeletions).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'mandat référencé (corrections ou propositions)',
    );
  });

  it('ignore la clé qui compte deux sénateurs actifs', () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01'), sen('g', 'G', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08'), senator('M2', '1990-01-01')],
      new Set(),
    );
    expect(plan.mandateDeletions).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'plusieurs sénateurs actifs dans la clé',
    );
  });

  it('ne touche pas une fiche dont la naissance correspond à la source', () => {
    const officials = [
      off('F', '1980-06-08'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01'), sen('g', 'G', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(),
    );
    expect(plan.mandateDeletions).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'naissance concordante avec la source (rien à retirer)',
    );
  });
});

describe('planSenatHomonymRepair, règle « doublon »', () => {
  const cd = (id: string, officialId: string) => ({
    id,
    officialId,
    type: 'conseiller_departemental',
    startDate: '2021-07-01',
    endDate: null,
  });

  it('fusionne la fiche sans matricule dans la fiche au matricule (écart de 1 jour) et corrige la naissance', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2', anId: 'PA1' }),
      off('H', '1964-06-13'),
    ];
    const mandates = [
      cd('g-cd', 'G'),
      cd('h-cd', 'H'),
      sen('g-sen', 'G', '2026-10-01'),
    ];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges).toEqual([
      {
        rule: 'doublon',
        keptId: 'G',
        keptSlug: 'slug-G',
        dupId: 'H',
        dupSlug: 'slug-H',
        keptBirthDate: '1964-06-14',
        sourceBirthDate: '1964-06-13',
        finalSlug: 'slug-G',
        redirects: [{ oldSlug: 'slug-H', officialId: 'G' }],
      },
    ]);
  });

  it('ignore un écart de naissance supérieur à 7 jours', () => {
    const officials = [
      off('G', '1965-04-10', { senatId: 'M3' }),
      off('H', '1965-03-26'),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M3', '1965-03-26')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'écart de naissance supérieur à 7 jours',
    );
  });

  it('ignore quand deux fiches sans matricule portent la naissance source', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2' }),
      off('H1', '1964-06-13'),
      off('H2', '1964-06-13'),
    ];
    const mandates = [cd('g', 'G'), cd('h1', 'H1')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      '2 fiche(s) sans matricule à la naissance source (1 attendu)',
    );
  });

  it("ignore quand les deux fiches n'ont aucun mandat commun", () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2' }),
      off('H', '1964-06-13'),
    ];
    const mandates = [cd('g', 'G'), { ...cd('h', 'H'), type: 'maire' }];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped[0].reason).toBe('aucun mandat commun aux deux fiches');
  });

  it('ignore la fiche sans matricule qui porte un mandat sénateur ouvert', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2' }),
      off('H', '1964-06-13'),
    ];
    const mandates = [
      cd('g', 'G'),
      cd('h', 'H'),
      sen('h-sen', 'H', '2026-10-01'),
    ];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped.find((x) => x.rule === 'doublon')?.reason).toBe(
      'la fiche sans matricule porte un mandat sénateur ouvert',
    );
  });

  it('ne fait rien sur des fiches concordantes', () => {
    const officials = [
      off('G', '1964-06-13', { senatId: 'M2' }),
      off('H', '1964-06-13'),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan).toEqual({
      mandateDeletions: [],
      merges: [],
      orphans: [],
      skipped: [],
    });
  });
  it('suffixed kept slug: the duplicate canonical slug takes over and the suffixed one redirects', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2', slug: 'x-1' }),
      off('H', '1964-06-13', { slug: 'x' }),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges[0]).toMatchObject({
      finalSlug: 'x',
      redirects: [{ oldSlug: 'x-1', officialId: 'G' }],
    });
  });

  it('refuses when the final slug is itself redirected (no chain)', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2', slug: 'g' }),
      off('H', '1964-06-13', { slug: 'h' }),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
      new Map([['g', 'Z']]),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'slug final déjà redirigé (chaîne de redirections refusée)',
    );
  });

  it('refuses when an old slug already redirects to another official', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2', slug: 'g' }),
      off('H', '1964-06-13', { slug: 'h' }),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
      new Map([['h', 'Z']]),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped[0].reason).toBe(
      'ancien slug déjà redirigé vers une autre fiche',
    );
  });

  it('refuses the duplicate rule when the key has two active senators', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2' }),
      off('H', '1964-06-13'),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13'), senator('M9', '1990-01-01')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped.find((x) => x.rule === 'doublon')?.reason).toBe(
      'plusieurs sénateurs actifs dans la clé',
    );
  });

  it('shared generic mandate with a different birth date stays intact', () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2' }),
      off('H', '1970-01-01'),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
    );
    expect(plan.merges).toEqual([]);
    expect(plan.skipped.find((x) => x.rule === 'doublon')?.reason).toBe(
      '0 fiche(s) sans matricule à la naissance source (1 attendu)',
    );
  });

  it('lists as orphan the fiche left without any mandate by the deletion', () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [sen('f', 'F', '2026-10-01'), sen('g', 'G', '2026-10-01')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(),
    );
    expect(plan.orphans).toEqual([{ officialId: 'F', slug: 'slug-F' }]);
  });

  it('does not list as orphan a fiche that keeps another mandate', () => {
    const officials = [
      off('F', '1967-05-11'),
      off('G', '1980-06-08', { senatId: 'M1' }),
    ];
    const mandates = [
      sen('f', 'F', '2026-10-01'),
      {
        id: 'f-cd',
        officialId: 'F',
        type: 'maire',
        startDate: '2020-01-01',
        endDate: null,
      },
      sen('g', 'G', '2026-10-01'),
    ];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M1', '1980-06-08')],
      new Set(),
    );
    expect(plan.mandateDeletions).toHaveLength(1);
    expect(plan.orphans).toEqual([]);
  });
});

describe('planSenatHomonymRepair, redirections préexistantes', () => {
  const cd = (id: string, officialId: string) => ({
    id,
    officialId,
    type: 'conseiller_departemental',
    startDate: '2021-07-01',
    endDate: null,
  });

  it("n'ajoute pas une redirection qui existe déjà vers la fiche conservée", () => {
    const officials = [
      off('G', '1964-06-14', { senatId: 'M2', slug: 'g' }),
      off('H', '1964-06-13', { slug: 'h' }),
    ];
    const mandates = [cd('g', 'G'), cd('h', 'H')];
    const plan = planSenatHomonymRepair(
      officials,
      mandates,
      [senator('M2', '1964-06-13')],
      new Set(),
      new Map([['h', 'G']]),
    );
    expect(plan.merges).toHaveLength(1);
    expect(plan.merges[0].redirects).toEqual([]);
  });
});
