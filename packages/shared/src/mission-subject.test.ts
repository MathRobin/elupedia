/**
 * Tests de `normalizeMissionSubject` (#546) : trim, vide = null, borne de
 * 500 caractères, refus des chevrons et des caractères de contrôle.
 */
import { describe, it, expect } from 'vitest';
import {
  MISSION_SUBJECT_MAX_LENGTH,
  normalizeMissionSubject,
} from './mission-subject.js';

describe('normalizeMissionSubject', () => {
  it('retire les espaces de bord et garde le texte tel quel', () => {
    expect(
      normalizeMissionSubject('  l’application du principe de laïcité  '),
    ).toEqual({ value: 'l’application du principe de laïcité', error: null });
  });

  it('traite vide, espaces seuls, undefined et null comme absence d’objet', () => {
    for (const raw of ['', '   ', undefined, null]) {
      expect(normalizeMissionSubject(raw)).toEqual({
        value: null,
        error: null,
      });
    }
  });

  it('accepte exactement 500 caractères et refuse 501', () => {
    const ok = 'a'.repeat(MISSION_SUBJECT_MAX_LENGTH);
    expect(normalizeMissionSubject(ok).error).toBeNull();
    const ko = normalizeMissionSubject(
      'a'.repeat(MISSION_SUBJECT_MAX_LENGTH + 1),
    );
    expect(ko.value).toBeNull();
    expect(ko.error).toMatch(/500 caractères/);
  });

  it('refuse les chevrons, donc toute balise', () => {
    const r = normalizeMissionSubject('<img src=x onerror=alert(1)>');
    expect(r.value).toBeNull();
    expect(r.error).toMatch(/chevrons/);
  });

  it('refuse les caractères de contrôle', () => {
    const r = normalizeMissionSubject('objet\u0007');
    expect(r.value).toBeNull();
    expect(r.error).toMatch(/contrôle/);
  });
});
