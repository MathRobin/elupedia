/**
 * Couverture des votes du Sénat : la note de la fiche sénateur doit annoncer
 * la première session réellement ingérée (SENAT_VOTE_SESSIONS dans
 * packages/ingest/src/run-senat.ts), pas une date approximative.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf-8');

const runSenat = read('packages/ingest/src/run-senat.ts');
const officialPage = read('packages/site/src/pages/elus/[slug]/index.astro');

function ingestedSessions() {
  const block = runSenat.match(/const SENAT_VOTE_SESSIONS = \[([^\]]*)\]/);
  expect(block, 'SENAT_VOTE_SESSIONS introuvable').not.toBeNull();
  return [...block[1].matchAll(/'(\d{4})'/g)].map((m) => Number(m[1]));
}

describe('Senate votes coverage note', () => {
  it('ingests consecutive sessions, without a gap', () => {
    const sessions = ingestedSessions();
    sessions.forEach((session, i) => {
      if (i > 0) expect(session).toBe(sessions[i - 1] + 1);
    });
  });

  it('announces the first ingested session on the senator page', () => {
    const first = Math.min(...ingestedSessions());
    expect(officialPage).toContain(
      `Les scrutins publics du Sénat sont repris depuis la session ${first}-${first + 1} (octobre ${first}).`,
    );
  });

  it('no longer claims an approximate 2014 start for Senate votes', () => {
    expect(officialPage).not.toContain(
      'Les données de scrutins du Sénat sont disponibles depuis 2014 environ.',
    );
  });
});
