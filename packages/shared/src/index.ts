/**
 * Point d'entrée public de `@elupedia/shared`.
 *
 * Tout ce que l'ingest, le site et l'admin importent depuis
 * `@elupedia/shared` passe par ici : le client DB, les tables Drizzle
 * (via `schema/index.ts`) et les référentiels/helpers purs (codes
 * départements, couleurs et URLs des groupes politiques, slugs, libellés
 * de mandats, indexabilité d'une fiche). Le package est consommé directement en TypeScript source
 * (`main: src/index.ts`), sans étape de build.
 */
export { createDb } from './db.js';
export * from './schema/index.js';
export { DEPARTMENT_CODES, DEPARTMENT_NAMES } from './department-codes.js';
export { POLITICAL_GROUP_COLORS } from './political-group-colors.js';
export { POLITICAL_GROUP_URLS } from './political-group-urls.js';
export { buildHatvpSlug, buildHatvpUrl } from './hatvp-url.js';
export { slugifyText } from './slugify.js';
export {
  COMMUNE_TYPES,
  COG_TYPECOM_TO_COMMUNE_TYPE,
  buildCommuneSlug,
  communeHref,
  isCommuneCode,
  parseCommuneSlug,
  type CommuneType,
} from './communes.js';
export {
  resolveCommuneSlug,
  type CommuneRow,
  type CommuneSlugResolution,
} from './communes-queries.js';
export {
  MISSION_SUBJECT_MAX_LENGTH,
  normalizeMissionSubject,
  type MissionSubjectCheck,
} from './mission-subject.js';
export { normalizeDecreeUrl, type DecreeUrlCheck } from './decree-url.js';
export { envValue, isUnresolvedEnvPlaceholder } from './env-value.js';
export { normalizePersonName } from './person-name.js';
export {
  PHOTO_HOSTS,
  PHOTO_MAX_BYTES,
  isAllowedPhotoUrl,
  safePhotoUrl,
  fetchAllowedPhoto,
  type AllowedPhoto,
  type FetchAllowedPhotoOptions,
} from './photo-url.js';
export {
  PHOTO_CREDIT_INSTITUTIONS,
  PHOTO_CREDIT_COMMONS_HOSTS,
  stripHtmlToText,
  isHttpsUrl,
  isCommonsPhotoUrl,
  commonsFileNameFromUrl,
  commonsFilePageUrl,
  commonsCreditFromMetadata,
  photoCreditView,
  type CommonsExtMetadata,
  type CommonsCredit,
  type PhotoCreditInput,
  type PhotoCreditView,
} from './photo-credit.js';
export {
  photoCreditResetFor,
  mergedPhotoCredit,
} from './photo-credit-reset.js';
export type { PhotoCreditColumns } from './photo-credit-reset.js';
export { officialAliasKey } from './official-alias-key.js';
export {
  normalizeExternalLinkUrl,
  externalLinkComparisonKey,
} from './external-link-url.js';
export {
  MANDATE_TYPE_LABELS,
  MANDATE_TYPE_DESCRIPTIONS,
  MANDATE_TYPE_PRIORITY,
  GOVERNMENT_MANDATE_TYPES,
  mandateTypeLabel,
  pickPrimaryMandate,
  NON_INDEXABLE_ONLY_TYPES,
  NO_INDEXABILITY_EXCEPTIONS,
  isIndexableOfficial,
  type IndexabilityExceptions,
} from './mandate-labels.js';
export { generateHemicycleSeats } from './hemicycle-layout.js';
export {
  SENATE_LAYOUT,
  SENATE_SEATS_TOTAL,
  senateSeatCoordinates,
  placeSenateVotes,
  senateSeatsApply,
  SENATE_SEATS_VALID_FROM,
} from './senate-layout.js';
export {
  POLITICAL_GROUP_ORDER,
  politicalGroupRank,
} from './political-group-order.js';
export { politicalBloc, type PoliticalBloc } from './political-group-order.js';
export {
  officialBallotSources,
  type BallotSourceLink,
} from './ballot-sources.js';
export {
  ballotChamber,
  isInM23ComparisonPerimeter,
  BALLOT_AN_ID_PREFIXES,
  BALLOT_CHAMBER_LABELS,
  M23_COMPARISON_CHAMBERS,
  type BallotChamber,
} from './ballot-chamber.js';
export {
  computeMepGap,
  MIN_ROLLCALL_DAYS,
  EUROPARL_ATTENDANCE_START_DATE,
  isMandateCoveredByAttendance,
  type MandateWindow,
  type MepDays,
  type MepAttendanceGap,
} from './attendance-gap.js';
export {
  THEME_REFERENTIAL,
  matchThemes,
  normalizeForThemes,
  type ThemeDefinition,
} from './themes.js';
export {
  AUTO_REVIEW_APPROVED,
  AUTO_REVIEW_DRAFT,
  REOPEN_LABEL,
  formatAutoReviewBlock,
  formatReopenLine,
  parseAutoReview,
  type AutoReviewBlock,
  type AutoReviewCheck,
  type AutoReviewTrace,
} from './video-review-trace.js';
export {
  SEARCH_FROM,
  SEARCH_TO,
  normalizeSearchText,
  normalizedNameSql,
  officialSearchKeySql,
} from './search-name.js';
export {
  createEmailSubscription,
  confirmEmailSubscription,
  unsubscribeEmailSubscription,
  listEmailRecipients,
  recordEmailSubscriptionSent,
  deleteEmailAddress,
  purgeEmailSubscriptions,
  type CreateEmailSubscriptionInput,
  type CreateEmailSubscriptionResult,
  type ConfirmEmailSubscriptionResult,
  type UnsubscribeEmailSubscriptionResult,
  type UnsubscribeEmailSubscriptionOptions,
  type UnsubscribeScope,
  type EmailRecipient,
  type DeleteEmailAddressResult,
  type EmailPurgeOptions,
  type EmailPurgeReport,
} from './email-subscriptions.js';
export {
  normalizeEmail,
  normalizeSourcePath,
  generateSubscriptionToken,
  hashSubscriptionToken,
  fingerprintEmail,
  getEmailOptOutKey,
  emailPurgeCutoffs,
  isConfirmationExpired,
  EMAIL_RETENTION,
  EMAIL_OPT_OUT_KEY_ENV,
} from './email-subscription-utils.js';
