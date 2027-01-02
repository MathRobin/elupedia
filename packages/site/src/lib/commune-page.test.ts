/**
 * Tests des fonctions pures de la page commune (#643) : conseil dédoublonné
 * et trié, lien seulement si indexable, libellés accordés et de subdivision.
 * Noms fictifs.
 */
import { describe, it, expect } from 'vitest';
import {
  buildCouncil,
  indexableOfficialIds,
  groupMunicipalElections,
  isUndefinedTableError,
  madadaHref,
  memberFunctionLabel,
  municipalPanoramaHref,
  participationPercent,
  officialHref,
  subdivisionTypeLabel,
  type CouncilRow,
} from './commune-page.js';

function row(
  officialId: string,
  mandateType: string,
  overrides: Partial<CouncilRow> = {},
): CouncilRow {
  return {
    officialId,
    slug: `elu-${officialId}`,
    firstName: 'Prénom',
    lastName: `Nom ${officialId}`,
    civ: null,
    mandateType,
    rank: null,
    ...overrides,
  };
}

describe('buildCouncil', () => {
  it('met le maire en tête, puis les adjoints par rang, puis les conseillers par nom', () => {
    const council = buildCouncil(
      [
        row('c2', 'conseiller_municipal', { lastName: 'Zeta' }),
        row('a2', 'adjoint_maire', { rank: 2, lastName: 'Bravo' }),
        row('c1', 'conseiller_municipal', { lastName: 'Alpha' }),
        row('a1', 'adjoint_maire', { rank: 1, lastName: 'Charlie' }),
        row('m', 'maire', { lastName: 'Maire' }),
      ],
      new Set(),
    );
    expect(council.map((member) => member.officialId)).toEqual([
      'm',
      'a1',
      'a2',
      'c1',
      'c2',
    ]);
  });

  it('dédoublonne un élu maire et conseiller : une seule ligne, au rôle le plus élevé', () => {
    const council = buildCouncil(
      [row('m', 'conseiller_municipal'), row('m', 'maire')],
      new Set(),
    );
    expect(council).toHaveLength(1);
    expect(council[0]?.role).toBe('maire');
  });

  it('accorde le libellé selon la civilité (Mme = féminin)', () => {
    const council = buildCouncil(
      [
        row('f', 'maire', { civ: 'Mme' }),
        row('h', 'adjoint_maire', { rank: 1, civ: 'M.' }),
      ],
      new Set(),
    );
    expect(council.map((member) => memberFunctionLabel(member))).toEqual([
      'Mairesse',
      '1er adjoint au maire',
    ]);
  });

  it('range un adjoint sans rang en dernier parmi les adjoints', () => {
    const council = buildCouncil(
      [
        row('sans', 'adjoint_maire', { rank: null }),
        row('premier', 'adjoint_maire', { rank: 1 }),
      ],
      new Set(),
    );
    expect(council.map((member) => member.officialId)).toEqual([
      'premier',
      'sans',
    ]);
  });

  it('ignore les types qui ne sont pas du conseil', () => {
    const council = buildCouncil(
      [row('x', 'conseiller_communautaire')],
      new Set(),
    );
    expect(council).toEqual([]);
  });

  it('donne un lien seulement aux élus indexables, sinon href nul', () => {
    const council = buildCouncil(
      [row('ouvert', 'maire'), row('ferme', 'conseiller_municipal')],
      new Set(['ouvert']),
    );
    expect(council.find((m) => m.officialId === 'ouvert')?.href).toBe(
      '/elus/elu-ouvert',
    );
    expect(council.find((m) => m.officialId === 'ferme')?.href).toBeNull();
  });
});

describe('indexableOfficialIds', () => {
  it("un conseiller seul n'est pas indexable sans exception", () => {
    const ids = indexableOfficialIds(
      [
        {
          officialId: 'c',
          mandateType: 'conseiller_municipal',
          erroneous: false,
        },
      ],
      new Map(),
    );
    expect(ids.has('c')).toBe(false);
  });

  it('un maire est indexable', () => {
    const ids = indexableOfficialIds(
      [{ officialId: 'm', mandateType: 'maire', erroneous: false }],
      new Map(),
    );
    expect(ids.has('m')).toBe(true);
  });

  it('un conseiller avec une exception (parrainage) est indexable', () => {
    const ids = indexableOfficialIds(
      [
        {
          officialId: 'c',
          mandateType: 'conseiller_municipal',
          erroneous: false,
        },
      ],
      new Map([['c', { hatvp: false, sponsorship: true, press: false }]]),
    );
    expect(ids.has('c')).toBe(true);
  });
});

describe('libellés', () => {
  it("donne la fonction d'un membre en texte, accordée comme sur le site", () => {
    expect(
      memberFunctionLabel({ role: 'maire', rank: null, isFemale: false }),
    ).toBe('Maire');
    expect(
      memberFunctionLabel({ role: 'maire', rank: null, isFemale: true }),
    ).toBe('Mairesse');
    expect(
      memberFunctionLabel({ role: 'adjoint_maire', rank: 2, isFemale: false }),
    ).toBe('2e adjoint au maire');
    expect(
      memberFunctionLabel({ role: 'adjoint_maire', rank: 1, isFemale: true }),
    ).toBe('1re adjointe au maire');
    expect(
      memberFunctionLabel({
        role: 'adjoint_maire',
        rank: null,
        isFemale: false,
      }),
    ).toBe('Adjoint au maire');
    expect(
      memberFunctionLabel({
        role: 'conseiller_municipal',
        rank: null,
        isFemale: false,
      }),
    ).toBe('Conseiller municipal');
  });

  it('nomme le type de subdivision au singulier', () => {
    expect(subdivisionTypeLabel('commune_deleguee')).toBe('Commune déléguée');
    expect(subdivisionTypeLabel('commune_associee')).toBe('Commune associée');
  });

  it('construit le chemin de fiche à partir du slug, sinon de l’identifiant', () => {
    expect(officialHref('jean-dupont', 'id-1')).toBe('/elus/jean-dupont');
    expect(officialHref(null, 'id-1')).toBe('/elus/id-1');
  });
});

describe('isUndefinedTableError', () => {
  it('reconnaît le SQLSTATE 42P01, directement ou dans la cause', () => {
    expect(isUndefinedTableError({ code: '42P01' })).toBe(true);
    expect(
      isUndefinedTableError(new Error('wrap', { cause: { code: '42P01' } })),
    ).toBe(true);
  });

  it('ne confond pas les autres erreurs avec une table absente', () => {
    expect(isUndefinedTableError({ code: '08006' })).toBe(false);
    expect(isUndefinedTableError(null)).toBe(false);
    expect(isUndefinedTableError('42P01')).toBe(false);
  });
});

describe('blocs élections et transparence (#644)', () => {
  it('regroupe les tours par année, tour 1 avant tour 2, année la plus récente d’abord', () => {
    const blocks = groupMunicipalElections([
      {
        electionId: '2026_t2',
        communeName: 'Exemple',
        round: 2,
        electionDate: '2026-03-22',
        inscrits: 100,
        votants: 60,
      },
      {
        electionId: '2026_t1',
        communeName: 'Exemple',
        round: 1,
        electionDate: '2026-03-15',
        inscrits: 100,
        votants: 55,
      },
      {
        electionId: '2020_t1',
        communeName: 'Exemple',
        round: 1,
        electionDate: '2020-03-15',
        inscrits: 90,
        votants: 50,
      },
    ]);
    expect(blocks.map((block) => block.year)).toEqual(['2026', '2020']);
    expect(blocks[0]?.rounds.map((round) => round.electionId)).toEqual([
      '2026_t1',
      '2026_t2',
    ]);
  });

  it('calcule la participation, sans division par zéro', () => {
    expect(participationPercent(200, 150)).toBe(75);
    expect(participationPercent(0, 0)).toBeNull();
  });

  it('construit le lien du panorama avec le nom de commune encodé', () => {
    expect(municipalPanoramaHref('2026_t1', 'Exemple Sud')).toBe(
      '/elections/municipale/2026_t1?q=Exemple%20Sud',
    );
    expect(municipalPanoramaHref('2026_t1', null)).toBe(
      '/elections/municipale/2026_t1',
    );
  });

  it('construit le lien MaDada de la commune', () => {
    expect(madadaHref('ville-exemple')).toBe(
      'https://madada.fr/body/ville-exemple',
    );
  });
});
