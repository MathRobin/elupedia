/**
 * Changements proposés sur les mandats gouvernementaux, à partir de la source AN
 * (#475). Fonction pure, testée sans base : appelée par `upsert/officials.ts`
 * (écriture des propositions, à la fin du traitement de chaque élu présent) et
 * par `planGovernmentProposals` (dry-run, lecture seule).
 *
 * L'ingestion n'écrit jamais dans `mandates` pour ces cas : elle enregistre des
 * propositions (table `mandate_proposals`) que Mathieu accepte ou refuse.
 *
 * - Fermeture : un mandat gouvernemental ouvert en base, que la source ne
 *   rapproche plus (même règle que `matchMandate`), pour un élu présent dans le
 *   jeu AN. Règle A : un mandat ministériel ouvert est protégé quand la source
 *   publie un mandat en cours du même type (cas de renouvellement).
 * - Réouverture : un mandat gouvernemental clos en base que la source publie en
 *   cours (rapproché, sans renouvellement). L'upsert ne réécrit pas sa fin.
 *
 * Les élus absents du jeu AN ne sont pas concernés. Cette règle ne couvre que la
 * boucle de l'ingestion AN : l'admin (`endMandate`, `reopenMandate`), la fusion
 * de fiches doublons et le seed écrivent aussi dans `mandates`, hors de cette règle.
 * Une fin publiée par la source sur un mandat gouvernemental ouvert est appliquée
 * directement par l'upsert (voir `officials.ts`, point ouvert dans la PR).
 *
 * La simulation reproduit à l'identique la boucle de rapprochement de
 * `upsert/officials.ts` (même ordre, même mise à jour de la cible, même insertion
 * des mandats absents, même report de fin pour une réouverture). Toute
 * modification de cette boucle doit se répercuter ici.
 */
import { GOVERNMENT_MANDATE_TYPES } from '@elupedia/shared';
import {
  matchMandate,
  type ExistingMandate,
  type SourceMandate,
} from './mandate-match.js';

export interface GovernmentChanges {
  /** Mandats gouvernementaux ouverts, non rapprochés, à proposer en fermeture. */
  closures: ExistingMandate[];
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
  let syntheticId = 0;

  for (const m of sourceMandates) {
    const { target, endDate } = matchMandate(work, m);
    if (target) {
      matched.add(target.id);
      // Réouverture : la source publie un mandat gouvernemental en cours alors
      // que la base le tient clos. L'upsert garde alors la fin existante.
      const reopen =
        GOVERNMENT_MANDATE_TYPES.has(m.type) &&
        target.endDate !== null &&
        endDate === null;
      if (reopen) openingIds.add(target.id);
      target.startDate = m.mandat_debut;
      target.endDate = reopen ? target.endDate : endDate;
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
  // type, protège le mandat ouvert en base de toute fermeture.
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
  const openings = [...openingIds].map((id) => originalById.get(id)!);

  return { closures, openings };
}
