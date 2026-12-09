/**
 * Validation pure des saisies de /programmes (M23T3) : candidatures et
 * propositions de programme. Aucun accès base ; testé dans validation.test.ts.
 *
 * Utilisé par actions.ts avant toute écriture. Les énumérations viennent de
 * packages/shared/src/schema/programmes.ts, les valeurs restent des varchar
 * libres en base : c'est ici qu'elles sont contrôlées.
 *
 * Règles :
 * - une proposition exige une source (URL http/https) et un texte non vide ;
 * - `quote_kind` est explicite : « exact » (citation) ou « summary » (résumé),
 *   jamais déduit du texte (droit d'auteur, M23T1) ;
 * - le statut n'est jamais saisi dans le formulaire de proposition : il change
 *   uniquement par `setProposalStatus` (validation humaine explicite) ;
 * - `buildRevisionSnapshot` fixe la forme du snapshot jsonb écrit dans
 *   proposal_revisions : toujours l'état après l'action, dates en ISO.
 *
 * Abandonné (M23T3) : extraction automatique de propositions depuis un PDF ou
 * une page. Non implémenté : aucune source recensée en M23T1 n'a été testée
 * avec un extracteur, et la saisie assistée reste le mode nominal.
 */
import {
  candidateDeclarationEnum,
  proposalQuoteKindEnum,
  proposalStatusEnum,
  type CandidateDeclaration,
  type ProposalQuoteKind,
  type ProposalStatus,
} from '@elupedia/shared';

export const MAX_QUOTE_LENGTH = 5000;

export interface CandidateInput {
  electionId: string;
  firstName: string;
  lastName: string;
  slug: string;
  party: string | null;
  declaration: CandidateDeclaration;
  declarationNote: string | null;
  officialId: string | null;
}

export interface ProposalInput {
  candidateId: string;
  themeId: string;
  quote: string;
  quoteKind: ProposalQuoteKind;
  sourceUrl: string;
  /** Date ISO « YYYY-MM-DD » ou null. */
  publishedAt: string | null;
}

export type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; error: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function optionalText(value: unknown): string | null {
  const t = text(value);
  return t === '' ? null : t;
}

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function validateCandidate(
  raw: Record<string, unknown>,
): ValidationResult<CandidateInput> {
  const electionId = text(raw.electionId);
  if (!isUuid(electionId)) return { ok: false, error: 'Élection invalide.' };

  const firstName = text(raw.firstName);
  const lastName = text(raw.lastName);
  if (!firstName || !lastName) {
    return { ok: false, error: 'Le prénom et le nom sont obligatoires.' };
  }

  const slug = text(raw.slug);
  if (!SLUG_RE.test(slug)) {
    return {
      ok: false,
      error:
        'Identifiant d’URL invalide : minuscules, chiffres et tirets seulement.',
    };
  }

  const declaration = text(raw.declaration) || 'declared';
  if (!(candidateDeclarationEnum as readonly string[]).includes(declaration)) {
    return { ok: false, error: 'Déclaration de candidature invalide.' };
  }

  const officialId = optionalText(raw.officialId);
  if (officialId !== null && !isUuid(officialId)) {
    return { ok: false, error: 'Fiche élu liée invalide.' };
  }

  return {
    ok: true,
    value: {
      electionId,
      firstName,
      lastName,
      slug,
      party: optionalText(raw.party),
      declaration: declaration as CandidateDeclaration,
      declarationNote: optionalText(raw.declarationNote),
      officialId,
    },
  };
}

export function validateProposal(
  raw: Record<string, unknown>,
): ValidationResult<ProposalInput> {
  const candidateId = text(raw.candidateId);
  if (!isUuid(candidateId)) return { ok: false, error: 'Candidat invalide.' };

  const themeId = text(raw.themeId);
  if (!isUuid(themeId)) return { ok: false, error: 'Thème invalide.' };

  const quote = text(raw.quote);
  if (!quote)
    return { ok: false, error: 'Le texte de la proposition est vide.' };
  if (quote.length > MAX_QUOTE_LENGTH) {
    return {
      ok: false,
      error: `Texte trop long (${MAX_QUOTE_LENGTH} caractères maximum).`,
    };
  }

  const quoteKind = text(raw.quoteKind);
  if (!(proposalQuoteKindEnum as readonly string[]).includes(quoteKind)) {
    return {
      ok: false,
      error: 'Indiquez si le texte est une citation exacte ou un résumé.',
    };
  }

  const sourceUrl = text(raw.sourceUrl);
  if (!isHttpUrl(sourceUrl)) {
    return {
      ok: false,
      error: 'La source doit être une URL complète (http ou https).',
    };
  }

  const publishedAt = optionalText(raw.publishedAt);
  if (publishedAt !== null && !isValidIsoDate(publishedAt)) {
    return { ok: false, error: 'Date de publication invalide (AAAA-MM-JJ).' };
  }

  return {
    ok: true,
    value: {
      candidateId,
      themeId,
      quote,
      quoteKind: quoteKind as ProposalQuoteKind,
      sourceUrl,
      publishedAt,
    },
  };
}

export function validateStatus(raw: unknown): ValidationResult<ProposalStatus> {
  const status = text(raw);
  if (!(proposalStatusEnum as readonly string[]).includes(status)) {
    return { ok: false, error: 'Statut invalide.' };
  }
  return { ok: true, value: status as ProposalStatus };
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** Forme du snapshot jsonb écrit dans proposal_revisions (état après action). */
export interface ProposalSnapshot {
  candidateId: string;
  themeId: string;
  quote: string;
  quoteKind: string;
  sourceUrl: string;
  publishedAt: string | null;
  status: string;
}

export function buildRevisionSnapshot(
  state: ProposalSnapshot,
): ProposalSnapshot {
  return {
    candidateId: state.candidateId,
    themeId: state.themeId,
    quote: state.quote,
    quoteKind: state.quoteKind,
    sourceUrl: state.sourceUrl,
    publishedAt: state.publishedAt,
    status: state.status,
  };
}
