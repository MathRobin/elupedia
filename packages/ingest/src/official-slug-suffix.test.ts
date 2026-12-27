/** Tests de official-slug-suffix.ts : suffixes orphelins -N (#553). Données fictives. */
import { describe, it, expect } from 'vitest';
import type { OfficialSlugRow } from './official-slug-repair.js';
import {
  pickPrincipalType,
  planHash,
  planSuffixRepairs,
} from './official-slug-suffix.js';

const row = (
  id: string,
  firstName: string,
  lastName: string,
  slug: string | null,
): OfficialSlugRow => ({ id, firstName, lastName, slug });

const NONE = new Set<string>();

describe('planSuffixRepairs', () => {
  it('retire le suffixe quand la base est libre et correspond au nom', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Camille', 'Fixture', 'camille-fixture-1')],
      NONE,
    );
    expect(plan.fixes).toEqual([
      { id: 'a', oldSlug: 'camille-fixture-1', newSlug: 'camille-fixture' },
    ]);
    expect(plan.skipped).toEqual([]);
    expect(plan.withSuffix).toBe(1);
  });

  it('ne touche pas une fiche suffixée quand la base est portée par une autre fiche', () => {
    const plan = planSuffixRepairs(
      [
        row('a', 'Camille', 'Fixture', 'camille-fixture'),
        row('b', 'Camille', 'Fixture', 'camille-fixture-1'),
      ],
      NONE,
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped).toEqual([
      expect.objectContaining({ id: 'b', category: 'homonymes' }),
    ]);
    expect(plan.alreadyOk).toBe(1);
  });

  it('écarte une base déjà présente comme ancien slug redirigé', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Camille', 'Fixture', 'camille-fixture-1')],
      new Set(['camille-fixture']),
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped).toEqual([
      expect.objectContaining({ id: 'a', category: 'dejaRedirige' }),
    ]);
  });

  it('écarte un suffixe qui est lui-même un ancien slug redirigé', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Camille', 'Fixture', 'camille-fixture-1')],
      new Set(['camille-fixture-1']),
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped[0].category).toBe('dejaRedirige');
  });

  it('ne choisit pas entre deux candidats sur une base libre (ambigu)', () => {
    const plan = planSuffixRepairs(
      [
        row('a', 'Camille', 'Fixture', 'camille-fixture-1'),
        row('b', 'Camille', 'Fixture', 'camille-fixture-2'),
      ],
      NONE,
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped.map((s) => s.category)).toEqual(['ambigu', 'ambigu']);
  });

  it('exige que la base soit le slug attendu du nom (chiffre dans le nom)', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Jean', 'Fixture 2', 'jean-fixture-2')],
      NONE,
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped[0].category).toBe('nonTranche');
  });

  it('laisse à la correction de translittération les bases qui ne sont pas le slug attendu', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Garçonne', 'Imaginaire', 'garconnne-imaginaire-1')],
      NONE,
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped[0].category).toBe('nonTranche');
  });

  it('compte les fiches sans suffixe et ne propose rien pour elles', () => {
    const plan = planSuffixRepairs(
      [
        row('a', 'Camille', 'Fixture', 'camille-fixture'),
        row('b', 'Autre', 'Personne', null),
      ],
      NONE,
    );
    expect(plan.alreadyOk).toBe(1);
    expect(plan.withSuffix).toBe(0);
    expect(plan.fixes).toEqual([]);
  });

  it('corrige plusieurs bases distinctes dans un même plan, sans cible commune', () => {
    const plan = planSuffixRepairs(
      [
        row('a', 'Camille', 'Fixture', 'camille-fixture-1'),
        row('b', 'Yanis', 'Exemple', 'yanis-exemple-3'),
      ],
      NONE,
    );
    expect(plan.fixes.map((f) => f.newSlug).sort()).toEqual([
      'camille-fixture',
      'yanis-exemple',
    ]);
  });

  it('est idempotent : une fiche corrigée ne produit plus de correction', () => {
    const first = planSuffixRepairs(
      [row('a', 'Camille', 'Fixture', 'camille-fixture-1')],
      NONE,
    );
    const second = planSuffixRepairs(
      [row('a', 'Camille', 'Fixture', first.fixes[0].newSlug)],
      NONE,
    );
    expect(second.fixes).toEqual([]);
    expect(second.withSuffix).toBe(0);
  });
});

describe('pickPrincipalType', () => {
  it('préfère le mandat en cours, puis le plus récent', () => {
    expect(
      pickPrincipalType([
        { type: 'maire', startDate: '2001-03-01', endDate: '2008-03-01' },
        { type: 'depute', startDate: '2012-06-20', endDate: null },
      ]),
    ).toBe('depute');
    expect(
      pickPrincipalType([
        { type: 'maire', startDate: '2001-03-01', endDate: '2008-03-01' },
        {
          type: 'conseiller_municipal',
          startDate: '2010-03-01',
          endDate: '2014-03-01',
        },
      ]),
    ).toBe('conseiller_municipal');
  });

  it('renvoie null sans mandat', () => {
    expect(pickPrincipalType([])).toBeNull();
  });
});

describe('planSuffixRepairs — cas limites', () => {
  it('traite x-1-2 et x-1 : x-1 est une base prise, x-1 retiré seulement si x est libre', () => {
    const plan = planSuffixRepairs(
      [
        row('a', 'Zelda', 'Chaine', 'zelda-chaine-1-2'),
        row('b', 'Zelda', 'Chaine', 'zelda-chaine-1'),
      ],
      NONE,
    );
    // « zelda-chaine-1 » a pour base « zelda-chaine » (libre) mais le nom attendu est « zelda-chaine » : corrigé.
    // « zelda-chaine-1-2 » a pour base « zelda-chaine-1 », portée par la fiche b : homonymes.
    expect(plan.fixes).toEqual([
      { id: 'b', oldSlug: 'zelda-chaine-1', newSlug: 'zelda-chaine' },
    ]);
    expect(plan.skipped).toEqual([
      expect.objectContaining({ id: 'a', category: 'homonymes' }),
    ]);
  });

  it('x-1-2 seul, base x-1 libre : non tranché (la base ne correspond pas au nom)', () => {
    const plan = planSuffixRepairs(
      [row('a', 'Zelda', 'Chaine', 'zelda-chaine-1-2')],
      NONE,
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped[0].category).toBe('nonTranche');
  });

  it('nom vide après normalisation : non tranché, jamais de correction', () => {
    const plan = planSuffixRepairs([row('a', '', '', 'x-1')], NONE);
    expect(plan.fixes).toEqual([]);
    expect(plan.skipped[0]).toEqual(
      expect.objectContaining({ category: 'nonTranche' }),
    );
  });
});

describe('planHash', () => {
  it("ne dépend pas de l'ordre et change avec le contenu", () => {
    const a = [
      { oldSlug: 'b-1', newSlug: 'b' },
      { oldSlug: 'a-1', newSlug: 'a' },
    ];
    const b = [...a].reverse();
    expect(planHash(a)).toBe(planHash(b));
    expect(planHash(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(planHash([{ oldSlug: 'a-1', newSlug: 'a' }])).not.toBe(planHash(a));
  });
});

describe('planHash — empreinte figée', () => {
  it('vaut la valeur calculée hors du code (sha256 de « ancien TAB nouveau » trié par points de code)', () => {
    expect(
      planHash([
        { oldSlug: 'alba-premier-1', newSlug: 'alba-premier' },
        { oldSlug: 'a-1', newSlug: 'a' },
      ]),
    ).toBe('10b337dce19d0bb4a03167b8497f5a154ca4d9795c0264618c90211afa42fbf6');
  });
});
