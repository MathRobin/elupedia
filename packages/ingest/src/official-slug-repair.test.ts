/** Tests de official-slug-repair.ts : plan de correction des slugs élus (#504, lot 2). */
import { describe, it, expect, vi } from 'vitest';
import {
  applySlugFix,
  baseSlug,
  CASES_A_TRANCHER,
  officialSlug,
  planSlugRepairs as planSlugRepairsRaw,
  type OfficialSlugRow,
} from './official-slug-repair.js';

/** Plan avec les anciens slugs redirigés donnés (vide par défaut). */
const planSlugRepairs = (rows: OfficialSlugRow[], redirects: string[] = []) =>
  planSlugRepairsRaw(rows, new Set(redirects));

/** Premier identifiant listé dans CASES_A_TRANCHER (pas d'identifiant d'élu écrit en dur). */
const CAS_A_TRANCHER_ID = Object.keys(CASES_A_TRANCHER)[0];

const row = (
  id: string,
  firstName: string,
  lastName: string,
  slug: string | null,
): OfficialSlugRow => ({ id, firstName, lastName, slug });

describe('officialSlug', () => {
  it('translittère les accents comme les sources AN et Sénat', () => {
    expect(officialSlug('Anaïs', 'Garçon')).toBe('anais-garcon');
    expect(officialSlug('Séverine', 'Brunet')).toBe('severine-brunet');
    expect(officialSlug('Lançon', 'Yves')).toBe('lancon-yves');
    expect(officialSlug('Iñigo', 'Mendizabal')).toBe('inigo-mendizabal');
    expect(officialSlug('Pierre', "Rolland-À-L'Ormeau")).toBe(
      'pierre-rolland-a-l-ormeau',
    );
    expect(officialSlug('Christophe', 'FORTUNAŸ')).toBe('christophe-fortunay');
  });

  it('retire les tirets finaux issus des parenthèses', () => {
    expect(officialSlug('Alexandra', 'Roussel (Gironde)')).toBe(
      'alexandra-roussel-gironde',
    );
    expect(officialSlug('Pierre-Yves', "Le Gallen'")).toBe(
      'pierre-yves-le-gallen',
    );
  });

  it('retire le suffixe de collision pour obtenir la base', () => {
    expect(baseSlug('anaiis-aubry-1')).toBe('anaiis-aubry');
    expect(baseSlug('antoine-vallet-marquet-2')).toBe('antoine-vallet-marquet');
    expect(baseSlug('anais-garcon')).toBe('anais-garcon');
  });
});

describe('planSlugRepairs', () => {
  it('corrige un slug mal translittéré (« ii » pour « ï ») et retire le suffixe quand la base est libre', () => {
    const plan = planSlugRepairs([
      row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1'),
    ]);
    expect(plan.fixes).toEqual([
      { id: 'a', oldSlug: 'anaiis-garcon-1', newSlug: 'anais-garcon' },
    ]);
    expect(plan.toDecide).toEqual([]);
  });

  it('laisse intactes les fiches conformes, suffixe de collision compris', () => {
    const plan = planSlugRepairs([
      row('a', 'Solène', 'Kervella', 'solene-kervella'),
      row('b', 'Solène', 'Kervella', 'solene-kervella-1'),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([]);
    expect(plan.alreadyOk).toBe(2);
  });

  it('met à trancher, sans écrire, une cible déjà portée par une autre fiche', () => {
    const plan = planSlugRepairs([
      row('a', 'Jean', 'Thiébaut', 'jean-thiebeaut'),
      row('b', 'Jean', 'Thiebaut', 'jean-thiebaut'),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([
      {
        id: 'a',
        slug: 'jean-thiebeaut',
        expected: 'jean-thiebaut',
        reason: 'cible déjà portée par la fiche b',
      },
    ]);
  });

  it('met à trancher les cas listés dans CASES_A_TRANCHER, même si la cible est libre', () => {
    const plan = planSlugRepairs([
      row(
        CAS_A_TRANCHER_ID,
        'Dominique',
        'Lemaitre-Agard',
        'dominique-lemaitre-1',
      ),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toHaveLength(1);
    expect(plan.toDecide[0].reason).toMatch(/à confirmer/);
  });

  it("ne planifie qu'une correction par cible quand deux fiches la réclament", () => {
    const plan = planSlugRepairs([
      row('a', 'Hervé', 'Bürgi', 'herve-burgy'),
      row('b', 'Hervé', 'Burgi', 'herve-burgy-1'),
    ]);
    expect(plan.fixes.map((f) => f.id)).toEqual(['a']);
    expect(plan.toDecide.map((d) => d.id)).toEqual(['b']);
    expect(plan.toDecide[0].reason).toMatch(/réclamée/);
  });

  it('met à trancher, sans écrire, une cible qui est un ancien slug redirigé (#608)', () => {
    // Aucune fiche ne porte « anais-garcon », mais son ancien permalien
    // redirige vers une autre fiche : la correction ne doit pas le réattribuer.
    const plan = planSlugRepairs(
      [row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1')],
      ['anais-garcon'],
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([
      {
        id: 'a',
        slug: 'anaiis-garcon-1',
        expected: 'anais-garcon',
        reason:
          'cible déjà utilisée comme ancien slug (official_slug_redirects)',
      },
    ]);
  });

  it('met à trancher, sans planifier, une fiche dont le slug courant est déjà un ancien slug (#608)', () => {
    // « anaiis-garcon-1 » est déjà dans official_slug_redirects : corriger
    // insérerait une seconde fois la même clé primaire.
    const plan = planSlugRepairs(
      [row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1')],
      ['anaiis-garcon-1'],
    );
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([
      {
        id: 'a',
        slug: 'anaiis-garcon-1',
        expected: 'anais-garcon',
        reason: expect.stringMatching(/clé primaire/),
      },
    ]);
  });

  it('ne change rien aux fiches dont le slug courant n est pas redirigé (garde #608)', () => {
    // Même fiche, redirection sur une autre clé : la correction reste planifiée.
    const plan = planSlugRepairs(
      [row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1')],
      ['autre-ancien-slug'],
    );
    expect(plan.fixes).toEqual([
      { id: 'a', oldSlug: 'anaiis-garcon-1', newSlug: 'anais-garcon' },
    ]);
    expect(plan.toDecide).toEqual([]);
  });

  it('corrige comme avant une cible libre, redirections présentes par ailleurs', () => {
    const rows = [
      row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1'),
      row('b', 'Séverine', 'Brunet', 'anaiise-brunet'),
    ];
    const plan = planSlugRepairs(rows, ['jean-dupont', 'ancien-autre']);
    expect(plan.fixes).toEqual([
      { id: 'a', oldSlug: 'anaiis-garcon-1', newSlug: 'anais-garcon' },
      { id: 'b', oldSlug: 'anaiise-brunet', newSlug: 'severine-brunet' },
    ]);
    expect(plan.toDecide).toEqual([]);
  });

  it('ne modifie aucun résultat existant quand la liste de redirections est vide', () => {
    const rows = [
      row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1'),
      row('b', 'Jean', 'Thiebaut', 'jean-thiebaut'),
      row('c', 'Jean', 'Thiébaut', 'jean-thiebeaut'),
    ];
    expect(planSlugRepairs(rows)).toEqual(planSlugRepairs(rows, []));
    expect(planSlugRepairs(rows).toDecide.map((d) => d.id)).toEqual(['c']);
  });

  it('ne touche pas les fiches sans slug', () => {
    const plan = planSlugRepairs([row('a', 'Jean', 'Dupont', null)]);
    expect(plan).toEqual({ fixes: [], toDecide: [], alreadyOk: 0 });
  });

  it('est idempotent : après application du plan, il ne reste rien à corriger', () => {
    const rows = [
      row('a', 'Anaïs', 'Garçon', 'anaiis-garcon-1'),
      row('b', 'Séverine', 'Brunet', 'anaiise-brunet'),
    ];
    const first = planSlugRepairs(rows);
    const applied = rows.map((r) => {
      const fix = first.fixes.find((f) => f.id === r.id);
      return fix ? { ...r, slug: fix.newSlug } : r;
    });
    const second = planSlugRepairs(applied);
    expect(second.fixes).toEqual([]);
    expect(second.toDecide).toEqual([]);
    expect(second.alreadyOk).toBe(2);
  });
});

describe('applySlugFix', () => {
  it("envoie l'insertion de l'ancien slug et la mise à jour dans un seul batch", async () => {
    const batch = vi.fn(async () => []);
    const fakeDb = {
      insert: vi.fn(() => ({ values: vi.fn(() => 'INSERT') })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: vi.fn(() => 'UPDATE') })),
      })),
      batch,
    };
    await applySlugFix(fakeDb as never, {
      id: 'a',
      oldSlug: 'anaiis-garcon-1',
      newSlug: 'anais-garcon',
    });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch).toHaveBeenCalledWith(['INSERT', 'UPDATE']);
  });
});
