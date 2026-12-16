/** Tests de official-slug-repair.ts : plan de correction des slugs élus (#504, lot 2). */
import { describe, it, expect, vi } from 'vitest';
import {
  applySlugFix,
  baseSlug,
  officialSlug,
  planSlugRepairs,
  type OfficialSlugRow,
} from './official-slug-repair.js';

const row = (
  id: string,
  firstName: string,
  lastName: string,
  slug: string | null,
): OfficialSlugRow => ({ id, firstName, lastName, slug });

describe('officialSlug', () => {
  it('translittère les accents comme les sources AN et Sénat', () => {
    expect(officialSlug('François', 'Gernigon')).toBe('francois-gernigon');
    expect(officialSlug('Françoise', 'Briand')).toBe('francoise-briand');
    expect(officialSlug('Vinçon', 'Serge')).toBe('vincon-serge');
    expect(officialSlug('Iñaki', 'Echaniz')).toBe('inaki-echaniz');
    expect(officialSlug('Pierre', "Morel-À-L'Huissier")).toBe(
      'pierre-morel-a-l-huissier',
    );
    expect(officialSlug('Christophe', 'NICOLAŸ')).toBe('christophe-nicolay');
  });

  it('retire les tirets finaux issus des parenthèses', () => {
    expect(officialSlug('Alexandra', 'Martin (Gironde)')).toBe(
      'alexandra-martin-gironde',
    );
    expect(officialSlug('Pierre-Yves', "Le Borgn'")).toBe(
      'pierre-yves-le-borgn',
    );
  });

  it('retire le suffixe de collision pour obtenir la base', () => {
    expect(baseSlug('frannois-aubey-1')).toBe('frannois-aubey');
    expect(baseSlug('antoine-vermorel-marques-2')).toBe(
      'antoine-vermorel-marques',
    );
    expect(baseSlug('francois-gernigon')).toBe('francois-gernigon');
  });
});

describe('planSlugRepairs', () => {
  it('corrige un slug translittéré « nn » et retire le suffixe quand la base est libre', () => {
    const plan = planSlugRepairs([
      row('a', 'François', 'Gernigon', 'frannois-gernigon-1'),
    ]);
    expect(plan.fixes).toEqual([
      { id: 'a', oldSlug: 'frannois-gernigon-1', newSlug: 'francois-gernigon' },
    ]);
    expect(plan.toDecide).toEqual([]);
  });

  it('laisse intactes les fiches conformes, suffixe de collision compris', () => {
    const plan = planSlugRepairs([
      row('a', 'Nathalie', 'Salaün', 'nathalie-salaun'),
      row('b', 'Nathalie', 'Salaün', 'nathalie-salaun-1'),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([]);
    expect(plan.alreadyOk).toBe(2);
  });

  it('met à trancher, sans écrire, une cible déjà portée par une autre fiche', () => {
    const plan = planSlugRepairs([
      row('a', 'Jean', 'François', 'jean-frannois'),
      row('b', 'Jean', 'Francois', 'jean-francois'),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toEqual([
      {
        id: 'a',
        slug: 'jean-frannois',
        expected: 'jean-francois',
        reason: 'cible déjà portée par la fiche b',
      },
    ]);
  });

  it('met à trancher les cas listés dans CASES_A_TRANCHER, même si la cible est libre', () => {
    const plan = planSlugRepairs([
      row(
        '26727dee-adb1-4e01-a8a2-30805da99aa8',
        'David',
        'Duizidou-Agest',
        'david-duizidou-1',
      ),
    ]);
    expect(plan.fixes).toEqual([]);
    expect(plan.toDecide).toHaveLength(1);
    expect(plan.toDecide[0].reason).toMatch(/à confirmer/);
  });

  it("ne planifie qu'une correction par cible quand deux fiches la réclament", () => {
    const plan = planSlugRepairs([
      row('a', 'Gérôme', 'Müller', 'gerome-muler'),
      row('b', 'Gérôme', 'Muller', 'gerome-muler-1'),
    ]);
    expect(plan.fixes.map((f) => f.id)).toEqual(['a']);
    expect(plan.toDecide.map((d) => d.id)).toEqual(['b']);
    expect(plan.toDecide[0].reason).toMatch(/réclamée/);
  });

  it('ne touche pas les fiches sans slug', () => {
    const plan = planSlugRepairs([row('a', 'Jean', 'Dupont', null)]);
    expect(plan).toEqual({ fixes: [], toDecide: [], alreadyOk: 0 });
  });

  it('est idempotent : après application du plan, il ne reste rien à corriger', () => {
    const rows = [
      row('a', 'François', 'Gernigon', 'frannois-gernigon-1'),
      row('b', 'Françoise', 'Briand', 'frannoise-briand'),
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
      oldSlug: 'frannois-gernigon-1',
      newSlug: 'francois-gernigon',
    });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch).toHaveBeenCalledWith(['INSERT', 'UPDATE']);
  });
});
