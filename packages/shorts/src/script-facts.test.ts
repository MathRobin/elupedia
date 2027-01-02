import { describe, it, expect } from 'vitest';
import {
  buildBallotFacts,
  isArchiveSelection,
  buildAssemblySeating,
  buildSeating,
  buildSenateSeating,
  spokenGroupName,
  withSeating,
} from './script-facts.js';
import { hemicycleLayout } from '@elupedia/shared/src/hemicycle-seat-plan.js';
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

const AFTER = '2026-10-08';
const BEFORE = '2025-10-09';

describe('buildSenateSeating (#511)', () => {
  it('pose chaque vote sur la place de son sénateur, triée par numéro', () => {
    const seating = buildSenateSeating(
      [
        { seatNumber: 200, position: 'against' },
        { seatNumber: 3, position: 'for' },
        { seatNumber: 120, position: 'abstain' },
      ],
      AFTER,
    );
    expect(seating).toMatchObject({
      available: true,
      seats: [
        { seatNumber: 3, position: 'for' },
        { seatNumber: 120, position: 'abstain' },
        { seatNumber: 200, position: 'against' },
      ],
      unplaced: 0,
    });
  });

  it('compte à part les votes sans place connue, sans les placer', () => {
    const seating = buildSenateSeating(
      [
        { seatNumber: 5, position: 'for' },
        { seatNumber: null, position: 'for' },
        { seatNumber: null, position: 'against' },
        { seatNumber: 5, position: 'against' }, // siège 5 en double : aucun des deux
        { seatNumber: 999, position: 'for' }, // hors salle
      ],
      AFTER,
    );
    expect(seating.seats).toEqual([]);
    expect(seating.unplaced).toBe(5);
  });

  it('ramène une position inconnue à « absent » (gris)', () => {
    const seating = buildSenateSeating(
      [{ seatNumber: 1, position: 'non_votant' }],
      AFTER,
    );
    expect(seating.seats).toEqual([{ seatNumber: 1, position: 'absent' }]);
  });

  it('table des places vide : aucun vote posé, tous non placés', () => {
    const seating = buildSenateSeating(
      [
        { seatNumber: null, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
      AFTER,
    );
    expect(seating).toMatchObject({ available: true, seats: [], unplaced: 2 });
  });

  it('scrutin d’avant le renouvellement de 2026 : aucune place posée, même connue', () => {
    const seating = buildSenateSeating(
      [
        { seatNumber: 10, position: 'for' },
        { seatNumber: 11, position: 'against' },
      ],
      BEFORE,
    );
    expect(seating).toMatchObject({ available: false, seats: [], unplaced: 2 });
  });
});

describe('seating dans les faits', () => {
  const senat = {
    ...base,
    anId: 'senat-scrutin-2026-12',
    date: AFTER,
    groups: [],
    counts: { for: 1, against: 1, abstain: 0, absent: 0 },
  };

  it('est rempli pour un scrutin du Sénat qui fournit ses votes', () => {
    const b = buildBallotFacts({
      ...senat,
      seatVotes: [
        { seatNumber: 10, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
    });
    expect(b.chamber).toBe('Sénat');
    expect(b.seating).toMatchObject({
      available: true,
      seats: [{ seatNumber: 10, position: 'for' }],
      unplaced: 1,
    });
  });

  it('est rempli pour l’Assemblée avec le siège de chaque votant (#795)', () => {
    const b = buildBallotFacts({
      ...base,
      groups: [],
      seatVotes: [
        { seatNumber: 10, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
    });
    expect(b.chamber).toBe('Assemblée nationale');
    expect(b.seating).toMatchObject({
      available: true,
      seats: [{ seatNumber: 10, position: 'for' }],
      unplaced: 1,
    });
  });

  it('reste null sans votes fournis, pour les deux chambres', () => {
    expect(buildBallotFacts({ ...senat }).seating).toBeNull();
    expect(buildBallotFacts({ ...base, groups: [] }).seating).toBeNull();
  });
});

describe('buildAssemblySeating et buildSeating (#795)', () => {
  it('pose un vote de l’Assemblée sur son siège du plan, sans date', () => {
    const seating = buildAssemblySeating([
      { seatNumber: 1, position: 'against' },
      { seatNumber: 582, position: 'for' },
    ]);
    expect(seating).toMatchObject({
      available: true,
      seats: [
        { seatNumber: 1, position: 'against' },
        { seatNumber: 582, position: 'for' },
      ],
      unplaced: 0,
    });
  });

  it('ne pose pas un numéro absent du plan ni un siège partagé', () => {
    const seating = buildAssemblySeating([
      { seatNumber: 1, position: 'for' },
      { seatNumber: 1, position: 'against' },
      { seatNumber: 2, position: 'for' },
      { seatNumber: 9999, position: 'for' },
    ]);
    // Le siège 1 apparaît deux fois : aucun des deux n'est posé.
    expect(seating.seats).toEqual([{ seatNumber: 2, position: 'for' }]);
    expect(seating.unplaced).toBe(3);
  });

  it('scrutin sans aucun siège : aucune place, chiffres seuls', () => {
    const seating = buildAssemblySeating([
      { seatNumber: null, position: 'for' },
      { seatNumber: null, position: 'against' },
    ]);
    expect(seating).toMatchObject({ available: true, seats: [], unplaced: 2 });
  });

  it('buildSeating pose sur le plan qu’on lui passe (fonction commune)', () => {
    const coords = {
      viewBox: '',
      seatNoun: '',
      caveat: null,
      unavailableNote: null,
      seats: [{ seatNumber: 7, x: 0, y: 0 }],
    };
    expect(
      buildSeating(
        [
          { seatNumber: 7, position: 'for' },
          { seatNumber: 8, position: 'for' },
        ],
        coords,
        true,
      ),
    ).toMatchObject({
      available: true,
      seats: [{ seatNumber: 7, position: 'for' }],
      unplaced: 1,
    });
    expect(
      buildSeating([{ seatNumber: 7, position: 'for' }], coords, false),
    ).toMatchObject({ available: false, seats: [], unplaced: 1 });
  });

  it('chaque numéro posé est un siège réel du plan de l’Assemblée', () => {
    const seats = hemicycleLayout('assemblee').seats;
    const seating = buildAssemblySeating(
      seats.map((s) => ({ seatNumber: s.seatNumber, position: 'for' })),
    );
    expect(seating.seats).toHaveLength(seats.length);
    expect(seating.unplaced).toBe(0);
  });
});

describe('withSeating (relecture au rendu)', () => {
  /** Base factice : select().from().leftJoin().where() renvoie `rows`. */
  const fakeDb = (
    rows: {
      position: string;
      assemblySeat: number | null;
      senateSeat: number | null;
    }[],
  ) => {
    const chain = {
      from: () => chain,
      leftJoin: () => chain,
      where: () => Promise.resolve(rows),
    };
    return { select: () => chain } as never;
  };
  const senatBallot = (date: string) =>
    buildBallotFacts({
      ...base,
      anId: 'senat-scrutin-2026-12',
      date,
      groups: [],
    });

  it('complète les faits figés d’un scrutin du Sénat, laisse l’AN intact', async () => {
    const an = buildBallotFacts({ ...base, groups: [] });
    const facts = { shortId: 's', ballots: [senatBallot(AFTER), an] };
    const out = await withSeating(
      fakeDb([
        { position: 'for', assemblySeat: 5, senateSeat: 42 },
        { position: 'against', assemblySeat: 6, senateSeat: null },
      ]),
      facts,
    );
    expect(out.ballots[0].seating).toMatchObject({
      available: true,
      seats: [{ seatNumber: 42, position: 'for' }],
      unplaced: 1,
    });
    // L'Assemblée est relue elle aussi : le reste du fait est inchangé.
    expect(out.ballots[1]).toEqual({ ...an, seating: out.ballots[1].seating });
    expect(out.ballots[1].seating?.seats).toHaveLength(2);
  });

  it('un scrutin d’avant 2026 ne reçoit aucune place', async () => {
    const out = await withSeating(
      fakeDb([{ position: 'for', assemblySeat: null, senateSeat: 42 }]),
      { shortId: 's', ballots: [senatBallot(BEFORE)] },
    );
    expect(out.ballots[0].seating?.available).toBe(false);
    expect(out.ballots[0].seating?.seats).toEqual([]);
  });

  it('relit le siège de l’Assemblée (votes.seat_number) pour un fait figé sans places', async () => {
    const an = buildBallotFacts({ ...base, groups: [] });
    const out = await withSeating(
      fakeDb([
        { position: 'for', assemblySeat: 12, senateSeat: null },
        { position: 'against', assemblySeat: null, senateSeat: null },
      ]),
      { shortId: 's', ballots: [an] },
    );
    expect(out.ballots[0].seating).toMatchObject({
      available: true,
      seats: [{ seatNumber: 12, position: 'for' }],
      unplaced: 1,
    });
  });
});

describe('factsMessage', () => {
  it('n’envoie les places ni du Sénat ni de l’Assemblée au modèle', () => {
    const senat = buildBallotFacts({
      ...base,
      anId: 'senat-scrutin-2026-12',
      date: AFTER,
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
