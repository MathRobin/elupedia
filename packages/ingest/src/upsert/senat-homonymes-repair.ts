/**
 * Planification pure de la réparation des rattachements sénateur ambigus (#617).
 * Aucune base, aucun réseau : reçoit les fiches, les mandats, l'état civil du
 * Sénat et les mandats référencés, rend ce qui serait supprimé et fusionné, et
 * ce qui est laissé intact avec sa raison. Appelé par run-senat-repair-homonymes.ts.
 *
 * Deux règles, chacune exige toutes ses conditions. Un cas qui ne les remplit
 * pas est listé dans `skipped` et ne bouge pas : rien n'est deviné.
 *
 * Règle « mandat-erroné » : une fiche sans matricule Sénat porte un mandat
 * sénateur ouvert, sa date de naissance ne correspond à aucun sénateur de la
 * clé, la clé a un seul sénateur actif dans la source, et la fiche de ce
 * sénateur (matricule) a sa naissance et un mandat sénateur ouvert. On retire
 * le mandat erroné (le sénateur l'a déjà sur sa fiche).
 *
 * Règle « doublon » : la fiche au matricule a une naissance qui diverge de la
 * source de quelques jours (au plus MAX_DRIFT_DAYS), une seule fiche sans
 * matricule ni AN de la clé porte la naissance exacte de la source, aucun mandat
 * sénateur ouvert, et les deux fiches partagent au moins un mandat (même type,
 * même date de début). On fusionne la fiche sans matricule dans celle au
 * matricule, et la naissance de cette dernière est corrigée à la source.
 *
 * Pièges :
 * - Clé = nameKeyOf (nom + prénom normalisés), jamais le nom seul.
 * - Les mandats référencés (mandate_corrections, mandate_proposals) bloquent
 *   la suppression : cas ignoré.
 * - Un matricule présent dans la source mais absent des fiches : ignoré (rien à réparer ici).
 */
import { nameKeyOf } from './senat-mandats-2026.js';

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

export interface DuplicateMerge {
  rule: 'doublon';
  keptId: string;
  keptSlug: string | null;
  dupId: string;
  dupSlug: string | null;
  keptBirthDate: string | null;
  sourceBirthDate: string;
}

export interface RepairSkip {
  rule: 'mandat-erroné' | 'doublon';
  officialId: string;
  reason: string;
}

export interface RepairPlan {
  mandateDeletions: MandateDeletion[];
  merges: DuplicateMerge[];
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

  const plan: RepairPlan = { mandateDeletions: [], merges: [], skipped: [] };
  const activeByKey = new Map<string, RepairSenator[]>();
  for (const s of senators) {
    if (!s.active) continue;
    const k = nameKeyOf(s.lastName, s.firstName);
    activeByKey.set(k, [...(activeByKey.get(k) ?? []), s]);
  }
  const mergedKept = new Set<string>();

  for (const [k, list] of activeByKey) {
    const inKey = byKey.get(k) ?? [];
    if (inKey.length < 2) continue;

    // Règle « mandat-erroné »
    for (const f of inKey) {
      if (f.senatId !== null || openSenat(f.id).length === 0) continue;
      if (list.length !== 1) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'plusieurs sénateurs actifs dans la clé',
        });
        continue;
      }
      const s = list[0];
      if (!s.birthDate) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'naissance absente de la source',
        });
        continue;
      }
      if (f.birthDate === s.birthDate) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'naissance concordante avec la source (rien à retirer)',
        });
        continue;
      }
      if (!f.birthDate) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'naissance de la fiche absente',
        });
        continue;
      }
      const g = byMatricule.get(s.matricule);
      if (!g || keyOf(g) !== k) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'matricule du sénateur absent des fiches de la clé',
        });
        continue;
      }
      if (g.birthDate !== s.birthDate) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'fiche au matricule diverge de la source',
        });
        continue;
      }
      if (openSenat(g.id).length === 0) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'pas de mandat sénateur ouvert sur la fiche au matricule',
        });
        continue;
      }
      const ids = openSenat(f.id).map((m) => m.id);
      if (ids.some((id) => referencedMandateIds.has(id))) {
        plan.skipped.push({
          rule: 'mandat-erroné',
          officialId: f.id,
          reason: 'mandat référencé (corrections ou propositions)',
        });
        continue;
      }
      plan.mandateDeletions.push({
        rule: 'mandat-erroné',
        officialId: f.id,
        officialSlug: f.slug,
        mandateIds: ids,
      });
    }

    // Règle « doublon »
    for (const s of list) {
      if (!s.birthDate) continue;
      const g = byMatricule.get(s.matricule);
      if (!g || keyOf(g) !== k || !g.birthDate || g.birthDate === s.birthDate)
        continue;
      if (mergedKept.has(g.id)) continue;
      if (daysBetween(g.birthDate, s.birthDate) > MAX_DRIFT_DAYS) {
        plan.skipped.push({
          rule: 'doublon',
          officialId: g.id,
          reason: `écart de naissance supérieur à ${MAX_DRIFT_DAYS} jours`,
        });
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
        plan.skipped.push({
          rule: 'doublon',
          officialId: g.id,
          reason: `${candidates.length} fiche(s) sans matricule à la naissance source (1 attendu)`,
        });
        continue;
      }
      const h = candidates[0];
      if (openSenat(h.id).length > 0) {
        plan.skipped.push({
          rule: 'doublon',
          officialId: g.id,
          reason: 'la fiche sans matricule porte un mandat sénateur ouvert',
        });
        continue;
      }
      const gMandates = mandatesOf.get(g.id) ?? [];
      const hMandates = mandatesOf.get(h.id) ?? [];
      const shared = gMandates.some((gm) =>
        hMandates.some(
          (hm) => hm.type === gm.type && hm.startDate === gm.startDate,
        ),
      );
      if (!shared) {
        plan.skipped.push({
          rule: 'doublon',
          officialId: g.id,
          reason: 'aucun mandat commun aux deux fiches',
        });
        continue;
      }
      if (
        [...gMandates, ...hMandates].some((m) => referencedMandateIds.has(m.id))
      ) {
        plan.skipped.push({
          rule: 'doublon',
          officialId: g.id,
          reason: 'mandat référencé (corrections ou propositions)',
        });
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
      });
      mergedKept.add(g.id);
    }
  }
  return plan;
}
