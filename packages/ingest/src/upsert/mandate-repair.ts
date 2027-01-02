/**
 * Planification de la réparation des mandats existants (#759, #760). Fonction
 * pure : reçoit les lignes lues en base et les termes publiés par le Sénat,
 * rend les opérations et les cas laissés intacts avec leur raison. Aucune
 * écriture ici : `run-mandates-repair.ts` lit, planifie, sauvegarde et applique.
 *
 * Règles (`--rule`) :
 * - `plages-doublons` (#759) :
 *   - `plage-vide` : mandat maire ou sénateur dont la fin est égale ou
 *     antérieure au début. Supprimé.
 *   - `doublon-senat` : mandat sénateur qui n'est publié tel quel par aucun
 *     terme du Sénat (ODSEN_ELUSEN), qui chevauche un terme exactement publié
 *     par le Sénat (même fin, début à SENATE_START_TOLERANCE_DAYS jours près).
 *     Supprimé : c'est la seconde ligne du même mandat, venue de l'AN.
 * - `deces` (#760) : mandat ouvert d'un élu décédé, commencé avant le décès.
 *   Clôturé à la date de décès (mise à jour, la ligne reste).
 *
 * Garde-fous, appliqués à chaque suppression :
 * - une ligne référencée par `mandate_corrections` ou `mandate_proposals`
 *   (clés étrangères sans cascade), ou citée par `data_provenance`
 *   (`source_table` = 'mandates', sans clé étrangère), n'est pas supprimée ;
 * - une suppression qui laisserait la fiche sans aucun mandat est refusée
 *   (la fiche deviendrait invisible, voir `check:coherence`).
 *
 * Appelée par `run-mandates-repair.ts` (`ingest:mandats:repair`).
 * Pièges : les règles ne lisent que `mandates`, `officials` (naissance et
 * décès, matricule), les deux tables de décision et le Sénat ; ne pas y
 * ajouter de rapprochement par nom (règle du projet : nom + naissance).
 */
import { createHash } from 'node:crypto';
import { isEmptyRange, isSenateTermTwin } from './mandate-match.js';

export type RepairRule = 'plages-doublons' | 'deces';

export const REPAIR_RULES: readonly RepairRule[] = ['plages-doublons', 'deces'];

/** Types de mandat visés par `plages-doublons` (les mandats gouvernementaux ont leur propre circuit : `mandate_proposals`). */
const RANGE_RULE_TYPES = new Set(['maire', 'senateur']);

export interface RepairMandateRow {
  id: string;
  officialId: string;
  type: string;
  startDate: string;
  endDate: string | null;
}

export interface RepairOfficial {
  id: string;
  /** Matricule Sénat (`officials.senat_id`), ou null. */
  senatId: string | null;
  deathDate: string | null;
}

/** Terme publié par le Sénat (ODSEN_ELUSEN), hors mandats synthétiques. */
export interface SenatSourceTerm {
  start: string;
  end: string | null;
}

export interface RepairInput {
  mandates: RepairMandateRow[];
  /** Nombre de mandats de tout type, par fiche (pour le garde-fou « fiche sans mandat »). */
  mandateCountByOfficial: ReadonlyMap<string, number>;
  /** Identifiants de mandats référencés par `mandate_corrections`, `mandate_proposals` ou `data_provenance`. */
  referencedMandateIds: ReadonlySet<string>;
  officials: readonly RepairOfficial[];
  /** Termes du Sénat, par matricule. */
  senatTermsByMatricule: ReadonlyMap<string, readonly SenatSourceTerm[]>;
}

export type RepairOperation =
  | {
      kind: 'delete';
      rule: 'plage-vide' | 'doublon-senat';
      mandate: RepairMandateRow;
    }
  | {
      kind: 'update';
      rule: 'deces';
      mandate: RepairMandateRow;
      endDate: string;
    };

export interface IntactCase {
  rule: string;
  mandate: RepairMandateRow;
  reason: string;
}

export interface RepairPlan {
  operations: RepairOperation[];
  intact: IntactCase[];
}

/** Chevauchement en jours entre deux mandats (fin ouverte = sans limite). */
export function overlapDays(
  a: { startDate: string; endDate: string | null },
  b: { startDate: string; endDate: string | null },
): number {
  const lo = a.startDate > b.startDate ? a.startDate : b.startDate;
  const hiA = a.endDate ?? '9999-12-31';
  const hiB = b.endDate ?? '9999-12-31';
  const hi = hiA < hiB ? hiA : hiB;
  return Math.round((Date.parse(hi) - Date.parse(lo)) / 86_400_000);
}

/** Au-delà de ce chevauchement, deux mandats sénatoriaux ne peuvent pas être le même terme. */
const OVERLAP_MIN_DAYS = 30;

function isExactSenatTerm(
  row: { startDate: string; endDate: string | null },
  terms: readonly SenatSourceTerm[],
): boolean {
  return terms.some((t) => t.start === row.startDate && t.end === row.endDate);
}

/** Planifie les opérations d'une règle, sans écrire. */
export function planMandateRepair(
  input: RepairInput,
  rules: readonly RepairRule[],
): RepairPlan {
  const operations: RepairOperation[] = [];
  const intact: IntactCase[] = [];
  const deleted = new Set<string>();
  const remaining = new Map(input.mandateCountByOfficial);
  const mandatesByOfficial = new Map<string, RepairMandateRow[]>();
  for (const m of input.mandates) {
    const list = mandatesByOfficial.get(m.officialId) ?? [];
    list.push(m);
    mandatesByOfficial.set(m.officialId, list);
  }

  /** Tente de supprimer un mandat : retourne la raison du refus, ou null si accepté. */
  const deleteRefusal = (m: RepairMandateRow): string | null => {
    if (input.referencedMandateIds.has(m.id)) {
      return 'référencé par mandate_corrections, mandate_proposals ou data_provenance';
    }
    if ((remaining.get(m.officialId) ?? 0) <= 1) {
      return 'fiche sans autre mandat après suppression';
    }
    return null;
  };

  const acceptDelete = (
    rule: 'plage-vide' | 'doublon-senat',
    m: RepairMandateRow,
  ) => {
    operations.push({ kind: 'delete', rule, mandate: m });
    deleted.add(m.id);
    remaining.set(m.officialId, (remaining.get(m.officialId) ?? 0) - 1);
  };

  if (rules.includes('plages-doublons')) {
    // 1) Plages vides.
    for (const m of input.mandates) {
      if (!RANGE_RULE_TYPES.has(m.type)) continue;
      if (!isEmptyRange(m.startDate, m.endDate)) continue;
      const refusal = deleteRefusal(m);
      if (refusal)
        intact.push({ rule: 'plage-vide', mandate: m, reason: refusal });
      else acceptDelete('plage-vide', m);
    }

    // 2) Doublons sénat : une ligne qui n'est pas un terme publié par le
    // Sénat, face à un terme publié, même fin, début à quelques jours près.
    for (const official of input.officials) {
      if (!official.senatId) continue;
      const terms = input.senatTermsByMatricule.get(official.senatId);
      if (!terms) continue;
      const rows = (mandatesByOfficial.get(official.id) ?? []).filter(
        (m) => m.type === 'senateur' && !deleted.has(m.id),
      );
      for (const row of rows) {
        if (isEmptyRange(row.startDate, row.endDate)) continue;
        if (isExactSenatTerm(row, terms)) continue;
        const exactTwin = rows.find(
          (other) =>
            other.id !== row.id &&
            isExactSenatTerm(other, terms) &&
            isSenateTermTwin(other, row.startDate, row.endDate),
        );
        if (!exactTwin) {
          // Chevauchement sans doublon net (fin ou début trop éloignés) : les
          // deux lignes décrivent peut-être deux termes différents. Pas de
          // suppression automatique, le cas est rapporté.
          const overlapping = rows.find(
            (other) =>
              other.id !== row.id &&
              isExactSenatTerm(other, terms) &&
              overlapDays(row, other) > OVERLAP_MIN_DAYS,
          );
          if (overlapping) {
            intact.push({
              rule: 'chevauchement-senat',
              mandate: row,
              reason:
                'chevauche un terme publié par le Sénat sans doublon net : à trancher',
            });
          }
          continue;
        }
        const refusal = deleteRefusal(row);
        if (refusal)
          intact.push({ rule: 'doublon-senat', mandate: row, reason: refusal });
        else acceptDelete('doublon-senat', row);
      }
    }
  }

  if (rules.includes('deces')) {
    for (const official of input.officials) {
      if (!official.deathDate) continue;
      const rows = mandatesByOfficial.get(official.id) ?? [];
      for (const m of rows) {
        if (m.endDate !== null || deleted.has(m.id)) continue;
        if (m.startDate > official.deathDate) {
          intact.push({
            rule: 'deces',
            mandate: m,
            reason: 'mandat commencé après le décès : à traiter à la main',
          });
          continue;
        }
        operations.push({
          kind: 'update',
          rule: 'deces',
          mandate: m,
          endDate: official.deathDate,
        });
      }
    }
  }

  return { operations, intact };
}

/**
 * Empreinte du plan : sha256 de la liste triée des opérations (règle, mandat,
 * élu, type, dates). `--apply` la compare à `--expect-hash` relu dans le dry-run.
 */
export function planHash(operations: readonly RepairOperation[]): string {
  const lines = operations
    .map((op) =>
      [
        op.kind,
        op.rule,
        op.mandate.id,
        op.mandate.officialId,
        op.mandate.type,
        op.mandate.startDate,
        op.mandate.endDate ?? '',
        op.kind === 'update' ? op.endDate : '',
      ].join('\t'),
    )
    .sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

/**
 * Garde-fous de `--apply` : le plan relu doit compter exactement `expect`
 * opérations et avoir l'empreinte `expectHash`. Sinon refus, avant toute écriture.
 */
export function checkApplyGuards(
  plan: RepairPlan,
  guards: { expect: number; expectHash: string },
): void {
  if (plan.operations.length !== guards.expect) {
    throw new Error(
      `le plan compte ${plan.operations.length} opération(s), --expect vaut ${guards.expect} : refus d'écrire. Relire le dry-run.`,
    );
  }
  const hash = planHash(plan.operations);
  if (hash !== guards.expectHash) {
    throw new Error(
      `empreinte du plan ${hash} différente de --expect-hash ${guards.expectHash} : le plan a changé depuis le dry-run. Refus d'écrire.`,
    );
  }
}
