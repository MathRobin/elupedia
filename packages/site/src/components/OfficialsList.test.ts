/**
 * Tests d'OfficialsList : `readFiltersFromUrl` (lecture des filtres de
 * l'annuaire des élus depuis la query string ; `window` est simulé avec
 * `vi.stubGlobal`, sans `window` la fonction répond comme au SSR), puis la
 * logique de filtrage et de comptage par élu (#501) : `filterOfficials` et
 * `countByTypeFilter`, sur des élus à un ou plusieurs mandats.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  DEFAULT_FILTERS,
  countByTypeFilter,
  filterOfficials,
  readFiltersFromUrl,
} from './OfficialsList';
import type {
  DirectoryMandate,
  DirectoryOfficial,
} from '../lib/officials-directory';

describe('readFiltersFromUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns no filters when there is no window (SSR)', () => {
    expect(readFiltersFromUrl()).toEqual({ filters: {} });
  });

  it('parses a single mandate type filter from the URL', () => {
    vi.stubGlobal('window', { location: { search: '?type=senateur' } });

    const { filters } = readFiltersFromUrl();

    expect(filters.senateur).toBe(true);
    expect(filters.depute).toBe(false);
    expect(filters.maire).toBe(false);
  });

  it('reads the communautaire and government types', () => {
    vi.stubGlobal('window', {
      location: {
        search: '?type=eurodepute,ministre,conseiller_communautaire',
      },
    });

    const { filters } = readFiltersFromUrl();

    expect(filters.eurodepute).toBe(true);
    expect(filters.conseillerCommunautaire).toBe(true);
    expect(filters.gouvernement).toBe(true);
    expect(filters.maire).toBe(false);
  });

  it('marks the government group off when none of its types is listed', () => {
    vi.stubGlobal('window', { location: { search: '?type=eurodepute' } });

    const { filters } = readFiltersFromUrl();

    expect(filters.gouvernement).toBe(false);
    expect(filters.conseillerCommunautaire).toBe(false);
  });

  it('parses search, department, group, sort and page together', () => {
    vi.stubGlobal('window', {
      location: {
        search: '?q=dupont&dep=75&groupe=RE&tri=department&page=3',
      },
    });

    const { filters, page } = readFiltersFromUrl();

    expect(filters.search).toBe('dupont');
    expect(filters.department).toBe('75');
    expect(filters.group).toBe('RE');
    expect(filters.sort).toBe('department');
    expect(page).toBe(3);
  });
});

function mandate(overrides: Partial<DirectoryMandate>): DirectoryMandate {
  return {
    mandateType: 'maire',
    district: null,
    department: null,
    politicalGroup: null,
    active: true,
    ...overrides,
  };
}

function official(
  id: string,
  lastName: string,
  mandates: DirectoryMandate[],
): DirectoryOfficial {
  return {
    id,
    slug: id,
    firstName: 'Prénom',
    lastName,
    photoUrl: null,
    isFemale: false,
    mandates,
  };
}

// Les deux cas du ticket #501 : maire + conseiller communautaire, ministre + député.
const raynal = official('raynal', 'Raynal', [
  mandate({ mandateType: 'maire', district: 'Pessac', department: 'Gironde' }),
  mandate({
    mandateType: 'conseiller_communautaire',
    district: 'Metropole Bordeaux Metropole',
    department: 'Gironde',
  }),
]);
const gernigon = official('gernigon', 'Gernigon', [
  mandate({
    mandateType: 'depute',
    district: '1e circonscription',
    department: 'Maine-et-Loire',
    politicalGroup: 'Horizons & Indépendants',
  }),
  mandate({ mandateType: 'ministre', district: 'Ministère du travail' }),
]);
const dupont = official('dupont', 'Dupont', [
  mandate({ mandateType: 'senateur', department: 'Ain', politicalGroup: 'LR' }),
]);
const ancien = official('ancien', 'Ancien', [
  mandate({ mandateType: 'depute', department: 'Var', active: false }),
]);
const all = [raynal, gernigon, dupont, ancien];

describe('filterOfficials', () => {
  it('returns one result per official, whatever the number of mandates', () => {
    const result = filterOfficials(all, DEFAULT_FILTERS);

    expect(result.map((o) => o.id)).toEqual(['raynal', 'gernigon', 'dupont']);
    expect(result[0].mandates).toHaveLength(2);
  });

  it('finds an official with several mandates by searching their name, once', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      search: 'raynal',
    });

    expect(result.map((o) => o.id)).toEqual(['raynal']);
  });

  it('finds an official through the territory of any of their mandates', () => {
    const filters = { ...DEFAULT_FILTERS, search: 'bordeaux' };

    expect(filterOfficials(all, filters).map((o) => o.id)).toEqual(['raynal']);
  });

  it('finds a multi-mandate official when ticking any one of their types', () => {
    const onlyCommunautaire = {
      ...DEFAULT_FILTERS,
      maire: false,
      depute: false,
      senateur: false,
      gouvernement: false,
    };
    const result = filterOfficials(all, onlyCommunautaire);

    expect(result.map((o) => o.id)).toEqual(['raynal']);
    // Tous les mandats en cours restent visibles sur la carte.
    expect(result[0].mandates.map((m) => m.mandateType)).toEqual([
      'maire',
      'conseiller_communautaire',
    ]);
  });

  it('finds a minister-deputy through the government type alone', () => {
    const onlyGovernment = {
      ...DEFAULT_FILTERS,
      depute: false,
      senateur: false,
      maire: false,
      conseillerCommunautaire: false,
    };

    expect(filterOfficials(all, onlyGovernment).map((o) => o.id)).toEqual([
      'gernigon',
    ]);
  });

  it('drops an official when every type of their mandates is unticked', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      maire: false,
      conseillerCommunautaire: false,
    });

    expect(result.map((o) => o.id)).toEqual(['gernigon', 'dupont']);
  });

  it('applies the department filter on a mandate of the official', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      department: 'Gironde',
    });

    expect(result.map((o) => o.id)).toEqual(['raynal']);
  });

  it('applies the group filter on a mandate of the official', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      group: 'Horizons & Indépendants',
    });

    expect(result.map((o) => o.id)).toEqual(['gernigon']);
  });

  it('hides ended mandates and officials without ongoing mandate by default', () => {
    expect(
      filterOfficials(all, DEFAULT_FILTERS).map((o) => o.id),
    ).not.toContain('ancien');
  });

  it('shows ended mandates when « mandat en cours uniquement » is unticked', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      mandatActif: false,
    });

    expect(result.map((o) => o.id)).toEqual([
      'raynal',
      'gernigon',
      'dupont',
      'ancien',
    ]);
  });

  it('keeps only the ongoing mandates on the card when the filter is ticked', () => {
    const exDepute = official('mixte', 'Mixte', [
      mandate({ mandateType: 'maire', district: 'Ville' }),
      mandate({ mandateType: 'depute', active: false }),
    ]);

    const [result] = filterOfficials([exDepute], DEFAULT_FILTERS);

    expect(result.mandates.map((m) => m.mandateType)).toEqual(['maire']);
  });

  it('sorts by department using the first mandate that has one', () => {
    const result = filterOfficials(all, {
      ...DEFAULT_FILTERS,
      sort: 'department',
    });

    // Ain (Dupont), Gironde (Raynal), Maine-et-Loire (Gernigon).
    expect(result.map((o) => o.id)).toEqual(['dupont', 'raynal', 'gernigon']);
  });
});

describe('countByTypeFilter', () => {
  it('counts officials, once per type box, not mandates', () => {
    const counts = countByTypeFilter(all);

    expect(counts.maire).toBe(1);
    expect(counts.conseillerCommunautaire).toBe(1);
    expect(counts.depute).toBe(2);
    expect(counts.senateur).toBe(1);
    expect(counts.gouvernement).toBe(1);
  });

  it('counts only ongoing mandates with « mandat en cours uniquement »', () => {
    const counts = countByTypeFilter(all, true);

    // L'ancien député (mandat terminé) n'est plus compté.
    expect(counts.depute).toBe(1);
    expect(counts.depute).toBe(
      filterOfficials(all, {
        ...DEFAULT_FILTERS,
        senateur: false,
        maire: false,
        conseillerCommunautaire: false,
        gouvernement: false,
      }).length,
    );
  });

  it('counts an official once in the government box even with two government mandates', () => {
    const duo = official('duo', 'Duo', [
      mandate({ mandateType: 'ministre' }),
      mandate({ mandateType: 'secretaire_etat' }),
    ]);

    expect(countByTypeFilter([duo]).gouvernement).toBe(1);
  });

  it('is consistent with the filter: ticking a type alone returns as many officials as its counter (all mandates counted)', () => {
    const everyone = { ...DEFAULT_FILTERS, mandatActif: false };
    const onlyDeputes = {
      ...everyone,
      senateur: false,
      maire: false,
      conseillerCommunautaire: false,
      gouvernement: false,
    };

    expect(filterOfficials(all, onlyDeputes)).toHaveLength(
      countByTypeFilter(all).depute,
    );
  });
});
