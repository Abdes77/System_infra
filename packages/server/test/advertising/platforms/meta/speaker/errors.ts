// Errors in Meta's form. The numbers are those of docs/research/advertising-wire-meta.md, "Error codes";
// the texts were read on 25 December 2026 on Meta's pages: the error references of the Marketing API and
// of Insights, "Handling Errors", both pages on rate limits and the reference of `/{business}/adaccount`.
// Only the numbers count: Meta changes its texts without notice.
import type { WireResponse } from '@erp/ads-wire-meta';
import { cannotSay, jsonAnswer } from './answer.ts';
import type { Heard, Json } from './types.ts';

/** What `say` gets. Q41.1503 has no place for the wait Meta names, nor for the field it blames
 *  (`targeting_spec.interested_in` is one inside another). */
export type Said =
  | { ok: true; value: Json }
  | { ok: false; code: string; retryAfterMs?: number | null; field?: string | null };

interface Fault {
  message: string;
  type?: string;
  data?: Json;
  transient?: true;
}
const EXPIRED = 'Error validating access token: the session has expired.';
const NOT_THERE =
  'Unsupported get request. Object with ID <id> does not exist, cannot be loaded due to missing permissions, or does not support this operation.';
const TIMED_OUT =
  'Your request timed out. Try a smaller date range, fetch less data, or use async jobs.';
const APP_CALLS = 'There have been too many calls from this app. Wait a bit and try again.';
const ACCOUNT_CALLS =
  'There have been too many calls from this ad-account. Wait a bit and try again. For more info, please refer to /docs/graph-api/overview/rate-limiting.';
const API_CALLS = 'Calls to this api have exceeded the rate limit.';
const REJECTED =
  'Your ad has been rejected in its latest review and is currently disabled. In order to enable the ad, you will need to make updates to it and create a new ad.';
const BLOCKED = 'You have been temporarily blocked from performing this action.';
const payor = (field: string): Fault => ({
  message: 'Invalid parameter',
  type: 'FacebookApiException',
  // Text that holds JSON, on Meta's page.
  data: `{"blame_field_specs":[["${field}"]]}`,
});

const FAULTS: Readonly<Record<string, Fault | string>> = {
  '1': 'An unknown error occurred.',
  '2': { message: 'Service temporarily unavailable', transient: true },
  '2/1504038': TIMED_OUT,
  '2/1504041':
    'No data is available for the requested metrics and breakdowns. Try different metrics or breakdowns.',
  '2/1504042': 'You are querying invalid custom metrics. Try selecting different ones.',
  '4': 'Application request limit reached',
  '4/1504022': APP_CALLS,
  '10': 'Application does not have permission for this action.',
  // A fixture has the mark on 17: a wire that looked at it first would take the limit for a short fault.
  '17': { message: 'User request limit reached', transient: true },
  '17/1885172':
    'You can only change your account spending limit 10 times per day. Please wait to make more changes.',
  '32': '(#32) Page request limit reached',
  '100': 'Invalid parameter',
  '100/33': { message: NOT_THERE, type: 'GraphMethodException' },
  '100/1487534': {
    message: 'Please reduce the amount of data you are asking for.',
    type: 'CodeException',
  },
  '100/1504018': TIMED_OUT,
  '100/3191001': 'The Ads Insights API denied your request due to insufficient permissions.',
  '100/3858079': payor('dsa_payor'),
  '100/3858081': payor('dsa_beneficiary'),
  '102': 'Session key invalid or no longer valid.',
  '104': 'Incorrect signature',
  '190': 'Invalid OAuth 2.0 Access Token',
  '190/463': EXPIRED,
  '200': 'Permissions error',
  '200/1870034':
    "Custom Audience Terms Not Accepted: You'll need to agree to the Custom Audience terms before you can create or edit an audience or an ad set.",
  '200/5258001': 'API access disrupted. Go to the App Dashboard and complete Data Use Checkup.',
  '210': 'User not visible',
  '341': 'Application limit reached',
  '368': 'The action attempted has been deemed abusive or is otherwise disallowed',
  '389': 'Unable to fetch video file from URL.',
  '415':
    'Two factor authentication required. User have to enter a code from SMS or TOTP code generator to pass 2fac.',
  '457': 'The session has an invalid origin',
  '500': 'Message contains banned content',
  '506': 'Duplicate Post',
  '613': `(#613) ${API_CALLS}`,
  '613/1487632':
    'You can only change your ad set budget 4 times per hour. Please wait to make more changes.',
  '613/1487742':
    'There have been too many calls from this ad-account. Please wait a bit and try again.',
  '613/4841018': API_CALLS,
  '803': '(#803) Some of the aliases you requested do not exist: <id>',
  '2607': 'The given currency is invalid for use with ads.',
  '3902': "There was a technical issue and your new ad account wasn't created. Please try again.",
  '3944': 'Your Business Manager already has access to this object.',
  '3979':
    'You have exceeded the number of allowed ad accounts for your Business Manager at this time.',
  '3980':
    'One or more of the ad accounts in your Business Manager are currently in bad standing or in review. All of your accounts must be in good standing in order to create new ad accounts.',
  '5000': 'Unknown error code.',
  '6001': 'There was a problem uploading your video. Please try again.',
  '6200': 'A pixel already exists for this account',
  '6202': 'More than one pixel exist for this account',
  '23007':
    "This credit card can't be set as your account's primary payment method, because your account is set up to be billed after your ads have delivered. This setup can't be changed. Please try a different card or payment method.",
  '80000': ACCOUNT_CALLS,
  '80001':
    '(#80001) There have been too many calls to this Page account. Wait a bit and try again.',
  '80004': ACCOUNT_CALLS,
  '80005': 'There have been too many leadgen api calls to this Page account.',
  '80014': ACCOUNT_CALLS,
  '1349016': 'Invalid parameter',
  '1404078': BLOCKED,
  '1404163': "You're no longer allowed to use Facebook Products to advertise.",
  '1487007':
    "You can't edit this ad because it's part of a scheduled ad set that has reached its end date.",
  '1487033':
    "Your campaign's end date must be in the future. Please choose a different end date and try again.",
  '1487056': 'This ad set has been deleted, so you can only edit the name.',
  '1487566': 'This campaign has been deleted, so you can only edit the name.',
  '1487901': {
    message: 'The budget for your Ad-Set is too low.  It must be at least $1.00 per day.',
    type: 'Exception',
    data: { blame_field_specs: [['daily_budget']] },
  },
  '1487990':
    'This Ad Account has already too many archived adgroups. You need to delete some of them before being able to archive any more.',
  '1815199': 'Ad account has no access to this Instagram account.',
  '1815694': 'The user does not have the permission for this action.',
  '1870199': 'Please remove all values from the `location_types` field.',
  '1885088': 'This ad has been archived and can not be edited.',
  '1885204':
    'You need to set your bid to automatic for the chosen optimization. Remove any billing or bid info or change your optimization.',
  '1885272': 'Budget is too low.',
  '1885621': 'You can only set an ad set budget or a campaign budget.',
  '1885650': 'Your budget is too low.',
  '2238055':
    'Your campaign budget must be at least {minimum_budget} to account for all ad sets in this campaign.',
  '2490427': REJECTED,
  '2490468': REJECTED,
  '2708008': "You haven't been authorized to run ads about social issues, elections, or politics.",
  '2859015': BLOCKED,
  '3858152':
    'This ad belongs to an ad set that must be published with beneficiary and payer information.',
  '3910001': 'Your account is experiencing some trouble. Please try again later.',
};

/** Numbers that Meta's reference lists without saying whether they are a code or a subcode. */
const LONG = 1_000_000;
function faultOf(main: string, sub: string | undefined): Fault {
  const own = sub === undefined ? undefined : FAULTS[`${main}/${sub}`];
  const long = Number(sub) >= LONG ? FAULTS[`${sub}`] : undefined;
  const found = own ?? long ?? FAULTS[main] ?? `(#${main}) An error`;
  return typeof found === 'string' ? { message: found } : found;
}

/** The operations whose fixture has 400 where the rule below says another status. No page of Meta names
 *  the status of an error, so both occur, and the wire must read either. */
const RECORDED_AS_400: readonly string[] = [
  ...['uploadImage 190', 'listAccounts 190/463', 'subscribeLeads 210'],
  ...['getAccount 200', 'listLeadForms 200', 'readDsaDefaults 200'],
  ...['readPageInstagram 200', 'createPageInstagram 200'],
];
function statusOf(operation: string, code: number, written: string): number {
  if (RECORDED_AS_400.includes(`${operation} ${written}`)) return 400;
  if (code === 190) return 401;
  if (code >= 200 && code <= 299) return 403;
  // The fixture of code 2, Meta's service being down, has 500.
  return code === 2 && written === '2' ? 500 : 400;
}

/** Meta's page: `type` of the header, for the limits that name one; else that of managing ads. */
const LIMITS: Readonly<Record<string, string>> = {
  '32': 'pages',
  '80000': 'ads_insights',
  '80001': 'pages',
  '80002': 'instagram',
  '80003': 'custom_audience',
  '80005': 'leadgen',
  '80006': 'messenger',
};
/** The wait in whole minutes, for the object that has reached its limit, beside another that has not. */
function usageHeader(heard: Heard, code: string, retryAfterMs: number) {
  if (!(retryAfterMs > 0)) cannotSay(`a wait of ${retryAfterMs} ms`);
  const usage = (count: number, minutes: number) => [
    {
      type: LIMITS[code] ?? 'ads_management',
      call_count: count,
      total_cputime: 25,
      total_time: 25,
      estimated_time_to_regain_access: minutes,
    },
  ];
  const { accountId, managerId, asPage } = heard;
  const limited = accountId ?? managerId ?? asPage ?? '10153848260347724';
  return {
    'x-business-use-case-usage': JSON.stringify({
      [limited]: usage(100, Math.ceil(retryAfterMs / 60_000)),
      '66782684': usage(95, 0),
    }),
  };
}

/** What the wire calls by a word of its own. */
const WORDS: Readonly<Record<string, string>> = { account_limit: '3979' };

/**
 * `100/33` is code 100 with the subcode 33. Two are no error of Meta's: `http_502`, a gateway without a
 * body, and `unreadable`, a success that does not say what it should.
 */
export function errorAnswer(
  code: string,
  heard: Heard,
  retryAfterMs: number | null = null,
  field: string | null = null,
): WireResponse {
  const { operation, objectIds } = heard;
  const [, gateway] = /^http_([45]\d\d)$/.exec(code) ?? [];
  if (gateway) return { status: Number(gateway), headers: {}, body: new Uint8Array() };
  if (code === 'unreadable') {
    // There an empty answer has a meaning: the Page has no such account.
    if (operation === 'readPageInstagram') cannotSay('an empty answer that means nothing');
    return jsonAnswer({});
  }
  const written = WORDS[code] ?? code;
  const [, main, sub] = /^(-?[1-9]\d*)(?:\/([1-9]\d*))?$/.exec(written) ?? [];
  if (!main) return cannotSay(`the error ${JSON.stringify(code)}`);
  const { message, type, data: usual, transient } = faultOf(main, sub);
  const blamed = field === null ? usual : { blame_field_specs: [field.split('.')] };
  // As text where Meta's page shows it so.
  const data = field !== null && typeof usual === 'string' ? JSON.stringify(blamed) : blamed;
  const answer = jsonAnswer(
    {
      error: {
        message: message.replace('<id>', objectIds[0] ?? 'me'),
        type: type ?? 'OAuthException',
        code: Number(main),
        ...(sub ? { error_subcode: Number(sub) } : {}),
        ...(data === undefined ? {} : { error_data: data }),
        ...(transient ? { is_transient: true } : {}),
        fbtrace_id: 'Aspeaker',
      },
    },
    statusOf(operation, Number(main), written),
  );
  if (retryAfterMs === null) return answer;
  const headers = { ...answer.headers, ...usageHeader(heard, main, retryAfterMs) };
  return { ...answer, headers };
}
