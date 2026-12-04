import { describe, it, expect } from 'vitest';
import {
  BRAND_HASHTAG,
  canonicalHashtags,
  hashtagKey,
  MAX_HASHTAGS,
} from './hashtags.js';

describe('hashtagKey', () => {
  it('ignores the hash, the accents and the case', () => {
    expect(hashtagKey('#AssembléeNationale')).toBe('assembleenationale');
    expect(hashtagKey('#assembleenationale')).toBe('assembleenationale');
    expect(hashtagKey('#Députés')).toBe(hashtagKey('#Deputes'));
  });
});

describe('canonicalHashtags', () => {
  it('drops the accents the two spellings differed by', () => {
    // Mesuré sur les 42 scripts : #AssembleeNationale 27 fois,
    // #AssembléeNationale 8 fois, pour la même institution.
    expect(canonicalHashtags(['#AssembléeNationale', '#Députés'])).toEqual([
      '#AssembleeNationale',
      '#Deputes',
      BRAND_HASHTAG,
    ]);
  });

  it('moves the brand to the end instead of the visible first slot', () => {
    expect(
      canonicalHashtags(['#Elupedia', '#AssembleeNationale', '#Scrutin']),
    ).toEqual(['#AssembleeNationale', '#Scrutin', BRAND_HASHTAG]);
  });

  it('adds the brand when the model forgot it', () => {
    expect(canonicalHashtags(['#Senat', '#Logement'])).toEqual([
      '#Senat',
      '#Logement',
      BRAND_HASHTAG,
    ]);
  });

  it('merges two spellings of one keyword without padding the list', () => {
    expect(
      canonicalHashtags(['#AssembléeNationale', '#AssembleeNationale']),
    ).toEqual(['#AssembleeNationale', BRAND_HASHTAG]);
  });

  it('reduces known synonyms to one tag', () => {
    expect(canonicalHashtags(['#ScrutinPublic', '#Scrutin'])).toEqual([
      '#Scrutin',
      BRAND_HASHTAG,
    ]);
    expect(canonicalHashtags(['#Assemblée', '#PLF2027'])).toEqual([
      '#AssembleeNationale',
      '#PLF2027',
      BRAND_HASHTAG,
    ]);
  });

  it('keeps the model order for the subject keywords', () => {
    expect(
      canonicalHashtags(['#EssaisNucleaires', '#Indemnisation', '#Parlement']),
    ).toEqual([
      '#EssaisNucleaires',
      '#Indemnisation',
      '#Parlement',
      BRAND_HASHTAG,
    ]);
  });

  it('adds the missing hash and strips what is not a letter or a digit', () => {
    expect(canonicalHashtags(['Elupedia', 'Loi de finances'])).toEqual([
      '#Loidefinances',
      BRAND_HASHTAG,
    ]);
  });

  it('never exceeds the cap, brand included', () => {
    const many = canonicalHashtags([
      '#A1',
      '#B2',
      '#C3',
      '#D4',
      '#E5',
      '#F6',
      '#G7',
    ]);
    expect(many).toHaveLength(MAX_HASHTAGS);
    expect(many.at(-1)).toBe(BRAND_HASHTAG);
    expect(many).not.toContain('#F6');
  });

  it('survives an empty or unusable list', () => {
    expect(canonicalHashtags([])).toEqual([BRAND_HASHTAG]);
    expect(canonicalHashtags(['#', '###'])).toEqual([BRAND_HASHTAG]);
  });
});
