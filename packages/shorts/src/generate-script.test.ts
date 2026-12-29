import { describe, it, expect, vi } from 'vitest';
import { buildBallotFacts, type ShortFacts } from './script-facts.js';
import type { ShortScript } from './script-schema.js';
import Anthropic, { AnthropicError } from '@anthropic-ai/sdk';
import {
  ARCHIVE_NOTICE,
  createModelCall,
  factsMessage,
  generateScript,
  MAX_OUTPUT_TOKENS,
  scriptBatchExitCode,
  SYSTEM_PROMPT,
  systemPromptFor,
  type ModelCall,
} from './generate-script.js';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const facts: ShortFacts = {
  shortId: 'short-1',
  ballots: [
    buildBallotFacts({
      id: 'b1',
      anId: 'senat-scrutin-2026-12',
      title: "sur l'ensemble du projet de loi agricole",
      date: '2026-10-07',
      type: 'ordinaire',
      result: 'rejected',
      counts: { for: 120, against: 200, abstain: 5, absent: 23 },
      groups: [],
    }),
  ],
};

const good: ShortScript = {
  title: 'Loi agricole : le Sénat rejette le texte',
  scenes: [
    {
      id: 's1',
      kind: 'hook',
      durationSec: 6,
      voiceover:
        'Le 7 octobre 2026, le Sénat a voté sur le projet de loi agricole.',
      onScreenText: '',
      visual: 'title',
      lowerThird: null,
    },
    {
      id: 's2',
      kind: 'context',
      durationSec: 8,
      voiceover: "Le scrutin portait sur l'ensemble du texte.",
      onScreenText: '',
      visual: 'title',
      lowerThird: null,
    },
    {
      id: 's3',
      kind: 'result',
      durationSec: 12,
      voiceover:
        'Le texte est rejeté : 120 voix pour, 200 contre, 5 abstentions.',
      onScreenText: '120 / 200',
      visual: 'hemicycle',
      lowerThird: null,
    },
    {
      id: 's4',
      kind: 'outro',
      durationSec: 10,
      voiceover: 'Le vote de chaque sénateur est consultable sur Elupedia.',
      onScreenText: 'https://www.elupedia.fr/scrutins/b1',
      visual: 'source',
      lowerThird: null,
    },
  ],
  description: 'Source : Elupedia — https://www.elupedia.fr/scrutins/b1',
  hashtags: ['#Elupedia', '#Sénat', '#Agriculture'],
};

function call(
  responses: (ShortScript | null)[],
  stopReason = 'end_turn',
): ModelCall & { calls: number } {
  let i = 0;
  const fn = (async () => {
    const script = responses[i++] ?? null;
    fn.calls = i;
    return {
      script,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(script),
          citations: null,
        },
      ],
      stopReason,
      usage: { inputTokens: 100, outputTokens: 50 },
    };
  }) as ModelCall & { calls: number };
  fn.calls = 0;
  return fn;
}

describe('generateScript', () => {
  it('returns a validated script on the first attempt', async () => {
    const outcome = await generateScript(facts, call([good]), 'test-model');
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.attempts).toBe(1);
      expect(outcome.result.usage).toEqual({
        inputTokens: 100,
        outputTokens: 50,
      });
    }
  });

  it('retries once with the validation issues, then succeeds', async () => {
    const bad: ShortScript = {
      ...good,
      scenes: good.scenes.map((s) =>
        s.id === 's3'
          ? { ...s, voiceover: 'Un rejet historique : 999 voix contre.' }
          : s,
      ),
    };
    const fn = call([bad, good]);
    const outcome = await generateScript(facts, fn, 'test-model');
    expect(outcome.ok).toBe(true);
    expect(fn.calls).toBe(2);
    if (outcome.ok) expect(outcome.result.attempts).toBe(2);
  });

  it('gives up after the maximum number of attempts', async () => {
    const bad: ShortScript = { ...good, title: 'Un vote scandaleux' };
    const outcome = await generateScript(facts, call([bad, bad]), 'test-model');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.attempts).toBe(2);
      expect(outcome.issues[0].code).toBe('banned_word');
    }
  });

  it('stops on a refusal without retrying', async () => {
    const fn = call([null], 'refusal');
    const outcome = await generateScript(facts, fn, 'test-model');
    expect(outcome.ok).toBe(false);
    expect(fn.calls).toBe(1);
    if (!outcome.ok) expect(outcome.reason).toContain('refus');
  });
});

describe('createModelCall', () => {
  const clientWith = (parse: (...args: unknown[]) => unknown) =>
    ({ beta: { messages: { parse } } }) as unknown as Anthropic;

  it('leaves room for thinking plus the JSON script', async () => {
    const parse = vi.fn().mockResolvedValue({
      parsed_output: good,
      content: [],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 20 },
    });
    const r = await createModelCall(clientWith(parse))([], 'm');
    expect(parse.mock.calls[0][0]).toMatchObject({
      max_tokens: MAX_OUTPUT_TOKENS,
    });
    expect(MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(16000);
    expect(r.script).toEqual(good);
  });

  it('turns an unreadable (truncated) JSON output into a per-short failure', async () => {
    const parse = vi
      .fn()
      .mockRejectedValue(
        new AnthropicError(
          'Failed to parse structured output: Unterminated string in JSON',
        ),
      );
    const r = await createModelCall(clientWith(parse))([], 'm');
    expect(r.script).toBeNull();
    expect(r.stopReason).toMatch(/illisible/);
    const outcome = await generateScript(
      facts,
      createModelCall(clientWith(parse)),
    );
    expect(outcome.ok).toBe(false);
  });

  it('rethrows API errors', async () => {
    const parse = vi
      .fn()
      .mockRejectedValue(
        new Anthropic.APIError(500, undefined, 'boom', new Headers()),
      );
    await expect(createModelCall(clientWith(parse))([], 'm')).rejects.toThrow(
      'boom',
    );
  });
});

describe('factsMessage : scrutin ancien (#624)', () => {
  const base: ShortFacts = { shortId: 's', ballots: [] };
  it('adds the archive notice only for an archive short', () => {
    expect(factsMessage({ ...base, archive: true })).toContain(ARCHIVE_NOTICE);
    expect(factsMessage(base)).not.toContain('Scrutin ancien');
    expect(factsMessage({ ...base, archive: false })).not.toContain(
      'Scrutin ancien',
    );
  });
});

describe('systemPromptFor (#624)', () => {
  const base: ShortFacts = { shortId: 's', ballots: [] };
  it('keeps the recent-short system prompt byte for byte', () => {
    expect(systemPromptFor(base)).toBe(SYSTEM_PROMPT);
    expect(systemPromptFor({ ...base, archive: false })).toBe(SYSTEM_PROMPT);
    expect(SYSTEM_PROMPT).toContain('présente un scrutin récent');
  });
  it('gives an archive short a system prompt that does not call it recent', () => {
    const prompt = systemPromptFor({ ...base, archive: true });
    expect(prompt).not.toBe(SYSTEM_PROMPT);
    expect(prompt).not.toContain('scrutin récent');
    expect(prompt).toContain('scrutin ancien');
  });
  it('sends the matching system prompt to the model', async () => {
    const seen: string[] = [];
    const call: ModelCall = async (_m, _model, system) => {
      seen.push(system);
      return {
        script: good,
        content: [],
        stopReason: 'end_turn',
        usage: { inputTokens: 1, outputTokens: 1 },
      };
    };
    await generateScript({ ...base, archive: true }, call);
    const archiveCalls = seen.splice(0);
    await generateScript(base, call);
    expect(archiveCalls.length).toBeGreaterThan(0);
    expect(new Set(archiveCalls)).toEqual(
      new Set([systemPromptFor({ ...base, archive: true })]),
    );
    expect(new Set(seen)).toEqual(new Set([SYSTEM_PROMPT]));
  });
});

describe('scriptBatchExitCode (#624, échec de repli)', () => {
  it('sort en 0 quand le seul échec concerne un scrutin ancien', () => {
    expect(
      scriptBatchExitCode({
        generated: ['a'],
        failed: ['old'],
        archiveFailed: [{ id: 'old', reason: 'validation' }],
      }),
    ).toBe(0);
  });
  it('sort en 1 quand un short récent échoue', () => {
    expect(
      scriptBatchExitCode({
        generated: [],
        failed: ['new'],
        archiveFailed: [],
      }),
    ).toBe(1);
  });
  it('sort en 1 dans un cas mixte (ancien et récent échoués)', () => {
    expect(
      scriptBatchExitCode({
        generated: [],
        failed: ['old', 'new'],
        archiveFailed: [{ id: 'old', reason: 'validation' }],
      }),
    ).toBe(1);
  });
  it('sort en 0 sans échec', () => {
    expect(
      scriptBatchExitCode({ generated: ['a'], failed: [], archiveFailed: [] }),
    ).toBe(0);
  });
});
