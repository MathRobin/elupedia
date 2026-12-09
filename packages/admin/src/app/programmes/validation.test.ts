/** Tests de validation.ts : saisies de candidatures et propositions (M23T3). */
import { describe, it, expect } from 'vitest';
import {
  validateCandidate,
  validateProposal,
  validateStatus,
  buildRevisionSnapshot,
} from './validation';
import { slugifyCandidateName } from './slug';

const ELECTION = '11111111-1111-4111-8111-111111111111';
const CANDIDATE = '22222222-2222-4222-8222-222222222222';
const THEME = '33333333-3333-4333-8333-333333333333';

describe('validateCandidate', () => {
  const base = {
    electionId: ELECTION,
    firstName: 'Nathalie',
    lastName: 'Arthaud',
    slug: 'nathalie-arthaud',
    party: 'Lutte ouvrière',
    declaration: 'declared',
    declarationNote: '08/12/2025 (presse)',
    officialId: null,
  };

  it('accepts a candidate without official link', () => {
    const result = validateCandidate(base);
    expect(result).toEqual({ ok: true, value: base });
  });

  it('accepts a candidate linked to an official', () => {
    const result = validateCandidate({ ...base, officialId: CANDIDATE });
    expect(result.ok && result.value.officialId).toBe(CANDIDATE);
  });

  it('rejects an invalid URL slug', () => {
    const result = validateCandidate({ ...base, slug: 'Nathalie Arthaud' });
    expect(result.ok).toBe(false);
  });

  it('rejects an unknown declaration status', () => {
    expect(validateCandidate({ ...base, declaration: 'maybe' }).ok).toBe(false);
  });

  it('rejects a malformed official id', () => {
    expect(validateCandidate({ ...base, officialId: 'abc' }).ok).toBe(false);
  });

  it('requires first and last name', () => {
    expect(validateCandidate({ ...base, lastName: '   ' }).ok).toBe(false);
  });
});

describe('validateProposal', () => {
  const base = {
    candidateId: CANDIDATE,
    themeId: THEME,
    quote: 'Rétablir la retraite à 60 ans.',
    quoteKind: 'exact',
    sourceUrl: 'https://example.org/programme',
    publishedAt: '2026-11-27',
  };

  it('accepts an exact quote with a source', () => {
    const result = validateProposal(base);
    expect(result.ok).toBe(true);
  });

  it('requires an explicit quote kind', () => {
    expect(validateProposal({ ...base, quoteKind: '' }).ok).toBe(false);
  });

  it('rejects a source that is not http(s)', () => {
    expect(validateProposal({ ...base, sourceUrl: 'ftp://x.org/a' }).ok).toBe(
      false,
    );
    expect(validateProposal({ ...base, sourceUrl: 'pas une url' }).ok).toBe(
      false,
    );
  });

  it('rejects an empty quote', () => {
    expect(validateProposal({ ...base, quote: '  ' }).ok).toBe(false);
  });

  it('accepts a missing publication date', () => {
    const result = validateProposal({ ...base, publishedAt: '' });
    expect(result.ok && result.value.publishedAt).toBe(null);
  });

  it('rejects impossible dates', () => {
    expect(validateProposal({ ...base, publishedAt: '2026-02-30' }).ok).toBe(
      false,
    );
    expect(validateProposal({ ...base, publishedAt: '27/11/2026' }).ok).toBe(
      false,
    );
  });

  it('does not accept a status from the form', () => {
    const result = validateProposal({ ...base, status: 'published' });
    expect(result.ok && 'status' in result.value).toBe(false);
  });
});

describe('validateStatus', () => {
  it('accepts the three statuses only', () => {
    expect(validateStatus('draft').ok).toBe(true);
    expect(validateStatus('published').ok).toBe(true);
    expect(validateStatus('withdrawn').ok).toBe(true);
    expect(validateStatus('deleted').ok).toBe(false);
  });
});

describe('buildRevisionSnapshot', () => {
  it('keeps only the state fields, in a fixed shape', () => {
    const snap = buildRevisionSnapshot({
      candidateId: CANDIDATE,
      themeId: THEME,
      quote: 'x',
      quoteKind: 'summary',
      sourceUrl: 'https://example.org',
      publishedAt: null,
      status: 'draft',
    });
    expect(Object.keys(snap).sort()).toEqual(
      [
        'candidateId',
        'publishedAt',
        'quote',
        'quoteKind',
        'sourceUrl',
        'status',
        'themeId',
      ].sort(),
    );
  });
});

describe('slugifyCandidateName', () => {
  it('builds an accent-free URL slug', () => {
    expect(slugifyCandidateName('Éric', 'Zemmour')).toBe('eric-zemmour');
    expect(slugifyCandidateName('Jean-Luc', 'Mélenchon')).toBe(
      'jean-luc-melenchon',
    );
  });
});
