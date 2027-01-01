/** Tests de official-slug-redirect.ts : décision de repli 301 des anciens permaliens (#504, lot 2). */
import { describe, it, expect } from 'vitest';
import { pickRenamedSlug, resolveSlugs } from './official-slug-redirect.js';

describe('pickRenamedSlug', () => {
  it('redirige un ancien slug vers le slug courant de la fiche', () => {
    expect(
      pickRenamedSlug({
        requested: 'frannois-gernigon-1',
        slugExistsNow: false,
        currentSlugOfRedirect: 'francois-gernigon',
      }),
    ).toBe('francois-gernigon');
  });

  it('ne redirige pas un slug encore porté par une fiche, même si un alias pointe ailleurs', () => {
    expect(
      pickRenamedSlug({
        requested: 'francois-gernigon',
        slugExistsNow: true,
        currentSlugOfRedirect: 'francois-gernigon-2',
      }),
    ).toBeNull();
  });

  it("ne redirige pas un slug inconnu : la réponse reste celle d'avant", () => {
    expect(
      pickRenamedSlug({
        requested: 'slug-inconnu',
        slugExistsNow: false,
        currentSlugOfRedirect: null,
      }),
    ).toBeNull();
  });

  it('ne produit jamais une boucle : une cible égale au slug demandé est refusée', () => {
    expect(
      pickRenamedSlug({
        requested: 'a-b',
        slugExistsNow: false,
        currentSlugOfRedirect: 'a-b',
      }),
    ).toBeNull();
  });
});

describe('resolveSlugs (#553)', () => {
  it('garde le slug courant tel quel quand la fiche existe', () => {
    const resolved = resolveSlugs({
      requested: ['jean-dupont'],
      existingSlugs: new Set(['jean-dupont']),
      aliasTargets: new Map(),
    });
    expect(resolved.get('jean-dupont')).toBe('jean-dupont');
  });

  it('résout un ancien slug vers le slug courant de sa fiche (alias)', () => {
    const resolved = resolveSlugs({
      requested: ['claire-martin-1'],
      existingSlugs: new Set(),
      aliasTargets: new Map([['claire-martin-1', 'claire-martin']]),
    });
    expect(resolved.get('claire-martin-1')).toBe('claire-martin');
  });

  it('renvoie null pour un slug inconnu, sans alias', () => {
    const resolved = resolveSlugs({
      requested: ['slug-inconnu'],
      existingSlugs: new Set(),
      aliasTargets: new Map(),
    });
    expect(resolved.get('slug-inconnu')).toBeNull();
  });

  it('garde la fiche existante quand un ancien slug a été repris par une autre fiche', () => {
    // Exemple fictif : « paul-durand-1 » porte maintenant une autre fiche (existante),
    // l'alias pointe vers une fiche aliasée ailleurs. La fiche existante l'emporte.
    const resolved = resolveSlugs({
      requested: ['paul-durand-1'],
      existingSlugs: new Set(['paul-durand-1']),
      aliasTargets: new Map([['paul-durand-1', 'paul-durand-2']]),
    });
    expect(resolved.get('paul-durand-1')).toBe('paul-durand-1');
  });

  it('renvoie null quand l’alias n’a pas de cible', () => {
    const resolved = resolveSlugs({
      requested: ['ancien-slug'],
      existingSlugs: new Set(),
      aliasTargets: new Map([['ancien-slug', null]]),
    });
    expect(resolved.get('ancien-slug')).toBeNull();
  });

  it('traite chaque slug demandé, dans l’ordre de la liste', () => {
    const resolved = resolveSlugs({
      requested: ['marie-leroy', 'claire-martin-1', 'slug-inconnu'],
      existingSlugs: new Set(['marie-leroy']),
      aliasTargets: new Map([['claire-martin-1', 'claire-martin']]),
    });
    expect([...resolved.entries()]).toEqual([
      ['marie-leroy', 'marie-leroy'],
      ['claire-martin-1', 'claire-martin'],
      ['slug-inconnu', null],
    ]);
  });

  it('renvoie une carte vide pour une liste vide', () => {
    const resolved = resolveSlugs({
      requested: [],
      existingSlugs: new Set(['marie-leroy']),
      aliasTargets: new Map([['claire-martin-1', 'claire-martin']]),
    });
    expect(resolved.size).toBe(0);
  });
});
