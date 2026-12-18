/**
 * Tests unitaires de `upsert/mission-validee-decrees.ts` (#535) : table des 10
 * décrets, URL, classification (pending, done, unexpected, collision), builders
 * de SET, message d'erreur de la garde SQL. Aucune base.
 */
import { describe, it, expect } from 'vitest';
import {
  buildMissionValideeUpdate,
  explainPairedUpdateError,
  buildRestoreUpdate,
  classifyDecree,
  decreeUrl,
  DECREE_URL_PATTERN,
  MISSION_VALIDEE_DECREES,
  traceNote,
  type DecreeEntry,
  type DecreeState,
} from './mission-validee-decrees.js';

const entry: DecreeEntry = MISSION_VALIDEE_DECREES[0]!;

const before: DecreeState = {
  correctionId: entry.correctionId,
  mandateId: 'mandat-1',
  decision: 'information_fausse',
  previousType: 'ministre',
  sourceUrl: null,
  note: 'Note initiale.',
  mandateType: 'ministre',
  mandateStartDate: entry.startDate,
  mandateErroneous: true,
  anId: entry.anId,
  collision: false,
};

const after: DecreeState = {
  ...before,
  decision: 'mission_validee',
  sourceUrl: decreeUrl(entry.jorfId),
  mandateType: 'charge_de_mission',
  mandateErroneous: false,
};

describe('table des 10 décrets (#535)', () => {
  it('contient exactement 10 entrées', () => {
    expect(MISSION_VALIDEE_DECREES).toHaveLength(10);
  });

  it('a des ids de correction uniques, au format UUID', () => {
    const ids = MISSION_VALIDEE_DECREES.map((e) => e.correctionId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    }
  });

  it('a des identifiants AN et des décrets uniques', () => {
    const anIds = MISSION_VALIDEE_DECREES.map((e) => e.anId);
    const jorfIds = MISSION_VALIDEE_DECREES.map((e) => e.jorfId);
    expect(new Set(anIds).size).toBe(anIds.length);
    expect(new Set(jorfIds).size).toBe(jorfIds.length);
  });

  it('donne à chaque décret une URL au format Légifrance JORF', () => {
    for (const e of MISSION_VALIDEE_DECREES) {
      const url = decreeUrl(e.jorfId);
      expect(url).toMatch(DECREE_URL_PATTERN);
      expect(
        url.startsWith('https://www.legifrance.gouv.fr/jorf/id/JORFTEXT'),
      ).toBe(true);
    }
  });

  it('format d’URL : accepte http(s) avec ou sans www, refuse le reste', () => {
    expect(
      DECREE_URL_PATTERN.test(
        'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054395529',
      ),
    ).toBe(true);
    expect(
      DECREE_URL_PATTERN.test(
        'http://legifrance.gouv.fr/jorf/id/JORFTEXT000054395529',
      ),
    ).toBe(true);
    expect(
      DECREE_URL_PATTERN.test(
        'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT00005439552',
      ),
    ).toBe(false);
    expect(
      DECREE_URL_PATTERN.test(
        'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT0000543955290',
      ),
    ).toBe(false);
    expect(
      DECREE_URL_PATTERN.test(
        'https://www.legifrance.gouv.fr/loda/id/JORFTEXT000054395529',
      ),
    ).toBe(false);
    expect(
      DECREE_URL_PATTERN.test(
        'ftp://www.legifrance.gouv.fr/jorf/id/JORFTEXT000054395529',
      ),
    ).toBe(false);
  });
});

describe('classifyDecree', () => {
  it('pending : état attendu avant requalification', () => {
    expect(classifyDecree(entry, before)).toEqual({
      verdict: 'pending',
      reasons: [],
    });
  });

  it('done : état attendu après requalification (idempotence)', () => {
    expect(classifyDecree(entry, after)).toEqual({
      verdict: 'done',
      reasons: [],
    });
  });

  it('unexpected : correction absente de la base visée', () => {
    const c = classifyDecree(entry, undefined);
    expect(c.verdict).toBe('unexpected');
    expect(c.reasons.join(' ')).toMatch(/introuvable/);
  });

  it('unexpected : source_url déjà renseignée avant (information_fausse avec lien)', () => {
    const c = classifyDecree(entry, {
      ...before,
      sourceUrl: 'https://example.org/x',
    });
    expect(c.verdict).toBe('unexpected');
  });

  it('unexpected : décision autre que information_fausse ou mission_validee', () => {
    const c = classifyDecree(entry, { ...before, decision: 'fin_sourcee' });
    expect(c.verdict).toBe('unexpected');
  });

  it('unexpected : mandat déjà chargé de mission sans lien (état mixte)', () => {
    const c = classifyDecree(entry, {
      ...before,
      mandateType: 'charge_de_mission',
    });
    expect(c.verdict).toBe('unexpected');
  });

  it('unexpected : mission validée avec un lien différent de celui du décret', () => {
    const c = classifyDecree(entry, {
      ...after,
      sourceUrl: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000000000001',
    });
    expect(c.verdict).toBe('unexpected');
  });

  it('unexpected : identité qui ne correspond pas (an_id, date de début)', () => {
    const wrongId = classifyDecree(entry, { ...before, anId: 'PA999999' });
    expect(wrongId.verdict).toBe('unexpected');
    expect(wrongId.reasons.join(' ')).toMatch(/an_id/);

    const wrongDate = classifyDecree(entry, {
      ...before,
      mandateStartDate: '2026-01-01',
    });
    expect(wrongDate.verdict).toBe('unexpected');
    expect(wrongDate.reasons.join(' ')).toMatch(/début/);
  });

  it('unexpected : previous_type autre que ministre', () => {
    const c = classifyDecree(entry, {
      ...before,
      previousType: 'secretaire_etat',
    });
    expect(c.verdict).toBe('unexpected');
  });
});

describe('classifyDecree, collision (R4)', () => {
  it('refuse avant écriture si un autre charge_de_mission existe à la même date', () => {
    const c = classifyDecree(entry, { ...before, collision: true });
    expect(c.verdict).toBe('unexpected');
    expect(c.reasons.join(' ')).toMatch(/collision/);
  });

  it('refuse aussi un état déjà fait si la collision existe', () => {
    const c = classifyDecree(entry, { ...after, collision: true });
    expect(c.verdict).toBe('unexpected');
  });
});

describe('traceNote', () => {
  it('ajoute la trace à la note existante', () => {
    const note = traceNote('Note initiale.', entry, '2026-12-18');
    expect(
      note.startsWith('Note initiale. Requalification #535 (2026-12-18)'),
    ).toBe(true);
    expect(note).toContain(entry.jorfId);
  });

  it('crée la note si elle est vide', () => {
    expect(
      traceNote(null, entry, '2026-12-18').startsWith('Requalification #535'),
    ).toBe(true);
  });

  it('ne double pas la trace si elle est déjà présente', () => {
    const once = traceNote('Note initiale.', entry, '2026-12-18');
    expect(traceNote(once, entry, '2026-12-19')).toBe(once);
  });
});

describe('explainPairedUpdateError', () => {
  const cid = 'c-1';
  const mid = 'm-1';

  it('traduit la division par zéro de la garde (cause incluse) en message clair', () => {
    const cause = new Error('division by zero');
    const wrapped = Object.assign(new Error('Failed query: update ...'), {
      cause,
    });
    const err = explainPairedUpdateError(wrapped, cid, mid);
    expect(err.message).toMatch(/ne correspond plus à l'état attendu/);
    expect(err.message).toContain(cid);
    expect(err.message).toMatch(/rien n'est écrit/);
  });

  it('traduit une violation de la clé unique en collision', () => {
    const err = explainPairedUpdateError(
      new Error(
        'duplicate key value violates unique constraint "mandates_official_type_start_idx"',
      ),
      cid,
      mid,
    );
    expect(err.message).toMatch(/^collision/);
  });

  it('renvoie les autres erreurs telles quelles', () => {
    const original = new Error('connexion perdue');
    expect(explainPairedUpdateError(original, cid, mid)).toBe(original);
  });
});

describe('builders', () => {
  const now = new Date('2026-12-18T10:00:00.000Z');

  it('buildMissionValideeUpdate : décision, lien, type, non erroné ; previous_type non touché', () => {
    const u = buildMissionValideeUpdate(entry, before, now);
    expect(u.correction.decision).toBe('mission_validee');
    expect(u.correction.sourceUrl).toBe(decreeUrl(entry.jorfId));
    expect(u.correction.note).toContain('Note initiale.');
    expect(u.mandate).toEqual({
      type: 'charge_de_mission',
      erroneous: false,
      updatedAt: now,
    });
    // SET exact : ni previous_type, ni decided_by, ni start_date ne sont écrits.
    expect(u.correction).toEqual({
      decision: 'mission_validee',
      sourceUrl: decreeUrl(entry.jorfId),
      note: expect.stringContaining('Note initiale.'),
    });
    expect(u.mandate).toEqual({
      type: 'charge_de_mission',
      erroneous: false,
      updatedAt: now,
    });
  });

  it('buildRestoreUpdate rétablit exactement l’état sauvegardé', () => {
    const u = buildRestoreUpdate(before, now);
    expect(u.correction).toEqual({
      decision: 'information_fausse',
      sourceUrl: null,
      note: 'Note initiale.',
    });
    expect(u.mandate).toEqual({
      type: 'ministre',
      erroneous: true,
      updatedAt: now,
    });
  });
});
