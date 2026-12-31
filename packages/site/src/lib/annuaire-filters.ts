/**
 * Filtres de l'annuaire des élus (/elus) : lecture de la query string, écriture
 * vers la query string, pagination par curseur keyset (#572).
 *
 * Partagé par le serveur (`lib/annuaire-elus.ts`, page SSR et endpoint
 * `/api/annuaire-elus`) et par le composant `components/OfficialsList.tsx`
 * (qui réécrit l'URL et interroge l'API). Pur : aucune dépendance au DOM ni à
 * la base, testable seul (`annuaire-filters.test.ts`).
 *
 * Query string (inchangée depuis l'annuaire statique) : `q`, `type` (liste
 * séparée par des virgules), `actif=0`, `photo`, `dep`, `groupe`, `tri`. La
 * pagination passe de `page=N` à `apres=<curseur>` (#572) : un numéro de page
 * exigerait un OFFSET sur 530 000 élus. `page` est ignoré.
 *
 * Pièges :
 * - Les types de mandat absents de `?type=` sont exclus ; sans `type`, tous
 *   sont cochés. Un type sans case (`charge_de_mission`, `conseiller_municipal`…)
 *   passe quand toutes les cases sont cochées ; dès qu'une case est décochée,
 *   il est exclu (`KEYLESS_MANDATE_TYPES`), comme l'URL le lit.
 * - Un curseur mal formé est ignoré (première page), jamais une erreur.
 * - Chaque élu de la page porte `indexable` (#728, `AnnuaireOfficial`) : la liste
 *   par défaut n'en renvoie que de vrais, le JSON-LD aussi.
 */
import type { DirectoryOfficial } from './officials-directory.js';

import { SEARCH_MIN_LENGTH } from './search-constants.js';

/** Cartes par page. */
export const PAGE_SIZE = 30;

/** Types regroupés sous « Membres du gouvernement » (un seul booléen). */
export const GOVERNMENT_TYPES: readonly string[] = [
  'ministre',
  'secretaire_etat',
  'premier_ministre',
];

export type Filters = {
  search: string;
  depute: boolean;
  senateur: boolean;
  maire: boolean;
  eurodepute: boolean;
  conseillerDepartemental: boolean;
  conseillerRegional: boolean;
  conseillerArrondissement: boolean;
  membreAssembleeStatutParticulier: boolean;
  conseillerFrancaisEtranger: boolean;
  membreAfe: boolean;
  conseillerCommunautaire: boolean;
  /** Adjoints au maire (`adjoint_maire`, #562). */
  adjointMaire: boolean;
  /** Conseillers municipaux (`conseiller_municipal`, #562). */
  conseillerMunicipal: boolean;
  /** Ministre, secrétaire d'État et premier ministre (`GOVERNMENT_TYPES`). */
  gouvernement: boolean;
  /** Ne montrer que les mandats en cours. */
  mandatActif: boolean;
  /** Filtre masqué dans l'UI (`hidden`) mais encore lisible via `?photo=`. */
  photoFilter: '' | 'with' | 'without';
  department: string;
  group: string;
  /** `name` : nom A-Z ; `department` : département du premier mandat retenu. */
  sort: 'name' | 'department';
};

export const DEFAULT_FILTERS: Filters = {
  search: '',
  depute: true,
  senateur: true,
  maire: true,
  eurodepute: true,
  conseillerDepartemental: true,
  conseillerRegional: true,
  conseillerArrondissement: true,
  membreAssembleeStatutParticulier: true,
  conseillerFrancaisEtranger: true,
  membreAfe: true,
  conseillerCommunautaire: true,
  adjointMaire: true,
  conseillerMunicipal: true,
  gouvernement: true,
  mandatActif: true,
  photoFilter: '',
  department: '',
  group: '',
  sort: 'name',
};

export type MandateTypeFilterKey =
  | 'depute'
  | 'senateur'
  | 'maire'
  | 'eurodepute'
  | 'conseillerDepartemental'
  | 'conseillerRegional'
  | 'conseillerArrondissement'
  | 'membreAssembleeStatutParticulier'
  | 'conseillerFrancaisEtranger'
  | 'membreAfe'
  | 'conseillerCommunautaire'
  | 'adjointMaire'
  | 'conseillerMunicipal'
  | 'gouvernement';

/**
 * Case qui commande chaque type de mandat. Un type absent (`charge_de_mission`,
 * `conseiller_municipal`…) n'a pas de case : il passe toujours le filtre.
 */
export const TYPE_FILTER_KEY: Record<string, MandateTypeFilterKey> = {
  depute: 'depute',
  senateur: 'senateur',
  maire: 'maire',
  eurodepute: 'eurodepute',
  conseiller_departemental: 'conseillerDepartemental',
  conseiller_regional: 'conseillerRegional',
  conseiller_arrondissement: 'conseillerArrondissement',
  membre_assemblee_statut_particulier: 'membreAssembleeStatutParticulier',
  conseiller_francais_etranger: 'conseillerFrancaisEtranger',
  membre_afe: 'membreAfe',
  conseiller_communautaire: 'conseillerCommunautaire',
  adjoint_maire: 'adjointMaire',
  conseiller_municipal: 'conseillerMunicipal',
  ministre: 'gouvernement',
  secretaire_etat: 'gouvernement',
  premier_ministre: 'gouvernement',
};

/** Clé de case → types de mandat qu'elle commande (inverse de `TYPE_FILTER_KEY`). */
const TYPES_BY_FILTER_KEY: Record<MandateTypeFilterKey, string[]> = {
  depute: [],
  senateur: [],
  maire: [],
  eurodepute: [],
  conseillerDepartemental: [],
  conseillerRegional: [],
  conseillerArrondissement: [],
  membreAssembleeStatutParticulier: [],
  conseillerFrancaisEtranger: [],
  membreAfe: [],
  conseillerCommunautaire: [],
  adjointMaire: [],
  conseillerMunicipal: [],
  gouvernement: [],
};
for (const [type, key] of Object.entries(TYPE_FILTER_KEY)) {
  TYPES_BY_FILTER_KEY[key].push(type);
}

/**
 * Types de mandat sans case dans l'interface. Quand un filtre de type est actif
 * (au moins une case décochée, donc `?type=` présent), ils sont exclus aussi :
 * l'URL ne les liste jamais, donc un filtre `?type=adjoint_maire` ne doit pas
 * ramener les élus qui n'ont que ces mandats (#584, revue).
 */
export const KEYLESS_MANDATE_TYPES: readonly string[] = [
  'charge_de_mission',
  'president',
];

/** Types de mandat dont la case est décochée : exclus par la requête. */
export function excludedMandateTypes(filters: Filters): string[] {
  const keyed = (Object.keys(TYPES_BY_FILTER_KEY) as MandateTypeFilterKey[])
    .filter((key) => !filters[key])
    .flatMap((key) => TYPES_BY_FILTER_KEY[key]);
  return isAnyMandateTypeUnchecked(filters)
    ? [...keyed, ...KEYLESS_MANDATE_TYPES]
    : keyed;
}

/** Vrai si au moins une case de type de mandat est décochée. */
export function isAnyMandateTypeUnchecked(filters: Filters): boolean {
  return (Object.keys(TYPES_BY_FILTER_KEY) as MandateTypeFilterKey[]).some(
    (key) => !filters[key],
  );
}

/**
 * Filtres depuis une query string. Les clés absentes gardent la valeur par
 * défaut (`DEFAULT_FILTERS`) ; seules les clés présentes sont renvoyées.
 */
export function parseAnnuaireParams(params: URLSearchParams): Partial<Filters> {
  const filters: Partial<Filters> = {};
  if (params.has('q')) filters.search = params.get('q')!;
  if (params.has('type')) {
    const types = new Set(params.get('type')!.split(','));
    filters.depute = types.has('depute');
    filters.senateur = types.has('senateur');
    filters.maire = types.has('maire');
    filters.eurodepute = types.has('eurodepute');
    filters.conseillerDepartemental = types.has('conseiller_departemental');
    filters.conseillerRegional = types.has('conseiller_regional');
    filters.conseillerArrondissement = types.has('conseiller_arrondissement');
    filters.membreAssembleeStatutParticulier = types.has(
      'membre_assemblee_statut_particulier',
    );
    filters.conseillerFrancaisEtranger = types.has(
      'conseiller_francais_etranger',
    );
    filters.membreAfe = types.has('membre_afe');
    filters.conseillerCommunautaire = types.has('conseiller_communautaire');
    filters.adjointMaire = types.has('adjoint_maire');
    filters.conseillerMunicipal = types.has('conseiller_municipal');
    filters.gouvernement = GOVERNMENT_TYPES.some((t) => types.has(t));
  }
  if (params.has('actif')) filters.mandatActif = params.get('actif') !== '0';
  const photoParam = params.get('photo');
  if (photoParam === 'with' || photoParam === 'without')
    filters.photoFilter = photoParam;
  if (params.has('dep')) filters.department = params.get('dep')!;
  if (params.has('groupe')) filters.group = params.get('groupe')!;
  const tri = params.get('tri');
  if (tri === 'name' || tri === 'department') filters.sort = tri;
  return filters;
}

/** Query string des filtres non par défaut, sans `apres`. */
export function filtersToParams(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.search) params.set('q', filters.search);
  const activeTypes = [
    filters.depute && 'depute',
    filters.senateur && 'senateur',
    filters.maire && 'maire',
    filters.eurodepute && 'eurodepute',
    filters.conseillerDepartemental && 'conseiller_departemental',
    filters.conseillerRegional && 'conseiller_regional',
    filters.conseillerArrondissement && 'conseiller_arrondissement',
    filters.membreAssembleeStatutParticulier &&
      'membre_assemblee_statut_particulier',
    filters.conseillerFrancaisEtranger && 'conseiller_francais_etranger',
    filters.membreAfe && 'membre_afe',
    filters.conseillerCommunautaire && 'conseiller_communautaire',
    filters.adjointMaire && 'adjoint_maire',
    filters.conseillerMunicipal && 'conseiller_municipal',
    ...(filters.gouvernement ? GOVERNMENT_TYPES : []),
  ].filter(Boolean) as string[];
  if (activeTypes.length > 0 && isAnyMandateTypeUnchecked(filters)) {
    params.set('type', activeTypes.join(','));
  }
  if (!filters.mandatActif) params.set('actif', '0');
  if (filters.photoFilter) params.set('photo', filters.photoFilter);
  if (filters.department) params.set('dep', filters.department);
  if (filters.group) params.set('groupe', filters.group);
  if (filters.sort !== 'name') params.set('tri', filters.sort);
  return params;
}

/** Valeurs de tri du curseur : nom (2 ou 3 clés) et département d'abord. */
export type AnnuaireCursor = {
  /** Département du premier mandat retenu (tri `department` seulement). */
  department?: string;
  lastName: string;
  firstName: string;
  /** UUID de l'élu : départage les homonymes, rend la clé unique. */
  id: string;
};

/** Curseur opaque (base64url de JSON) pour le paramètre `apres`. */
export function encodeCursor(cursor: AnnuaireCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** Lit un curseur ; `null` si absent ou mal formé (on repart de la première page). */
export function decodeCursor(
  raw: string | null | undefined,
): AnnuaireCursor | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(raw, 'base64url').toString('utf8'),
    );
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as AnnuaireCursor).lastName === 'string' &&
      typeof (parsed as AnnuaireCursor).firstName === 'string' &&
      typeof (parsed as AnnuaireCursor).id === 'string' &&
      /^[0-9a-f-]{36}$/i.test((parsed as AnnuaireCursor).id)
    ) {
      return parsed as AnnuaireCursor;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Élu d'une page de l'annuaire (#728) : `DirectoryOfficial` plus `indexable`,
 * vrai si la fiche est proposée aux moteurs de recherche (règle de
 * `isIndexableOfficial`). Dans la liste par défaut, seuls des vrais.
 */
export type AnnuaireOfficial = DirectoryOfficial & { indexable: boolean };

/** Réponse de l'annuaire : page, compteurs et listes de filtres. */
export type AnnuairePayload = {
  officials: AnnuaireOfficial[];
  /** Nombre d'élus qui passent les filtres (toutes pages). */
  total: number;
  /** Élus ayant au moins un mandat du type, par case (compteurs de la colonne de filtres). */
  counts: Record<MandateTypeFilterKey, number>;
  groups: string[];
  departments: string[];
  /** Curseur de la page suivante, `null` sur la dernière page. */
  nextCursor: string | null;
};

/**
 * Nombre de filtres actifs affiché dans « Filtres (n) » ; les types de
 * mandat comptent pour un seul filtre.
 */
export function countActiveFilters(filters: Filters): number {
  return (
    (filters.search ? 1 : 0) +
    (isAnyMandateTypeUnchecked(filters) ? 1 : 0) +
    (!filters.mandatActif ? 1 : 0) +
    (filters.photoFilter ? 1 : 0) +
    (filters.department ? 1 : 0) +
    (filters.group ? 1 : 0)
  );
}

/**
 * Vrai si la recherche est trop courte pour filtrer (saisie vide exclue) :
 * sous `SEARCH_MIN_LENGTH` caractères, le filtre `q` est ignoré (serveur et
 * interface), comme la recherche de l'accueil (#571) : limite l'abus de
 * requêtes à 1 ou 2 lettres.
 */
export function isShortSearch(search: string): boolean {
  const length = search.trim().length;
  return length > 0 && length < SEARCH_MIN_LENGTH;
}

/** Recherche effective : vide si trop courte. */
export function effectiveSearch(search: string): string {
  const trimmed = search.trim();
  return trimmed.length >= SEARCH_MIN_LENGTH ? trimmed : '';
}
