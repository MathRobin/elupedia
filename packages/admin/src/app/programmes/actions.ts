'use server';

/**
 * Actions serveur de /programmes (M23T3) : candidatures présidentielles et
 * propositions de programme. Lectures pour la page, écritures pour la saisie.
 *
 * Droits : admin et moderator (même périmètre que /moderation), vérifiés à
 * chaque appel par `requireEditor`. L'auteur enregistré est l'e-mail de la
 * session. #592 : droit d'écriture des modérateurs décidé et documenté dans
 * docs/DOMAINS.md (section admin). Figé par actions.test.ts.
 *
 * Traçabilité : chaque création, modification et changement de statut d'une
 * proposition écrit une ligne `proposal_revisions` (action, auteur, snapshot
 * de l'état après) dans le même `db.batch`. Neon HTTP n'a pas de transaction
 * interactive, mais `batch` s'exécute en une seule transaction côté serveur.
 *
 * Aucune suppression physique : une proposition retirée passe au statut
 * `withdrawn` et reste visible dans son historique.
 *
 * Validation : voir validation.ts. Un candidat sans proposition, et une
 * élection sans candidat, sont des états valides.
 */
import { asc, eq } from 'drizzle-orm';
import {
  createDb,
  themes,
  elections,
  candidates,
  proposals,
  proposalRevisions,
  officials,
  type ProposalStatus,
} from '@elupedia/shared';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import {
  validateCandidate,
  validateProposal,
  validateStatus,
  buildRevisionSnapshot,
  type ValidationResult,
} from './validation';

const db = createDb();

/** Rôles autorisés à saisir (identique à /moderation). */
async function requireEditor(): Promise<string> {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const email = session?.user?.email;
  if (!role || (role !== 'admin' && role !== 'moderator') || !email) {
    throw new Error('Forbidden');
  }
  return email;
}

function unwrap<T>(result: ValidationResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export async function listElections() {
  await requireEditor();
  return db
    .select({
      id: elections.id,
      type: elections.type,
      year: elections.year,
      label: elections.label,
      firstRoundDate: elections.firstRoundDate,
    })
    .from(elections)
    .orderBy(asc(elections.year));
}

export async function listThemes() {
  await requireEditor();
  return db
    .select({ id: themes.id, slug: themes.slug, label: themes.label })
    .from(themes)
    .orderBy(asc(themes.sortOrder), asc(themes.label));
}

export async function listCandidates(electionId: string) {
  await requireEditor();
  return db
    .select({
      id: candidates.id,
      slug: candidates.slug,
      firstName: candidates.firstName,
      lastName: candidates.lastName,
      party: candidates.party,
      declaration: candidates.declaration,
      declarationNote: candidates.declarationNote,
      officialId: candidates.officialId,
      officialSlug: officials.slug,
    })
    .from(candidates)
    .leftJoin(officials, eq(candidates.officialId, officials.id))
    .where(eq(candidates.electionId, electionId))
    .orderBy(asc(candidates.lastName), asc(candidates.firstName));
}

export async function listProposals(candidateId: string) {
  await requireEditor();
  return db
    .select({
      id: proposals.id,
      themeId: proposals.themeId,
      themeLabel: themes.label,
      quote: proposals.quote,
      quoteKind: proposals.quoteKind,
      sourceUrl: proposals.sourceUrl,
      publishedAt: proposals.publishedAt,
      status: proposals.status,
      createdBy: proposals.createdBy,
      updatedBy: proposals.updatedBy,
      updatedAt: proposals.updatedAt,
    })
    .from(proposals)
    .innerJoin(themes, eq(proposals.themeId, themes.id))
    .where(eq(proposals.candidateId, candidateId))
    .orderBy(asc(themes.sortOrder), asc(proposals.collectedAt));
}

export async function listProposalRevisions(proposalId: string) {
  await requireEditor();
  return db
    .select({
      id: proposalRevisions.id,
      action: proposalRevisions.action,
      author: proposalRevisions.author,
      changedAt: proposalRevisions.changedAt,
      snapshot: proposalRevisions.snapshot,
    })
    .from(proposalRevisions)
    .where(eq(proposalRevisions.proposalId, proposalId))
    .orderBy(asc(proposalRevisions.changedAt));
}

/**
 * Résout le slug de fiche élu saisi dans le formulaire en `officialId`. Un
 * slug inconnu est refusé plutôt que laissé vide : le rattachement est
 * optionnel, mais une faute de frappe ne doit pas passer inaperçue.
 */
async function withResolvedOfficial(
  raw: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const officialSlug =
    typeof raw.officialSlug === 'string' ? raw.officialSlug.trim() : '';
  if (officialSlug === '') return { ...raw, officialId: null };
  const [official] = await db
    .select({ id: officials.id })
    .from(officials)
    .where(eq(officials.slug, officialSlug))
    .limit(1);
  if (!official)
    throw new Error(`Aucune fiche élu avec le slug « ${officialSlug} ».`);
  return { ...raw, officialId: official.id };
}

export async function createCandidate(raw: Record<string, unknown>) {
  await requireEditor();
  const input = unwrap(validateCandidate(await withResolvedOfficial(raw)));
  await db.insert(candidates).values(input);
  revalidatePath('/programmes');
}

export async function updateCandidate(
  candidateId: string,
  raw: Record<string, unknown>,
) {
  await requireEditor();
  const input = unwrap(validateCandidate(await withResolvedOfficial(raw)));
  await db
    .update(candidates)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(candidates.id, candidateId));
  revalidatePath('/programmes');
}

export async function createProposal(raw: Record<string, unknown>) {
  const author = await requireEditor();
  const input = unwrap(validateProposal(raw));
  const id = crypto.randomUUID();
  const now = new Date();
  const state = {
    candidateId: input.candidateId,
    themeId: input.themeId,
    quote: input.quote,
    quoteKind: input.quoteKind,
    sourceUrl: input.sourceUrl,
    publishedAt: input.publishedAt,
    status: 'draft' as ProposalStatus,
  };
  await db.batch([
    db.insert(proposals).values({
      id,
      ...state,
      createdBy: author,
      updatedBy: author,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(proposalRevisions).values({
      proposalId: id,
      action: 'create',
      author,
      snapshot: buildRevisionSnapshot(state),
      changedAt: now,
    }),
  ]);
  revalidatePath('/programmes');
}

/**
 * Modifie le texte, la source, le thème, la nature ou la date d'une
 * proposition. Le statut ne change pas ici : il faut `setProposalStatus`.
 */
export async function updateProposal(
  proposalId: string,
  raw: Record<string, unknown>,
) {
  const author = await requireEditor();
  const input = unwrap(validateProposal(raw));
  const [existing] = await db
    .select()
    .from(proposals)
    .where(eq(proposals.id, proposalId))
    .limit(1);
  if (!existing) throw new Error('Proposition introuvable.');

  const now = new Date();
  const state = {
    candidateId: input.candidateId,
    themeId: input.themeId,
    quote: input.quote,
    quoteKind: input.quoteKind,
    sourceUrl: input.sourceUrl,
    publishedAt: input.publishedAt,
    status: existing.status,
  };
  await db.batch([
    db
      .update(proposals)
      .set({ ...state, updatedBy: author, updatedAt: now })
      .where(eq(proposals.id, proposalId)),
    db.insert(proposalRevisions).values({
      proposalId,
      action: 'update',
      author,
      snapshot: buildRevisionSnapshot(state),
      changedAt: now,
    }),
  ]);
  revalidatePath('/programmes');
}

/**
 * Changement de statut explicite : publication (validation humaine) ou retrait.
 * Une même valeur ne produit ni écriture ni ligne d'historique.
 */
export async function setProposalStatus(
  proposalId: string,
  rawStatus: unknown,
) {
  const author = await requireEditor();
  const status = unwrap(validateStatus(rawStatus));
  const [existing] = await db
    .select()
    .from(proposals)
    .where(eq(proposals.id, proposalId))
    .limit(1);
  if (!existing) throw new Error('Proposition introuvable.');
  if (existing.status === status) return;

  const now = new Date();
  const state = {
    candidateId: existing.candidateId,
    themeId: existing.themeId,
    quote: existing.quote,
    quoteKind: existing.quoteKind,
    sourceUrl: existing.sourceUrl,
    publishedAt: existing.publishedAt,
    status,
  };
  await db.batch([
    db
      .update(proposals)
      .set({ status, updatedBy: author, updatedAt: now })
      .where(eq(proposals.id, proposalId)),
    db.insert(proposalRevisions).values({
      proposalId,
      action: 'status',
      author,
      snapshot: buildRevisionSnapshot(state),
      changedAt: now,
    }),
  ]);
  revalidatePath('/programmes');
}
