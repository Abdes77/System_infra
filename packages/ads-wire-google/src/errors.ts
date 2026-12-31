// Google's errors as `WireError` (Q41.607, with C9, C15, C16 and C17 of
// docs/research/advertising-wire-google.md). Nothing here throws: what cannot be read gives the
// class of its HTTP status.
import { isObject, type JsonObject, member, parseJson } from './read.ts';
import type { WireError, WireErrorClass, WireResponse } from './wire.ts';

const CODE_LENGTH = 100;
const MESSAGE_LENGTH = 1_000;

/** Group, code, class. `*` is any; the first row that fits counts. */
export const ERROR_CLASSES: readonly (readonly [string, string, WireErrorClass])[] = [
  ['authenticationError', 'CUSTOMER_NOT_FOUND', 'notFound'],
  ['authenticationError', '*', 'auth'],
  ['authorizationError', '*', 'permission'],
  ['resourceAccessDeniedError', '*', 'permission'],
  ['notAllowlistedError', '*', 'permission'],
  ['*', 'LEAD_FORM_MISSING_AGREEMENT', 'permission'],
  ['*', 'CREATION_DENIED_INELIGIBLE_MCC', 'permission'],
  ['quotaError', 'RESOURCE_TEMPORARILY_EXHAUSTED', 'rate'],
  ['quotaError', 'EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION', 'rate'],
  ['quotaError', 'RESOURCE_EXHAUSTED', 'quota'],
  ['quotaError', 'EXCESSIVE_LONG_TERM_QUERY_RESOURCE_CONSUMPTION', 'quota'],
  ['*', 'TOO_MANY_ACCOUNTS', 'quota'],
  ['*', 'TOO_MANY_ACCOUNTS_AT_MANAGER', 'quota'],
  ['*', 'ACCOUNT_LIMIT', 'quota'],
  ['policyFindingError', '*', 'policy'],
  ['policyViolationError', '*', 'policy'],
  ['*', 'CREATION_DENIED_FOR_POLICY_VIOLATION', 'policy'],
  ['billingSetupError', '*', 'billing'],
  ['accountBudgetProposalError', 'INVALID_BILLING_SETUP', 'billing'],
  ['accountBudgetProposalError', 'CANCELED_BILLING_SETUP', 'billing'],
  ['accountBudgetProposalError', 'NOT_AUTHORIZED', 'billing'],
  ['accountBudgetProposalError', 'CANNOT_CREATE_BUDGET_THROUGH_API', 'billing'],
  ['*', 'RESOURCE_NOT_FOUND', 'notFound'],
  ['idError', 'NOT_FOUND', 'notFound'],
  ['*', 'DUPLICATE_NAME', 'conflict'],
  ['*', 'DUPLICATE_CAMPAIGN_NAME', 'conflict'],
  ['*', 'DUPLICATE_ADGROUP_NAME', 'conflict'],
  ['*', 'RESOURCE_ALREADY_EXISTS', 'conflict'],
  ['*', 'CONCURRENT_MODIFICATION', 'conflict'],
  ['*', 'PENDING_UPDATE_PROPOSAL_EXISTS', 'conflict'],
  ['internalError', '*', 'transient'],
];

/** Data Manager's reason for a conversion that is only hours old (C15). */
export const TOO_NEW_REASON = 'CONVERSION_ACTION_TOO_RECENTLY_CREATED';
const TOO_NEW_WAIT_MS = 6 * 3_600_000;

/** Reasons of Data Manager that no other value repairs: a person must act in the account (C16). */
export const ACCOUNT_REASONS: readonly string[] = [
  'TERMS_AND_CONDITIONS_NOT_SIGNED',
  'DESTINATION_ACCOUNT_ENHANCED_CONVERSIONS_TERMS_NOT_SIGNED',
  'DESTINATION_ACCOUNT_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS',
  'DESTINATION_ACCOUNT_DATA_POLICY_PROHIBITS_ENHANCED_CONVERSIONS',
  'NOT_ALLOWLISTED',
  'EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED',
];

/** The class of an HTTP status below 500; one that is not here is `unknown`. */
const STATUS_CLASSES: Readonly<Record<number, WireErrorClass>> = {
  400: 'invalid',
  401: 'auth',
  403: 'permission',
  404: 'notFound',
  // The request itself is refused: wrong method, no length, too large, another type.
  405: 'invalid',
  // The other side gave up waiting, so nobody knows how far it came.
  408: 'transient',
  409: 'conflict',
  411: 'invalid',
  413: 'invalid',
  414: 'invalid',
  415: 'invalid',
  429: 'rate',
  431: 'invalid',
  499: 'transient',
};

/** The HTTP status of each gRPC number, by its place (research, section 4). 0 is no error. */
const GRPC_STATUS = [
  0, 499, 500, 400, 504, 404, 409, 403, 429, 400, 409, 400, 501, 500, 503, 500, 401,
];

/** Line ends and tabs part two words; the other control characters do not. */
const LINE = /[\t-\r\u0085\u2028\u2029]/g;
const CONTROL = /[\p{Cc}\p{Surrogate}]/gu;
/** `Bearer …`, `access_token=…`, an access token and a refresh token of Google. */
const TOKEN =
  /(?:access_token["']?\s*(?:[:=]|%3D)\s*["']?(?:Bearer\s+)?|Bearer[\s:="']+|ya29\.|1(?:\/|%2F){2})[^\s"'<>,;&()[\]{}]*/gi;

/** One line without control characters and tokens, at most `max` characters long. */
export function cleanText(text: string, max: number): string {
  // An answer can hold hundreds of thousands of errors without any text.
  if (text === '') return '';
  return (
    text
      // Bounds the work on a huge text. A token cut here still begins like one.
      .slice(0, max * 20)
      .replace(LINE, ' ')
      .replace(CONTROL, '')
      // A space, so that what stands around a token cannot become one.
      .replace(TOKEN, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
  );
}

const cleanCode = (text: string): string => cleanText(text, CODE_LENGTH);
const cleanMessage = (text: string): string => cleanText(text, MESSAGE_LENGTH);

/** Adds the outcome. Every text of `parts` is clean already. */
function wireError(parts: Omit<WireError, 'outcome'>): WireError {
  const unsure = parts.class === 'transient' || parts.class === 'unknown';
  return {
    class: parts.class,
    code: parts.code,
    message: parts.message,
    retryAfterMs: parts.retryAfterMs,
    field: parts.field,
    outcome: unsure ? 'unknown' : 'not_applied',
  };
}

/** An error of the wire's own: the answer cannot be read, so nobody knows what happened. */
export function unknownError(message: string): WireError {
  return wireError({
    class: 'unknown',
    code: 'unreadable_answer',
    message: cleanMessage(message),
    retryAfterMs: null,
    field: null,
  });
}

/** Of several errors of one operation the first that is not only our wrong input. */
export const decidingOf = (errors: readonly WireError[]): WireError | null =>
  errors.find((error) => error.class !== 'invalid') ?? errors[0] ?? null;

// ---------- reading, without throwing ----------

const text = (o: unknown, key: string): string => {
  const value = member(o, key);
  return typeof value === 'string' ? value : '';
};

const objects = (o: unknown, key: string): JsonObject[] => {
  const value = member(o, key);
  if (!Array.isArray(value)) return [];
  // Nearly always it holds nothing else, and a huge list is not copied then.
  return value.every(isObject) ? value : value.filter(isObject);
};

/** The lists under `key` of all these, one after another. A single one is not copied. */
function joined(owners: readonly JsonObject[], key: string): JsonObject[] {
  const lists = owners.map((owner) => objects(owner, key));
  return lists.length === 1 ? (lists[0] as JsonObject[]) : lists.flat();
}

/**
 * Whether none of the members that are read is there. All such entries of an answer say the same,
 * so one error is made for them: an answer can hold hundreds of thousands.
 */
function saysNothing(entry: JsonObject, read: readonly string[]): boolean {
  // An empty one has no first member, and most of a huge answer are empty ones.
  for (const _ in entry) return !read.some((key) => member(entry, key) !== undefined);
  return true;
}
/** What `adsError` and `failuresOf` read of an error, and `plainError` of a violation. */
const ERROR_MEMBERS = ['errorCode', 'message', 'location', 'details'];
const VIOLATION_MEMBERS = ['reason', 'description', 'field'];

/** The entries of `error.details` of one type, whatever the version in its name. */
const detailsOf = (envelope: unknown, type: string): JsonObject[] =>
  objects(envelope, 'details').filter((detail) => text(detail, '@type').endsWith(`.${type}`));

const adsErrorsOf = (envelope: unknown): JsonObject[] =>
  joined(detailsOf(envelope, 'GoogleAdsFailure'), 'errors');

/** `errorCode` has one member: its name is the group, its value the code. */
function codeOf(error: JsonObject): readonly [string, string] | null {
  const errorCode = member(error, 'errorCode');
  const found = isObject(errorCode) ? Object.entries(errorCode)[0] : undefined;
  return found !== undefined && typeof found[1] === 'string' ? [found[0], found[1]] : null;
}

const pathOf = (error: JsonObject): JsonObject[] =>
  objects(member(error, 'location'), 'fieldPathElements');

function indexOf(element: JsonObject | undefined): number | null {
  const index = member(element, 'index');
  return Number.isSafeInteger(index) && Number(index) >= 0 ? Number(index) : null;
}

/** `mutate_operations[0].campaign_operation.create.name`, as Data Manager writes a path. */
function fieldOf(path: readonly JsonObject[]): string {
  return path
    .map((element) => {
      const index = indexOf(element);
      return `${text(element, 'fieldName')}${index === null ? '' : `[${index}]`}`;
    })
    .filter((part) => part !== '')
    .join('.');
}

/** What the rules found. `trigger` and `violatingText` hold what was sent and are never taken. */
function topicsOf(error: JsonObject): string {
  const details = member(error, 'details');
  const topics = [
    ...objects(member(details, 'policyFindingDetails'), 'policyTopicEntries').map((entry) =>
      text(entry, 'topic'),
    ),
    text(member(member(details, 'policyViolationDetails'), 'key'), 'policyName'),
  ].filter((topic) => topic !== '');
  return topics.length === 0 ? '' : ` (${topics.join(', ')})`;
}

/** `"3.5s"` in milliseconds, rounded up. */
function delayOf(error: JsonObject): number | null {
  const details = member(member(error, 'details'), 'quotaErrorDetails');
  const match = /^(\d{1,9})(?:\.(\d{1,9}))?s$/.exec(text(details, 'retryDelay'));
  if (match === null) return null;
  const nanos = Number((match[2] ?? '').padEnd(9, '0'));
  return Number(match[1]) * 1_000 + Math.ceil(nanos / 1_000_000);
}

/** Seconds only: for a date the wire would need a clock. */
function headerDelay(headers: WireResponse['headers']): number | null {
  const value = text(headers, 'retry-after').trim();
  return /^\d{1,9}$/.test(value) ? Number(value) * 1_000 : null;
}

// ---------- the class ----------

function classOfStatus(status: number): WireErrorClass {
  if (status >= 500 && status < 600) return 'transient';
  return STATUS_CLASSES[status] ?? 'unknown';
}

/** A status that leaves open what happened wins over the code; else the code over the status. */
function classOf(code: ReturnType<typeof codeOf>, byStatus: WireErrorClass): WireErrorClass {
  if (byStatus === 'transient' || byStatus === 'unknown' || code === null) return byStatus;
  const row = ERROR_CLASSES.find(
    ([group, name]) => (group === '*' || group === code[0]) && (name === '*' || name === code[1]),
  );
  return row?.[2] ?? byStatus;
}

// ---------- the error ----------

/**
 * What an answer says about all its errors: it fills in what a single error leaves out. Its texts
 * are cleaned once here, not once per error: many small errors under one long message would
 * otherwise hold the server up for minutes.
 */
interface Frame {
  envelope: unknown;
  status: number;
  code: string;
  message: string;
  retryAfterMs: number | null;
  /** Data Manager's reason for the whole answer, and whether a day's quota is used up. */
  reason: string;
  daily: boolean;
}

/** `code` counts when Google names none. */
function frameOf(
  envelope: unknown,
  status: number,
  code: string,
  retryAfterMs: number | null,
): Frame {
  const info = detailsOf(envelope, 'ErrorInfo')[0];
  return {
    envelope,
    status,
    code: cleanCode(text(envelope, 'status')) || code,
    message: cleanMessage(text(envelope, 'message')),
    retryAfterMs,
    reason: cleanCode(text(info, 'reason')),
    daily: /PerDay/i.test(text(member(info, 'metadata'), 'quota_limit')),
  };
}

function adsError(error: JsonObject, frame: Frame, path = pathOf(error)): WireError {
  const code = codeOf(error);
  const message = text(error, 'message');
  const topics = topicsOf(error);
  return wireError({
    class: classOf(code, classOfStatus(frame.status)),
    code: cleanCode(code?.join('.') ?? '') || frame.code,
    message:
      message === '' && topics === ''
        ? frame.message
        : cleanMessage(`${message || frame.message}${topics}`),
    retryAfterMs: delayOf(error) ?? frame.retryAfterMs,
    field: cleanMessage(fieldOf(path)) || null,
  });
}

/** An error without a Google Ads failure, for one field violation if there is any. */
function plainError(frame: Frame, violation?: JsonObject): WireError {
  const { status, daily } = frame;
  const code = cleanCode(text(violation, 'reason')) || frame.reason || frame.code;
  const parts = {
    code,
    message: cleanMessage(text(violation, 'description')) || frame.message,
    field: cleanMessage(text(violation, 'field')) || null,
  };
  // These two say what to do, whatever the status is.
  if (code === TOO_NEW_REASON) {
    return wireError({ ...parts, class: 'rate', retryAfterMs: TOO_NEW_WAIT_MS });
  }
  if (ACCOUNT_REASONS.includes(code)) {
    return wireError({ ...parts, class: 'permission', retryAfterMs: null });
  }
  return wireError({
    ...parts,
    class: status === 429 && daily ? 'quota' : classOfStatus(status),
    retryAfterMs: frame.retryAfterMs,
  });
}

/**
 * An error for each field violation of Data Manager, in Google's order. Those that say nothing are
 * all alike and name no event, so only the first of them is there.
 */
function violationsIn(frame: Frame): WireError[] {
  const errors: WireError[] = [];
  let hasEmpty = false;
  for (const one of joined(detailsOf(frame.envelope, 'BadRequest'), 'fieldViolations')) {
    const isEmpty = saysNothing(one, VIOLATION_MEMBERS);
    if (!(isEmpty && hasEmpty)) errors.push(plainError(frame, one));
    hasEmpty ||= isEmpty;
  }
  return errors;
}

/**
 * The violation that speaks for all of them: a conversion that is too new, because then waiting
 * helps; else one that needs a person; else the first.
 */
export function decidingViolation(violations: readonly WireError[]): WireError | undefined {
  return (
    violations.find(({ code }) => code === TOO_NEW_REASON) ??
    violations.find(({ code }) => ACCOUNT_REASONS.includes(code)) ??
    violations[0]
  );
}

/** Data Manager's answer, or one with only the outer object. */
const dataError = (frame: Frame): WireError =>
  decidingViolation(violationsIn(frame)) ?? plainError(frame);

function frameOfResponse(
  { status, headers }: Omit<WireResponse, 'body'>,
  json: JsonObject | null,
): Frame {
  const envelope = member(json, 'error');
  return frameOf(envelope, status, `http_${status}`, headerDelay(headers));
}

/** The errors of `violationsIn` for an answer of Data Manager whose status is not 2xx. */
export function violationsOf(response: WireResponse): WireError[] {
  return violationsIn(frameOfResponse(response, parseJson(response.body)));
}

/**
 * The error of an answer whose status is not 2xx. `json` is what `parseJson` gives for its body:
 * who has it already passes it on, because a huge body takes long to parse.
 */
export function errorOf(response: WireResponse, json = parseJson(response.body)): WireError {
  const frame = frameOfResponse(response, json);
  const byStatus = classOfStatus(response.status);
  const errors = adsErrorsOf(frame.envelope);
  // One error decides all members together: the first that is not only our wrong input.
  const deciding =
    errors.find((error) => classOf(codeOf(error), byStatus) !== 'invalid') ?? errors[0];
  return deciding === undefined ? dataError(frame) : adsError(deciding, frame);
}

/**
 * The errors of a partial failure (status 200), in Google's order. `index` is the place of the
 * operation among those sent, or null when the error names none: then it may be any of them.
 */
export function failuresOf(
  partialFailureError: unknown,
): { index: number | null; error: WireError }[] {
  if (partialFailureError === undefined || partialFailureError === null) return [];
  const code = member(partialFailureError, 'code');
  // Only a real number: turning another value into one can throw.
  const grpc = typeof code === 'number' && Number.isSafeInteger(code) ? code : null;
  const frame = frameOf(
    partialFailureError,
    grpc === null ? 0 : (GRPC_STATUS[grpc] ?? 0),
    grpc === null ? 'partial_failure' : `grpc_${grpc}`,
    null,
  );
  const errors = adsErrorsOf(partialFailureError);
  if (errors.length === 0) return [{ index: null, error: dataError(frame) }];
  const empty = { index: null, error: adsError({}, frame) };
  return errors.map((error) => {
    if (saysNothing(error, ERROR_MEMBERS)) return empty;
    const path = pathOf(error);
    return { index: indexOf(path[0]), error: adsError(error, frame, path) };
  });
}

/** The errors that name an operation, by its place: read once, not once for each operation. */
export function byPlace(failures: ReturnType<typeof failuresOf>): Map<number, WireError[]> {
  const places = new Map<number, WireError[]>();
  for (const { index, error } of failures) {
    if (index === null) continue;
    const errors = places.get(index);
    if (errors === undefined) places.set(index, [error]);
    else errors.push(error);
  }
  return places;
}
