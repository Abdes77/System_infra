// Microsoft's errors as a WireError, and the one place that decides whether a change is done.
import { isObject, readJson } from './request.ts';
import type { WireError, WireErrorClass, WireResponse } from './wire.ts';

type Row = Record<string, unknown>;
export type ErrorRow = readonly [
  errorClass: WireErrorClass,
  code: number | null,
  name: string | null,
];

/**
 * The class of each code: the tables of docs/research/advertising-wire-microsoft.md, "Error codes".
 * Some numbers are used twice by different services, so the name goes before the number.
 */
export const ERROR_CLASSES: readonly ErrorRow[] = [
  ['auth', 105, 'InvalidCredentials'],
  ['auth', 109, 'AuthenticationTokenExpired'],
  ['auth', 120, 'UserLoginAccessDenied'],
  ['auth', 122, 'PersonalIdentityNotAvailable'],
  ['permission', 106, 'UserIsNotAuthorized'],
  ['rate', 117, 'CallRateExceeded'],
  ['rate', null, 'ConcurrentRequestOverLimit'],
  ['policy', 1042, 'CampaignServiceEditorialValidationError'],
  ['notFound', 1044, 'CampaignServiceEntityDoesNotExist'],
  ['notFound', 1100, 'CampaignServiceInvalidCampaignId'],
  ['notFound', 1201, 'CampaignServiceInvalidAdGroupId'],
  ['notFound', 1308, 'CampaignServiceInvalidAdId'],
  ['notFound', 1501, 'CampaignServiceInvalidKeywordId'],
  ['notFound', 2101, 'ReportingServiceReportNotFound'],
  ['notFound', 5314, 'InvalidConversionGoalId'],
  ['conflict', 807, 'DuplicateCriterion'],
  ['conflict', 1043, 'CampaignServiceEntityAlreadyExists'],
  ['conflict', 1115, 'CampaignServiceCannotCreateDuplicateCampaign'],
  ['conflict', 1129, 'CampaignServiceCampaignAlreadyExists'],
  ['conflict', 1214, 'CampaignServiceCannotCreateDuplicateAdGroup'],
  ['conflict', 1313, 'CampaignServiceDuplicateAd'],
  ['conflict', 1517, 'CampaignServiceDuplicateKeyword'],
  ['conflict', 1542, 'CampaignServiceKeywordAndMatchTypeCombinationAlreadyExists'],
  ['conflict', 5316, 'DuplicateConversionGoalName'],
  ['conflict', 5317, 'ConversionGoalNameAlreadyExists'],
  ['invalid', 1008, 'CampaignServiceInvalidAccountStatus'],
  ['invalid', 1102, 'CampaignServiceInvalidAccountId'],
  ['invalid', 1159, 'CampaignServiceCannotUpdateSharedBudget'],
  ['invalid', 4912, 'CampaignServiceBudgetAmountIsBelowLimit'],
  ['invalid', 5600, 'OfflineConversionsNullOrEmpty'],
  ['invalid', 5601, 'OfflineConversionsLimitExceeded'],
  ['invalid', 5602, 'OfflineConversionIsNull'],
  ['invalid', 5603, 'OfflineConversionMicrosoftClickIdNullOrEmpty'],
  ['invalid', 5604, 'OfflineConversionMicrosoftClickIdInvalid'],
  ['invalid', 5605, 'OfflineConversionNameNullOrEmpty'],
  ['invalid', 5606, 'OfflineConversionNameInvalid'],
  ['invalid', 5607, 'OfflineConversionTimeInvalid'],
  ['invalid', 5608, 'OfflineConversionTimeNullOrEmpty'],
  ['invalid', 5609, 'OfflineConversionTimeOutOfWindow'],
  ['invalid', 5610, 'OfflineConversionValueInvalid'],
  ['invalid', 5611, 'OfflineConversionCurrencyCodeInvalid'],
  ['transient', 5612, 'OfflineConversionsApplyFailed'],
  ['permission', 5613, 'OfflineConversionPilotNotEnabledForCustomer'],
  ['invalid', 5614, 'FutureConversionTimeCannotBeSet'],
  ['invalid', 5615, 'OfflineConversionNotAcceptedForGoal'],
  ['invalid', 5616, 'ConversionTimeEarlierThanClickTime'],
  ['invalid', 5617, 'ClickIdDateTimeOutsideGoalConversionWindow'],
  ['invalid', 5618, 'OfflineConversionInvalidAdjustmentType'],
  ['invalid', 5619, 'OfflineConversionAdjustmentTimeNullOrEmpty'],
  ['invalid', 5620, 'OfflineConversionAdjustmentTimeEarlierThanConversionTime'],
  ['invalid', 5621, 'OfflineConversionAdjustmentTimeInvalid'],
  ['invalid', 5622, 'OfflineConversionFutureAdjustmentTimeCannotBeSet'],
  ['invalid', 5623, 'OfflineConversionAdjustmentTimeOutOfWindow'],
  ['invalid', 5624, 'OfflineConversionAdjustmentValueNotExpected'],
  ['invalid', 5625, 'OfflineConversionAdjustmentValueRequired'],
  ['invalid', 5626, 'OfflineConversionCurrencyValueRequired'],
  ['invalid', 5627, 'OfflineConversionRestateRetractNotSupported'],
  ['invalid', 611274, 'MaxCpcCannotBeAdded'],
  ['transient', 0, 'InternalError'],
  ['auth', 108, 'UserCompromised'],
  ['auth', 123, 'WorkIdentityNotAvailable'],
  ['auth', 124, 'PersonalIdentityMigratedToWork'],
  ['auth', 125, 'PersonalIdentityNotAllowedByCustomer'],
  ['auth', 126, 'IdentityTypeMismatch'],
  ['permission', 2003, 'ReportingServiceAccountNotAuthorized'],
  ['transient', 1010, 'CampaignServiceSystemInReadOnlyMode'],
  ['transient', 1011, 'CampaignServiceFutureFeatureCode'],
  ['conflict', 4149, 'CampaignServiceConcurrentStoreModification'],
  ['conflict', 4152, 'CampaignServiceDuplicateAdGroupCriterion'],
  ['conflict', 4335, 'CampaignServiceNegativeKeywordAlreadyExists'],
  ['conflict', 4517, 'CampaignCriterionAlreadyExists'],
  ['conflict', 4521, 'DuplicateCampaignCriterion'],
  ['notFound', 210, 'EntityNotExistent'],
  ['notFound', 3812, 'CampaignServiceInvalidAdExtensionId'],
  ['notFound', 4151, 'CampaignServiceAdGroupCriterionDoesNotExist'],
  ['notFound', 4339, 'CampaignServiceNegativeKeywordNotFound'],
  ['notFound', 4526, 'CampaignServiceCampaignCriterionCampaignCriterionDoesNotExist'],
  ['policy', 1376, 'CampaignServiceEditorialErrorInAdTitle'],
  ['policy', 1377, 'CampaignServiceEditorialErrorInAdText'],
  ['policy', 1378, 'CampaignServiceEditorialErrorInAdDisplayUrl'],
  ['policy', 1379, 'CampaignServiceEditorialErrorInAdDestinationUrl'],
  ['policy', 1380, 'CampaignServiceEditorialErrorInAdBusinessName'],
  ['policy', 1381, 'CampaignServiceEditorialErrorInAdPhoneNumber'],
  ['policy', 1397, 'CampaignServiceEditorialGenericError'],
  ['invalid', 116, 'RequestMissingHeaders'],
  ['invalid', 303, 'ApiVersionNoLongerSupported'],
  ['invalid', 516, 'CampaignServiceIdsNotPassed'],
  ['invalid', 1009, 'CampaignServiceAccountIdMissingInRequestHeader'],
  ['invalid', 1045, 'CampaignServiceEntityMaxLimitReached'],
  ['invalid', 1117, 'CampaignServiceMaximumCampaignsReached'],
  ['invalid', 1213, 'CampaignServiceMaximumAdGroupsReached'],
  ['invalid', 1518, 'CampaignServiceMaxKeywordsReachedForAccount'],
  ['invalid', 1519, 'CampaignServiceMaxKeywordsReachedForAdGroup'],
  ['invalid', 1551, 'CampaignServiceKeywordTransactionalDependencyFailed'],
  ['invalid', 4338, 'CampaignServiceNegativeKeywordDuplicateFound'],
  ['invalid', 4345, 'CampaignServiceDuplicateNegativeKeyword'],
  ['invalid', 2004, 'ReportingServiceNoCompleteDataAvaliable'],
  ['permission', 1001, null],
  ['permission', 2203, null],
  ['permission', 478, null],
  ['billing', 1143, null],
  ['billing', 2204, null],
  ['conflict', 1410, null],
  ['conflict', 1424, null],
  ['conflict', 1472, null],
  ['transient', 2208, null],
  ['invalid', 200, null],
  ['invalid', 205, null],
  ['invalid', 207, null],
  ['invalid', 209, null],
  ['invalid', 1139, null],
  ['invalid', 1140, null],
  ['invalid', 1141, null],
  ['invalid', 1142, null],
  ['invalid', 1144, null],
  ['invalid', 1145, null],
  ['invalid', 1146, null],
  ['invalid', 1147, null],
  ['invalid', 1148, null],
  ['invalid', 2207, null],
  ['invalid', 474, null],
  ['invalid', 3030, null],
  ['invalid', 3079, null],
  ['invalid', 3080, null],
  ['invalid', 2180, null],
  ['invalid', 2192, null],
  ['invalid', 475, null],
  ['invalid', 476, null],
  ['invalid', 477, null],
  ['invalid', 479, null],
  ['invalid', 480, null],
  ['invalid', null, 'CampaignServiceDuplicateMetroAreaLocationTarget'],
  ['policy', null, 'PoliticalCampaignsAreNotSupported'],
];
const CLASS_OF_CODE = new Map(ERROR_CLASSES.map(([errorClass, code]) => [code, errorClass]));
const CLASS_OF_NAME = new Map(ERROR_CLASSES.map(([errorClass, , name]) => [name, errorClass]));
/** Lines of an address only when no name stands beside the number. */
const UNNAMED_ONLY = [205, 207, 209];

/** The kinds of fault without a list: the kind itself decides. */
const FAULT_KINDS = new Map<unknown, WireErrorClass>([
  ['AdCenterAuthenticationFault', 'auth'],
  ['AdCenterAuthorizationFault', 'permission'],
  ['AdCenterFault', 'transient'],
  ['AdCenterSystemFault', 'transient'],
  ['AdCenterInternalErrorFault', 'transient'],
]);
/** These statuses decide the class alone. */
const CLASS_OF_STATUS = new Map<number, WireErrorClass>([
  [401, 'auth'],
  [403, 'permission'],
  [429, 'rate'],
]);
/** In the order in which their entries decide. */
const FAULT_LISTS = ['Errors', 'OperationErrors', 'BatchErrors', 'EditorialErrors'];

// ---------- texts ----------

// `%` too: a token in an address is URL-encoded, and what stands behind its first `%2B` is still secret.
const BEARER = /Bearer(?:[\s\p{Cc}:="'\\]|%20)+[\w+/=.~*!$%\p{Cc}\u2028\u2029-]+/giu;
const LONG_WORD = /[\w+/=.~%\p{Cc}\u2028\u2029-]{40,}/gu;
const CONTROL = /[\p{Cc}\u2028\u2029]/gu;
/**
 * A short secret has no form of its own: it is known by the name in front of it. Between them stands
 * a sign, also URL-encoded or in JSON inside a text (`\"`), or at least a quotation mark.
 */
const NAMED_TOKEN =
  /(?:developer|authentication|access|refresh)(?:[\s_-]|%20)?token(?:(?:["'\s\\]|%2[02])*(?:[:=>]|%3[ade])(?:["'\s\\]|%2[02])*|\s+\\?["'])[^\s"'<>&,;]+/giu;
/** Far more than is kept. On a text of megabytes the patterns above run out of stack and throw. */
const MAX_READ = 65_536;

/** The beginning of a text, without the word at which it was cut: it could be half a token. */
function beginning(text: string): string {
  if (text.length <= MAX_READ) return text;
  return text.slice(0, text.lastIndexOf(' ', MAX_READ - 1) + 1);
}

/** Long base64, or several long parts joined with dots: an access token looks like that. */
function withoutToken(word: string): string {
  const parts = word.replace(CONTROL, '').split('.');
  const isToken =
    parts.filter((part) => part.length >= 16).length > 1 || parts.some((part) => part.length >= 80);
  return isToken ? '' : word;
}

/** A text of Microsoft's: tokens cut out, then control characters, then at most `max` characters. */
function clean(value: unknown, max = 1000): string {
  if (typeof value !== 'string') return '';
  return beginning(value)
    .replace(BEARER, '')
    .replace(NAMED_TOKEN, '')
    .replace(LONG_WORD, withoutToken)
    .replace(CONTROL, '')
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '');
}

/** An `int` of an answer, which may also come as text. */
function wholeNumber(value: unknown): number | null {
  if (typeof value === 'string' && /^[0-9]{1,10}$/.test(value)) return Number(value);
  return Number.isSafeInteger(value) ? (value as number) : null;
}

// ---------- one error ----------

const HEADER_SECONDS = /^[0-9]{1,4}$/;

function retryAfterMs(response: WireResponse | undefined): number {
  const header = response?.headers['retry-after'] ?? '';
  const seconds = HEADER_SECONDS.test(header) ? Number(header) : 0;
  return seconds >= 1 && seconds <= 3600 ? seconds * 1000 : 60_000;
}

function wireError(
  errorClass: WireErrorClass,
  code: string,
  message: string,
  field: string | null,
  response?: WireResponse,
): WireError {
  return {
    class: errorClass,
    code,
    message: message === '' ? `Microsoft gave no message for the error ${code}.` : message,
    retryAfterMs: errorClass === 'rate' ? retryAfterMs(response) : null,
    field,
    outcome: errorClass === 'transient' || errorClass === 'unknown' ? 'unknown' : 'not_applied',
  };
}

/** An answer that cannot be read. `field`: the member at fault, null when there is no JSON object. */
export const unreadable = (field: string | null): WireError =>
  wireError('unknown', 'unreadable', "Microsoft's answer could not be read.", field);

interface Reading {
  /** null: the code is not in the tables. */
  class: WireErrorClass | null;
  code: string;
  message: string;
  field: string | null;
}

function knownClass(code: number | null, name: string): WireErrorClass | null {
  if (name !== '') {
    const byName = CLASS_OF_NAME.get(name);
    if (byName !== undefined) return byName;
    if (name.endsWith('NotEnabledForCustomer')) return 'permission';
  }
  if (code === null || (name !== '' && UNNAMED_ONLY.includes(code))) return null;
  return CLASS_OF_CODE.get(code) ?? null;
}

/** One entry of a list of errors; null when it has neither a code nor a name. */
function readEntry(entry: Row, editorial: boolean): Reading | null {
  const code = wholeNumber(entry.Code);
  const name = clean(entry.ErrorCode, 100);
  if (code === null && name === '' && !editorial) return null;
  const refused =
    editorial && typeof entry.DisapprovedText === 'string' ? entry.DisapprovedText : '';
  const message =
    typeof entry.Message === 'string' && entry.Message !== ''
      ? entry.Message
      : editorial
        ? "Microsoft's editorial review refused the text"
        : '';
  return {
    class: editorial ? 'policy' : knownClass(code, name),
    code: code === null ? name || '1042' : String(code),
    message: clean(refused === '' ? message : `${message}: ${refused}`),
    field: clean(entry.FieldPath) || clean(entry.Location) || null,
  };
}

const isEditorial = (entry: Row) => entry.Type === 'EditorialError';

// ---------- faults ----------

function readFault(fault: Row): Reading | null {
  const readings = FAULT_LISTS.flatMap((list) => {
    const entries = fault[list];
    return (Array.isArray(entries) ? entries : [])
      .filter(isObject)
      .map((entry) => readEntry(entry, list === 'EditorialErrors' || isEditorial(entry)))
      .filter((reading) => reading !== null);
  });
  const decides = readings.find((reading) => reading.class !== null) ?? readings[0];
  if (decides !== undefined) return decides;
  const kind = FAULT_KINDS.get(fault.Type);
  if (kind === undefined) return null;
  return {
    class: kind,
    code: clean(fault.ErrorCode, 100) || String(fault.Type),
    message: clean(fault.ErrorMessage),
    field: null,
  };
}

const isFilled = (list: unknown) =>
  list !== undefined && list !== null && !(Array.isArray(list) && list.length === 0);

/** No answer of ours has one of these members, so they show a fault behind a good status. */
const looksLikeFault = (body: Row) =>
  isObject(body.ApplicationFault) ||
  isFilled(body.Errors) ||
  isFilled(body.OperationErrors) ||
  (typeof body.Type === 'string' && /Fault(Detail)?$/.test(body.Type));

type ErrorList = 'PartialErrors' | 'NestedPartialErrors';

/** Nothing stands in this list: it is missing, `null`, empty or holds only `null`. */
export const holdsNothing = (list: unknown): boolean =>
  list === undefined ||
  list === null ||
  (Array.isArray(list) && list.every((entry) => entry === null));

/** Where an error could stand in a good answer although nobody looks there; null when none does. */
function strayList(body: Row, member: ErrorList | null): string | null {
  const places = [...FAULT_LISTS, 'ApplicationFault', 'PartialErrors', 'NestedPartialErrors'];
  return places.find((name) => name !== member && !holdsNothing(body[name])) ?? null;
}

/**
 * The error of an answer that refuses the whole request; null for a readable 2xx without one.
 * `member`: the list of errors that this operation reads itself; null when it reads none.
 */
export function faultOf(
  response: WireResponse,
  member: ErrorList | null = 'PartialErrors',
): WireError | null {
  const { status } = response;
  const success = status >= 200 && status < 300;
  const body = readJson(response);
  if (success && !isObject(body)) return unreadable(null);
  if (success && isObject(body) && !looksLikeFault(body)) {
    const stray = strayList(body, member);
    return stray === null ? null : unreadable(stray);
  }

  const fault = isObject(body) && isObject(body.ApplicationFault) ? body.ApplicationFault : body;
  const reading = isObject(fault) ? readFault(fault) : null;
  if (reading === null && success) return unreadable(null);

  const serverSide = status >= 500;
  const errorClass =
    CLASS_OF_STATUS.get(status) ??
    (reading === null
      ? serverSide || status === 408
        ? 'transient'
        : 'unknown'
      : (reading.class ?? (serverSide ? 'transient' : 'invalid')));
  return reading === null
    ? wireError(
        errorClass,
        `http_${status}`,
        `Microsoft answered with the HTTP status ${status}.`,
        null,
        response,
      )
    : wireError(errorClass, reading.code, reading.message, reading.field, response);
}

// ---------- partial errors ----------

type EntryError = (entry: Row, response?: WireResponse) => WireError | null;

const partialError: EntryError = (entry, response) => {
  const reading = readEntry(entry, isEditorial(entry));
  if (reading === null) return null;
  const { code, message, field } = reading;
  return wireError(reading.class ?? 'invalid', code, message, field, response);
};

/** Does an entry that holds others say something itself? A `Code` of `null` or 0 alone does not. */
export const hasOwnCode = (entry: Row): boolean =>
  (wholeNumber(entry.Code) ?? 0) > 0 || clean(entry.ErrorCode) !== '';

/** The entry's own code or name is the error, else the first of its `BatchErrors`. */
const nestedError: EntryError = (entry, response) => {
  if (hasOwnCode(entry)) return partialError(entry, response);
  const inner = Array.isArray(entry.BatchErrors) ? entry.BatchErrors.find((e) => e !== null) : null;
  return isObject(inner) ? partialError(inner, response) : null;
};

/**
 * One place for each item that was sent. An error stands at its `Index`, never at its place in the
 * list; one without a usable `Index` stands at every place that has no error of its own. With `isOpen`
 * its outcome is `unknown`: it may mean one of the items, and nothing says whether the others are done.
 */
function byIndex(
  list: unknown,
  count: number,
  member: string,
  read: EntryError,
  response?: WireResponse,
  isOpen = false,
): (WireError | null)[] {
  const own: (WireError | null)[] = Array.from({ length: count }, () => null);
  let everywhere: WireError | null = null;
  for (const entry of Array.isArray(list) ? list : [list ?? null]) {
    if (entry === null) continue;
    const error = (isObject(entry) ? read(entry, response) : null) ?? unreadable(member);
    const index = isObject(entry) ? wholeNumber(entry.Index) : null;
    if (index !== null && index >= 0 && index < count) own[index] ??= error;
    else everywhere ??= isOpen ? { ...error, outcome: 'unknown' } : error;
  }
  return own.map((error) => error ?? everywhere);
}

/**
 * `PartialErrors` by item. With the `response`, `rate` waits as long as its header says. `member`:
 * what an entry that cannot be read is blamed on, where the list stands inside another one.
 */
export const partialErrors = (
  list: unknown,
  count: number,
  response?: WireResponse,
  member = 'PartialErrors',
) => byIndex(list, count, member, partialError, response);

/** `NestedPartialErrors` by item. */
export const nestedErrors = (list: unknown, count: number, response?: WireResponse) =>
  byIndex(list, count, 'NestedPartialErrors', nestedError, response);

/**
 * Is a change done? Only a 2xx that has the member, as a list or `null`, says so; `{}` does not.
 * No page settles this shape (research document, "Open: answer of a change"), so it stands here only.
 */
export function changeResult(
  response: WireResponse,
  member: ErrorList,
  count: number,
): { ok: true; errors: (WireError | null)[] } | { ok: false; error: WireError } {
  const fault = faultOf(response, member);
  const body = readJson(response);
  const list = isObject(body) && Object.hasOwn(body, member) ? body[member] : undefined;
  if (fault !== null) {
    // A fault beside the list of a change says two things at once.
    return { ok: false, error: list === undefined ? fault : { ...fault, outcome: 'unknown' } };
  }
  const readable =
    list === null ||
    (Array.isArray(list) && list.every((entry) => entry === null || isObject(entry)));
  if (!readable) return { ok: false, error: unreadable(member) };
  const read = member === 'PartialErrors' ? partialError : nestedError;
  // No ids say here which of several items were done.
  return { ok: true, errors: byIndex(list, count, member, read, response, count > 1) };
}
