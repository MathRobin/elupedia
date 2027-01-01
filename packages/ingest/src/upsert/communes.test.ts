/**
 * Tests du plan d'écriture des communes (#642) : insertion, mise à jour,
 * changement de slug (redirection), désactivation, idempotence. Sans base.
 */
import { describe, it, expect } from 'vitest';
import {
  planCommuneChanges,
  toCommuneWrite,
  type CommuneWrite,
  type ExistingCommune,
} from './communes.js';

const provenance = {
  millesime: 2026,
  source: 'Insee - Code officiel géographique',
  sourceUrl: 'https://www.insee.fr/fr/information/8740222',
  licence: 'Licence Ouverte 2.0 (Etalab)',
  fetchedAt: new Date('2027-01-01T00:00:00Z'),
};

function row(
  overrides: Partial<CommuneWrite> & Pick<CommuneWrite, 'codeInsee'>,
): CommuneWrite {
  return {
    type: 'commune',
    name: 'Exemple',
    slug: `${overrides.codeInsee}-exemple`,
    departmentCode: '01',
    departmentName: 'Ain',
    regionCode: '84',
    regionName: 'Auvergne',
    parentCode: null,
    ...provenance,
    ...overrides,
  };
}

/** Ligne lue en base correspondant à une ligne entrante inchangée. */
function asExisting(
  w: CommuneWrite,
  extra: Partial<ExistingCommune> = {},
): ExistingCommune {
  return {
    codeInsee: w.codeInsee,
    type: w.type,
    name: w.name,
    slug: w.slug,
    departmentCode: w.departmentCode,
    departmentName: w.departmentName,
    regionCode: w.regionCode,
    regionName: w.regionName,
    parentCode: w.parentCode,
    millesime: w.millesime,
    isActive: true,
    ...extra,
  };
}

describe('planCommuneChanges', () => {
  it("insère toutes les lignes quand la table est vide, communes d'abord", () => {
    const incoming = [
      row({
        codeInsee: '01004',
        type: 'commune_deleguee',
        parentCode: '01001',
        slug: '01004-exemple',
      }),
      row({ codeInsee: '01001', slug: '01001-exemple' }),
    ];
    const plan = planCommuneChanges([], incoming);
    expect(plan.inserted).toBe(2);
    expect(plan.upserts.map((r) => r.codeInsee)).toEqual(['01001', '01004']);
    expect(plan.deactivate).toEqual([]);
  });

  it('ne prévoit aucune écriture à la seconde exécution (idempotence)', () => {
    const incoming = [
      row({ codeInsee: '01001' }),
      row({ codeInsee: '01002', slug: '01002-exemple' }),
    ];
    const existing = incoming.map((w) => asExisting(w));
    const plan = planCommuneChanges(existing, incoming);
    expect(plan.upserts).toEqual([]);
    expect(plan.unchanged).toBe(2);
    expect(plan.renames).toEqual([]);
  });

  it('crée une redirection quand le nom change, donc le slug', () => {
    const before = row({
      codeInsee: '01001',
      name: 'Ancien',
      slug: '01001-ancien',
    });
    const after = row({
      codeInsee: '01001',
      name: 'Nouveau',
      slug: '01001-nouveau',
    });
    const plan = planCommuneChanges([asExisting(before)], [after]);
    expect(plan.updated).toBe(1);
    expect(plan.renames).toEqual([
      {
        oldSlug: '01001-ancien',
        codeInsee: '01001',
        type: 'commune',
        newSlug: '01001-nouveau',
      },
    ]);
  });

  it('enchaîne deux changements de nom : chaque passage ajoute sa redirection', () => {
    const a = row({ codeInsee: '01002', name: 'A', slug: '01002-a' });
    const b = row({ codeInsee: '01002', name: 'B', slug: '01002-b' });
    const c = row({ codeInsee: '01002', name: 'C', slug: '01002-c' });
    const first = planCommuneChanges([asExisting(a)], [b]);
    expect(first.renames.map((r) => r.oldSlug)).toEqual(['01002-a']);
    const second = planCommuneChanges([asExisting(b)], [c]);
    expect(second.renames.map((r) => r.oldSlug)).toEqual(['01002-b']);
  });

  it('retour à un ancien nom : le slug redevient courant, la redirection du passage aller reste ajoutée', () => {
    const a = row({ codeInsee: '01003', name: 'A', slug: '01003-a' });
    const b = row({ codeInsee: '01003', name: 'B', slug: '01003-b' });
    const back = planCommuneChanges([asExisting(b)], [a]);
    expect(back.updated).toBe(1);
    expect(back.renames).toEqual([
      {
        oldSlug: '01003-b',
        codeInsee: '01003',
        type: 'commune',
        newSlug: '01003-a',
      },
    ]);
  });

  it("ne crée pas de redirection pour le renommage d'une déléguée (pas de page propre)", () => {
    const commune = row({ codeInsee: '01015', slug: '01015-arboys' });
    const deleguee = row({
      codeInsee: '01015',
      type: 'commune_deleguee',
      parentCode: '01015',
      name: 'Ancien',
      slug: '01015-ancien',
    });
    const renamed = row({
      codeInsee: '01015',
      type: 'commune_deleguee',
      parentCode: '01015',
      name: 'Nouveau',
      slug: '01015-nouveau',
    });
    const plan = planCommuneChanges(
      [asExisting(commune), asExisting(deleguee)],
      [commune, renamed],
    );
    expect(plan.updated).toBe(1);
    expect(plan.renames).toEqual([]);
  });

  it('ne supprime pas une commune absente du millésime : elle est désactivée', () => {
    const gone = row({ codeInsee: '01009', slug: '01009-disparue' });
    const plan = planCommuneChanges([asExisting(gone)], []);
    expect(plan.deactivate).toEqual([{ codeInsee: '01009', type: 'commune' }]);
    expect(plan.upserts).toEqual([]);
  });

  it('ne recrée pas une commune déjà inactive et absente', () => {
    const gone = row({ codeInsee: '01009', slug: '01009-disparue' });
    const plan = planCommuneChanges(
      [asExisting(gone, { isActive: false })],
      [],
    );
    expect(plan.deactivate).toEqual([]);
  });

  it('réactive une commune revenue dans le millésime', () => {
    const back = row({ codeInsee: '01009', slug: '01009-revenue' });
    const plan = planCommuneChanges(
      [asExisting(back, { isActive: false })],
      [back],
    );
    expect(plan.reactivated).toBe(1);
    expect(plan.upserts).toHaveLength(1);
  });

  it('réécrit une ligne quand seul le millésime change', () => {
    const old = row({ codeInsee: '01001', millesime: 2025 });
    const next = row({ codeInsee: '01001', millesime: 2026 });
    const plan = planCommuneChanges([asExisting(old)], [next]);
    expect(plan.updated).toBe(1);
    expect(plan.renames).toEqual([]);
  });

  it('garde une commune et une déléguée qui partagent le même code', () => {
    const commune = row({ codeInsee: '01015', slug: '01015-arboys-en-bugey' });
    const deleguee = row({
      codeInsee: '01015',
      type: 'commune_deleguee',
      parentCode: '01015',
      slug: '01015-arbignieu',
    });
    const plan = planCommuneChanges([asExisting(commune)], [commune, deleguee]);
    expect(plan.inserted).toBe(1);
    expect(plan.unchanged).toBe(1);
    expect(plan.deactivate).toEqual([]);
  });

  it('refuse un code en double dans le millésime', () => {
    expect(() =>
      planCommuneChanges(
        [],
        [row({ codeInsee: '01001' }), row({ codeInsee: '01001' })],
      ),
    ).toThrow(/en double/);
  });
});

describe('toCommuneWrite', () => {
  it('construit le slug à partir du code et du nom NCCENR', () => {
    const out = toCommuneWrite(
      {
        codeInsee: '01004',
        type: 'commune',
        name: 'AMBERIEU EN BUGEY FICTIF',
        slugName: 'Ambérieu-en-Bugey',
        departmentCode: '01',
        departmentName: 'Ain',
        regionCode: '84',
        regionName: 'Auvergne',
        parentCode: null,
      },
      provenance,
    );
    expect(out.slug).toBe('01004-amberieu-en-bugey');
    expect(out.name).toBe('AMBERIEU EN BUGEY FICTIF');
  });
});
