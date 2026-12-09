/** Tests de m23-programmes.ts : drapeau M23 et mise en colonnes par thème. */
import { describe, it, expect } from 'vitest';
import {
  buildThemeColumns,
  isM23PublicEnabled,
  MAX_VOTES_PER_THEME,
  type ThemeRef,
} from './m23-programmes.js';

const themes: ThemeRef[] = [
  { slug: 'sante', label: 'Santé', sortOrder: 0 },
  { slug: 'logement', label: 'Logement', sortOrder: 1 },
  { slug: 'numerique', label: 'Numérique', sortOrder: 2 },
];

describe('isM23PublicEnabled', () => {
  it('is off unless M23_PUBLIC is exactly "true"', () => {
    expect(isM23PublicEnabled({})).toBe(false);
    expect(isM23PublicEnabled({ M23_PUBLIC: 'false' })).toBe(false);
    expect(isM23PublicEnabled({ M23_PUBLIC: 'TRUE' })).toBe(false);
    expect(isM23PublicEnabled({ M23_PUBLIC: 'true' })).toBe(true);
  });
});

describe('buildThemeColumns', () => {
  it('orders themes by the referential and skips themes with no content', () => {
    const columns = buildThemeColumns(
      [...themes].reverse(),
      [
        {
          id: 'p1',
          themeSlug: 'sante',
          quote: 'x',
          quoteKind: 'summary',
          sourceUrl: 'https://a',
          publishedAt: null,
        },
      ],
      [
        {
          ballotId: 'b1',
          title: 't',
          date: '2025-01-01',
          position: 'for',
          themeSlug: 'logement',
        },
      ],
    );
    expect(columns.map((c) => c.slug)).toEqual(['sante', 'logement']);
  });

  it('keeps a theme with votes only, and a theme with proposals only', () => {
    const columns = buildThemeColumns(
      themes,
      [
        {
          id: 'p1',
          themeSlug: 'sante',
          quote: 'x',
          quoteKind: 'exact',
          sourceUrl: 'https://a',
          publishedAt: '2027-01-10',
        },
      ],
      [
        {
          ballotId: 'b1',
          title: 't',
          date: '2025-01-01',
          position: 'against',
          themeSlug: 'logement',
        },
      ],
    );
    const sante = columns.find((c) => c.slug === 'sante')!;
    const logement = columns.find((c) => c.slug === 'logement')!;
    expect(sante.proposals).toHaveLength(1);
    expect(sante.votes).toHaveLength(0);
    expect(logement.proposals).toHaveLength(0);
    expect(logement.votes[0]?.positionLabel).toBe('Contre');
  });

  it('sorts proposals and votes newest first, undated proposals last', () => {
    const columns = buildThemeColumns(
      themes,
      [
        {
          id: 'old',
          themeSlug: 'sante',
          quote: '',
          quoteKind: 'summary',
          sourceUrl: 'https://a',
          publishedAt: '2026-01-01',
        },
        {
          id: 'none',
          themeSlug: 'sante',
          quote: '',
          quoteKind: 'summary',
          sourceUrl: 'https://a',
          publishedAt: null,
        },
        {
          id: 'new',
          themeSlug: 'sante',
          quote: '',
          quoteKind: 'summary',
          sourceUrl: 'https://a',
          publishedAt: '2026-06-01',
        },
      ],
      [
        {
          ballotId: 'v1',
          title: 'a',
          date: '2024-01-01',
          position: 'for',
          themeSlug: 'sante',
        },
        {
          ballotId: 'v2',
          title: 'b',
          date: '2025-01-01',
          position: 'for',
          themeSlug: 'sante',
        },
      ],
    );
    const sante = columns[0]!;
    expect(sante.proposals.map((p) => p.id)).toEqual(['new', 'old', 'none']);
    expect(sante.votes.map((v) => v.ballotId)).toEqual(['v2', 'v1']);
  });

  it('truncates votes per theme and reports the total', () => {
    const many = Array.from({ length: MAX_VOTES_PER_THEME + 5 }, (_, i) => ({
      ballotId: `b${i}`,
      title: 't',
      date: `2025-01-${String(i + 1).padStart(2, '0')}`,
      position: 'for',
      themeSlug: 'sante',
    }));
    const [sante] = buildThemeColumns(themes, [], many);
    expect(sante!.votes).toHaveLength(MAX_VOTES_PER_THEME);
    expect(sante!.votesTruncated).toBe(true);
    expect(sante!.votesTotal).toBe(MAX_VOTES_PER_THEME + 5);
  });

  it('returns no column for a candidate without proposals or votes', () => {
    expect(buildThemeColumns(themes, [], [])).toEqual([]);
  });
});
