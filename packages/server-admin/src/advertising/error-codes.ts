// The only form in which a vendor's error code reaches the change index (track TADO, Q41.1910).
// A wire passes on what the vendor wrote, so a code is copied only when it fits the closed form of
// its platform; anything else is `other`. A loose pattern would let a phone number, an account id
// or a name through. The lists are copies of the wires' tables and literals, held against their
// source files by `test/advertising/overview/error-codes.test.ts`: a word that is missing is added
// here, never in a wire.
import type { AdsOverviewPlatform } from './versions.ts';

const MAX_LENGTH = 100;

const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

/** The wires' and TADS's own words, the same for every platform. */
const OWN_WORDS = words(`
  account_limit account_not_listed ad_group_count ad_not_complete age_not_supported age_range amount_invalid
  answer_ambiguous answer_differs
  amount_precision amount_zero answer_incomplete answer_unreadable asset_group_needs_ad bad_amount
  bad_currency bad_cursor bad_day bad_id bad_identifier bad_kind bad_lead_id bad_marker bad_name
  bad_path bad_phone bad_place bad_result bad_time bad_url bad_value batch_rejected
  bid_not_supported body_too_large click_id_too_long count_mismatch cover_missing
  currency_mismatch currency_not_valid cursor day_invalid emoji error_list feature_off
  field_not_supported gone_at_platform id_invalid identity_missing identity_shape
  image_too_large in_future industry_needed key_too_long keyword_not_supported keyword_not_valid
  kind_not_supported language_not_supported lead_form_missing lead_form_not_supported
  link_expired link_separately
  list_truncated local_services_not_supported marker_missing missing_field
  needs_account_budget no_account no_consent no_identifier no_match_key no_place not_available
  not_processed not_supported nothing_to_show our_mistake paced partial_failure
  phone_not_supported placeholder place_excluded place_missing place_radius places_required
  places_too_large places_unreadable platform_stopped political_not_allowed
  political_not_supported radius_not_supported range_too_long report_too_large
  report_unreadable response_too_large restricted_targeting sign_in_again target_not_supported
  task_failed text_not_supported too_few too_large too_long too_many too_old two_accounts
  unexpected_host unknown_country unknown_language unknown_time_zone unknown_trade unreadable
  unreadable_answer unreadable_body video_missing withheld wrong_account x_tt_ads_throttle
`);

// Google: `<group>.<WORD>`, the group a member name ending in `Error` (all groups of its table do).
const GOOGLE_PAIR = /^[a-z][A-Za-z]{0,60}Error\.[A-Z][A-Z_]{2,79}$/;
const GOOGLE_GRPC = /^grpc_[0-9]{1,2}$/;

/**
 * Google without a group: the status names of its error answer, and the reasons of `ErrorInfo` and of
 * Data Manager that docs/research/advertising-wire-google.md names, which the wire passes on.
 */
const GOOGLE_WORDS = words(`
  CANCELLED UNKNOWN INVALID_ARGUMENT DEADLINE_EXCEEDED NOT_FOUND ALREADY_EXISTS PERMISSION_DENIED
  UNAUTHENTICATED RESOURCE_EXHAUSTED FAILED_PRECONDITION ABORTED OUT_OF_RANGE UNIMPLEMENTED
  INTERNAL UNAVAILABLE DATA_LOSS
  CONVERSION_ACTION_TOO_RECENTLY_CREATED TERMS_AND_CONDITIONS_NOT_SIGNED
  DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED
  DESTINATION_ACCOUNT_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS
  DESTINATION_ACCOUNT_DATA_POLICY_PROHIBITS_ENHANCED_CONVERSIONS NOT_ALLOWLISTED
  EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED
  ACCESS_TOKEN_SCOPE_INSUFFICIENT RATE_LIMIT_EXCEEDED SERVICE_DISABLED
  REQUIRED_FIELD_MISSING INVALID_FORMAT INVALID_HEX_ENCODING INVALID_SHA256_FORMAT
  INVALID_CURRENCY_CODE INVALID_NUMBER_FORMAT FIELD_VALUE_TOO_LONG EVENT_TIME_INVALID
  NO_IDENTIFIERS_PROVIDED INVALID_AD_IDENTIFIER_FOR_ACCOUNT INVALID_CONVERSION_ACTION_ID
  INVALID_CONVERSION_ACTION_TYPE INVALID_DESTINATION OPERATING_ACCOUNT_LOGIN_ACCOUNT_MISMATCH
`);

const MICROSOFT_NUMBER = /^[0-9]{1,5}$/;

/** The names of Microsoft's table, the kinds of fault without one, and its one longer number. */
const MICROSOFT_NAMES = words(`
  InvalidCredentials AuthenticationTokenExpired UserLoginAccessDenied PersonalIdentityNotAvailable
  UserIsNotAuthorized CallRateExceeded ConcurrentRequestOverLimit
  CampaignServiceEditorialValidationError CampaignServiceEntityDoesNotExist
  CampaignServiceInvalidCampaignId CampaignServiceInvalidAdGroupId CampaignServiceInvalidAdId
  CampaignServiceInvalidKeywordId ReportingServiceReportNotFound InvalidConversionGoalId
  DuplicateCriterion CampaignServiceEntityAlreadyExists
  CampaignServiceCannotCreateDuplicateCampaign CampaignServiceCampaignAlreadyExists
  CampaignServiceCannotCreateDuplicateAdGroup CampaignServiceDuplicateAd
  CampaignServiceDuplicateKeyword CampaignServiceKeywordAndMatchTypeCombinationAlreadyExists
  DuplicateConversionGoalName ConversionGoalNameAlreadyExists
  CampaignServiceInvalidAccountStatus CampaignServiceInvalidAccountId
  CampaignServiceCannotUpdateSharedBudget CampaignServiceBudgetAmountIsBelowLimit
  OfflineConversionsNullOrEmpty OfflineConversionsLimitExceeded OfflineConversionIsNull
  OfflineConversionMicrosoftClickIdNullOrEmpty OfflineConversionMicrosoftClickIdInvalid
  OfflineConversionNameNullOrEmpty OfflineConversionNameInvalid OfflineConversionTimeInvalid
  OfflineConversionTimeNullOrEmpty OfflineConversionTimeOutOfWindow OfflineConversionValueInvalid
  OfflineConversionCurrencyCodeInvalid OfflineConversionsApplyFailed
  OfflineConversionPilotNotEnabledForCustomer FutureConversionTimeCannotBeSet
  OfflineConversionNotAcceptedForGoal ConversionTimeEarlierThanClickTime
  ClickIdDateTimeOutsideGoalConversionWindow OfflineConversionInvalidAdjustmentType
  OfflineConversionAdjustmentTimeNullOrEmpty
  OfflineConversionAdjustmentTimeEarlierThanConversionTime OfflineConversionAdjustmentTimeInvalid
  OfflineConversionFutureAdjustmentTimeCannotBeSet OfflineConversionAdjustmentTimeOutOfWindow
  OfflineConversionAdjustmentValueNotExpected OfflineConversionAdjustmentValueRequired
  OfflineConversionCurrencyValueRequired OfflineConversionRestateRetractNotSupported
  MaxCpcCannotBeAdded InternalError UserCompromised WorkIdentityNotAvailable
  PersonalIdentityMigratedToWork PersonalIdentityNotAllowedByCustomer IdentityTypeMismatch
  ReportingServiceAccountNotAuthorized CampaignServiceSystemInReadOnlyMode
  CampaignServiceFutureFeatureCode CampaignServiceConcurrentStoreModification
  CampaignServiceDuplicateAdGroupCriterion CampaignServiceNegativeKeywordAlreadyExists
  CampaignCriterionAlreadyExists DuplicateCampaignCriterion EntityNotExistent
  CampaignServiceInvalidAdExtensionId CampaignServiceAdGroupCriterionDoesNotExist
  CampaignServiceNegativeKeywordNotFound
  CampaignServiceCampaignCriterionCampaignCriterionDoesNotExist
  CampaignServiceEditorialErrorInAdTitle CampaignServiceEditorialErrorInAdText
  CampaignServiceEditorialErrorInAdDisplayUrl CampaignServiceEditorialErrorInAdDestinationUrl
  CampaignServiceEditorialErrorInAdBusinessName CampaignServiceEditorialErrorInAdPhoneNumber
  CampaignServiceEditorialGenericError RequestMissingHeaders ApiVersionNoLongerSupported
  CampaignServiceIdsNotPassed CampaignServiceAccountIdMissingInRequestHeader
  CampaignServiceEntityMaxLimitReached CampaignServiceMaximumCampaignsReached
  CampaignServiceMaximumAdGroupsReached CampaignServiceMaxKeywordsReachedForAccount
  CampaignServiceMaxKeywordsReachedForAdGroup CampaignServiceKeywordTransactionalDependencyFailed
  CampaignServiceNegativeKeywordDuplicateFound CampaignServiceDuplicateNegativeKeyword
  ReportingServiceNoCompleteDataAvaliable CampaignServiceDuplicateMetroAreaLocationTarget
  PoliticalCampaignsAreNotSupported
  AdCenterAuthenticationFault AdCenterAuthorizationFault AdCenterFault AdCenterSystemFault
  AdCenterInternalErrorFault
  611274
`);

const TIKTOK_NUMBER = /^[0-9]{5}$/;

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The codes of Meta's tables; a number of seven digits may be a code or a subcode there. */
export const META_CODES: ReadonlySet<number> = new Set([
  ...[1, 2, 3, 4, 10, 17, 32, 100, 102, 104, 105, 190, 194, 300, 341, 351, 352, 368, 382, 389],
  ...[415, 457, 459, 483, 500, 506, 613, 803, 1150, 2500, 2607, 2635, 2641, 2642, 2695, 3001],
  ...[3018, 3902, 3936, 3944, 3979, 3980, 5000, 6000, 6001, 6200, 6202, 23007],
  ...range(200, 299),
  ...range(80_000, 80_014),
  ...[1349016, 1404078, 1404163, 1487007, 1487033, 1487056, 1487506, 1487534, 1487566, 1487901],
  ...[1487990, 1504018, 1815199, 1815694, 1815946, 1870199, 1885088, 1885204, 1885272, 1885621],
  ...[1885650, 2238055, 2490427, 2490468, 2708008, 2859015, 3858079, 3858081, 3858152, 3858634],
  ...[3858636, 3910001, 4834002, 4834005, 4834006, 4834011],
]);

/** The `<code>/<subcode>` pairs that the tables of Meta's wire name. */
export const META_PAIRS: ReadonlySet<string> = words(`
  17/1885172 17/2446079 100/33 100/3191001 1/99 2/1504041 2/1504042 613/1487632 613/4841018
`);

/**
 * The other pairs of the table "Error codes" in docs/research/advertising-wire-meta.md. The wire
 * needs only the code for their class, so its tables lack them, but it passes them on: an expired
 * token is `190/463`.
 */
const META_DOCUMENTED_PAIRS = words(`
  190/458 190/459 190/460 190/463 190/464 190/467 190/492
  4/1504022 4/1504039 613/1996 613/1487225 613/1487742 613/5044001
  80000/2446079 80003/2446079 80004/2446079
  200/5258001 200/5258002 200/5258003 200/5258004 200/5258005 200/5258006 200/5258007 200/5258009
  2/1504038 2/1504043 2/1504044
`);

/** Meta's long numbers, which stand beside another code as its subcode. */
const META_LONG = 1_000_000;

function isMetaCode(code: string): boolean {
  if (META_PAIRS.has(code) || META_DOCUMENTED_PAIRS.has(code)) return true;
  const parts = /^([1-9][0-9]{0,6})(?:\/([1-9][0-9]{6}))?$/.exec(code);
  if (parts === null) return false;
  const [, main, sub] = parts;
  if (!META_CODES.has(Number(main))) return false;
  return sub === undefined || (Number(sub) >= META_LONG && META_CODES.has(Number(sub)));
}

// LinkedIn has no table in its wire, which passes on the vendor's own word, its
// `serviceErrorCode` or the bare status. The list is that of
// docs/research/advertising-wire-linkedin.md, with the fixtures' two words and the wire's literals.
const LINKEDIN_STATUS = /^[45][0-9]{2}$/;
const LINKEDIN_WORDS = words(`
  10007
  AUDIENCE_SIZE_TOO_SMALL BILLING_HOLD BLANK_ACCOUNT_NAME CANNOT_UPDATE_CANCELED_CREATIVE
  CONDITIONAL_VALUE_TOO_LOW CONFLICT CREATIVE_CONTENT_NOT_ASSOCIATED_WITH_LANDING_PAGE_URL
  CTA_REQUIRED_FOR_LEAD_GEN CURRENCY_MISMATCH CURRENCY_NOT_SUPPORTED DATE_IMMUTABLE_WHEN_PASSED
  DATE_TOO_EARLY EMPTY_ACCESS_TOKEN FAIL_TO_RETRIEVE_UPDATE FIELD_LENGTH_TOO_LONG
  FIELD_VALUE_TOO_LONG FIELD_VALUE_TOO_LOW FORBIDDEN INCOMPATIBLE_TARGETING_COMBINATION
  INSUFFICIENT_CAMPAIGN_GROUP_BUDGET INVALID_CAMPAIGN_CONFIGURATION
  INVALID_CONVERSION_TIME_FIELD_VALUE INVALID_HREF INVALID_REQUEST INVALID_STATUS_TRANSITION
  INVALID_USER_IDENTIFICATION_FIELD_VALUE INVALID_VALUE_FOR_FIELD MISSING_FIELD
  MULTIPLE_VALIDATIONS_FAILED NONEXISTENT_VERSION NOT_FOUND NO_PERMISSION_ON_ENTITY
  NO_PERMISSION_ON_FIELD NO_PERMISSION_TO_UPDATE
  ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS PRECONDITION_FAILED
  REQUEST_ENTITY_TOO_LARGE START_DATE_AFTER_END_DATE STATUS_CHANGE_NOT_ALLOWED TIMEOUT
  TOO_MANY_REQUESTS TRANSITION_NOT_ALLOWED UGC_INVALID_FEED_DISTRIBUTION UNAUTHORIZED
  UNPROCESSABLE_ENTITY UNSAFE_HREF UNSUPPORTED_MEDIA_TYPE USER_NOT_AUTHORIZED VERSION_MISSING
`);

const HTTP = /^http_[0-9]{3}$/;

const FORMS: Readonly<Record<AdsOverviewPlatform, (code: string) => boolean>> = {
  google: (code) => GOOGLE_PAIR.test(code) || GOOGLE_GRPC.test(code) || GOOGLE_WORDS.has(code),
  meta: isMetaCode,
  microsoft: (code) => MICROSOFT_NUMBER.test(code) || MICROSOFT_NAMES.has(code),
  tiktok: (code) => TIKTOK_NUMBER.test(code),
  linkedin: (code) => LINKEDIN_STATUS.test(code) || LINKEDIN_WORDS.has(code),
};

/** `code` when it has a closed form of `platform`, else `other`. */
export function indexErrorCode(platform: AdsOverviewPlatform, code: string): string {
  const fits =
    typeof code === 'string' &&
    code.length <= MAX_LENGTH &&
    Object.hasOwn(FORMS, platform) &&
    (HTTP.test(code) || OWN_WORDS.has(code) || FORMS[platform](code));
  return fits ? code : 'other';
}
