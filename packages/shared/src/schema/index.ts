/**
 * Agrégateur du schéma Drizzle : ré-exporte chaque table (et les listes de
 * valeurs `*Enum` associées) pour que `drizzle.config.ts`, l'ingest, le
 * site et l'admin importent tout depuis `@elupedia/shared`.
 *
 * Les `*Enum` sont des tableaux TypeScript `as const`, pas des enums
 * Postgres : les colonnes correspondantes restent des varchar libres et
 * rien n'empêche une autre valeur en base.
 *
 * Toute nouvelle table doit être ajoutée ici, sinon drizzle-kit l'ignore et
 * `tests/schema.test.js` échoue.
 */
export { officials } from './officials.js';
export { mandates } from './mandates.js';
export {
  ballots,
  ballotResultEnum,
  type BallotResult,
  type BallotProposer,
} from './ballots.js';
export { votes, votePositionEnum } from './votes.js';
export { staffers } from './staffers.js';
export {
  mandateProposals,
  MANDATE_PROPOSAL_KINDS,
  MANDATE_PROPOSAL_STATUSES,
  type MandateProposalKind,
  type MandateProposalStatus,
} from './mandate-proposals.js';
export {
  mandateCorrections,
  MANDATE_CORRECTION_DECISIONS,
  type MandateCorrectionDecision,
} from './mandate-corrections.js';
export { affiliations } from './affiliations.js';
export {
  interests,
  interestCategoryEnum,
  type InterestCategory,
} from './interests.js';
export { addresses, addressTypeEnum } from './addresses.js';
export {
  externalLinks,
  platformEnum,
  linkStatusEnum,
  linkSourceEnum,
} from './external-links.js';
export { pressMentions } from './press-mentions.js';
export {
  parliamentaryActivity,
  activityTypeEnum,
  amendmentStatusEnum,
} from './parliamentary-activity.js';
export { committees, committeeTypeEnum } from './committees.js';
export { electoralResults } from './electoral-results.js';
export { users, userRoleEnum, accounts, verificationTokens } from './users.js';
export { dataProvenance } from './data-provenance.js';
export {
  declarationSnapshots,
  declarationTypeEnum,
  type DeclarationType,
} from './declaration-snapshots.js';
export { campaignAccounts } from './campaign-accounts.js';
export {
  sponsorships,
  reconciliationResolutionEnum,
  MANUAL_NO_OFFICIAL,
  type ReconciliationResolution,
} from './sponsorships.js';
export {
  municipalElections,
  municipalCandidates,
} from './municipal-elections.js';
export {
  legislativeElections,
  legislativeCandidates,
} from './legislative-elections.js';
export {
  senatorialElections,
  senatorialCandidates,
} from './senatorial-elections.js';
export { decorations } from './decorations.js';
export { ballotGroupPositions } from './ballot-group-positions.js';
export { communeTransparency } from './commune-transparency.js';
export { madadaRequests } from './madada-requests.js';
export { factChecks } from './fact-checks.js';
export {
  videoShorts,
  videoShortBallots,
  videoShortStats,
  videoShortStatusEnum,
  type VideoShortStatus,
} from './video-shorts.js';
export {
  officialAliases,
  officialAliasSources,
  type OfficialAliasSource,
} from './official-aliases.js';
export { officialSlugRedirects } from './official-slug-redirects.js';
export { communes } from './communes.js';
export { communeSlugRedirects } from './commune-slug-redirects.js';
export { europarlAttendance } from './europarl-attendance.js';
export {
  themes,
  elections,
  candidates,
  proposals,
  proposalRevisions,
  ballotThemes,
  proposalStatusEnum,
  proposalQuoteKindEnum,
  candidateDeclarationEnum,
  ballotThemeMethodEnum,
  type ProposalStatus,
  type ProposalQuoteKind,
  type CandidateDeclaration,
  type BallotThemeMethod,
} from './programmes.js';
export { senateSeats, SENATE_SEAT_COUNT } from './senate-seats.js';
export { emailAddresses } from './email-addresses.js';
export {
  emailSubscriptions,
  EMAIL_SUBSCRIPTION_KINDS,
  EMAIL_PLANNED_FORMULAS,
  type EmailSubscriptionKind,
  type EmailPlannedFormula,
} from './email-subscriptions.js';
export { emailOptOuts } from './email-opt-outs.js';
