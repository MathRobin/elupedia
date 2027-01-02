import { describe, it, expect } from 'vitest';
import {
  buildBallotFacts,
  isArchiveSelection,
  buildSeating,
  spokenGroupName,
  withSeating,
} from './script-facts.js';
import { assemblySeatCoordinates } from '@elupedia/shared/src/hemicycle-seat-plan.js';
import { factsMessage } from './generate-script.js';

const group = (
  groupName: string,
  position: string,
  votes: { f: number; c: number; a: number },
) => ({
  groupName,
  memberCount: 40,
  position,
  votesFor: votes.f,
  votesAgainst: votes.c,
  votesAbstain: votes.a,
  votesAbsent: 0,
});

const base = {
  id: 'b',
  anId: 'scrutin-VTANR5L17V1',
  title: 'le texte',
  date: '2026-10-08',
  type: 'scrutin public ordinaire',
  result: 'rejected',
  counts: { for: 100, against: 150, abstain: 0, absent: 0 },
};

describe('blocs', () => {
  it('reports a common position when every group of a side votes the same', () => {
    const b = buildBallotFacts({
      ...base,
      groups: [
        group('Socialistes et apparentés (SOC)', 'pour', { f: 30, c: 0, a: 0 }),
        group('Écologiste et Social (EcoS)', 'pour', { f: 30, c: 0, a: 0 }),
        group('Droite Républicaine (DR)', 'contre', { f: 0, c: 30, a: 0 }),
        group('Rassemblement National (RN)', 'pour', { f: 30, c: 0, a: 0 }),
        group('Ensemble pour la République (EPR)', 'contre', {
          f: 0,
          c: 30,
          a: 0,
        }),
      ],
    });
    expect(b.blocs.left).toEqual({
      groups: ['Socialistes et apparentés', 'Écologiste et Social'],
      unanimousPosition: 'pour',
    });
    // DR contre, RN pour : le côté droit est partagé ; le centre (EPR) n'y compte pas.
    expect(b.blocs.right?.unanimousPosition).toBeNull();
    expect(b.blocs.right?.groups).toHaveLength(2);
  });

  it('has no bloc when fewer than two groups sit on that side', () => {
    const b = buildBallotFacts({
      ...base,
      groups: [
        group('Socialistes et apparentés (SOC)', 'pour', { f: 30, c: 0, a: 0 }),
        group('Rassemblement National (RN)', 'pour', { f: 30, c: 0, a: 0 }),
      ],
    });
    expect(b.blocs).toEqual({ left: null, right: null });
  });
});

describe('spokenGroupName', () => {
  it('drops the acronym and says « & » as « et »', () => {
    expect(spokenGroupName('Horizons & Indépendants (HOR)')).toBe(
      'Horizons et Indépendants',
    );
    expect(spokenGroupName('Ensemble pour la République (EPR)')).toBe(
      'Ensemble pour la République',
    );
    // Sigle prononçable : dit tel quel.
    expect(spokenGroupName('La France insoumise (LFI-NFP)')).toBe('LFI-NFP');
  });

  it('drops the punctuation a read text cannot carry', () => {
    // « À Droite ! » rejetait toute scène citant le groupe (règle punctuation).
    expect(spokenGroupName('À Droite ! (AD)')).toBe('À Droite');
    expect(spokenGroupName('Groupe ? (G)')).toBe('Groupe');
    expect(spokenGroupName('Les X — Y (XY)')).toBe('Les X Y');
  });
});

const SENAT_COORDS = new Map<number, [number, number]>([
  [10, [0, 0]],
  [11, [1, 0]],
  [42, [2, 0]],
  [5, [3, 0]],
]);

describe('buildSeating (#797, règle commune aux deux chambres)', () => {
  it('pose chaque vote sur son siège, triés par numéro', () => {
    const seating = buildSeating(
      [
        { seatNumber: 42, position: 'against' },
        { seatNumber: 5, position: 'for' },
        { seatNumber: 11, position: 'abstain' },
      ],
      SENAT_COORDS,
    );
    expect(seating).toEqual({
      seats: [
        { seatNumber: 5, position: 'for' },
        { seatNumber: 11, position: 'abstain' },
        { seatNumber: 42, position: 'against' },
      ],
      unplaced: 0,
    });
  });

  it('compte à part les votes sans siège, hors plan, ou sur un siège en double', () => {
    const seating = buildSeating(
      [
        { seatNumber: 5, position: 'for' },
        { seatNumber: null, position: 'for' },
        { seatNumber: null, position: 'against' },
        { seatNumber: 10, position: 'against' },
        { seatNumber: 10, position: 'for' }, // siège pris deux fois : aucun des deux n'est posé
        { seatNumber: 999, position: 'for' }, // hors plan
      ],
      SENAT_COORDS,
    );
    expect(seating.seats).toEqual([{ seatNumber: 5, position: 'for' }]);
    expect(seating.unplaced).toBe(5);
  });

  it('ramène une position inconnue à « absent » (gris)', () => {
    const seating = buildSeating(
      [{ seatNumber: 5, position: 'non_votant' }],
      SENAT_COORDS,
    );
    expect(seating.seats).toEqual([{ seatNumber: 5, position: 'absent' }]);
  });

  it('aucun siège connu : aucune place posée, tous les votes comptés à part', () => {
    const seating = buildSeating(
      [
        { seatNumber: null, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
      SENAT_COORDS,
    );
    expect(seating).toEqual({ seats: [], unplaced: 2 });
  });
});

describe('seating dans les faits', () => {
  const senat = {
    ...base,
    anId: 'senat-scrutin-2026-12',
    groups: [],
    counts: { for: 1, against: 1, abstain: 0, absent: 0 },
  };

  it('pose les votes du Sénat sur leur siège (votes.seat_number)', () => {
    const b = buildBallotFacts({
      ...senat,
      seatVotes: [
        { seatNumber: 10, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
    });
    expect(b.chamber).toBe('Sénat');
    expect(b.seating).toEqual({
      seats: [{ seatNumber: 10, position: 'for' }],
      unplaced: 1,
    });
  });

  it('pose les votes de l’Assemblée avec le siège de chaque votant (#795)', () => {
    const b = buildBallotFacts({
      ...base,
      groups: [],
      seatVotes: [
        { seatNumber: 10, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
    });
    expect(b.chamber).toBe('Assemblée nationale');
    expect(b.seating).toEqual({
      seats: [{ seatNumber: 10, position: 'for' }],
      unplaced: 1,
    });
  });

  it('reste null sans votes fournis, pour les deux chambres', () => {
    expect(buildBallotFacts({ ...senat }).seating).toBeNull();
    expect(buildBallotFacts({ ...base, groups: [] }).seating).toBeNull();
  });
});

describe('buildSeating sur le plan de l’Assemblée (#795)', () => {
  it('pose un vote de l’Assemblée sur son siège du plan', () => {
    const seating = buildSeating(
      [
        { seatNumber: 1, position: 'against' },
        { seatNumber: 582, position: 'for' },
      ],
      assemblySeatCoordinates(),
    );
    expect(seating).toEqual({
      seats: [
        { seatNumber: 1, position: 'against' },
        { seatNumber: 582, position: 'for' },
      ],
      unplaced: 0,
    });
  });

  it('ne pose pas un numéro absent du plan ni un siège déjà pris', () => {
    const seating = buildSeating(
      [
        { seatNumber: 1, position: 'for' },
        { seatNumber: 1, position: 'against' },
        { seatNumber: 9999, position: 'for' },
      ],
      assemblySeatCoordinates(),
    );
    expect(seating.seats).toEqual([]);
    expect(seating.unplaced).toBe(3);
  });

  it('chaque numéro posé est un siège réel du plan de l’Assemblée', () => {
    const coords = assemblySeatCoordinates();
    const seating = buildSeating(
      [...coords.keys()].map((n) => ({ seatNumber: n, position: 'for' })),
      coords,
    );
    expect(seating.seats).toHaveLength(coords.size);
    expect(seating.unplaced).toBe(0);
  });
});

describe('withSeating (relecture au rendu)', () => {
  /** Base factice : select().from().where() renvoie `rows`. */
  const fakeDb = (rows: { position: string; seatNumber: number | null }[]) => {
    const chain = {
      from: () => chain,
      where: () => Promise.resolve(rows),
    };
    return { select: () => chain } as never;
  };
  const senatBallot = () =>
    buildBallotFacts({
      ...base,
      anId: 'senat-scrutin-2026-12',
      groups: [],
    });

  it('relit les sièges du Sénat depuis votes.seat_number, sans date de bascule', async () => {
    const out = await withSeating(
      fakeDb([
        { position: 'for', seatNumber: 42 },
        { position: 'against', seatNumber: null },
      ]),
      { shortId: 's', ballots: [senatBallot()] },
    );
    expect(out.ballots[0].seating).toEqual({
      seats: [{ seatNumber: 42, position: 'for' }],
      unplaced: 1,
    });
  });

  it('relit aussi l’Assemblée et ne touche pas au reste du fait', async () => {
    const an = buildBallotFacts({ ...base, groups: [] });
    const out = await withSeating(
      fakeDb([
        { position: 'for', seatNumber: 12 },
        { position: 'against', seatNumber: null },
      ]),
      { shortId: 's', ballots: [an] },
    );
    expect(out.ballots[0]).toEqual({
      ...an,
      seating: {
        seats: [{ seatNumber: 12, position: 'for' }],
        unplaced: 1,
      },
    });
  });

  it('sans aucun siège connu, aucune place posée', async () => {
    const out = await withSeating(
      fakeDb([{ position: 'for', seatNumber: null }]),
      { shortId: 's', ballots: [senatBallot()] },
    );
    expect(out.ballots[0].seating).toEqual({ seats: [], unplaced: 1 });
  });
});

describe('factsMessage', () => {
  it('n’envoie les places ni du Sénat ni de l’Assemblée au modèle', () => {
    const senat = buildBallotFacts({
      ...base,
      anId: 'senat-scrutin-2026-12',
      groups: [],
      seatVotes: [{ seatNumber: 10, position: 'for' }],
    });
    const an = buildBallotFacts({
      ...base,
      groups: [],
      seatVotes: [{ seatNumber: 77, position: 'for' }],
    });
    expect(senat.seating?.seats).toHaveLength(1);
    expect(an.seating?.seats).toHaveLength(1);
    const msg = factsMessage({ shortId: 's', ballots: [senat, an] });
    expect(msg).not.toContain('seating');
    expect(msg).not.toContain('seatNumber');
  });
});

describe('isArchiveSelection (#624)', () => {
  it("reads the « sans limite d'âge » rule from the selection trace", () => {
    expect(
      isArchiveSelection({ selection: { ageRule: "sans limite d'âge" } }),
    ).toBe(true);
  });
  it('is false for any other rule or no trace at all', () => {
    expect(isArchiveSelection({ selection: { ageRule: 'nominal' } })).toBe(
      false,
    );
    expect(
      isArchiveSelection({ selection: { ageRule: 'palier dégradé' } }),
    ).toBe(false);
    expect(isArchiveSelection({ total: 48 })).toBe(false);
    expect(isArchiveSelection(null)).toBe(false);
    expect(isArchiveSelection(undefined)).toBe(false);
  });
});
