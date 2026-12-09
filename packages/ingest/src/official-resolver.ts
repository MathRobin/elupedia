/**
 * Rapprochement d'un nom de personne (et de son territoire) avec les fiches
 * `officials`, pour les sources qui ne fournissent ni identifiant ni date de
 * naissance : parrainages présidentiels, signatures RIP, candidats aux
 * élections. Fonctions pures, testées sans base ; l'index est construit une
 * fois par run par reconcile-elections.ts.
 *
 * Règles, dans l'ordre (la décision porte sa provenance dans `rule`, pour que
 * le dry-run de la réconciliation dise par quelle règle chaque ligne est
 * tombée) :
 * 1. fiches de même nom et prénom (clé normalizePersonName : casse, accents,
 *    tirets et espaces ignorés) ; à défaut, même nom et même premier prénom
 *    (« Jean Pierre » dans la source, « Jean » sur la fiche) ;
 * 2. aucune fiche → `no_match` : rien à rattacher (ex. maire de 2017 qui n'est
 *    plus en fonction, donc absent du RNE) ;
 * 3. une seule fiche dont un mandat porte la circonscription indiquée
 *    (commune, région, circonscription consulaire) → elle. Signal le plus
 *    spécifique : il tranche même entre cinq homonymes ;
 * 4. une seule fiche dont un mandat est dans le département indiqué → elle,
 *    les libellés de DEPARTMENT_ALIASES étant tenus pour équivalents ;
 * 5. circonscription fournie, toutes les fiches homonymes en ont une de
 *    connue, et aucune ne correspond → `no_match` : le nom coïncide mais le
 *    territoire non, c'est une autre personne. Vient après les règles 3 et 4
 *    pour qu'un rattachement sûr l'emporte toujours sur un rejet ;
 * 6. une seule fiche, sans département à comparer d'un côté ou de l'autre →
 *    elle ;
 * 7. sinon → `ambiguous` : homonymes que rien ne départage ; un humain
 *    tranche dans l'admin (« Rattachements à une fiche élu »).
 *
 * Piège : les règles 3 et 5 comparent un libellé de territoire d'une source à
 * un libellé du RNE. Elles n'ont de sens que si la source nomme bien un
 * territoire comparable à `mandates.district` ; un libellé d'un autre niveau
 * (région côté source, canton côté mandat) ne correspondra jamais, d'où
 * l'exigence de la règle 5 que *toutes* les fiches aient une circonscription
 * connue avant de rejeter.
 */
import { normalizePersonName } from '@elupedia/shared';

/**
 * Libellés de département de la source tenus pour équivalents à ceux des
 * mandats. Appliqué dans ce sens seulement (source → mandat) : « Haut-Rhin »
 * côté Conseil constitutionnel vaut « Collectivité européenne d'Alsace » côté
 * RNE, sans pour autant rendre Haut-Rhin et Bas-Rhin équivalents entre eux.
 * Clés et valeurs déjà normalisées (normalizePersonName).
 *
 * N'y mettre que des libellés qui désignent le même territoire. En
 * particulier pas `rhone` → `metropole de lyon` : les deux sont juridiquement
 * distincts depuis 2015 (le RNE écrit d'ailleurs « Rhône hors Métropole de
 * Lyon »). Mesuré sur les 7865 parrainages non rattachés, cet alias ne
 * tranchait aucune ligne de plus — les élus de la Métropole rangés sous
 * « Rhône » par la source le sont déjà par la règle 3.
 */
const DEPARTMENT_ALIASES: Record<string, string[]> = {
  'haut rhin': ['collectivite europeenne d alsace'],
  'bas rhin': ['collectivite europeenne d alsace'],
  'corse du sud': ['corse'],
  'haute corse': ['corse'],
  paris: ['ville de paris'],
  'francais de l etranger': ['francais etablis hors de france'],
};

export interface IndexedOfficial {
  id: string;
  firstNameKey: string;
  /** Départements normalisés de ses mandats (vide si inconnus). */
  departments: Set<string>;
  /** Circonscriptions normalisées de ses mandats (vide si inconnues). */
  districts: Set<string>;
}

export interface OfficialIndex {
  byName: Map<string, IndexedOfficial[]>;
  bySurname: Map<string, IndexedOfficial[]>;
}

/** Règle par laquelle une ligne a été tranchée, pour le rapport de run. */
export type MatchRule =
  'district' | 'department' | 'department_alias' | 'sole_candidate';

/** Raison d'un verdict `no_match`, pour le rapport de run. */
export type NoMatchReason = 'unknown_name' | 'district_mismatch';

export type Resolution =
  | { officialId: string; rule: MatchRule }
  | { verdict: 'no_match'; reason: NoMatchReason }
  | { verdict: 'ambiguous' };

/** Vrai si `resolution` a désigné une fiche. */
export function isMatch(
  resolution: Resolution,
): resolution is { officialId: string; rule: MatchRule } {
  return 'officialId' in resolution;
}

export function buildOfficialIndex(
  officials: { id: string; firstName: string; lastName: string }[],
  mandateTerritories: {
    officialId: string;
    department: string | null;
    district?: string | null;
  }[],
): OfficialIndex {
  const departmentsByOfficial = new Map<string, Set<string>>();
  const districtsByOfficial = new Map<string, Set<string>>();
  for (const mandate of mandateTerritories) {
    if (mandate.department) {
      add(departmentsByOfficial, mandate.officialId, mandate.department);
    }
    if (mandate.district) {
      add(districtsByOfficial, mandate.officialId, mandate.district);
    }
  }

  const byName = new Map<string, IndexedOfficial[]>();
  const bySurname = new Map<string, IndexedOfficial[]>();
  for (const official of officials) {
    const lastNameKey = normalizePersonName(official.lastName);
    const firstNameKey = normalizePersonName(official.firstName);
    const indexed: IndexedOfficial = {
      id: official.id,
      firstNameKey,
      departments: departmentsByOfficial.get(official.id) ?? new Set(),
      districts: districtsByOfficial.get(official.id) ?? new Set(),
    };
    push(byName, `${lastNameKey}|${firstNameKey}`, indexed);
    push(bySurname, lastNameKey, indexed);
  }
  return { byName, bySurname };
}

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  const set = map.get(key) ?? map.set(key, new Set()).get(key)!;
  set.add(normalizePersonName(value));
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function resolveOfficial(
  index: OfficialIndex,
  lastName: string,
  firstName: string,
  department: string | null,
  district: string | null = null,
): Resolution {
  const lastNameKey = normalizePersonName(lastName);
  const firstNameKey = normalizePersonName(firstName);

  let candidates = index.byName.get(`${lastNameKey}|${firstNameKey}`) ?? [];
  if (candidates.length === 0) {
    const firstGivenName = firstNameKey.split(' ')[0];
    candidates = (index.bySurname.get(lastNameKey) ?? []).filter(
      (official) => official.firstNameKey.split(' ')[0] === firstGivenName,
    );
  }
  if (candidates.length === 0)
    return { verdict: 'no_match', reason: 'unknown_name' };

  // 3. La circonscription (commune, région, poste consulaire) est le signal
  // le plus spécifique : « MARTIN Gérard, maire de Varennes » ne désigne
  // qu'une fiche parmi les cinq Gérard Martin de la base.
  const districtKey = district ? normalizePersonName(district) : '';
  if (districtKey) {
    const sameDistrict = candidates.filter((official) =>
      official.districts.has(districtKey),
    );
    if (sameDistrict.length === 1)
      return { officialId: sameDistrict[0].id, rule: 'district' };
  }

  const departmentKey = department ? normalizePersonName(department) : '';
  if (departmentKey) {
    // « Bouches-du-Rhône » côté source, « Bouches-Du-Rhône » sur le mandat :
    // les deux se normalisent pareil. Égalité stricte : une inclusion
    // ferait passer « Rhône » pour « Bouches-du-Rhône ».
    const sameDepartment = candidates.filter((official) =>
      official.departments.has(departmentKey),
    );
    if (sameDepartment.length === 1)
      return { officialId: sameDepartment[0].id, rule: 'department' };

    // 4 bis. Rien sur le libellé exact : réessayer avec les équivalents.
    const aliases = DEPARTMENT_ALIASES[departmentKey] ?? [];
    if (aliases.length > 0) {
      const sameAliased = candidates.filter((official) =>
        aliases.some((alias) => official.departments.has(alias)),
      );
      if (sameAliased.length === 1)
        return { officialId: sameAliased[0].id, rule: 'department_alias' };
    }
  }

  // 5. Le nom coïncide, le territoire non : une autre personne. N'est sûr
  // que si toutes les fiches homonymes ont une circonscription connue —
  // sinon l'absence de correspondance ne prouve rien.
  if (
    districtKey &&
    candidates.every((official) => official.districts.size > 0)
  ) {
    return { verdict: 'no_match', reason: 'district_mismatch' };
  }

  if (
    candidates.length === 1 &&
    (!departmentKey || candidates[0].departments.size === 0)
  ) {
    return { officialId: candidates[0].id, rule: 'sole_candidate' };
  }
  return { verdict: 'ambiguous' };
}

/**
 * Découpe « DUPONT Jean Pierre » (nom en capitales puis prénoms, convention
 * des listes du Conseil constitutionnel) en nom et prénom. Les mots en
 * capitales de tête forment le nom ; sans mot en minuscules (ou sans mot en
 * capitales), le découpage est impossible et renvoie null.
 */
export function splitUppercaseLastName(
  rawName: string,
): { lastName: string; firstName: string } | null {
  const words = rawName.trim().split(/\s+/);
  let count = 0;
  while (
    count < words.length &&
    words[count] === words[count].toUpperCase() &&
    /\p{Lu}/u.test(words[count])
  ) {
    count++;
  }
  if (count === 0 || count === words.length) return null;
  return {
    lastName: words.slice(0, count).join(' '),
    firstName: words.slice(count).join(' '),
  };
}
