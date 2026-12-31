'use server';

/**
 * Actions serveur de /gouvernement (#484) : mandats gouvernementaux (en cours et terminés),
 * propositions en attente (`mandate_proposals`, #475) et mandats « en
 * mission » (`mandate_corrections`, #487). Réservé au rôle admin : chaque
 * action revérifie `auth()` (`requireAdmin`). L'auteur d'une décision est
 * l'email de la session (lib/auth.ts ne porte pas d'identifiant utilisateur).
 *
 * Lectures : `mandates` + `officials` + `data_provenance` (jeu de données AN,
 * `source_table = 'officials'`), `mandate_proposals`, `mandate_corrections`.
 * Le repérage « en mission » lit seulement `officials.full #> '{acteur,mandats,mandat}'`
 * (voir ./missions.ts). Écritures : via `decideMandateProposal` (./proposals.ts)
 * et `applyMandateCorrection` (packages/ingest, importée telle quelle).
 *
 * Aucune exception brute ne sort de ces actions : les lectures renvoient un
 * `Result` (`{ ok, data }` ou `{ ok: false, message }`), les écritures un
 * `ActionResult`, l'action groupée un rapport par ligne. Les messages passent
 * par `userMessage` (missions.ts) : texte métier seulement, générique sinon.
 * Les identifiants sont contrôlés (UUID) avant toute requête. Chaque écriture
 * revalide /gouvernement.
 *
 * `updateMissionValidee` (#546) : modifie l'objet et le lien d'une décision
 * `mission_validee` existante, sans changer le mandat ni la décision ; la
 * trace (date, auteur, ancienne et nouvelle valeur) va dans la note.
 *
 * `setMandateDecreeUrl` (#538) : lien du décret JORF d'un mandat
 * gouvernemental non erroné, validé par `normalizeDecreeUrl` (vide = NULL).
 * N'écrit que `mandates.decree_url` et, dans le même `db.batch`, la trace
 * `data_provenance` (source « Admin Elupedia », avant, après, auteur), lue par
 * la fiche /elus/[id]. Une valeur inchangée n'écrit rien. La colonne vient de
 * la migration 0059 : avant son application, la liste des mandats gouvernementaux
 * renvoie le message d'erreur générique.
 *
 * `markMandateInformationFausse` (#514) : « Information fausse » sur un seul
 * mandat gouvernemental en cours, appelée par l'onglet « Mandats
 * gouvernementaux » et par la fiche /elus/[id] (modale partagée
 * InformationFausseModal.tsx). Elle relit le mandat (type gouvernemental, sans
 * fin, pas déjà erroné), puis passe par `applyMandateCorrection` : même trace
 * (`mandate_corrections`, email de l'admin) que l'action groupée. Note
 * facultative ; lien source http(s) obligatoire, sans exception (#513). Revalide /gouvernement et la
 * fiche admin de l'élu.
 *
 * `listMissionRows` (#590) : filtres « année de début » (AAAA, 1900 à 2100) et
 * « Sans lien » (booléen), contrôlés par `checkMissionListQuery` (refus
 * explicite, message métier). La composition (listed / filtered / pagination /
 * `startYears`) est dans `composeMissionList` (missions.ts, testée). Retour :
 * `MissionPage`, c'est-à-dire la page plus `startYears`, les années proposées.
 * Aucune donnée n'est envoyée à un tiers depuis cette action.
 */
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  createDb,
  dataProvenance,
  GOVERNMENT_MANDATE_TYPES,
  mandateCorrections,
  mandateProposals,
  mandates,
  officials,
} from '@elupedia/shared';
import { normalizeDecreeUrl } from '@elupedia/shared/src/decree-url.js';
import {
  applyMandateCorrection,
  updateMissionValideeDecision,
} from '@elupedia/ingest/src/upsert/mandate-corrections.js';
import { revalidatePath } from 'next/cache';
import { auth } from '@/lib/auth';
import { decideMandateProposal, type ProposalDecision } from './proposals';
import {
  DecisionError,
  buildMissionRows,
  checkBatchIds,
  checkInformationFausseSource,
  checkInformationFausseTarget,
  isIsoDate,
  checkMissionListQuery,
  composeMissionList,
  type MissionPage,
  guard,
  isUuid,
  runInformationFausseBatch,
  userMessage,
  validateMissionInput,
  type BatchReport,
  type MissionCandidate,
  type MissionCorrection,
  type MissionDecision,
  type MissionFilter,
  type MissionRow,
  type Result,
} from './missions';

const db = createDb();

const PATH = '/gouvernement';

/** Résultat d'une action unitaire. */
export interface ActionResult {
  ok: boolean;
  message: string;
  /** Vrai quand la fiche AN de l'élu manque : la décision demande le jeu de données. */
  needsDataset?: boolean;
}

/** Vérifie le rôle admin et renvoie l'email de l'administrateur connecté. */
async function requireAdmin(): Promise<string> {
  const session = await auth();
  const user = session?.user as
    { role?: string; email?: string | null } | undefined;
  if (user?.role !== 'admin' || !user.email) {
    throw new DecisionError('accès réservé au rôle admin');
  }
  return user.email.trim().toLowerCase();
}

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function personName(first: string, last: string): string {
  return `${first} ${last}`;
}

export interface GovernmentMandateRow {
  mandateId: string;
  officialId: string;
  name: string;
  slug: string | null;
  type: string;
  district: string | null;
  startDate: string;
  source: string | null;
  /** Fin du mandat, null tant qu'il est en cours (#538, lot 3). */
  endDate: string | null;
  /** Lien du décret JORF (#538), null s'il n'est pas renseigné. */
  decreeUrl: string | null;
}

/**
 * Mandats gouvernementaux non erronés, en cours et terminés (#538, lot 3) : le
 * filtre par portée se fait côté client (./government-scope.ts), la liste
 * complète tient en une lecture.
 */
export async function listGovernmentMandates(): Promise<
  Result<GovernmentMandateRow[]>
> {
  return guard(readGovernmentMandates);
}

async function readGovernmentMandates(): Promise<GovernmentMandateRow[]> {
  await requireAdmin();
  const rows = await db
    .select({
      mandateId: mandates.id,
      officialId: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      slug: officials.slug,
      type: mandates.type,
      district: mandates.district,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      source: dataProvenance.sourceName,
      decreeUrl: mandates.decreeUrl,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .leftJoin(
      dataProvenance,
      and(
        eq(dataProvenance.sourceTable, 'officials'),
        eq(dataProvenance.sourceRecordId, officials.anId),
      ),
    )
    .where(
      and(
        inArray(mandates.type, [...GOVERNMENT_MANDATE_TYPES]),
        eq(mandates.erroneous, false),
      ),
    )
    .orderBy(
      asc(officials.lastName),
      asc(officials.firstName),
      asc(mandates.id),
    );
  return rows.map((r) => ({
    mandateId: r.mandateId,
    officialId: r.officialId,
    name: personName(r.firstName, r.lastName),
    slug: r.slug,
    type: r.type,
    district: r.district,
    startDate: r.startDate,
    endDate: r.endDate,
    source: r.source,
    decreeUrl: r.decreeUrl,
  }));
}

export interface DecreeUrlResult {
  ok: boolean;
  message: string;
  /** Valeur en base après l'action (réussite seulement). */
  decreeUrl?: string | null;
}

/** Enregistre ou retire le lien du décret JORF d'un mandat gouvernemental (#538). */
export async function setMandateDecreeUrl(input: {
  mandateId: string;
  decreeUrl: string;
}): Promise<DecreeUrlResult> {
  try {
    const by = await requireAdmin();
    if (!isUuid(input.mandateId)) {
      return { ok: false, message: 'identifiant de mandat invalide' };
    }
    const { value, error } = normalizeDecreeUrl(input.decreeUrl);
    if (error) return { ok: false, message: error };
    const [mandate] = await db
      .select({
        officialId: mandates.officialId,
        type: mandates.type,
        erroneous: mandates.erroneous,
        decreeUrl: mandates.decreeUrl,
      })
      .from(mandates)
      .where(eq(mandates.id, input.mandateId))
      .limit(1);
    if (!mandate) return { ok: false, message: 'mandat introuvable' };
    if (
      ![...GOVERNMENT_MANDATE_TYPES].includes(mandate.type) ||
      mandate.erroneous
    ) {
      return {
        ok: false,
        message:
          'saisie refusée : le mandat n’est pas un mandat gouvernemental valide',
      };
    }
    if (mandate.decreeUrl === value) {
      return { ok: true, message: 'Aucune modification.', decreeUrl: value };
    }
    await db.batch([
      db
        .update(mandates)
        .set({ decreeUrl: value })
        .where(eq(mandates.id, input.mandateId)),
      db.insert(dataProvenance).values({
        sourceTable: 'mandates',
        sourceRecordId: input.mandateId,
        sourceName: 'Admin Elupedia',
        sourceUrl: '',
        legalBasis:
          "Correction manuelle par l'équipe (données publiques de mandat)",
        rawData: {
          field: 'decreeUrl',
          before: mandate.decreeUrl,
          after: value,
          by,
        },
        fetchedAt: new Date(),
      }),
    ]);
    revalidatePath(PATH);
    revalidatePath(`/elus/${mandate.officialId}`);
    return {
      ok: true,
      message: value ? 'Décret enregistré.' : 'Décret retiré.',
      decreeUrl: value,
    };
  } catch (e) {
    return { ok: false, message: decreeErrorMessage(e) };
  }
}

/** Refus de la contrainte CHECK en clair ; le reste passe par `userMessage`. */
function decreeErrorMessage(e: unknown): string {
  const cause = e instanceof Error ? e.cause : undefined;
  if (`${String(e)} ${String(cause)}`.includes('mandates_decree_url_check')) {
    return 'la base refuse ce lien : adresse http(s) du domaine legifrance.gouv.fr attendue';
  }
  return userMessage(e);
}

export interface ProposalRow {
  id: string;
  kind: 'closure' | 'opening';
  officialId: string;
  name: string;
  slug: string | null;
  mandateId: string;
  mandateType: string;
  portfolio: string | null;
  mandateStartDate: string;
  mandateEndDate: string | null;
  reason: string;
  source: string;
  dataset: string;
  snapshotDate: string;
  proposedDate: string | null;
}

/** Propositions en attente, fermetures puis réouvertures. */
export async function listPendingProposals(): Promise<Result<ProposalRow[]>> {
  return guard(readPendingProposals);
}

async function readPendingProposals(): Promise<ProposalRow[]> {
  await requireAdmin();
  const rows = await db
    .select({
      id: mandateProposals.id,
      kind: mandateProposals.kind,
      officialId: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      slug: officials.slug,
      mandateId: mandateProposals.mandateId,
      mandateType: mandateProposals.mandateType,
      portfolio: mandateProposals.portfolio,
      mandateStartDate: mandates.startDate,
      mandateEndDate: mandates.endDate,
      reason: mandateProposals.reason,
      source: mandateProposals.source,
      dataset: mandateProposals.dataset,
      snapshotDate: mandateProposals.snapshotDate,
      proposedDate: mandateProposals.proposedDate,
    })
    .from(mandateProposals)
    .innerJoin(officials, eq(officials.id, mandateProposals.officialId))
    .innerJoin(mandates, eq(mandates.id, mandateProposals.mandateId))
    .where(eq(mandateProposals.status, 'pending'))
    .orderBy(
      asc(mandateProposals.kind),
      asc(officials.lastName),
      asc(officials.firstName),
      asc(mandateProposals.id),
    );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as ProposalRow['kind'],
    officialId: r.officialId,
    name: personName(r.firstName, r.lastName),
    slug: r.slug,
    mandateId: r.mandateId,
    mandateType: r.mandateType,
    portfolio: r.portfolio,
    mandateStartDate: r.mandateStartDate,
    mandateEndDate: r.mandateEndDate,
    reason: r.reason,
    source: r.source,
    dataset: r.dataset,
    snapshotDate: r.snapshotDate,
    proposedDate: r.proposedDate,
  }));
}

/** Valide ou refuse une proposition en attente. */
export async function decideProposal(
  proposalId: string,
  decision: ProposalDecision,
): Promise<ActionResult> {
  try {
    const decidedBy = await requireAdmin();
    if (!isUuid(proposalId)) {
      return { ok: false, message: 'identifiant de proposition invalide' };
    }
    if (decision !== 'accept' && decision !== 'reject') {
      return { ok: false, message: 'décision inconnue' };
    }
    const message = await decideMandateProposal(db, {
      proposalId,
      decision,
      decidedBy,
    });
    revalidatePath(PATH);
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: userMessage(e) };
  }
}

/**
 * Lit les mandats gouvernementaux non erronés et les mandats déjà décidés,
 * avec la fiche AN de chaque élu : une requête, la fiche réduite à
 * `acteur.mandats.mandat` (voir ./missions.ts).
 */
async function loadMissionRows(): Promise<MissionRow[]> {
  const candidates = await db
    .select({
      mandateId: mandates.id,
      officialId: officials.id,
      firstName: officials.firstName,
      lastName: officials.lastName,
      slug: officials.slug,
      mandateType: mandates.type,
      district: mandates.district,
      startDate: mandates.startDate,
      endDate: mandates.endDate,
      erroneous: mandates.erroneous,
      mandats: sql<unknown>`${officials.full} #> '{acteur,mandats,mandat}'`,
      datasetName: dataProvenance.sourceName,
      datasetFetchedAt: dataProvenance.fetchedAt,
    })
    .from(mandates)
    .innerJoin(officials, eq(officials.id, mandates.officialId))
    .leftJoin(
      dataProvenance,
      and(
        eq(dataProvenance.sourceTable, 'officials'),
        eq(dataProvenance.sourceRecordId, officials.anId),
      ),
    )
    .where(
      or(
        and(
          inArray(mandates.type, [...GOVERNMENT_MANDATE_TYPES]),
          eq(mandates.erroneous, false),
        ),
        inArray(
          mandates.id,
          db
            .select({ id: mandateCorrections.mandateId })
            .from(mandateCorrections),
        ),
      ),
    );

  const corrections = await db
    .select({
      mandateId: mandateCorrections.mandateId,
      decision: mandateCorrections.decision,
      endDate: mandateCorrections.endDate,
      sourceUrl: mandateCorrections.sourceUrl,
      missionSubject: mandateCorrections.missionSubject,
      note: mandateCorrections.note,
      decidedBy: mandateCorrections.decidedBy,
      decidedAt: mandateCorrections.decidedAt,
      datasetName: mandateCorrections.datasetName,
      datasetFetchedAt: mandateCorrections.datasetFetchedAt,
    })
    .from(mandateCorrections);

  const candidateRows: MissionCandidate[] = candidates.map((c) => ({
    mandateId: c.mandateId,
    officialId: c.officialId,
    firstName: c.firstName,
    lastName: c.lastName,
    slug: c.slug,
    mandateType: c.mandateType,
    district: c.district,
    startDate: c.startDate,
    endDate: c.endDate,
    erroneous: c.erroneous,
    mandats: c.mandats,
    datasetName: c.datasetName,
    datasetFetchedAt: isoDate(c.datasetFetchedAt),
  }));
  const correctionRows: MissionCorrection[] = corrections.map((c) => ({
    mandateId: c.mandateId,
    decision: c.decision as MissionDecision,
    endDate: c.endDate,
    sourceUrl: c.sourceUrl,
    missionSubject: c.missionSubject,
    note: c.note,
    decidedBy: c.decidedBy,
    decidedAt: c.decidedAt.toISOString(),
    datasetName: c.datasetName,
    datasetFetchedAt: c.datasetFetchedAt,
  }));
  return buildMissionRows(candidateRows, correctionRows);
}

export interface MissionQuery {
  decision: MissionFilter;
  search: string;
  page: number;
  pageSize: number;
  /** Année de début (AAAA), vide pour toutes (#590). */
  year?: string | null;
  /** Seulement les mandats sans lien vers le décret (#590). */
  withoutLink?: boolean;
}

/** Une page des mandats « en mission », filtrée côté serveur (#590 : années proposées incluses). */
export async function listMissionRows(
  query: MissionQuery,
): Promise<Result<MissionPage>> {
  return guard(() => readMissionRows(query));
}

async function readMissionRows(query: MissionQuery): Promise<MissionPage> {
  await requireAdmin();
  const message = checkMissionListQuery(query);
  if (message) throw new DecisionError(message);
  return composeMissionList(await loadMissionRows(), query);
}

export interface MissionDecisionInput {
  mandateId: string;
  decision: MissionDecision;
  endDate?: string;
  sourceUrl?: string;
  note?: string;
  overwriteEndDate?: boolean;
  datasetName?: string;
  datasetFetchedAt?: string;
  /** Objet de la mission (#546), décision `mission_validee` seulement. */
  missionSubject?: string;
}

/** Décision unitaire sur un mandat « en mission » (écrit `mandate_corrections`). */
export async function decideMission(
  input: MissionDecisionInput,
): Promise<ActionResult> {
  try {
    const decidedBy = await requireAdmin();
    if (!isUuid(input.mandateId)) {
      return { ok: false, message: 'identifiant de mandat invalide' };
    }
    const errors = validateMissionInput(input);
    if (errors.length > 0) {
      return { ok: false, message: errors.join(' ; ') };
    }
    await applyMandateCorrection(db, {
      mandateId: input.mandateId,
      decision: input.decision,
      endDate: input.endDate,
      sourceUrl: input.sourceUrl,
      note: input.note,
      overwriteEndDate: input.overwriteEndDate,
      datasetName: input.datasetName,
      datasetFetchedAt: input.datasetFetchedAt,
      missionSubject:
        input.decision === 'mission_validee' ? input.missionSubject : undefined,
      decidedBy,
    });
    revalidatePath(PATH);
    return { ok: true, message: 'Décision enregistrée.' };
  } catch (e) {
    const message = userMessage(e);
    return {
      ok: false,
      message,
      needsDataset: message.includes('provenance absente'),
    };
  }
}

export interface MissionValideeEditInput {
  mandateId: string;
  /** Objet de la mission ; chaîne vide = retirer l'objet. */
  missionSubject: string;
  /** Lien http(s) vers le décret ; chaîne vide = retirer le lien. */
  sourceUrl: string;
}

/**
 * Modifie l'objet et le lien d'une décision `mission_validee` existante (#546).
 * Le mandat et la décision ne changent pas ; l'auteur et la date de la
 * modification sont tracés dans la note (voir `updateMissionValideeDecision`).
 */
export async function updateMissionValidee(
  input: MissionValideeEditInput,
): Promise<ActionResult> {
  try {
    const decidedBy = await requireAdmin();
    if (!isUuid(input.mandateId)) {
      return { ok: false, message: 'identifiant de mandat invalide' };
    }
    const errors = validateMissionInput({
      decision: 'mission_validee',
      sourceUrl: input.sourceUrl,
      missionSubject: input.missionSubject,
    });
    if (errors.length > 0) {
      return { ok: false, message: errors.join(' ; ') };
    }
    await updateMissionValideeDecision(db, {
      mandateId: input.mandateId,
      missionSubject: input.missionSubject.trim() || null,
      sourceUrl: input.sourceUrl.trim() || null,
      updatedBy: decidedBy,
    });
    revalidatePath(PATH);
    return { ok: true, message: 'Décision « Mission validée » modifiée.' };
  } catch (e) {
    return { ok: false, message: userMessage(e) };
  }
}

export interface BatchResult {
  ok: boolean;
  message: string;
  report?: BatchReport;
}

/**
 * « Information fausse » sur une sélection. Un seul lien source (obligatoire,
 * #513) vaut pour toute la sélection. Chaque ligne passe par
 * `applyMandateCorrection` ; une erreur n'arrête pas les autres.
 */
export async function markInformationFausse(
  mandateIds: string[],
  sourceUrl: string,
  note?: string,
): Promise<BatchResult> {
  try {
    const decidedBy = await requireAdmin();
    const idError = checkBatchIds(mandateIds);
    if (idError) return { ok: false, message: idError };
    const sourceError = checkInformationFausseSource(sourceUrl);
    if (sourceError) return { ok: false, message: sourceError };
    const report: BatchReport = await runInformationFausseBatch(
      mandateIds,
      async (id) => {
        await applyMandateCorrection(db, {
          mandateId: id,
          decision: 'information_fausse',
          sourceUrl: sourceUrl.trim(),
          note,
          decidedBy,
        });
      },
    );
    revalidatePath(PATH);
    const ok = report.failures.length === 0;
    return {
      ok,
      message: `${report.succeeded} sur ${report.total} marqué(s) comme information fausse${
        ok ? '' : `, ${report.failures.length} échec(s)`
      }.`,
      report,
    };
  } catch (e) {
    return { ok: false, message: userMessage(e) };
  }
}

export interface InformationFausseInput {
  mandateId: string;
  /** Lien http(s) vers la source qui permet de constater l'erreur (obligatoire, #513). */
  sourceUrl: string;
  note?: string;
  /** Seulement si la fiche AN de l'élu manque (provenance absente). */
  datasetName?: string;
  datasetFetchedAt?: string;
}

/**
 * « Information fausse » sur un mandat gouvernemental en cours (#514), depuis
 * /gouvernement ou la fiche élu. Même mécanisme que l'onglet « en mission » :
 * `applyMandateCorrection`, décision `information_fausse`, auteur = email de la
 * session. Refuse un mandat qui n'est pas gouvernemental, a une fin ou est
 * déjà erroné.
 */
export async function markMandateInformationFausse(
  input: InformationFausseInput,
): Promise<ActionResult> {
  try {
    const decidedBy = await requireAdmin();
    if (!isUuid(input.mandateId)) {
      return { ok: false, message: 'identifiant de mandat invalide' };
    }
    const sourceError = checkInformationFausseSource(input.sourceUrl);
    if (sourceError) return { ok: false, message: sourceError };
    const fetched = input.datasetFetchedAt?.trim() ?? '';
    if (fetched !== '' && !isIsoDate(fetched)) {
      return {
        ok: false,
        message: 'la date de récupération du jeu de données est invalide',
      };
    }
    const [mandate] = await db
      .select({
        officialId: mandates.officialId,
        type: mandates.type,
        endDate: mandates.endDate,
        erroneous: mandates.erroneous,
      })
      .from(mandates)
      .where(eq(mandates.id, input.mandateId))
      .limit(1);
    if (!mandate) return { ok: false, message: 'mandat introuvable' };
    const refusal = checkInformationFausseTarget(mandate);
    if (refusal) return { ok: false, message: refusal };

    await applyMandateCorrection(db, {
      mandateId: input.mandateId,
      decision: 'information_fausse',
      sourceUrl: input.sourceUrl.trim(),
      note: input.note?.trim() || undefined,
      datasetName: input.datasetName?.trim() || undefined,
      datasetFetchedAt: fetched || undefined,
      decidedBy,
    });
    revalidatePath(PATH);
    revalidatePath(`/elus/${mandate.officialId}`);
    return {
      ok: true,
      message:
        'Mandat marqué comme information fausse : il sort de /gouvernement et de la fiche publique.',
    };
  } catch (e) {
    const message = userMessage(e);
    return {
      ok: false,
      message,
      needsDataset: message.includes('provenance absente'),
    };
  }
}
