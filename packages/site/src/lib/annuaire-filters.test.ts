/**
 * Tests de lib/annuaire-filters.ts : lecture et écriture de la query string
 * de l'annuaire (/elus), curseur de pagination, cases de type de mandat.
 * Pur, sans base. Le SQL des filtres est couvert par lib/annuaire-elus.test.ts.
 */
import { describe, it, expect } from 'vitest';
import {
  DEFAULT_FILTERS,
  countActiveFilters,
  decodeCursor,
  encodeCursor,
  excludedMandateTypes,
  filtersToParams,
  parseAnnuaireParams,
  type Filters,
} from './annuaire-filters.js';

const ID = '0f1e2d3c-4b5a-4968-8778-6a5b4c3d2e1f';

describe('parseAnnuaireParams', () => {
  it('renvoie un objet vide sans paramètre (tout par défaut)', () => {
    expect(parseAnnuaireParams(new URLSearchParams(''))).toEqual({});
  });

  it('lit une liste de types : les types absents sont décochés', () => {
    const f = parseAnnuaireParams(new URLSearchParams('type=depute,maire'));
    expect(f.depute).toBe(true);
    expect(f.maire).toBe(true);
    expect(f.senateur).toBe(false);
    expect(f.gouvernement).toBe(false);
  });

  it('lit les types regroupés du gouvernement', () => {
    const f = parseAnnuaireParams(new URLSearchParams('type=secretaire_etat'));
    expect(f.gouvernement).toBe(true);
  });

  it('lit actif, photo, dep, groupe, tri ; ignore un tri ou une photo inconnus', () => {
    const f = parseAnnuaireParams(
      new URLSearchParams(
        'actif=0&photo=with&dep=75&groupe=LFI&tri=department',
      ),
    );
    expect(f).toMatchObject({
      mandatActif: false,
      photoFilter: 'with',
      department: '75',
      group: 'LFI',
      sort: 'department',
    });
    const g = parseAnnuaireParams(new URLSearchParams('photo=x&tri=nimporte'));
    expect(g.photoFilter).toBeUndefined();
    expect(g.sort).toBeUndefined();
  });

  it('ignore le paramètre page (pagination par curseur)', () => {
    expect(parseAnnuaireParams(new URLSearchParams('page=3'))).toEqual({});
  });
});

describe('filtersToParams', () => {
  it('ne produit aucun paramètre pour les filtres par défaut', () => {
    expect(filtersToParams(DEFAULT_FILTERS).toString()).toBe('');
  });

  it('est l’inverse de parseAnnuaireParams pour les filtres non par défaut', () => {
    const filters: Filters = {
      ...DEFAULT_FILTERS,
      search: 'dupont',
      depute: true,
      maire: false,
      senateur: false,
      eurodepute: false,
      conseillerDepartemental: false,
      conseillerRegional: false,
      conseillerArrondissement: false,
      membreAssembleeStatutParticulier: false,
      conseillerFrancaisEtranger: false,
      membreAfe: false,
      conseillerCommunautaire: false,
      gouvernement: false,
      mandatActif: false,
      department: '33',
      sort: 'department',
    };
    const back = {
      ...DEFAULT_FILTERS,
      ...parseAnnuaireParams(filtersToParams(filters)),
    };
    expect(back).toEqual(filters);
  });

  it('n’écrit pas type quand toutes les cases sont cochées', () => {
    expect(filtersToParams(DEFAULT_FILTERS).has('type')).toBe(false);
  });
});

describe('excludedMandateTypes', () => {
  it('ne liste rien par défaut', () => {
    expect(excludedMandateTypes(DEFAULT_FILTERS)).toEqual([]);
  });

  it('liste tous les types d’une case décochée (gouvernement = trois types)', () => {
    const excluded = excludedMandateTypes({
      ...DEFAULT_FILTERS,
      gouvernement: false,
    });
    expect(excluded.sort()).toEqual([
      'charge_de_mission',
      'ministre',
      'premier_ministre',
      'president',
      'secretaire_etat',
    ]);
  });

  it('exclut aussi les types sans case dès qu’une case est décochée', () => {
    const excluded = excludedMandateTypes({
      ...DEFAULT_FILTERS,
      depute: false,
    });
    expect(excluded).toEqual(['depute', 'charge_de_mission', 'president']);
  });

  it('ne liste aucun type quand toutes les cases sont cochées', () => {
    expect(excludedMandateTypes(DEFAULT_FILTERS)).toEqual([]);
  });
});

describe('countActiveFilters', () => {
  it('compte les filtres non par défaut, les types pour un seul', () => {
    expect(countActiveFilters(DEFAULT_FILTERS)).toBe(0);
    expect(
      countActiveFilters({
        ...DEFAULT_FILTERS,
        search: 'a',
        depute: false,
        department: '75',
      }),
    ).toBe(3);
  });
});

describe('curseur de pagination', () => {
  it('aller-retour encodage / décodage (nom)', () => {
    const cursor = { lastName: 'Dupont', firstName: 'Jean', id: ID };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('aller-retour avec le département (tri par département)', () => {
    const cursor = {
      department: '33',
      lastName: 'Dupont',
      firstName: 'Jean',
      id: ID,
    };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('ignore un curseur absent ou mal formé (première page)', () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor('pas-du-base64-json')).toBeNull();
    expect(
      decodeCursor(Buffer.from('{"lastName":1}').toString('base64url')),
    ).toBeNull();
  });

  it('refuse un identifiant qui n’est pas un UUID', () => {
    const bad = encodeCursor({ lastName: 'A', firstName: 'B', id: "'; drop" });
    expect(decodeCursor(bad)).toBeNull();
  });
});

describe('filtre adjoint au maire (#562)', () => {
  it('lit adjoint_maire dans ?type= et le réécrit', () => {
    const filters = {
      ...DEFAULT_FILTERS,
      ...parseAnnuaireParams(new URLSearchParams('type=adjoint_maire')),
    };
    expect(filters.adjointMaire).toBe(true);
    expect(filters.depute).toBe(false);
    expect(filtersToParams(filters).get('type')).toBe('adjoint_maire');
  });

  it('décochée : adjoint_maire est exclu, mais pas les conseillers', () => {
    const filters = { ...DEFAULT_FILTERS, adjointMaire: false };
    expect(excludedMandateTypes(filters)).toContain('adjoint_maire');
    expect(excludedMandateTypes(filters)).not.toContain('conseiller_municipal');
  });

  it('seule la case adjoint cochée : conseiller_municipal et maire sont exclus (#584)', () => {
    const only = {
      ...DEFAULT_FILTERS,
      depute: false,
      senateur: false,
      maire: false,
      eurodepute: false,
      conseillerDepartemental: false,
      conseillerRegional: false,
      conseillerArrondissement: false,
      membreAssembleeStatutParticulier: false,
      conseillerFrancaisEtranger: false,
      membreAfe: false,
      conseillerCommunautaire: false,
      conseillerMunicipal: false,
      gouvernement: false,
    };
    const excluded = excludedMandateTypes({ ...only, adjointMaire: true });
    expect(excluded).toContain('conseiller_municipal');
    expect(excluded).toContain('maire');
    expect(excluded).not.toContain('adjoint_maire');
  });

  it('la case conseiller municipal est lue et écrite dans ?type=', () => {
    const filters = {
      ...DEFAULT_FILTERS,
      ...parseAnnuaireParams(new URLSearchParams('type=conseiller_municipal')),
    };
    expect(filters.conseillerMunicipal).toBe(true);
    expect(filters.maire).toBe(false);
    expect(filtersToParams(filters).get('type')).toBe('conseiller_municipal');
  });
});
