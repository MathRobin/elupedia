/** Tests de themes.ts : référentiel M23 et appariement titre → thèmes. */
import { describe, it, expect } from 'vitest';
import {
  THEME_REFERENTIAL,
  matchThemes,
  normalizeForThemes,
} from './themes.js';

describe('THEME_REFERENTIAL', () => {
  it('has unique slugs and non-empty keyword lists', () => {
    const slugs = THEME_REFERENTIAL.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const theme of THEME_REFERENTIAL) {
      expect(theme.keywords.length).toBeGreaterThan(0);
      expect(theme.keywords).toEqual(theme.keywords.map(normalizeForThemes));
    }
  });
});

describe('matchThemes', () => {
  it('matches accent-insensitively at the start of a word', () => {
    expect(matchThemes("Projet de loi relatif à l'énergie")).toContain(
      'environnement-energie',
    );
    expect(matchThemes('Projet de loi sur la SANTÉ')).toContain('sante');
  });

  it('does not match inside a word', () => {
    expect(
      matchThemes('proposition de loi relative au nouveau modèle'),
    ).not.toContain('environnement-energie');
  });

  it('returns several themes when several keywords match', () => {
    const slugs = matchThemes(
      'projet de loi de financement de la sécurité sociale (santé et retraites)',
    );
    expect(slugs).toEqual(
      expect.arrayContaining(['sante', 'protection-sociale']),
    );
  });

  it('returns no theme for a title without keyword (valid state)', () => {
    expect(matchThemes("l'ensemble de la proposition de résolution")).toEqual(
      [],
    );
  });
});
