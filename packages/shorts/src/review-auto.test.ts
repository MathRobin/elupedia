import { describe, it, expect, vi } from 'vitest';
import { buildBallotFacts, type ShortFacts } from './script-facts.js';
import type { ShortScript } from './script-schema.js';
import type { StoredScript } from './generate-script.js';
import type { StoredVoiceover } from './voiceover.js';
import {
  decideAutoReview,
  evaluateVerdict,
  reviewFingerprint,
  type AutoReviewDeps,
  type AutoReviewRow,
  type ReviewModelCall,
} from './review-auto.js';
import type { ReviewVerdict } from './review-grid.js';
import { formatAutoReviewBlock, parseAutoReview } from '@elupedia/shared';
import type { ExpectedBallot, HemicycleTrace } from './hemicycle-trace.js';
import { hemicycleLayout } from '@elupedia/shared/src/hemicycle-seat-plan.js';

const facts: ShortFacts = {
  shortId: 'short-1',
  ballots: [
    buildBallotFacts({
      id: 'b1',
      anId: 'scrutin-VTANR5L17V1',
      title: "l'ensemble du projet de loi de finances pour 2027",
      date: '2026-10-08',
      type: 'scrutin public solennel',
      result: 'adopted',
      counts: { for: 280, against: 260, abstain: 10, absent: 27 },
      groups: [
        {
          groupName: 'Ensemble pour la République (EPR)',
          memberCount: 95,
          position: 'for',
          votesFor: 90,
          votesAgainst: 0,
          votesAbstain: 2,
          votesAbsent: 3,
        },
        {
          groupName: 'Les Démocrates (Dem)',
          memberCount: 36,
          position: 'for',
          votesFor: 20,
          votesAgainst: 14,
          votesAbstain: 0,
          votesAbsent: 2,
        },
      ],
    }),
  ],
};

function script(over: Partial<ShortScript> = {}): ShortScript {
  return {
    title: 'Budget 2027 : le scrutin du 8 octobre',
    scenes: [
      {
        id: 's1',
        kind: 'hook',
        durationSec: 7,
        voiceover:
          "Le 8 octobre 2026, l'Assemblée nationale a voté le projet de loi de finances pour 2027.",
        onScreenText: '8 octobre 2026',
        visual: 'title',
        lowerThird: null,
      },
      {
        id: 's2',
        kind: 'result',
        durationSec: 10,
        voiceover:
          'Le texte est adopté : 280 voix pour, 260 contre, 10 abstentions.',
        onScreenText: '280 / 260',
        visual: 'hemicycle',
        lowerThird: null,
      },
      {
        id: 's3',
        kind: 'groups',
        durationSec: 12,
        voiceover:
          'Ensemble pour la République a voté pour. Les Démocrates aussi, mais 14 de ses membres ont voté contre.',
        onScreenText: '',
        visual: 'bars',
        lowerThird: null,
      },
      {
        id: 's4',
        kind: 'outro',
        durationSec: 8,
        voiceover: 'Le vote de chaque député est consultable sur Elupedia.',
        onScreenText: 'https://www.elupedia.fr/scrutins/b1',
        visual: 'source',
        lowerThird: null,
      },
    ],
    description:
      'Scrutin sur le projet de loi de finances pour 2027. Source : Elupedia — https://www.elupedia.fr/scrutins/b1. Données : Assemblée nationale, licence ouverte.',
    hashtags: ['#Elupedia', '#Assemblée', '#Budget'],
    ...over,
  };
}

const voiceover: StoredVoiceover = {
  provider: 'recorded',
  generatedAt: '2026-12-10T10:00:00.000Z',
} as unknown as StoredVoiceover;

function stored(s: ShortScript = script()): StoredScript {
  return {
    version: 1,
    generatedAt: '2026-12-09T10:00:00.000Z',
    model: 'claude-opus-5-5',
    attempts: 1,
    usage: { inputTokens: 1000, outputTokens: 500 },
    facts,
    script: s,
  };
}

const VIDEO = '1111/short.mp4';
const THUMB = '1111/thumbnail.png';

function row(over: Partial<AutoReviewRow> = {}): AutoReviewRow {
  const s = stored();
  return {
    id: 'short-1',
    status: 'draft',
    script: s,
    voiceover,
    videoKey: VIDEO,
    thumbnailKey: THUMB,
    notes: null,
    ...over,
  };
}

const okVerdict: ReviewVerdict = {
  controls: [
    'neutre',
    'perimetre',
    'termes',
    'mots',
    'orthographe',
    'prononciation',
  ].map((code) => ({ code, ok: true, motif: '' })) as ReviewVerdict['controls'],
};

/** Votes du scrutin b1 en base, sans siège connu : tout est non placé (chiffres seuls). */
function unplacedVotes(): ExpectedBallot['votes'] {
  const rep = (n: number, position: string) =>
    Array.from({ length: n }, () => ({ seatNumber: null, position }));
  return [
    ...rep(280, 'for'),
    ...rep(260, 'against'),
    ...rep(10, 'abstain'),
    ...rep(27, 'absent'),
  ];
}

/** Trace du rendu de b1, sans siège dessiné : ce que produit un scrutin sans hémicycle. */
function defaultTrace(): HemicycleTrace {
  return {
    version: 1,
    shortId: 'short-1',
    generatedAt: '2026-12-16T10:00:00.000Z',
    ballots: [
      {
        ballotId: 'b1',
        chamber: 'assemblee',
        date: '2026-10-08',
        available: true,
        seats: [],
        unplaced: 577,
        totals: { for: 280, against: 260, abstain: 10, absent: 27 },
      },
    ],
  };
}

function deps(over: Partial<AutoReviewDeps> = {}): {
  deps: AutoReviewDeps;
  model: ReturnType<typeof vi.fn>;
} {
  const model = vi.fn<ReviewModelCall>(async () => okVerdict);
  return {
    model,
    deps: {
      currentFacts: async () => facts,
      fileExists: async () => true,
      readTrace: async () => defaultTrace(),
      expectedBallots: async () => [
        {
          ballotId: 'b1',
          chamber: 'assemblee',
          date: '2026-10-08',
          applies: true,
          votes: unplacedVotes(),
        },
      ],
      reviewText: model,
      today: '2026-12-16',
      ...over,
    },
  };
}

function checkOf(
  outcome: Awaited<ReturnType<typeof decideAutoReview>>,
  label: string,
) {
  if (outcome.kind !== 'decided') throw new Error('non décidé');
  return outcome.block.checks.find((c) => c.label === label);
}

describe('decideAutoReview : approbation', () => {
  it('approuve quand tous les contrôles passent', async () => {
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(row(), d);
    expect(outcome.kind).toBe('decided');
    if (outcome.kind !== 'decided') return;
    expect(outcome.approve).toBe(true);
    expect(outcome.block.checks.every((c) => c.ok)).toBe(true);
    expect(model).toHaveBeenCalledTimes(1);
  });
});

describe('decideAutoReview : le doute laisse en brouillon', () => {
  it('faits : scrutin disparu de la base', async () => {
    const { deps: d, model } = deps({
      currentFacts: async () => ({ shortId: 'short-1', ballots: [] }),
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'faits figés et scrutin lié')?.motif).toContain(
      'ballot',
    );
    expect(checkOf(outcome, 'vocabulaire')?.motif).toContain('non vérifié');
    expect(model).not.toHaveBeenCalled();
  });

  it('validation : chiffre absent des faits', async () => {
    const s = script();
    s.scenes[1]!.voiceover = 'Le texte est adopté : 300 voix pour.';
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(row({ script: stored(s) }), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'validation du script')?.motif).toContain('300');
    expect(model).not.toHaveBeenCalled();
  });

  it('fichiers : vidéo absente sur disque', async () => {
    const { deps: d, model } = deps({
      fileExists: async (rel) => rel !== VIDEO,
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'fichiers')?.motif).toBe('vidéo absente');
    expect(model).not.toHaveBeenCalled();
  });

  it('fichiers : miniature non rendue', async () => {
    const { deps: d } = deps();
    const outcome = await decideAutoReview(row({ thumbnailKey: null }), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'fichiers')?.motif).toContain('miniature');
  });

  it('vocabulaire : un contrôle en doute bloque', async () => {
    const verdict: ReviewVerdict = {
      controls: okVerdict.controls.map((c) =>
        c.code === 'neutre'
          ? { code: c.code, ok: false, motif: '« scandaleux » dans la scène 3' }
          : c,
      ),
    };
    const { deps: d } = deps({ reviewText: async () => verdict });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'vocabulaire')?.motif).toContain('neutre');
    expect(checkOf(outcome, 'vocabulaire')?.motif).toContain('scandaleux');
  });

  it('vocabulaire : erreur du modèle, pas d approbation', async () => {
    const { deps: d } = deps({
      reviewText: async () => {
        throw new Error('429 quota');
      },
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'vocabulaire')?.motif).toContain('429 quota');
  });

  it('vocabulaire : réponse illisible, pas d approbation', async () => {
    const { deps: d } = deps({ reviewText: async () => null });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'vocabulaire')?.motif).toBe(
      'réponse du modèle illisible',
    );
  });
});

describe('evaluateVerdict', () => {
  it('accepte une grille complète et tout ok', () => {
    expect(evaluateVerdict(okVerdict)).toEqual({ ok: true, motifs: [] });
  });

  it('signale un code absent ou répété', () => {
    const controls = okVerdict.controls.filter((c) => c.code !== 'mots');
    controls.push({ code: 'neutre', ok: true, motif: '' });
    const result = evaluateVerdict({ controls });
    expect(result.ok).toBe(false);
    expect(result.motifs).toContain('mots : contrôle absent de la réponse');
    expect(result.motifs).toContain('neutre : contrôle répété dans la réponse');
  });

  it('un écart sans motif reste un écart', () => {
    const controls = okVerdict.controls.map((c) =>
      c.code === 'termes' ? { ...c, ok: false, motif: ' ' } : c,
    );
    const result = evaluateVerdict({ controls });
    expect(result.ok).toBe(false);
    expect(result.motifs).toEqual(['termes : écart sans motif']);
  });
});

describe('decideAutoReview : non candidats et relectures inutiles', () => {
  it('ignore un short qui n est plus en brouillon', async () => {
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(row({ status: 'approved' }), d);
    expect(outcome).toEqual({ kind: 'skip', reason: 'statut approved' });
    expect(model).not.toHaveBeenCalled();
  });

  it('ignore un short remis en brouillon à la main', async () => {
    const { deps: d, model } = deps();
    const notes =
      '[revue auto 2026-12-16] Approuvé automatiquement. Empreinte 000000000000.\n[revue 2026-12-16] Remis en brouillon à la main : doute sur le ton';
    const outcome = await decideAutoReview(row({ notes }), d);
    expect(outcome.kind).toBe('skip');
    expect(model).not.toHaveBeenCalled();
  });

  it('ne relit pas un brouillon déjà relu à l identique', async () => {
    const r = row();
    const fingerprint = reviewFingerprint({
      script: stored().script,
      voiceover,
      videoKey: VIDEO,
      thumbnailKey: THUMB,
      trace: defaultTrace(),
    });
    const notes = `[revue auto 2026-12-15] Laissé en brouillon. Empreinte ${fingerprint}.\n  - vocabulaire : doute, termes : x`;
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview({ ...r, notes }, d);
    expect(outcome).toEqual({
      kind: 'skip',
      reason: 'déjà relu à l’identique',
    });
    expect(model).not.toHaveBeenCalled();
  });

  it('relit un brouillon dont le contenu a changé', async () => {
    const notes =
      '[revue auto 2026-12-15] Laissé en brouillon. Empreinte 000000000000.\n  - vocabulaire : doute, termes : x';
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(row({ notes }), d);
    expect(outcome.kind).toBe('decided');
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('ignore un short sans script', async () => {
    const { deps: d } = deps();
    const outcome = await decideAutoReview(row({ script: null }), d);
    expect(outcome.kind).toBe('skip');
  });
});

describe('traçabilité', () => {
  it('le bloc écrit se relit tel quel', async () => {
    const { deps: d } = deps({ fileExists: async () => false });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    const text = formatAutoReviewBlock(outcome.block);
    const trace = parseAutoReview(text);
    expect(trace.block?.approved).toBe(false);
    expect(trace.block?.date).toBe('2026-12-16');
    expect(trace.block?.fingerprint).toBe(outcome.block.fingerprint);
    expect(trace.block?.checks.find((c) => c.label === 'fichiers')?.ok).toBe(
      false,
    );
  });

  it('l empreinte change avec le script', () => {
    const base = {
      voiceover,
      videoKey: VIDEO,
      thumbnailKey: THUMB,
      trace: null,
    };
    const a = reviewFingerprint({ script: script(), ...base });
    const b = reviewFingerprint({
      script: script({ title: 'Autre titre' }),
      ...base,
    });
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('cache par empreinte : seul un verdict de fond est gardé', () => {
  function withPreviousBlock(
    check: { label: string; ok: boolean; motif: string | null }[],
  ) {
    const r = row();
    const fingerprint = reviewFingerprint({
      script: stored().script,
      voiceover,
      videoKey: VIDEO,
      thumbnailKey: THUMB,
      trace: defaultTrace(),
    });
    const notes = formatAutoReviewBlock({
      date: '2026-12-15',
      approved: false,
      fingerprint,
      checks: check,
    });
    return { ...r, notes };
  }

  it('relit un brouillon dont le doute était technique (modèle indisponible)', async () => {
    const r = withPreviousBlock([
      { label: 'faits figés et scrutin lié', ok: true, motif: null },
      { label: 'vocabulaire', ok: false, motif: 'contrôle indisponible : 503' },
    ]);
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(r, d);
    expect(outcome.kind).toBe('decided');
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('relit un brouillon dont le doute venait des faits ou des fichiers', async () => {
    const r = withPreviousBlock([
      { label: 'fichiers', ok: false, motif: 'vidéo absente' },
      {
        label: 'vocabulaire',
        ok: false,
        motif: 'non vérifié : contrôle précédent en doute',
      },
    ]);
    const { deps: d } = deps();
    const outcome = await decideAutoReview(r, d);
    expect(outcome.kind).toBe('decided');
  });

  it('ne relit pas un doute de fond du modèle, à empreinte égale', async () => {
    const r = withPreviousBlock([
      {
        label: 'vocabulaire',
        ok: false,
        motif: 'termes : « réforme » imprécis',
      },
    ]);
    const { deps: d, model } = deps();
    const outcome = await decideAutoReview(r, d);
    expect(outcome.kind).toBe('skip');
    expect(model).not.toHaveBeenCalled();
  });
});

describe('decideAutoReview : scrutin ancien (#624)', () => {
  const archiveFacts: ShortFacts = { ...facts, archive: true };
  const archiveRow = (s: ShortScript) =>
    row({ script: { ...stored(s), facts: archiveFacts } });

  it('hérite de validateScript : une formule de récence bloque l’approbation', async () => {
    const recent = script();
    recent.scenes[2] = {
      ...recent.scenes[2],
      voiceover: 'Cette semaine, les groupes se sont partagés.',
    };
    const { deps: d } = deps({ currentFacts: async () => archiveFacts });
    const outcome = await decideAutoReview(archiveRow(recent), d);
    expect(outcome.kind).toBe('decided');
    if (outcome.kind !== 'decided') return;
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'validation du script')?.ok).toBe(false);
  });

  it('approuve un scrutin ancien dont le script date le vote et parle au passé', async () => {
    const { deps: d } = deps({ currentFacts: async () => archiveFacts });
    const outcome = await decideAutoReview(archiveRow(script()), d);
    expect(outcome.kind).toBe('decided');
    if (outcome.kind !== 'decided') return;
    expect(checkOf(outcome, 'validation du script')?.ok).toBe(true);
  });
});

describe('hémicycle (#799) : la revue compare la trace aux votes en base', () => {
  const AN = hemicycleLayout('assemblee').seats;

  /** Scrutin b1 : deux sièges posés, neuf votes non placés ; trace conforme. */
  function placed(generatedAt = '2026-12-16T10:00:00.000Z') {
    const expected: ExpectedBallot = {
      ballotId: 'b1',
      chamber: 'assemblee',
      date: '2026-10-08',
      applies: true,
      votes: [
        { seatNumber: AN[0]!.seatNumber, position: 'for' },
        { seatNumber: AN[1]!.seatNumber, position: 'against' },
        ...Array.from({ length: 9 }, () => ({
          seatNumber: null,
          position: 'abstain',
        })),
      ],
    };
    const trace: HemicycleTrace = {
      version: 1,
      shortId: 'short-1',
      generatedAt,
      ballots: [
        {
          ballotId: 'b1',
          chamber: 'assemblee',
          date: '2026-10-08',
          available: true,
          seats: [
            {
              seatNumber: AN[0]!.seatNumber,
              position: 'for',
              x: AN[0]!.x,
              y: AN[0]!.y,
            },
            {
              seatNumber: AN[1]!.seatNumber,
              position: 'against',
              x: AN[1]!.x,
              y: AN[1]!.y,
            },
          ],
          unplaced: 9,
          totals: { for: 1, against: 1, abstain: 9, absent: 0 },
        },
      ],
    };
    return { expected, trace };
  }

  it('une vidéo du Sénat conforme passe le contrôle (places du jour du vote)', async () => {
    const S = hemicycleLayout('senat').seats;
    const seat = (i: number, position: 'for' | 'against') => ({
      seatNumber: S[i]!.seatNumber,
      position,
      x: S[i]!.x,
      y: S[i]!.y,
    });
    const expected: ExpectedBallot = {
      ballotId: 'b1',
      chamber: 'senat',
      date: '2026-12-09',
      applies: true,
      votes: [
        { seatNumber: S[0]!.seatNumber, position: 'for' },
        { seatNumber: S[1]!.seatNumber, position: 'against' },
      ],
    };
    const trace: HemicycleTrace = {
      version: 1,
      shortId: 'short-1',
      generatedAt: '2026-12-16T10:00:00.000Z',
      ballots: [
        {
          ballotId: 'b1',
          chamber: 'senat',
          date: '2026-12-09',
          available: true,
          seats: [seat(0, 'for'), seat(1, 'against')],
          unplaced: 0,
          totals: { for: 1, against: 1, abstain: 0, absent: 0 },
        },
      ],
    };
    const { deps: d, model } = deps({
      readTrace: async () => trace,
      expectedBallots: async () => [expected],
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(checkOf(outcome, 'hémicycle')).toEqual({
      label: 'hémicycle',
      ok: true,
      motif: null,
    });
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('une vidéo conforme passe le contrôle et peut être approuvée', async () => {
    const { expected, trace } = placed();
    const { deps: d, model } = deps({
      readTrace: async () => trace,
      expectedBallots: async () => [expected],
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(checkOf(outcome, 'hémicycle')).toEqual({
      label: 'hémicycle',
      ok: true,
      motif: null,
    });
    expect(outcome.approve).toBe(true);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('un siège faussé bloque l approbation, sans appel au modèle', async () => {
    const { expected, trace } = placed();
    trace.ballots[0]!.seats[0]!.position = 'against';
    const { deps: d, model } = deps({
      readTrace: async () => trace,
      expectedBallots: async () => [expected],
    });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'hémicycle')?.motif).toContain(
      'mauvais sens de vote',
    );
    expect(checkOf(outcome, 'vocabulaire')?.motif).toContain('non vérifié');
    expect(model).not.toHaveBeenCalled();
  });

  it('une trace absente (rendu d avant #799) reste en brouillon et demande de refaire le rendu', async () => {
    const { deps: d, model } = deps({ readTrace: async () => null });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(outcome.approve).toBe(false);
    expect(checkOf(outcome, 'hémicycle')?.motif).toContain('refaire le rendu');
    expect(model).not.toHaveBeenCalled();
  });

  it('une trace illisible reste en brouillon', async () => {
    const { deps: d } = deps({ readTrace: async () => ({ version: 7 }) });
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(checkOf(outcome, 'hémicycle')?.motif).toContain('trace illisible');
    expect(outcome.approve).toBe(false);
  });

  it('un scrutin sans hémicycle est permis, la mention « chiffres seuls » est écrite', async () => {
    const { deps: d } = deps();
    const outcome = await decideAutoReview(row(), d);
    if (outcome.kind !== 'decided') throw new Error('non décidé');
    expect(checkOf(outcome, 'hémicycle')).toEqual({
      label: 'hémicycle',
      ok: true,
      motif: 'chiffres seuls',
    });
    expect(outcome.approve).toBe(true);
    const text = formatAutoReviewBlock(outcome.block);
    expect(text).toContain('  - hémicycle : ok, chiffres seuls');
    expect(
      parseAutoReview(text).block?.checks.find((c) => c.label === 'hémicycle'),
    ).toEqual({
      label: 'hémicycle',
      ok: true,
      motif: 'chiffres seuls',
    });
  });

  it('une vidéo refaite est relue même si les fichiers ont le même nom', async () => {
    const { expected, trace: before } = placed('2026-12-10T10:00:00.000Z');
    const { trace: after } = placed('2026-12-16T10:00:00.000Z');
    const r = row();
    const oldFingerprint = reviewFingerprint({
      script: stored().script,
      voiceover,
      videoKey: VIDEO,
      thumbnailKey: THUMB,
      trace: before,
    });
    const notes = `[revue auto 2026-12-11] Laissé en brouillon. Empreinte ${oldFingerprint}.\n  - hémicycle : doute, trace absente (rendu antérieur à #799)`;
    const { deps: d, model } = deps({
      readTrace: async () => after,
      expectedBallots: async () => [expected],
    });
    const outcome = await decideAutoReview({ ...r, notes }, d);
    expect(outcome.kind).toBe('decided');
    expect(model).toHaveBeenCalledTimes(1);
  });
});
