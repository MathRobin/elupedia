/**
 * Tests des rattachements de la fiche élu (#646) : commune présente et active,
 * département par commune ou par libellé, cas sans lien (arrondissement,
 * Alsace, Français de l'étranger, commune absente). Codes et noms fictifs
 * ou publics du COG.
 */
import { describe, it, expect } from 'vitest';
import type { getDb } from './db.js';
import {
  choisirCommune,
  codesCommunesFiche,
  loadCommunesPourFiche,
  rattachementsFiche,
  type CommuneFiche,
  type RattachementMandat,
} from './fiche-rattachements.js';

const communes = new Map<string, CommuneFiche>([
  [
    '33063',
    {
      codeInsee: '33063',
      name: 'Bordeaux',
      slug: '33063-bordeaux',
      departmentCode: '33',
    },
  ],
  [
    '2A004',
    {
      codeInsee: '2A004',
      name: 'Ajaccio',
      slug: '2A004-ajaccio',
      departmentCode: '2A',
    },
  ],
]);

const mandat = (over: Partial<RattachementMandat>): RattachementMandat => ({
  type: 'maire',
  communeCode: null,
  department: null,
  endDate: null,
  ...over,
});

describe('rattachementsFiche : commune', () => {
  it('lie le maire à sa commune et au département de la commune', () => {
    const r = rattachementsFiche([mandat({ communeCode: '33063' })], communes);
    expect(r.commune).toEqual({
      name: 'Bordeaux',
      href: '/commune/33063-bordeaux',
    });
    expect(r.departement).toEqual({
      name: 'Gironde',
      href: '/departement/33-gironde',
    });
  });

  it('préfère le mandat en cours, puis le rôle le plus élevé', () => {
    const choisie = choisirCommune(
      [
        mandat({ type: 'maire', communeCode: '2A004', endDate: '2020-03-01' }),
        mandat({
          type: 'conseiller_municipal',
          communeCode: '33063',
          endDate: null,
        }),
      ],
      communes,
    );
    expect(choisie?.codeInsee).toBe('33063');
  });

  it('ne lie rien si la commune n’a pas de ligne dans le référentiel (table vide)', () => {
    const r = rattachementsFiche([mandat({ communeCode: '33063' })], new Map());
    expect(r.commune).toBeNull();
    expect(r.departement).toBeNull();
  });

  it('ignore les conseillers d’arrondissement et les communautaires', () => {
    const r = rattachementsFiche(
      [
        mandat({ type: 'conseiller_arrondissement', communeCode: '33063' }),
        mandat({ type: 'conseiller_communautaire', communeCode: '33063' }),
      ],
      communes,
    );
    expect(r.commune).toBeNull();
  });

  it('les codes des mandats communaux sont lus en une liste sans doublon', () => {
    expect(
      codesCommunesFiche([
        mandat({ communeCode: '33063' }),
        mandat({ type: 'adjoint_maire', communeCode: '33063' }),
        mandat({ type: 'conseiller_departemental', communeCode: '2A004' }),
      ]),
    ).toEqual(['33063']);
  });
});

describe('rattachementsFiche : département seul', () => {
  it('lie le député à son département par le libellé du mandat', () => {
    const r = rattachementsFiche(
      [mandat({ type: 'depute', department: 'Pas-De-Calais' })],
      new Map(),
    );
    expect(r.commune).toBeNull();
    expect(r.departement).toEqual({
      name: 'Pas-de-Calais',
      href: '/departement/62-pas-de-calais',
    });
  });

  it('lie le conseiller départemental de Corse-du-Sud à la page 2A', () => {
    const r = rattachementsFiche(
      [
        mandat({
          type: 'conseiller_departemental',
          department: 'Corse-du-Sud',
        }),
      ],
      new Map(),
    );
    expect(r.departement?.href).toBe('/departement/2A-corse-du-sud');
  });

  it('ne lie rien pour un libellé sans page (Alsace, Français de l’étranger)', () => {
    expect(
      rattachementsFiche(
        [
          mandat({
            type: 'conseiller_departemental',
            department: "Collectivité Européenne d'Alsace",
          }),
        ],
        new Map(),
      ).departement,
    ).toBeNull();
    expect(
      rattachementsFiche(
        [
          mandat({
            type: 'senateur',
            department: 'Français établis hors de France',
          }),
        ],
        new Map(),
      ).departement,
    ).toBeNull();
  });

  it('préfère un mandat en cours à un mandat terminé', () => {
    const r = rattachementsFiche(
      [
        mandat({
          type: 'depute',
          department: 'Gironde',
          endDate: '2017-06-01',
        }),
        mandat({ type: 'senateur', department: 'Nord', endDate: null }),
      ],
      new Map(),
    );
    expect(r.departement?.href).toBe('/departement/59-nord');
  });

  it('ne lie rien sans mandat de parlementaire ou de conseiller départemental', () => {
    expect(
      rattachementsFiche(
        [mandat({ type: 'membre_afe', department: 'Gironde' })],
        new Map(),
      ).departement,
    ).toBeNull();
  });
});

/** Faux client `db.execute` : renvoie les lignes données, ou lève l'erreur. */
function fauxDb(resultat: unknown): ReturnType<typeof getDb> {
  return {
    execute: async () => {
      if (resultat instanceof Error) throw resultat;
      return resultat;
    },
  } as unknown as ReturnType<typeof getDb>;
}

describe('loadCommunesPourFiche : table communes', () => {
  it('table vide : présente faux, aucune commune', async () => {
    const lu = await loadCommunesPourFiche(
      ['33063'],
      fauxDb({ rows: [{ presente: false, codeInsee: null }] }),
    );
    expect(lu.presente).toBe(false);
    expect(lu.communes.size).toBe(0);
  });

  it('table non vide sans correspondance : présente vrai, pas de commune', async () => {
    const lu = await loadCommunesPourFiche(
      [],
      fauxDb({ rows: [{ presente: true, codeInsee: null }] }),
    );
    expect(lu.presente).toBe(true);
    expect(lu.communes.size).toBe(0);
  });

  it('lit les communes trouvées par code INSEE', async () => {
    const lu = await loadCommunesPourFiche(
      ['33063'],
      fauxDb([
        {
          presente: true,
          codeInsee: '33063',
          name: 'Bordeaux',
          slug: '33063-bordeaux',
          departmentCode: '33',
        },
      ]),
    );
    expect(lu.presente).toBe(true);
    expect(lu.communes.get('33063')?.slug).toBe('33063-bordeaux');
  });

  it('table absente (42P01) : présente faux, sans erreur', async () => {
    const erreur = Object.assign(
      new Error('relation "communes" does not exist'),
      {
        code: '42P01',
      },
    );
    const lu = await loadCommunesPourFiche(['33063'], fauxDb(erreur));
    expect(lu.presente).toBe(false);
    expect(lu.communes.size).toBe(0);
  });
});
