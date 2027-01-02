import { describe, it, expect } from 'vitest';
import { mkdtemp, readFile, rm as removeDir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hemicycleLayout } from '@elupedia/shared/src/hemicycle-seat-plan.js';
import { buildBallotFacts } from './script-facts.js';
import {
  HEMICYCLE_TRACE_FILE,
  buildHemicycleTrace,
  clearHemicycleTrace,
  compareHemicycle,
  normalizePosition,
  parseHemicycleTrace,
  saveHemicycleTrace,
  type ExpectedBallot,
  type HemicycleTrace,
} from './hemicycle-trace.js';

const AN_SEATS = hemicycleLayout('assemblee').seats;
const SENAT_SEATS = hemicycleLayout('senat').seats;
const TS = '2026-12-16T10:00:00.000Z';

/** Scrutin de l'Assemblée : deux votes posés, un vote sans siège. */
function anBallot(): ExpectedBallot {
  return {
    ballotId: 'an-1',
    chamber: 'assemblee',
    date: '2025-03-04',
    votes: [
      { seatNumber: AN_SEATS[0]!.seatNumber, position: 'for' },
      { seatNumber: AN_SEATS[1]!.seatNumber, position: 'against' },
      { seatNumber: null, position: 'abstain' },
    ],
  };
}

/** Scrutin du Sénat après le renouvellement : une place posée, un vote hors plan. */
function senatBallot(): ExpectedBallot {
  return {
    ballotId: 'senat-1',
    chamber: 'senat',
    date: '2026-12-09',
    votes: [
      { seatNumber: SENAT_SEATS[0]!.seatNumber, position: 'against' },
      { seatNumber: 999, position: 'for' },
    ],
  };
}

/** Trace que produit le rendu pour ces scrutins, construite par le vrai chemin (`buildBallotFacts`). */
function renderedTrace(expected: ExpectedBallot[]): HemicycleTrace {
  const facts = expected.map((e) =>
    buildBallotFacts({
      id: e.ballotId,
      anId: e.chamber === 'senat' ? 'senat-x' : 'scrutin-VTANR5L17V1',
      title: 'Texte',
      date: e.date,
      type: 'scrutin public',
      result: 'adopted',
      counts: {
        for: e.votes.filter((v) => normalizePosition(v.position) === 'for')
          .length,
        against: e.votes.filter((v) => v.position === 'against').length,
        abstain: e.votes.filter((v) => v.position === 'abstain').length,
        absent: e.votes.filter((v) => v.position === 'absent').length,
      },
      groups: [],
      seatVotes: e.votes,
    }),
  );
  return buildHemicycleTrace('short-1', facts, TS);
}

function withBallot(
  trace: HemicycleTrace,
  ballotId: string,
): HemicycleTrace['ballots'][number] {
  const b = trace.ballots.find((x) => x.ballotId === ballotId);
  if (!b) throw new Error(`pas de scrutin ${ballotId}`);
  return b;
}

describe('buildHemicycleTrace : la trace vient du chemin de rendu', () => {
  it('Assemblée : deux sièges posés avec leurs coordonnées du plan, un vote non placé', () => {
    const trace = renderedTrace([anBallot()]);
    const b = withBallot(trace, 'an-1');
    expect(b.chamber).toBe('assemblee');
    expect(b.available).toBe(true);
    expect(b.seats.map((s) => [s.seatNumber, s.position])).toEqual([
      [AN_SEATS[0]!.seatNumber, 'for'],
      [AN_SEATS[1]!.seatNumber, 'against'],
    ]);
    expect(b.seats[0]).toMatchObject({ x: AN_SEATS[0]!.x, y: AN_SEATS[0]!.y });
    expect(b.unplaced).toBe(1);
    expect(b.totals).toEqual({ for: 1, against: 1, abstain: 1, absent: 0 });
  });

  it('écrit une trace qui se relit et se compare sans écart', () => {
    const expected = [anBallot(), senatBallot()];
    const trace = renderedTrace(expected);
    const parsed = parseHemicycleTrace(JSON.parse(JSON.stringify(trace)));
    expect(parsed).toEqual(trace);
    expect(compareHemicycle(parsed!, expected)).toEqual({
      ok: true,
      chiffresSeuls: false,
      motifs: [],
    });
  });

  it('Sénat après 2026 : la place est posée, le vote hors plan est non placé', () => {
    const b = withBallot(renderedTrace([senatBallot()]), 'senat-1');
    expect(b.chamber).toBe('senat');
    expect(b.available).toBe(true);
    expect(b.seats).toHaveLength(1);
    expect(b.unplaced).toBe(1);
  });

  it('Sénat 2025 (avant le renouvellement) : ses places valent, comme en 2026 (#797)', () => {
    const expected: ExpectedBallot = { ...senatBallot(), date: '2025-10-09' };
    const trace = renderedTrace([expected]);
    const b = withBallot(trace, 'senat-1');
    expect(b.available).toBe(true);
    expect(b.seats).toHaveLength(1);
    expect(b.unplaced).toBe(1);
    expect(compareHemicycle(trace, [expected])).toEqual({
      ok: true,
      chiffresSeuls: false,
      motifs: [],
    });
  });

  it('Sénat sans aucun siège : rien de posé, tous les votes non placés, chiffres seuls', () => {
    const expected: ExpectedBallot = {
      ...senatBallot(),
      votes: [
        { seatNumber: null, position: 'against' },
        { seatNumber: null, position: 'for' },
      ],
    };
    const trace = renderedTrace([expected]);
    const b = withBallot(trace, 'senat-1');
    expect(b.available).toBe(false);
    expect(b.seats).toEqual([]);
    expect(b.unplaced).toBe(2);
    expect(compareHemicycle(trace, [expected])).toEqual({
      ok: true,
      chiffresSeuls: true,
      motifs: [],
    });
  });
});

describe('compareHemicycle : chaque écart donne un motif', () => {
  function mutate(
    edit: (b: HemicycleTrace['ballots'][number]) => void,
    expected: ExpectedBallot[] = [anBallot()],
  ) {
    const trace = renderedTrace(expected);
    edit(withBallot(trace, expected[0]!.ballotId));
    return compareHemicycle(trace, expected);
  }

  it('sens de vote faux sur un siège', () => {
    const v = mutate((b) => {
      b.seats[0]!.position = 'against';
    });
    expect(v.ok).toBe(false);
    expect(v.motifs.join(' ')).toContain('1 siège au mauvais sens de vote');
  });

  it('siège en trop', () => {
    const v = mutate((b) => {
      b.seats.push({
        ...b.seats[0]!,
        seatNumber: AN_SEATS[9]!.seatNumber,
        x: AN_SEATS[9]!.x,
        y: AN_SEATS[9]!.y,
      });
    });
    expect(v.motifs.join(' ')).toContain('siège dessiné sans vote posé');
  });

  it('siège en moins', () => {
    const v = mutate((b) => {
      b.seats.pop();
    });
    expect(v.motifs.join(' ')).toContain("vote posé absent de l'hémicycle");
  });

  it('siège dessiné deux fois', () => {
    const v = mutate((b) => {
      b.seats.push({ ...b.seats[0]! });
    });
    expect(v.motifs.join(' ')).toContain('siège dessiné deux fois');
  });

  it('coordonnées hors du plan partagé', () => {
    const v = mutate((b) => {
      b.seats[0]!.x += 1;
    });
    expect(v.motifs.join(' ')).toContain('siège hors du plan partagé');
  });

  it('votes non placés qui ne correspondent pas', () => {
    const v = mutate((b) => {
      b.unplaced = 0;
    });
    expect(v.motifs.join(' ')).toContain(
      'votes non placés : 0 dans la vidéo, 1 en base',
    );
  });

  it('totaux pour / contre / abstention', () => {
    const v = mutate((b) => {
      b.totals.for = 2;
    });
    expect(v.motifs.join(' ')).toContain('pour : 2 dans la vidéo, 1 en base');
  });

  it('total : dessinés et non placés doivent faire le total', () => {
    const v = mutate((b) => {
      b.seats.pop();
      b.unplaced = 0;
      b.totals.abstain = 0;
    });
    expect(v.motifs.join(' ')).toContain('dessinés et non placés');
  });

  it('scrutin absent de la trace', () => {
    const trace = renderedTrace([anBallot()]);
    trace.ballots = [];
    const v = compareHemicycle(trace, [anBallot()]);
    expect(v.motifs).toEqual([
      'Assemblée 2025-03-04 : scrutin absent de la trace',
    ]);
  });

  it('seuil : plus de votes non placés que le maximum, plan connu', () => {
    const many: ExpectedBallot = {
      ...anBallot(),
      votes: [
        { seatNumber: AN_SEATS[0]!.seatNumber, position: 'for' },
        ...Array.from({ length: 11 }, () => ({
          seatNumber: null,
          position: 'abstain',
        })),
      ],
    };
    const trace = renderedTrace([many]);
    const v = compareHemicycle(trace, [many]);
    expect(v.ok).toBe(false);
    expect(v.motifs.join(' ')).toContain('11 votes non placés, au-delà de 10');
    expect(compareHemicycle(trace, [many], 11).ok).toBe(true);
  });

  it('pas de seuil sans aucun siège connu : chiffres seuls', () => {
    const none: ExpectedBallot = {
      ...anBallot(),
      votes: Array.from({ length: 30 }, () => ({
        seatNumber: null,
        position: 'for',
      })),
    };
    const v = compareHemicycle(renderedTrace([none]), [none]);
    expect(v).toEqual({ ok: true, chiffresSeuls: true, motifs: [] });
  });
});

describe('parseHemicycleTrace', () => {
  it('refuse une trace d une autre version ou mal formée', () => {
    expect(parseHemicycleTrace(null)).toBeNull();
    expect(
      parseHemicycleTrace({ version: 2, shortId: 'x', ballots: [] }),
    ).toBeNull();
    expect(
      parseHemicycleTrace({
        version: 1,
        shortId: 'x',
        generatedAt: TS,
        ballots: [
          {
            ballotId: 'b',
            chamber: 'assemblee',
            date: '2025-01-01',
            available: true,
            seats: [{ seatNumber: 'a' }],
            unplaced: 0,
            totals: { for: 0, against: 0, abstain: 0, absent: 0 },
          },
        ],
      }),
    ).toBeNull();
  });
});

describe('Sénat : rendu et revue lisent la même règle de validité des places', () => {
  it('Sénat sans aucun siège : le rendu ne pose rien, la revue est d accord (chiffres seuls)', () => {
    const expected: ExpectedBallot = {
      ...senatBallot(),
      votes: [{ seatNumber: null, position: 'for' }],
    };
    const v = compareHemicycle(renderedTrace([expected]), [expected]);
    expect(v).toEqual({ ok: true, chiffresSeuls: true, motifs: [] });
  });

  it('Sénat 2025 : une trace conforme passe le contrôle, quelle que soit la date', () => {
    const expected = { ...senatBallot(), date: '2025-10-09' };
    const v = compareHemicycle(renderedTrace([expected]), [expected]);
    expect(v).toEqual({ ok: true, chiffresSeuls: false, motifs: [] });
  });

  it('Sénat après le renouvellement : une trace conforme passe le contrôle', () => {
    const expected = senatBallot();
    const v = compareHemicycle(renderedTrace([expected]), [expected]);
    expect(v).toEqual({ ok: true, chiffresSeuls: false, motifs: [] });
  });

  it('un siège faussé sur le Sénat bloque le contrôle', () => {
    const expected = senatBallot();
    const faussé: ExpectedBallot = {
      ...expected,
      votes: [
        { seatNumber: SENAT_SEATS[7]!.seatNumber, position: 'against' },
        { seatNumber: 999, position: 'for' },
      ],
    };
    const v = compareHemicycle(renderedTrace([faussé]), [expected]);
    expect(v.ok).toBe(false);
  });

  it('une trace qui pose des places alors que la revue n en attend aucune est un écart', () => {
    const expected: ExpectedBallot = {
      ...senatBallot(),
      votes: [{ seatNumber: null, position: 'against' }],
    };
    const trace = renderedTrace([senatBallot()]);
    const v = compareHemicycle(trace, [expected]);
    expect(v.ok).toBe(false);
  });
});

describe('fichier de trace : jamais de trace périmée à côté d une vidéo', () => {
  it('une trace écrite se relit, puis disparaît au retrait ; retirer une trace absente ne plante pas', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'trace-799-'));
    try {
      await saveHemicycleTrace(dir, renderedTrace([anBallot()]));
      const raw = JSON.parse(
        await readFile(path.join(dir, HEMICYCLE_TRACE_FILE), 'utf8'),
      ) as unknown;
      expect(parseHemicycleTrace(raw)).not.toBeNull();
      await clearHemicycleTrace(dir);
      await expect(
        stat(path.join(dir, HEMICYCLE_TRACE_FILE)),
      ).rejects.toThrow();
      await expect(clearHemicycleTrace(dir)).resolves.toBeUndefined();
    } finally {
      await removeDir(dir, { recursive: true, force: true });
    }
  });
});
