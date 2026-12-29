import { describe, it, expect } from 'vitest';
import {
  buildBallotFacts,
  isArchiveSelection,
  buildSenateSeating,
  spokenGroupName,
  withSenateSeating,
} from './script-facts.js';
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
    expect(seating).toEqual({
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
        { seatNumber: 5, position: 'against' }, // siège déjà pris
        { seatNumber: 999, position: 'for' }, // hors salle
      ],
      AFTER,
    );
    expect(seating.seats).toEqual([{ seatNumber: 5, position: 'for' }]);
    expect(seating.unplaced).toBe(4);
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
    expect(seating).toEqual({ available: true, seats: [], unplaced: 2 });
  });

  it('scrutin d’avant le renouvellement de 2026 : aucune place posée, même connue', () => {
    const seating = buildSenateSeating(
      [
        { seatNumber: 10, position: 'for' },
        { seatNumber: 11, position: 'against' },
      ],
      BEFORE,
    );
    expect(seating).toEqual({ available: false, seats: [], unplaced: 2 });
  });
});

describe('senateSeating dans les faits', () => {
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
      senateVotes: [
        { seatNumber: 10, position: 'for' },
        { seatNumber: null, position: 'against' },
      ],
    });
    expect(b.chamber).toBe('Sénat');
    expect(b.senateSeating).toEqual({
      available: true,
      seats: [{ seatNumber: 10, position: 'for' }],
      unplaced: 1,
    });
  });

  it('reste null pour l’Assemblée nationale, même si des votes sont fournis', () => {
    const b = buildBallotFacts({
      ...base,
      groups: [],
      senateVotes: [{ seatNumber: 10, position: 'for' }],
    });
    expect(b.senateSeating).toBeNull();
  });

  it('reste null pour le Sénat sans votes fournis', () => {
    expect(buildBallotFacts({ ...senat }).senateSeating).toBeNull();
  });
});

describe('withSenateSeating (relecture au rendu)', () => {
  /** Base factice : select().from().leftJoin().where() renvoie `rows`. */
  const fakeDb = (rows: { position: string; seatNumber: number | null }[]) => {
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
    const out = await withSenateSeating(
      fakeDb([
        { position: 'for', seatNumber: 42 },
        { position: 'against', seatNumber: null },
      ]),
      facts,
    );
    expect(out.ballots[0].senateSeating).toEqual({
      available: true,
      seats: [{ seatNumber: 42, position: 'for' }],
      unplaced: 1,
    });
    expect(out.ballots[1]).toBe(an);
  });

  it('un scrutin d’avant 2026 ne reçoit aucune place', async () => {
    const out = await withSenateSeating(
      fakeDb([{ position: 'for', seatNumber: 42 }]),
      { shortId: 's', ballots: [senatBallot(BEFORE)] },
    );
    expect(out.ballots[0].senateSeating?.available).toBe(false);
    expect(out.ballots[0].senateSeating?.seats).toEqual([]);
  });
});

describe('factsMessage', () => {
  it('n’envoie pas les places du Sénat au modèle', () => {
    const b = buildBallotFacts({
      ...base,
      anId: 'senat-scrutin-2026-12',
      date: AFTER,
      groups: [],
      senateVotes: [{ seatNumber: 10, position: 'for' }],
    });
    expect(b.senateSeating?.seats).toHaveLength(1);
    const msg = factsMessage({ shortId: 's', ballots: [b] });
    expect(msg).not.toContain('senateSeating');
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
