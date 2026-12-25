// LinkedIn's refusals, for tests: what each code looks like on the line (Q41.1504). The names are
// LinkedIn's own; three have a second word, because LinkedIn says different things under one code.
import type { WireResponse } from '@erp/ads-wire-linkedin';
import type { Heard } from '../speaker-types.ts';
import { bareAnswer, isObject, jsonAnswer, textAnswer } from './restli.ts';

interface Refusal {
  status: number;
  /** Absent where LinkedIn's older answers have none. */
  code?: string;
  message: string | ((operation: string) => string);
  /** `serviceErrorCode`, `errorDetailType` and `errorDetails`. */
  details?: object;
  headers?: Record<string, string>;
  /** The operations that can be refused so; absent: all. */
  at?: readonly string[];
}

const detailed = (errorDetails: object) => ({
  serviceErrorCode: 10007,
  errorDetailType: 'com.linkedin.common.error.BadRequest',
  errorDetails,
});
const inputOf = (fieldPath: string, decimalValue: string) => ({
  input: { inputPath: { fieldPath }, value: { decimalValue } },
});
/** A value under the least one. */
function tooLow(code: string, path: string, value: string, minValue: string, says: string) {
  const message = `${path} value ${value} ${says} ${minValue}`;
  const error = { ...inputOf(path, value), minValue, code, description: message };
  return { status: 400, code, message, details: detailed({ inputErrors: [error] }) };
}
/** A value that is too low beside another one: the page's own sample. */
function tooLowBeside(): Refusal {
  const [total, daily] = ['/Campaign/totalBudget/amount', '/Campaign/dailyBudget/amount'];
  const code = 'CONDITIONAL_VALUE_TOO_LOW';
  const message = `${total} cannot be set to 10; it cannot be lower than ${daily} 50`;
  const error = {
    ...inputOf(total, '10'),
    minValue: '50',
    code,
    description: message,
    relatedInputs: [inputOf(daily, '50').input],
  };
  return { status: 400, code, message, details: detailed({ conditionalInputErrors: [error] }) };
}

const LEADS = ['listLeads', 'listLeadForms', 'createLeadForm'];
const RULES = ['listConversions', 'createConversion', 'sendResults', 'tieConversion'];
const RATE = { status: 429, code: 'TOO_MANY_REQUESTS' };

const REFUSALS: Readonly<Record<string, Refusal>> = {
  FIELD_VALUE_TOO_LOW: tooLow(
    'FIELD_VALUE_TOO_LOW',
    '/Campaign/dailyBudget/amount',
    '5.00',
    '10.00',
    'cannot be lower than',
  ),
  CONDITIONAL_VALUE_TOO_LOW: tooLowBeside(),
  DATE_TOO_EARLY: tooLow(
    'DATE_TOO_EARLY',
    '/Campaign/runSchedule/start',
    '1797847200000',
    '1797847201250',
    'must be no earlier than',
  ),
  ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS: {
    status: 400,
    code: 'ONLY_DRAFT_CAMPAIGNS_ALLOWED_IN_DRAFT_CAMPAIGN_GROUPS',
    message: 'Only draft campaigns are allowed in draft campaign groups',
  },
  INVALID_VALUE_FOR_FIELD: {
    status: 400,
    code: 'INVALID_VALUE_FOR_FIELD',
    message: 'The value is not allowed',
  },
  BILLING_HOLD: {
    status: 400,
    code: 'BILLING_HOLD',
    message: 'The account is on BILLING_HOLD',
  },
  /** A `DELETE` of what is no draft: the name of the cases, and the one of LinkedIn's table. */
  INVALID_REQUEST: {
    status: 400,
    code: 'INVALID_REQUEST',
    message: 'Only a draft can be deleted',
    at: ['deleteDraft'],
  },
  DELETE_ALLOWED_ONLY_FOR_DRAFT_STATUS: {
    status: 400,
    code: 'DELETE_ALLOWED_ONLY_FOR_DRAFT_STATUS',
    message: 'Delete is allowed only in draft state',
    at: ['deleteDraft'],
  },
  INVALID_ACCESS_TOKEN: {
    status: 401,
    code: 'INVALID_ACCESS_TOKEN',
    message: 'Invalid access token',
  },
  /** A right that is missing, said with the status of a bad token and without a code. */
  '401': {
    status: 401,
    message: (operation) =>
      LEADS.includes(operation)
        ? "The member doesn't have lead access permission."
        : 'Member is not authorized to use this conversion rule',
    at: [...LEADS, ...RULES],
  },
  ACCESS_DENIED: {
    status: 403,
    code: 'ACCESS_DENIED',
    message: 'Not enough permissions to access the account',
  },
  NOT_FOUND: { status: 404, code: 'NOT_FOUND', message: 'Not Found' },
  CONFLICT: { status: 409, code: 'CONFLICT', message: 'Write Conflict' },
  /** The version has ended. */
  '426': {
    status: 426,
    code: 'NONEXISTENT_VERSION',
    message: 'Requested version 20261100 is not active',
  },
  TOO_MANY_REQUESTS: {
    ...RATE,
    message: 'Resource level throttle limit for calls to this resource is reached.',
  },
  'TOO_MANY_REQUESTS minute': {
    ...RATE,
    message: 'Resource level throttle limit for calls to this resource is reached.',
    headers: { 'retry-after': '60' },
  },
  'TOO_MANY_REQUESTS day': {
    ...RATE,
    message: 'Resource level throttle DAILY limit is reached',
  },
};

const CREATES = [
  'createCampaign',
  'createAdGroup',
  'createAd',
  'createLeadForm',
  'createConversion',
  'manager.createAccount',
];

/** Statuses that a batch says for each entry. The others are about the whole request. */
const OF_AN_ENTRY = [400, 404, 409];

/**
 * LinkedIn's answer with this error. A status alone (`408`, `500` to `599`) comes without a body, as from
 * a machine in between; `unreadable` is an answer from which nobody can tell what happened.
 */
export function sayError(
  { operation, input }: Heard,
  code: string,
  { batchNamesNothing = false }: { batchNamesNothing?: boolean },
): WireResponse {
  if (/^(408|5[0-9]{2})$/.test(code)) return bareAnswer(Number(code));
  if (code === 'unreadable') {
    // A create that says it made something, and not what.
    if (CREATES.includes(operation)) return bareAnswer(201);
    return textAnswer(200, '<html>Please wait</html>', { 'content-type': 'text/html' });
  }
  const refusal = Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : undefined;
  if (refusal === undefined) throw new TypeError(`LinkedIn has no error ${code}`);
  const { status, message, details, headers, at } = refusal;
  if (at && !at.includes(operation)) {
    throw new TypeError(`LinkedIn does not answer ${operation} with ${code}`);
  }
  const body = {
    message: typeof message === 'string' ? message : message(operation),
    status,
    ...(refusal.code === undefined ? {} : { code: refusal.code }),
    ...details,
  };
  const ids = operation === 'setEndDay' && isObject(input) ? input.adGroupIds : [];
  const several = Array.isArray(ids) && ids.length > 1;
  if (several && OF_AN_ENTRY.includes(status) && !batchNamesNothing) {
    return jsonAnswer(200, {
      results: {},
      errors: Object.fromEntries(ids.map((id) => [String(id), body])),
    });
  }
  return jsonAnswer(status, body, headers);
}

/** The code for `say` of an answer in `cases/errors.json`. */
export function codeOf(answer: {
  status: number;
  code: string | null;
  message: string | null;
  retryAfter: number | null;
}): string {
  const { status, code, message, retryAfter } = answer;
  if (status === 201) return 'unreadable';
  if (code === null || status === 426) return `${status}`;
  if (status !== 429) return code;
  if (/\bdaily\b/i.test(message ?? '')) return `${code} day`;
  return retryAfter === null ? code : `${code} minute`;
}
