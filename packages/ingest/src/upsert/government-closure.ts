/**
 * Changements proposés sur les mandats gouvernementaux, à partir de la source AN
 * (#475). Fonction pure, testée sans base : appelée par `upsert/officials.ts`
 * (écriture des propositions, à la fin du traitement de chaque élu présent) et
 * par `planGovernmentProposals` (dry-run, lecture seule).
 *
 * L'ingestion n'écrit jamais dans `mandates` pour ces cas : elle enregistre des
 * propositions (table `mandate_proposals`) que Mathieu accepte ou refuse.
 *
 * - Fermeture, absent de la source : un mandat gouvernemental ouvert en base, que
 *   la source ne rapproche plus, pour un élu présent dans le jeu AN. Règle A : un
 *   mandat ministériel ouvert est protégé quand la source publie un mandat en
 *   cours du même type (cas de renouvellement).
 * - Fermeture, fin publiée : la source publie une date de fin sur un mandat
 *   gouvernemental ouvert déjà rapproché. La proposition porte cette date ; la
 *   fin n'est pas écrite dans `mandates` (décision de Mathieu, option B).
 * - Réouverture : un mandat gouvernemental clos en base que la source publie en
 *   cours (rapproché, sans renouvellement). L'upsert ne réécrit pas sa fin.
 *
 * Les élus absents du jeu AN ne sont pas concernés. Cette règle ne couvre que la
 * boucle de l'ingestion AN : l'admin (`endMandate`, `reopenMandate`), la fusion
 * de fiches doublons et le seed écrivent aussi dans `mandates`, hors de cette règle.
 *
 * La simulation reproduit à l'identique la boucle de rapprochement de
 * `upsert/officials.ts` (même ordre, même mise à jour de la cible, même insertion
 * des mandats absents, même garde de statut ouvert/clos pour un mandat
 * gouvernemental). Toute modification de cette boucle doit se répercuter ici.
 */
import { GOVERNMENT_MANDATE_TYPES } from '@elupedia/shared';
import {
  matchMandate,
  type ExistingMandate,
  type SourceMandate,
} from './mandate-match.js';

export interface GovernmentEndDate {
  /** Mandat gouvernemental ouvert en base, rapproché d'une source qui publie sa fin. */
  mandate: ExistingMandate;
  /** Date de fin publiée par la source, à proposer. */
  proposedDate: string;
}

export interface GovernmentChanges {
  /** Mandats gouvernementaux ouverts, non rapprochés, à proposer en fermeture. */
  closures: ExistingMandate[];
  /** Mandats gouvernementaux ouverts rapprochés dont la source publie la fin, à proposer en fermeture. */
  endDates: GovernmentEndDate[];
  /** Mandats gouvernementaux clos, que la source publie en cours, à proposer en réouverture. */
  openings: ExistingMandate[];
}

/**
 * Calcule les fermetures et réouvertures proposées pour un élu. Ne modifie pas
 * `existing`.
 */
export function planGovernmentChanges(
  existing: ExistingMandate[],
  sourceMandates: SourceMandate[],
): GovernmentChanges {
  const work = existing.map((r) => ({ ...r }));
  const originalById = new Map(existing.map((r) => [r.id, r]));
  const matched = new Set<string>();
  const openingIds = new Set<string>();
  const endDateById = new Map<string, string>();
  let syntheticId = 0;

  for (const m of sourceMandates) {
    const { target, endDate } = matchMandate(work, m);
    if (target) {
      matched.add(target.id);
      // Statut ouvert/clos différent entre la base et la source, pour un mandat
      // gouvernemental : la base garde son statut, l'écart devient une proposition.
      // - base close, source en cours : réouverture (fin existante gardée) ;
      // - base ouverte, source avec fin : proposition de fermeture à cette date.
      const statusBlocked =
        GOVERNMENT_MANDATE_TYPES.has(m.type) &&
        (target.endDate === null) !== (endDate === null);
      if (statusBlocked && target.endDate !== null && endDate === null) {
        if (originalById.has(target.id)) openingIds.add(target.id);
      }
      if (statusBlocked && target.endDate === null && endDate !== null) {
        if (originalById.has(target.id)) endDateById.set(target.id, endDate);
      }
      target.startDate = m.mandat_debut;
      target.endDate = statusBlocked ? target.endDate : endDate;
    } else {
      const id = `new-${syntheticId++}`;
      matched.add(id);
      work.push({
        id,
        type: m.type,
        startDate: m.mandat_debut,
        endDate,
        department: null,
      });
    }
  }

  // Règle A : un mandat gouvernemental en cours publié par la source, du même
  // type, protège le mandat ouvert en base de toute fermeture pour absence.
  const ongoingGovernmentTypes = new Set(
    sourceMandates
      .filter((m) => GOVERNMENT_MANDATE_TYPES.has(m.type) && !m.mandat_fin)
      .map((m) => m.type),
  );

  const closures = existing.filter(
    (r) =>
      GOVERNMENT_MANDATE_TYPES.has(r.type) &&
      r.endDate === null &&
      !matched.has(r.id) &&
      !ongoingGovernmentTypes.has(r.type),
  );
  const endDates: GovernmentEndDate[] = [...endDateById]
    .map(([id, proposedDate]) => ({
      mandate: originalById.get(id)!,
      proposedDate,
    }))
    .filter((e) => e.mandate.endDate === null);
  const openings = [...openingIds].map((id) => originalById.get(id)!);

  return { closures, endDates, openings };
}
