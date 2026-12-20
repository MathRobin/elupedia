/** Tests de official-slug-redirect.ts : décision de repli 301 des anciens permaliens (#504, lot 2). */
import { describe, it, expect } from 'vitest';
import {
  pickRenamedSlug,
  pickHiddenRenamedTarget,
} from './official-slug-redirect.js';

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

describe('pickHiddenRenamedTarget (garde #573)', () => {
  it('signale un ancien slug dont la fiche cible est masquée', () => {
    expect(
      pickHiddenRenamedTarget({ slugExistsNow: false, targetHidden: true }),
    ).toBe(true);
  });

  it('ne signale rien pour une cible visible', () => {
    expect(
      pickHiddenRenamedTarget({ slugExistsNow: false, targetHidden: false }),
    ).toBe(false);
  });

  it('ne signale rien si le slug est encore porté par une fiche, même si la cible est masquée', () => {
    expect(
      pickHiddenRenamedTarget({ slugExistsNow: true, targetHidden: true }),
    ).toBe(false);
  });
});
