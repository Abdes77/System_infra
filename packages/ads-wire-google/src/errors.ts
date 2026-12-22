// Google's errors as `WireError` (Q41.607, with C9 of docs/research/advertising-wire-google.md).
// Nothing here throws: what cannot be read gives the class of its HTTP status.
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

// ---------- reading, without throwing ----------

const text = (o: unknown, key: string): string => {
  const value = member(o, key);
  return typeof value === 'string' ? value : '';
};

const objects = (o: unknown, key: string): JsonObject[] => {
  const value = member(o, key);
  return Array.isArray(value) ? value.filter(isObject) : [];
};

/** The entries of `error.details` of one type, whatever the version in its name. */
const detailsOf = (envelope: unknown, type: string): JsonObject[] =>
  objects(envelope, 'details').filter((detail) => text(detail, '@type').endsWith(`.${type}`));

const adsErrorsOf = (envelope: unknown): JsonObject[] =>
  detailsOf(envelope, 'GoogleAdsFailure').flatMap((failure) => objects(failure, 'errors'));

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
function fieldOf(error: JsonObject): string {
  return pathOf(error)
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
function classOf(error: JsonObject, status: number): WireErrorClass {
  const byStatus = classOfStatus(status);
  const code = codeOf(error);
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
}

/** `code` counts when Google names none. */
function frameOf(
  envelope: unknown,
  status: number,
  code: string,
  retryAfterMs: number | null,
): Frame {
  return {
    envelope,
    status,
    code: cleanCode(text(envelope, 'status')) || code,
    message: cleanMessage(text(envelope, 'message')),
    retryAfterMs,
  };
}

function adsError(error: JsonObject, frame: Frame): WireError {
  const message = text(error, 'message');
  const topics = topicsOf(error);
  return wireError({
    class: classOf(error, frame.status),
    code: cleanCode(codeOf(error)?.join('.') ?? '') || frame.code,
    message:
      message === '' && topics === ''
        ? frame.message
        : cleanMessage(`${message || frame.message}${topics}`),
    retryAfterMs: delayOf(error) ?? frame.retryAfterMs,
    field: cleanMessage(fieldOf(error)) || null,
  });
}

/** An error without a Google Ads failure: Data Manager, or only the outer object. */
function plainError({ envelope, status, code, message, retryAfterMs }: Frame): WireError {
  // All violations have the class of the status, so the first one decides.
  const violation = detailsOf(envelope, 'BadRequest').flatMap((detail) =>
    objects(detail, 'fieldViolations'),
  )[0];
  const info = detailsOf(envelope, 'ErrorInfo')[0];
  const daily = /PerDay/i.test(text(member(info, 'metadata'), 'quota_limit'));
  return wireError({
    class: status === 429 && daily ? 'quota' : classOfStatus(status),
    code: cleanCode(text(violation, 'reason') || text(info, 'reason')) || code,
    message: cleanMessage(text(violation, 'description')) || message,
    retryAfterMs,
    field: cleanMessage(text(violation, 'field')) || null,
  });
}

/** The error of an answer whose status is not 2xx. */
export function errorOf(response: WireResponse): WireError {
  const { status } = response;
  const envelope = member(parseJson(response.body), 'error');
  const frame = frameOf(envelope, status, `http_${status}`, headerDelay(response.headers));
  const errors = adsErrorsOf(envelope);
  // One error decides all members together: the first that is not only our wrong input.
  const deciding = errors.find((error) => classOf(error, status) !== 'invalid') ?? errors[0];
  return deciding === undefined ? plainError(frame) : adsError(deciding, frame);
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
  if (errors.length === 0) return [{ index: null, error: plainError(frame) }];
  return errors.map((error) => ({
    index: indexOf(pathOf(error)[0]),
    error: adsError(error, frame),
  }));
}
