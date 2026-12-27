/** Tests de pronunciation.ts : réécriture du texte dit et report de l'horodatage sur le texte écrit. */
import { describe, it, expect } from 'vitest';
import { spokenText, toSegments, writtenWords } from './pronunciation.js';
import { validateScript } from './script-validate.js';
import type { ShortFacts } from './script-facts.js';
import type { Scene } from './script-schema.js';

const scene: Scene = {
  id: 's1',
  kind: 'hook',
  durationSec: 5,
  voiceover: '',
  onScreenText: '',
  visual: 'source',
  chart: null,
  lowerThird: null,
};

const timed = (text: string) =>
  text.split(' ').map((word, i) => ({ word, start: i, end: i + 0.5 }));

describe('toSegments', () => {
  it('rewrites lexicon and script terms, keeping surrounding punctuation', () => {
    const s = toSegments('Le groupe LIOT et M. Wauquiez, ont voté.', [
      { written: 'Wauquiez', spoken: 'Vokié' },
    ]);
    expect(spokenText(s)).toBe('Le groupe Liotte et M. Vokié, ont voté.');
  });

  it('matches whole words only and groups multi-word terms', () => {
    const s = toSegments('Anne Le Hénanff, Annecy.', [
      { written: 'Anne', spoken: 'Ane' },
      { written: 'Le Hénanff', spoken: 'Le Hénanfe' },
    ]);
    expect(spokenText(s)).toBe('Ane Le Hénanfe, Annecy.');
  });
});

describe('bad_pronunciation', () => {
  const codes = (written: string, spoken: string) =>
    validateScript(
      {
        title: 't',
        scenes: [{ ...scene, voiceover: 'M. Dupont parle.' }],
        description: '',
        hashtags: [],
        pronunciations: [{ written, spoken }],
      },
      { ballots: [] } as unknown as ShortFacts,
    ).filter((i) => i.code === 'bad_pronunciation');

  it('accepts a respelling and rejects absent terms or vote words', () => {
    expect(codes('Dupont', 'Dupon')).toHaveLength(0);
    expect(codes('Durand', 'Duran')).toHaveLength(1);
    expect(codes('Dupont', 'du pont contre')).toHaveLength(1);
    expect(codes('Dupont', 'adopté')).toHaveLength(1);
  });
});

describe('writtenWords', () => {
  it('keeps the written words with the timing of the spoken ones', () => {
    const s = toSegments('Le LFI-NFP vote.');
    const words = writtenWords(s, timed(spokenText(s)));
    expect(words.map((w) => w.word)).toEqual(['Le', 'LFI-NFP', 'vote.']);
    expect(words[1].start).toBe(1);
    expect(words[2].start).toBe(7);
  });

  it('spreads the written words when the provider splits differently', () => {
    const s = toSegments('Le texte est adopté.');
    const words = writtenWords(s, timed('Le texte'));
    expect(words.map((w) => w.word)).toEqual(['Le', 'texte', 'est', 'adopté.']);
    expect(words[3].end).toBeLessThanOrEqual(1.5);
  });
});
