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

  it('refuse les caractères de contrôle C0 et DEL', () => {
    for (const bad of ['objet\u0007', 'objet\u007f', 'objet\u0000']) {
      const r = normalizeMissionSubject(bad);
      expect(r.value).toBeNull();
      expect(r.error).toMatch(/contrôle/);
    }
  });

  it('refuse les contrôles C1 (U+0080–U+009F)', () => {
    for (const bad of ['a\u0080b', 'a\u009fb']) {
      expect(normalizeMissionSubject(bad).error).toMatch(/contrôle/);
    }
  });

  it('refuse les séparateurs U+2028 et U+2029', () => {
    expect(normalizeMissionSubject('a\u2028b').error).toMatch(/contrôle/);
    expect(normalizeMissionSubject('a\u2029b').error).toMatch(/contrôle/);
  });

  it('refuse les marques bidi (U+202A–U+202E, U+2066–U+2069)', () => {
    for (const bad of ['a\u202Eb', 'a\u202Ab', 'a\u2066b', 'a\u2069b']) {
      expect(normalizeMissionSubject(bad).error).toMatch(/contrôle/);
    }
  });

  it('refuse les marques LRM, RLM et ALM', () => {
    for (const bad of ['a\u200Eb', 'a\u200Fb', 'a\u061Cb']) {
      expect(normalizeMissionSubject(bad).error).toMatch(/contrôle/);
    }
  });

  it('laisse passer guillemets, apostrophes typographiques, accents et espace insécable', () => {
    for (const ok of [
      'la « défense » de la laïcité',
      'l’application du principe',
      "l'application du principe",
      'élu, été, œuvre, Ça',
      'Ministère\u00A0de l’Intérieur',
    ]) {
      expect(normalizeMissionSubject(ok)).toEqual({ value: ok, error: null });
    }
  });

  it('tolère tabulation et fin de ligne au milieu du texte', () => {
    expect(normalizeMissionSubject('a\tb\nc').error).toBeNull();
  });
});
