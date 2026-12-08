/**
 * Correspondance entre l'identifiant interne `MepId` des fichiers RCV de la
 * législature 8 et l'identifiant public des eurodéputés (`person/{id}`,
 * `officials.europarl_id`). Les RCV ne donnent que `MepId` et le nom imprimé
 * (nom de famille, suivi du prénom quand deux élus du Parlement portent le
 * même nom) : il n'existe pas de table officielle entre les deux identifiants.
 *
 * Méthode, pure et sans I/O, sur l'ensemble des fichiers de la législature :
 * 1. chaque couple (MepId, nom imprimé) est comparé aux eurodéputés français
 *    de la législature (`/meps?parliamentary-term=8`, France). Le nom imprimé
 *    normalisé doit être « nom » ou « nom prénom » d'un seul d'entre eux. À
 *    défaut seulement, il peut être une partie d'un nom composé (« Lechevalier »
 *    pour Christelle Letard-Lechevalier), toujours d'un seul élu ; ces liens
 *    sont listés dans `partialNameLinks`. Plusieurs candidats : ambigu ;
 * 2. toutes les dates où ce couple apparaît doivent tomber dans le mandat de
 *    l'élu pour cette législature, sinon rien n'est rattaché ;
 * 3. un MepId ne doit mener qu'à un seul élu. Un élu peut avoir plusieurs
 *    MepId : le PE en a réattribué en fin de législature (Philippe Juvin,
 *    Philippe Loiseau, avril 2019), mais seulement si ces MepId n'apparaissent
 *    jamais dans un même scrutin, ce qui serait impossible pour une seule
 *    personne. Sinon tout est écarté et signalé dans `conflicts`.
 * Le rattachement porte sur le MepId : une fois un MepId rattaché sans doute,
 * ses apparitions sous un nom imprimé ambigu (« Le Pen » pour Jean-Marie Le
 * Pen après le départ de Marine Le Pen) comptent aussi, et ne sont pas
 * signalées. Les élus non français ne correspondent à aucun candidat : ils
 * sont ignorés, comme dans l'API (seuls les votes des Français sont gardés).
 *
 * Aucun rattachement n'est deviné au plus probable : un cas douteux est
 * rapporté, jamais résolu. Mesuré le 08/12/2026 sur les 230 fichiers : voir
 * docs/DOMAINS.md, « Votes des législatures passées ».
 *
 * Appelé par run-europe-history.ts (législature 8).
 */
import { normalizeName } from '../upsert/meps.js';

export interface MepWindow {
  europarlId: string;
  familyName: string;
  givenName: string;
  /** Mandat de l'élu pour la législature (bornes incluses). */
  start: string;
  end: string | null;
}

export interface RcvObservation {
  mepId: string;
  printedName: string;
  date: string;
  /** Identifiant du scrutin (date + rang), pour détecter deux MepId dans un même vote. */
  voteKey: string;
}

export interface RcvMepMapping {
  /** MepId → identifiant public, pour les seuls Français rattachés sans doute. */
  byMepId: Map<string, string>;
  /** Noms imprimés qui correspondent à plusieurs Français, sur un MepId non rattaché. */
  ambiguous: { mepId: string; printedName: string; candidates: string[] }[];
  /** Rattachements refusés : apparitions hors du mandat de l'élu. */
  outOfWindow: {
    mepId: string;
    printedName: string;
    europarlId: string;
    firstDate: string;
    lastDate: string;
  }[];
  /** Rattachements par une partie de nom composé, acceptés et listés. */
  partialNameLinks: {
    mepId: string;
    printedName: string;
    europarlId: string;
  }[];
  /** Élus rattachés à plusieurs MepId jamais présents dans un même scrutin. */
  reissuedMepIds: { europarlId: string; mepIds: string[] }[];
  /** Rattachements écartés : un MepId pour deux élus, ou deux MepId d'un élu dans un même scrutin. */
  conflicts: { mepIds: string[]; europarlIds: string[] }[];
  /** Eurodéputés français sans aucun MepId rattaché. */
  unmatched: MepWindow[];
}

interface Aggregate {
  mepId: string;
  printedName: string;
  firstDate: string;
  lastDate: string;
}

function indexBy(
  meps: readonly MepWindow[],
  keys: (mep: MepWindow) => string[],
): Map<string, MepWindow[]> {
  const index = new Map<string, MepWindow[]>();
  for (const mep of meps) {
    for (const key of new Set(keys(mep))) {
      const list = index.get(key) ?? [];
      list.push(mep);
      index.set(key, list);
    }
  }
  return index;
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key) ?? new Set<V>();
  set.add(value);
  map.set(key, set);
}

export function buildRcvMepMapping(
  observations: Iterable<RcvObservation>,
  meps: readonly MepWindow[],
): RcvMepMapping {
  const fullNames = indexBy(meps, (mep) => [
    normalizeName(mep.familyName),
    normalizeName(`${mep.familyName} ${mep.givenName}`),
  ]);
  // Parties d'un nom composé (« letard-lechevalier » → « letard »,
  // « lechevalier »), utilisées seulement à défaut d'un nom complet.
  const nameParts = indexBy(meps, (mep) => {
    const parts = mep.familyName.split(/[-\s]+/).filter(Boolean);
    return parts.length > 1 ? parts.map(normalizeName) : [];
  });
  const frenchKeys = new Set([...fullNames.keys(), ...nameParts.keys()]);

  const aggregates = new Map<string, Aggregate>();
  // Scrutins par MepId, seulement pour les noms qui peuvent être français.
  const votesByMepId = new Map<string, Set<string>>();
  for (const observation of observations) {
    const normalized = normalizeName(observation.printedName);
    if (!frenchKeys.has(normalized)) continue;
    addTo(votesByMepId, observation.mepId, observation.voteKey);
    const key = `${observation.mepId}\u0000${observation.printedName}`;
    const current = aggregates.get(key);
    if (!current) {
      aggregates.set(key, {
        mepId: observation.mepId,
        printedName: observation.printedName,
        firstDate: observation.date,
        lastDate: observation.date,
      });
    } else {
      if (observation.date < current.firstDate) {
        current.firstDate = observation.date;
      }
      if (observation.date > current.lastDate) {
        current.lastDate = observation.date;
      }
    }
  }

  const mapping: RcvMepMapping = {
    byMepId: new Map(),
    ambiguous: [],
    outOfWindow: [],
    partialNameLinks: [],
    reissuedMepIds: [],
    conflicts: [],
    unmatched: [],
  };
  const ambiguous: RcvMepMapping['ambiguous'] = [];
  const personsByMepId = new Map<string, Set<string>>();
  const mepIdsByPerson = new Map<string, Set<string>>();

  for (const aggregate of aggregates.values()) {
    const normalized = normalizeName(aggregate.printedName);
    const byFullName = fullNames.get(normalized) ?? [];
    const candidates =
      byFullName.length > 0 ? byFullName : (nameParts.get(normalized) ?? []);
    if (candidates.length === 0) continue;
    if (candidates.length > 1) {
      ambiguous.push({
        mepId: aggregate.mepId,
        printedName: aggregate.printedName,
        candidates: candidates.map((mep) => mep.europarlId),
      });
      continue;
    }
    const mep = candidates[0]!;
    const inWindow =
      aggregate.firstDate >= mep.start &&
      (mep.end === null || aggregate.lastDate <= mep.end);
    if (!inWindow) {
      mapping.outOfWindow.push({
        mepId: aggregate.mepId,
        printedName: aggregate.printedName,
        europarlId: mep.europarlId,
        firstDate: aggregate.firstDate,
        lastDate: aggregate.lastDate,
      });
      continue;
    }
    if (byFullName.length === 0) {
      mapping.partialNameLinks.push({
        mepId: aggregate.mepId,
        printedName: aggregate.printedName,
        europarlId: mep.europarlId,
      });
    }
    addTo(personsByMepId, aggregate.mepId, mep.europarlId);
    addTo(mepIdsByPerson, mep.europarlId, aggregate.mepId);
  }

  // Un MepId qui mène à deux élus : écarté avec tous les élus concernés.
  const rejectedPersons = new Set<string>();
  for (const [mepId, persons] of personsByMepId) {
    if (persons.size > 1) {
      mapping.conflicts.push({
        mepIds: [mepId],
        europarlIds: [...persons].sort(),
      });
      persons.forEach((person) => rejectedPersons.add(person));
    }
  }

  for (const [person, mepIdSet] of mepIdsByPerson) {
    if (rejectedPersons.has(person)) continue;
    const mepIds = [...mepIdSet].sort();
    if (mepIds.some((id) => personsByMepId.get(id)!.size > 1)) continue;
    if (mepIds.length > 1) {
      // Deux MepId d'une même personne ne peuvent pas voter dans le même
      // scrutin : sinon ce sont deux personnes, et rien n'est rattaché.
      const seen = new Set<string>();
      let overlap = false;
      for (const id of mepIds) {
        for (const voteKey of votesByMepId.get(id) ?? []) {
          if (seen.has(voteKey)) overlap = true;
        }
        for (const voteKey of votesByMepId.get(id) ?? []) seen.add(voteKey);
      }
      if (overlap) {
        mapping.conflicts.push({ mepIds, europarlIds: [person] });
        continue;
      }
      mapping.reissuedMepIds.push({ europarlId: person, mepIds });
    }
    for (const id of mepIds) mapping.byMepId.set(id, person);
  }

  mapping.ambiguous = ambiguous.filter(
    (entry) => !mapping.byMepId.has(entry.mepId),
  );
  const mapped = new Set(mapping.byMepId.values());
  mapping.unmatched = meps.filter((mep) => !mapped.has(mep.europarlId));
  return mapping;
}
