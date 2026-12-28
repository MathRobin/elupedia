/**
 * Planification pure de la réparation des rattachements sénateur ambigus (#617).
 * Aucune base, aucun réseau : reçoit les fiches, les mandats, l'état civil du
 * Sénat, les mandats référencés et les redirections de slug existantes ; rend
 * ce qui serait supprimé et fusionné, les fiches laissées sans mandat, et ce
 * qui est laissé intact avec sa raison. Appelé par run-senat-repair-homonymes.ts.
 *
 * Deux règles, chacune exige toutes ses conditions. Un cas qui ne les remplit
 * pas est listé dans `skipped` et ne bouge pas : rien n'est deviné.
 *
 * Règle « mandat-erroné » : une fiche sans matricule Sénat porte un mandat
 * sénateur ouvert, sa date de naissance ne correspond à aucun sénateur de la
 * clé, la clé a un seul sénateur actif dans la source, et la fiche de ce
 * sénateur (matricule) a sa naissance et un mandat sénateur ouvert. On retire
 * les mandats sénateur ouverts de la fiche erronée. Une fiche qui reste sans
 * aucun mandat est signalée (`orphans`) et n'est ni supprimée ni modifiée.
 *
 * Règle « doublon » : la clé a un seul sénateur actif ; la fiche au matricule a
 * une naissance qui diverge de la source de quelques jours (au plus
 * MAX_DRIFT_DAYS) ; une seule fiche sans matricule, sans AN ni europarl de la
 * clé, porte la naissance EXACTE de la source ; cette fiche n'a pas de mandat
 * sénateur ouvert ; les deux fiches partagent au moins un mandat (même type,
 * même date de début). La naissance exacte départage : une coïncidence de
 * mandats génériques (conseiller départemental, même date de début) ne suffit
 * pas seule, une naissance différente de la source rend le cas intact. On
 * fusionne la fiche sans matricule dans celle au matricule, qui reprend le slug
 * final (`finalSlug`), et sa naissance est corrigée à la source. Les anciens
 * slugs des deux fiches redirigent vers la fiche conservée (#504), sauf si le
 * slug final est lui-même redirigé (chaîne) ou si un ancien slug redirige déjà
 * vers une autre fiche.
 *
 * Pièges :
 * - Clé = nameKeyOf (nom + prénom normalisés), jamais le nom seul.
 * - Les mandats référencés (mandate_corrections, mandate_proposals) bloquent
 *   la suppression : cas ignoré.
 * - Un matricule présent dans la source mais absent des fiches : ignoré.
 */
import { nameKeyOf } from './senat-mandats-2026.js';
import { finalSlug, type DuplicatePair } from '../merge-duplicate-officials.js';

/** Écart maximal (jours) entre la naissance de la fiche au matricule et la source pour la règle « doublon ». */
export const MAX_DRIFT_DAYS = 7;

export interface RepairOfficial {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  anId: string | null;
  europarlId: string | null;
  senatId: string | null;
  slug: string | null;
}

export interface RepairMandate {
  id: string;
  officialId: string;
  type: string;
  startDate: string;
  endDate: string | null;
}

export interface RepairSenator {
  matricule: string;
  lastName: string;
  firstName: string;
  birthDate: string | null;
  active: boolean;
}

export interface MandateDeletion {
  rule: 'mandat-erroné';
  officialId: string;
  officialSlug: string | null;
  mandateIds: string[];
}

export interface SlugRedirect {
  oldSlug: string;
  officialId: string;
}

export interface DuplicateMerge {
  rule: 'doublon';
  keptId: string;
  keptSlug: string | null;
  dupId: string;
  dupSlug: string | null;
  keptBirthDate: string | null;
  sourceBirthDate: string;
  /** Slug final de la fiche conservée (`finalSlug`). */
  finalSlug: string | null;
  /** Anciens slugs à rediriger vers la fiche conservée. */
  redirects: SlugRedirect[];
}

export interface RepairSkip {
  rule: 'mandat-erroné' | 'doublon';
  officialId: string;
  reason: string;
}

export interface OrphanOfficial {
  officialId: string;
  slug: string | null;
}

export interface RepairPlan {
  mandateDeletions: MandateDeletion[];
  merges: DuplicateMerge[];
  /** Fiches dont la règle « mandat-erroné » retire le dernier mandat. Rien n'y est écrit. */
  orphans: OrphanOfficial[];
  skipped: RepairSkip[];
}

/** Écart en jours entre deux dates ISO `AAAA-MM-JJ`. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Math.abs(Math.round(ms / 86_400_000));
}

export function planSenatHomonymRepair(
  officials: RepairOfficial[],
  mandates: RepairMandate[],
  senators: RepairSenator[],
  referencedMandateIds: ReadonlySet<string>,
  /** Redirections existantes : ancien slug → id de la fiche visée. */
  existingRedirects: ReadonlyMap<string, string> = new Map(),
): RepairPlan {
  const keyOf = (o: { lastName: string; firstName: string }) =>
    nameKeyOf(o.lastName, o.firstName);
  const byKey = new Map<string, RepairOfficial[]>();
  for (const o of officials) {
    const k = keyOf(o);
    byKey.set(k, [...(byKey.get(k) ?? []), o]);
  }
  const mandatesOf = new Map<string, RepairMandate[]>();
  for (const m of mandates) {
    mandatesOf.set(m.officialId, [...(mandatesOf.get(m.officialId) ?? []), m]);
  }
  const openSenat = (id: string) =>
    (mandatesOf.get(id) ?? []).filter(
      (m) => m.type === 'senateur' && m.endDate === null,
    );
  const byMatricule = new Map<string, RepairOfficial>();
  for (const o of officials) if (o.senatId) byMatricule.set(o.senatId, o);

  const plan: RepairPlan = {
    mandateDeletions: [],
    merges: [],
    orphans: [],
    skipped: [],
  };
  const activeByKey = new Map<string, RepairSenator[]>();
  for (const s of senators) {
    if (!s.active) continue;
    const k = nameKeyOf(s.lastName, s.firstName);
    activeByKey.set(k, [...(activeByKey.get(k) ?? []), s]);
  }
  const mergedKept = new Set<string>();
  const removedMandates = new Set<string>();

  for (const [k, list] of activeByKey) {
    const inKey = byKey.get(k) ?? [];
    if (inKey.length < 2) continue;

    // Règle « mandat-erroné »
    for (const f of inKey) {
      if (f.senatId !== null || openSenat(f.id).length === 0) continue;
      const skip = (reason: string) =>
        plan.skipped.push({ rule: 'mandat-erroné', officialId: f.id, reason });
      if (list.length !== 1) {
        skip('plusieurs sénateurs actifs dans la clé');
        continue;
      }
      const s = list[0];
      if (!s.birthDate) {
        skip('naissance absente de la source');
        continue;
      }
      if (!f.birthDate) {
        skip('naissance de la fiche absente');
        continue;
      }
      if (f.birthDate === s.birthDate) {
        skip('naissance concordante avec la source (rien à retirer)');
        continue;
      }
      const g = byMatricule.get(s.matricule);
      if (!g || keyOf(g) !== k) {
        skip('matricule du sénateur absent des fiches de la clé');
        continue;
      }
      if (g.birthDate !== s.birthDate) {
        skip('fiche au matricule diverge de la source');
        continue;
      }
      if (openSenat(g.id).length === 0) {
        skip('pas de mandat sénateur ouvert sur la fiche au matricule');
        continue;
      }
      const ids = openSenat(f.id).map((m) => m.id);
      if (ids.some((id) => referencedMandateIds.has(id))) {
        skip('mandat référencé (corrections ou propositions)');
        continue;
      }
      plan.mandateDeletions.push({
        rule: 'mandat-erroné',
        officialId: f.id,
        officialSlug: f.slug,
        mandateIds: ids,
      });
      for (const id of ids) removedMandates.add(id);
    }

    // Règle « doublon »
    for (const s of list) {
      if (!s.birthDate) continue;
      const g = byMatricule.get(s.matricule);
      if (!g || keyOf(g) !== k || !g.birthDate || g.birthDate === s.birthDate) {
        continue;
      }
      if (mergedKept.has(g.id)) continue;
      const skip = (reason: string) =>
        plan.skipped.push({ rule: 'doublon', officialId: g.id, reason });
      if (list.length !== 1) {
        skip('plusieurs sénateurs actifs dans la clé');
        continue;
      }
      if (daysBetween(g.birthDate, s.birthDate) > MAX_DRIFT_DAYS) {
        skip(`écart de naissance supérieur à ${MAX_DRIFT_DAYS} jours`);
        continue;
      }
      const candidates = inKey.filter(
        (h) =>
          h.id !== g.id &&
          h.senatId === null &&
          h.anId === null &&
          h.europarlId === null &&
          h.birthDate === s.birthDate,
      );
      if (candidates.length !== 1) {
        skip(
          `${candidates.length} fiche(s) sans matricule à la naissance source (1 attendu)`,
        );
        continue;
      }
      const h = candidates[0];
      if (openSenat(h.id).length > 0) {
        skip('la fiche sans matricule porte un mandat sénateur ouvert');
        continue;
      }
      const gMandates = mandatesOf.get(g.id) ?? [];
      const hMandates = mandatesOf.get(h.id) ?? [];
      // Mandat commun : même type et même date de début. Ne suffit pas seul :
      // la naissance exacte de la source (filtre ci-dessus) départage les homonymes.
      const shared = gMandates.some((gm) =>
        hMandates.some(
          (hm) => hm.type === gm.type && hm.startDate === gm.startDate,
        ),
      );
      if (!shared) {
        skip('aucun mandat commun aux deux fiches');
        continue;
      }
      if (
        [...gMandates, ...hMandates].some((m) => referencedMandateIds.has(m.id))
      ) {
        skip('mandat référencé (corrections ou propositions)');
        continue;
      }
      const pair: DuplicatePair = {
        name: '',
        birthDate: s.birthDate,
        keptId: g.id,
        keptSlug: g.slug,
        keptAnId: g.anId,
        keptEuroparlId: g.europarlId,
        dupId: h.id,
        dupSlug: h.slug,
        dupAnId: h.anId,
        dupEuroparlId: h.europarlId,
      };
      const final = finalSlug(pair);
      if (final !== null && existingRedirects.has(final)) {
        skip('slug final déjà redirigé (chaîne de redirections refusée)');
        continue;
      }
      const wanted = [h.slug, g.slug].filter(
        (x): x is string => x !== null && x !== final,
      );
      const foreign = wanted.find(
        (old) =>
          existingRedirects.has(old) && existingRedirects.get(old) !== g.id,
      );
      if (foreign) {
        skip('ancien slug déjà redirigé vers une autre fiche');
        continue;
      }
      plan.merges.push({
        rule: 'doublon',
        keptId: g.id,
        keptSlug: g.slug,
        dupId: h.id,
        dupSlug: h.slug,
        keptBirthDate: g.birthDate,
        sourceBirthDate: s.birthDate,
        finalSlug: final,
        redirects: [...new Set(wanted)]
          .filter((old) => !existingRedirects.has(old))
          .map((oldSlug) => ({ oldSlug, officialId: g.id })),
      });
      mergedKept.add(g.id);
    }
  }

  // Fiches laissées sans aucun mandat par la règle « mandat-erroné ».
  const touched = new Set(plan.mandateDeletions.map((d) => d.officialId));
  for (const officialId of touched) {
    const remaining = (mandatesOf.get(officialId) ?? []).filter(
      (m) => !removedMandates.has(m.id),
    );
    if (remaining.length === 0) {
      plan.orphans.push({
        officialId,
        slug: officials.find((o) => o.id === officialId)?.slug ?? null,
      });
    }
  }
  return plan;
}
