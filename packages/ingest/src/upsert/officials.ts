/**
 * Upsert des députés (et de leurs mandats passés, y compris sénatoriaux) à
 * partir de l'open data de l'Assemblée nationale
 * (`sources/assemblee-nationale.ts`), appelé par `run-an.ts` (`ingest:an`).
 *
 * Tables écrites : `officials`, `mandates`, `mandate_proposals` et `data_provenance`.
 *
 * Clés de rapprochement :
 * - official : `an_id` ; sinon nom + prénom + date de naissance parmi les
 *   officials sans `an_id` (fiche créée par le Sénat, cf. `upsert/senators.ts`),
 *   auquel cas la fiche est rattachée plutôt que dupliquée ;
 * - mandat : official + type + date de début, puis, pour un mandat en cours,
 *   le mandat actif du même type (voir les commentaires dans la boucle).
 *
 * Garde-fous (#759, #760) : un intervalle vide publié par la source n'est pas
 * écrit ; un mandat en cours d'un élu décédé n'est pas clos ici, il est signalé
 * (#779) ; un mandat clos à la date de décès par la réparation reste clos ; un
 * mandat sénateur clos à quelques jours près est le même
 * mandat que celui du Sénat (début gardé, voir mandate-match.ts).
 *
 * Idempotent. Jamais écrasés : le `slug` existant (URLs publiques), la
 * `photo_url` Sénat quand l'AN n'en a pas, le `department` d'un mandat déjà
 * connu, et une `end_date` posée par une source plus à jour.
 * Une erreur sur un député interrompt tout le lot (throw).
 *
 * Mandats gouvernementaux (#475) : l'ingestion n'écrit ni fermeture ni réouverture
 * dans `mandates`. Pour un élu présent dans le jeu AN, elle enregistre des
 * propositions dans `mandate_proposals` (règle et simulation dans
 * `government-closure.ts`, écriture dans `mandate-proposals.ts`) :
 * fermeture d'un mandat ouvert absent de la source (sauf règle A : mandat
 * ministériel remplacé par un mandat en cours du même type), fermeture à la date
 * publiée quand la source publie la fin d'un mandat ouvert rapproché, réouverture
 * d'un mandat clos que la source publie en cours. `planGovernmentProposals` fait le
 * même calcul en lecture seule (dry-run, `ingest:an:gov-proposals`).
 *
 * Corrections (#487) : les mandats corrigés (`mandate_corrections`) et les lignes
 * source qui leur correspondent sont retirés en amont (`upsert/mandate-corrections.ts`,
 * `loadCorrectionGuards`) : rien n'est recréé, rouvert ni reproposé.
 *
 * Attribution du slug à la création : `upsert/slug-pool.ts` (#608), qui tient compte de
 * `official_slug_redirects`.
 */
import { loadTakenSlugs, uniqueSlug } from './slug-pool.js';
import { type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import {
  officials,
  mandates,
  mandateProposals,
  GOVERNMENT_MANDATE_TYPES,
  photoCreditResetFor,
} from '@elupedia/shared';
import { eq, and, isNull, isNotNull, inArray } from 'drizzle-orm';
import type { Depute } from '../sources/assemblee-nationale.js';
import { writeProvenance } from './provenance.js';
import {
  endDateAfterDeath,
  isEmptyRange,
  matchMandate,
  type ExistingMandate,
} from './mandate-match.js';
import { planGovernmentChanges } from './government-closure.js';
import {
  closureProposal,
  endDateProposal,
  openingProposal,
  insertMandateProposals,
} from './mandate-proposals.js';
import {
  loadCorrectionGuards,
  guardExistingMandates,
  guardSourceMandates,
} from './mandate-corrections.js';
import { logger } from '../logger.js';

/** Un log d'avancement tous les N députés. */
const LOG_CHUNK_SIZE = 50;

function slugify(firstName: string, lastName: string): string {
  return `${firstName}-${lastName}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

const SOURCE_NAME = 'Assemblée nationale - Open Data';
const LEGAL_BASIS =
  'Données publiques de mandat parlementaire (art. L311-1 CRPA)';

/** Date du run au format `YYYY-MM-DD` (UTC : le DAG tourne à 01:30 UTC). */
function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Upsert de chaque député : fiche `officials`, tous ses mandats, provenance.
 * Retourne `{ officialId, anId }` par député traité. Lève à la première
 * erreur après l'avoir loguée avec sa cause Postgres.
 *
 * `options.runDate` : date proposée pour la fermeture des mandats gouvernementaux
 * absents de la source, et date du snapshot (défaut : aujourd'hui, UTC).
 */
export async function upsertOfficials(
  db: NeonHttpDatabase,
  deputes: Depute[],
  options: { runDate?: string } = {},
) {
  const runDate = options.runDate ?? todayIsoDate();
  const results = [];
  let proposalsCreated = 0;

  const allSlugs = await db.select({ slug: officials.slug }).from(officials);
  const takenSlugs = await loadTakenSlugs(
    db,
    allSlugs.map((o) => o.slug),
  );
  const correctionGuards = await loadCorrectionGuards(db);

  for (let i = 0; i < deputes.length; i++) {
    const depute = deputes[i];
    const anId = depute.id_an;

    if (i % LOG_CHUNK_SIZE === 0) {
      logger.info(`  [${i + 1}/${deputes.length}] traitement des officials...`);
    }

    try {
      const existing = await db
        .select({ id: officials.id, slug: officials.slug })
        .from(officials)
        .where(eq(officials.anId, anId))
        .limit(1);

      let officialId: string;

      const computeSlug = () =>
        uniqueSlug(takenSlugs, slugify(depute.prenom, depute.nom));

      if (existing.length > 0) {
        officialId = existing[0].id;
        await db
          .update(officials)
          .set({
            firstName: depute.prenom,
            lastName: depute.nom,
            // Vide pour certains membres du Gouvernement jamais parlementaires
            // (dateNais nul côté AN) : une chaîne vide n'est pas une date.
            birthDate: depute.date_naissance || null,
            photoUrl: depute.photo_url ?? null,
            // Crédit vidé seulement si la photo change (#727).
            ...photoCreditResetFor(depute.photo_url ?? null),
            deathDate: depute.death_date ?? null,
            slug: existing[0].slug ?? computeSlug(),
            full: depute.full,
            updatedAt: new Date(),
          })
          .where(eq(officials.id, officialId));
      } else {
        // Fiche déjà créée par l'ingestion Sénat (sans an_id) pour la même
        // personne : on la rattache au lieu d'en créer une deuxième.
        const senatMatch = depute.date_naissance
          ? await db
              .select({
                id: officials.id,
                slug: officials.slug,
                photoUrl: officials.photoUrl,
              })
              .from(officials)
              .where(
                and(
                  eq(officials.lastName, depute.nom),
                  eq(officials.firstName, depute.prenom),
                  eq(officials.birthDate, depute.date_naissance),
                  isNull(officials.anId),
                ),
              )
              .limit(1)
          : [];

        if (senatMatch.length > 0) {
          officialId = senatMatch[0].id;
          await db
            .update(officials)
            .set({
              anId,
              firstName: depute.prenom,
              lastName: depute.nom,
              birthDate: depute.date_naissance || null,
              photoUrl: depute.photo_url ?? senatMatch[0].photoUrl,
              ...photoCreditResetFor(
                depute.photo_url ?? senatMatch[0].photoUrl,
              ),
              deathDate: depute.death_date ?? null,
              slug: senatMatch[0].slug ?? computeSlug(),
              full: depute.full,
              updatedAt: new Date(),
            })
            .where(eq(officials.id, officialId));
        } else {
          const [inserted] = await db
            .insert(officials)
            .values({
              firstName: depute.prenom,
              lastName: depute.nom,
              anId,
              birthDate: depute.date_naissance || null,
              photoUrl: depute.photo_url ?? null,
              deathDate: depute.death_date ?? null,
              slug: computeSlug(),
              full: depute.full,
            })
            .returning();
          officialId = inserted!.id;
        }
      }

      // Tous les mandats connus de l'élu, une seule requête ; le rapprochement
      // mandat par mandat est fait en mémoire (voir mandate-match.ts).
      // Mandats corrigés (#487) : retirés de la base et de la source, pour ne
      // pas être recréés, rouverts ni reproposés.
      const guard = correctionGuards.get(officialId);
      const existingMandates = guardExistingMandates(
        await db
          .select({
            id: mandates.id,
            type: mandates.type,
            startDate: mandates.startDate,
            endDate: mandates.endDate,
            department: mandates.department,
            district: mandates.district,
          })
          .from(mandates)
          .where(eq(mandates.officialId, officialId)),
        guard,
      );
      const sourceMandates = guardSourceMandates(depute.allMandates, guard);

      // Propositions gouvernementales calculées avant la boucle, sur l'état en
      // base : même ordre de rapprochement que la boucle ci-dessous.
      const governmentChanges = planGovernmentChanges(
        existingMandates,
        sourceMandates,
      );

      for (const m of sourceMandates) {
        // Intervalle vide publié par la source : jamais écrit (#759).
        if (isEmptyRange(m.mandat_debut, m.mandat_fin ?? null)) {
          logger.warn(
            `  Mandat ${m.type} ignoré (fin ${m.mandat_fin} non postérieure au début ${m.mandat_debut}) : ${depute.prenom} ${depute.nom}`,
          );
          continue;
        }
        const match = matchMandate(existingMandates, m);
        const target = match.target;
        // Élu décédé (#760, révisé #779) : un mandat ouvert n'est pas clos
        // ici, il est signalé ; un mandat clos à la date de décès reste clos.
        const endDate = endDateAfterDeath(
          match.endDate,
          target?.endDate ?? null,
          depute.death_date,
        );
        if (
          endDate === null &&
          depute.death_date &&
          m.mandat_debut <= depute.death_date
        ) {
          logger.warn(
            `  Mandat ouvert d'un élu décédé le ${depute.death_date} (non clos automatiquement, #779) : ${depute.prenom} ${depute.nom} ; voir check:coherence (active_mandate_after_death) et ingest:mandats:repair --rule deces`,
          );
        }

        // Le mandat sénateur en cours peut aussi provenir de senators.ts (open
        // data Sénat, toujours renseigné en département) : ne pas écraser un
        // département déjà connu par une valeur vide quand cette source (AN)
        // n'a pas l'info pour ce mandat.
        // Mandat gouvernemental : pas de circonscription ni de groupe,
        // `district` porte l'intitulé du portefeuille.
        const isGovernment = GOVERNMENT_MANDATE_TYPES.has(m.type);
        const department = isGovernment
          ? null
          : m.nom_circo || target?.department || null;

        // Pas de circonscription numérotée pour un sénateur ; num_circo = 0
        // signifie « inconnu » côté AN.
        const district = isGovernment
          ? (m.intitule ?? null)
          : m.type === 'senateur' || m.num_circo === 0
            ? null
            : `${m.num_circo}e circonscription`;
        const politicalGroup = isGovernment ? null : (m.groupe_sigle ?? null);

        // Mandat gouvernemental dont le statut ouvert/clos diffère de la source :
        // la base garde son statut, l'écart devient une proposition
        // (mandate_proposals). Réouverture : fin existante gardée. Fermeture
        // publiée : fin non écrite, proposée à la date publiée.
        const statusBlocked =
          isGovernment &&
          target !== null &&
          (target.endDate === null) !== (endDate === null);
        const writtenEndDate = statusBlocked ? target.endDate : endDate;

        if (!target) {
          const [inserted] = await db
            .insert(mandates)
            .values({
              officialId,
              type: m.type,
              district,
              department,
              startDate: m.mandat_debut,
              endDate,
              politicalGroup,
            })
            .returning({ id: mandates.id });
          existingMandates.push({
            id: inserted!.id,
            type: m.type,
            startDate: m.mandat_debut,
            endDate,
            department,
            district,
          });
        } else {
          await db
            .update(mandates)
            .set({
              district,
              department,
              // Rapprochement à quelques jours près (#759) : la date de début
              // déjà en base est gardée, l'autre source ne la réécrit pas.
              startDate: match.tolerant ? target.startDate : m.mandat_debut,
              endDate: writtenEndDate,
              politicalGroup,
              updatedAt: new Date(),
            })
            .where(eq(mandates.id, target.id));
          target.startDate = match.tolerant ? target.startDate : m.mandat_debut;
          target.endDate = writtenEndDate;
          target.department = department;
        }
      }

      // Propositions (#475) : aucune écriture dans `mandates` pour la fermeture
      // ou la réouverture d'un mandat gouvernemental.
      const proposals = [
        ...governmentChanges.closures.map((r) =>
          closureProposal(officialId, r, runDate),
        ),
        ...governmentChanges.endDates.map((r) =>
          endDateProposal(officialId, r.mandate, r.proposedDate, runDate),
        ),
        ...governmentChanges.openings.map((r) =>
          openingProposal(officialId, r, runDate),
        ),
      ];
      for (const r of governmentChanges.endDates) {
        logger.info(
          `  Proposition de fermeture au ${r.proposedDate} (fin publiée par l'AN) : ${depute.prenom} ${depute.nom}, ${r.mandate.type} débuté le ${r.mandate.startDate}`,
        );
      }
      for (const r of governmentChanges.closures) {
        logger.info(
          `  Proposition de fermeture au ${runDate} (absent de la source AN) : ${depute.prenom} ${depute.nom}, ${r.type} débuté le ${r.startDate}`,
        );
      }
      for (const r of governmentChanges.openings) {
        logger.info(
          `  Proposition de réouverture : ${depute.prenom} ${depute.nom}, ${r.type} débuté le ${r.startDate} (publié en cours par l'AN)`,
        );
      }
      proposalsCreated += await insertMandateProposals(db, proposals);

      await writeProvenance(db, {
        sourceTable: 'officials',
        sourceRecordId: anId,
        sourceName: SOURCE_NAME,
        sourceUrl: `https://www.assemblee-nationale.fr/dyn/deputes/${anId}`,
        legalBasis: LEGAL_BASIS,
        rawData: depute.full,
      });

      results.push({ officialId, anId });
    } catch (error) {
      logger.error(
        `  Failed processing depute ${anId} (${depute.prenom} ${depute.nom}): ${error instanceof Error ? error.message : String(error)}`,
      );
      // Drizzle enveloppe l'erreur Postgres : la vraie cause (violation
      // d'unicité, etc.) est dans error.cause, jamais imprimée sinon.
      const cause = (error as { cause?: unknown })?.cause;
      if (cause) {
        logger.error(
          `  Cause: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
      throw error;
    }
  }

  logger.info(
    `Officials: ${results.length} deputes processed, ${proposalsCreated} proposition(s) gouvernementale(s) écrite(s) (créée(s) ou mise(s) à jour)`,
  );
  return results;
}

/**
 * Une fin publiée est déjà écrite si la proposition existante est décidée, ou en
 * attente avec la même date et le même motif : l'upsert ne la réécrit pas.
 */
function endDateAlreadyWritten(
  existing:
    { status: string; proposedDate: string | null; reason: string } | undefined,
  officialId: string,
  mandate: ExistingMandate,
  proposedDate: string,
  runDate: string,
): boolean {
  if (!existing) return false;
  if (existing.status !== 'pending') return true;
  const reason = endDateProposal(
    officialId,
    mandate,
    proposedDate,
    runDate,
  ).reason;
  return existing.proposedDate === proposedDate && existing.reason === reason;
}

/** Une proposition gouvernementale que le prochain run écrirait. */
export interface PlannedGovernmentProposal {
  kind: 'closure' | 'opening';
  mandateId: string;
  officialId: string;
  anId: string;
  mandateType: string;
  startDate: string;
  /** Date proposée (fermeture) ; null pour une réouverture. */
  proposedDate: string | null;
  /**
   * Vrai si l'écriture ne changerait rien pour ce mandat : fermeture pour absence
   * ou réouverture existantes (tous statuts) ; fin publiée déjà décidée, ou en
   * attente avec la même date et le même motif.
   */
  alreadyProposed: boolean;
}

/**
 * Dry-run des propositions gouvernementales (#475) : lit la base, n'écrit rien.
 * Même calcul que `upsertOfficials` : même fonction (`planGovernmentChanges`),
 * même état de départ pour les mandats gouvernementaux (clos et ouverts).
 *
 * Périmètre : les fiches ayant déjà un `an_id`. Un mandat gouvernemental n'est
 * écrit que par l'étape AN, qui pose l'`an_id` de la fiche dans le même passage :
 * une fiche sans `an_id` ne porte donc pas de mandat gouvernemental.
 */
export async function planGovernmentProposals(
  db: NeonHttpDatabase,
  deputes: Depute[],
  runDate: string = todayIsoDate(),
): Promise<PlannedGovernmentProposal[]> {
  const deputeByAnId = new Map(deputes.map((d) => [d.id_an, d]));

  const officialRows = await db
    .select({ id: officials.id, anId: officials.anId })
    .from(officials)
    .where(isNotNull(officials.anId));
  const officialIdByAnId = new Map<string, string>();
  for (const o of officialRows) {
    if (o.anId && deputeByAnId.has(o.anId)) officialIdByAnId.set(o.anId, o.id);
  }

  // Tous les mandats gouvernementaux, clos inclus : la boucle d'écriture voit
  // aussi les clos (renouvellement, réouverture, voir matchMandate).
  const governmentRows = await db
    .select({
      id: mandates.id,
      officialId: mandates.officialId,
      type: mandates.type,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      department: mandates.department,
      district: mandates.district,
    })
    .from(mandates)
    .where(inArray(mandates.type, [...GOVERNMENT_MANDATE_TYPES]));

  const proposalRows = await db
    .select({
      kind: mandateProposals.kind,
      mandateId: mandateProposals.mandateId,
      status: mandateProposals.status,
      proposedDate: mandateProposals.proposedDate,
      reason: mandateProposals.reason,
    })
    .from(mandateProposals);
  const proposedRows = new Map(
    proposalRows.map((p) => [`${p.kind}:${p.mandateId}`, p]),
  );

  const correctionGuards = await loadCorrectionGuards(db);
  const plan: PlannedGovernmentProposal[] = [];
  for (const [anId, officialId] of officialIdByAnId) {
    const existing: ExistingMandate[] = governmentRows
      .filter((r) => r.officialId === officialId)
      .map((r) => ({
        id: r.id,
        type: r.type,
        startDate: r.startDate,
        endDate: r.endDate,
        department: r.department,
        district: r.district,
      }));
    const guard = correctionGuards.get(officialId);
    const live = guardExistingMandates(existing, guard);
    if (live.length === 0) continue;

    const changes = planGovernmentChanges(
      live,
      guardSourceMandates(deputeByAnId.get(anId)!.allMandates, guard),
    );
    for (const r of changes.closures) {
      plan.push({
        kind: 'closure',
        mandateId: r.id,
        officialId,
        anId,
        mandateType: r.type,
        startDate: r.startDate,
        proposedDate: runDate,
        alreadyProposed: proposedRows.has(`closure:${r.id}`),
      });
    }
    for (const e of changes.endDates) {
      const r = e.mandate;
      plan.push({
        kind: 'closure',
        mandateId: r.id,
        officialId,
        anId,
        mandateType: r.type,
        startDate: r.startDate,
        proposedDate: e.proposedDate,
        alreadyProposed: endDateAlreadyWritten(
          proposedRows.get(`closure:${r.id}`),
          officialId,
          r,
          e.proposedDate,
          runDate,
        ),
      });
    }
    for (const r of changes.openings) {
      plan.push({
        kind: 'opening',
        mandateId: r.id,
        officialId,
        anId,
        mandateType: r.type,
        startDate: r.startDate,
        proposedDate: null,
        alreadyProposed: proposedRows.has(`opening:${r.id}`),
      });
    }
  }
  return plan;
}
