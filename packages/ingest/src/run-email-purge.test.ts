import { describe, it, expect } from 'vitest';
import { parseEmailPurgeArgs } from './run-email-purge.js';

describe('parseEmailPurgeArgs (ingest:email:purge)', () => {
  it('sans option : pas de dry-run, liste d’attente non datée', () => {
    expect(parseEmailPurgeArgs([])).toEqual({
      dryRun: false,
      waitlistAnnouncedAt: null,
      waitlistAbandoned: false,
    });
  });

  it('lit --dry-run et --announced AAAA-MM-JJ', () => {
    const args = parseEmailPurgeArgs([
      '--dry-run',
      '--announced',
      '2027-03-01',
    ]);
    expect(args.dryRun).toBe(true);
    expect(args.waitlistAnnouncedAt?.toISOString()).toBe(
      '2027-03-01T00:00:00.000Z',
    );
  });

  it('lit --abandoned', () => {
    expect(parseEmailPurgeArgs(['--abandoned']).waitlistAbandoned).toBe(true);
  });

  it('refuse une date impossible ou mal formée', () => {
    expect(() => parseEmailPurgeArgs(['--announced', '2027-02-30'])).toThrow(
      /invalide/,
    );
    expect(() => parseEmailPurgeArgs(['--announced', '01/03/2027'])).toThrow(
      /AAAA-MM-JJ/,
    );
    expect(() => parseEmailPurgeArgs(['--announced'])).toThrow(/AAAA-MM-JJ/);
  });

  it('refuse --announced avec --abandoned, et les options inconnues', () => {
    expect(() =>
      parseEmailPurgeArgs(['--announced', '2027-03-01', '--abandoned']),
    ).toThrow(/incompatibles/);
    expect(() => parseEmailPurgeArgs(['--force'])).toThrow(/inconnue/);
  });
});
