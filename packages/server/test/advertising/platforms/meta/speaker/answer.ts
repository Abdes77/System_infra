// Answers in Meta's form: JSON bodies, `paging`, errors, amounts and times. Written from
// docs/research/advertising-wire-meta.md and the pages it names; opened again on 24 December 2026:
// https://developers.facebook.com/docs/graph-api/results and
// https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies.
import type { WireResponse } from '@erp/ads-wire-meta';
import type { Money } from './look.ts';
import { HOST, refuse, VERSION } from './request.ts';
import type { Json } from './types.ts';

export function cannotSay(what: string): never {
  throw new Error(`Meta has no way to say this: ${what}`);
}

export function jsonAnswer(body: Json, status = 200): WireResponse {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
    body: new TextEncoder().encode(JSON.stringify(body)),
  };
}

/** One page of a list. The last one still has cursors: only the absence of `next` says that it ends. */
export function pageAnswer(path: string, data: Json[], nextCursor: string | null): WireResponse {
  if (nextCursor === null) {
    if (data.length === 0) return jsonAnswer({ data });
    return jsonAnswer({ data, paging: { cursors: { before: 'QQ', after: 'Qg' } } });
  }
  const next = `${HOST}/${VERSION}/${path}?limit=100&after=${encodeURIComponent(nextCursor)}`;
  return jsonAnswer({ data, paging: { cursors: { before: 'QQ', after: nextCursor }, next } });
}

/** Meta's table of currencies: these have the offset 1. */
const WHOLE = 'CLP COP CRC HUF ISK IDR JPY KRW PYG TWD VND'.split(' ');
/** These have 100, those with three decimals too. Only what the fixtures and the cases use: a currency
 *  that is taken for one it is not costs money, so any other throws. */
const HUNDREDTHS = 'BHD CAD EUR JOD PKR USD'.split(' ');

/** Decimals of Meta's unit. */
function decimalsOf(currency: string): number {
  if (WHOLE.includes(currency)) return 0;
  if (HUNDREDTHS.includes(currency)) return 2;
  throw new Error(`the speaker does not know Meta's unit of ${currency}`);
}

/** Our minor units as Meta writes them: numeric text in its own unit, rounded down. */
export function amount(minor: number, { currency, digits }: Money): string {
  if (!Number.isSafeInteger(minor) || minor < 0) cannotSay(`an amount of ${minor}`);
  const decimals = decimalsOf(currency);
  const theirs =
    digits >= decimals
      ? Math.floor(minor / 10 ** (digits - decimals))
      : minor * 10 ** (decimals - digits);
  return String(theirs);
}

/** An amount in Meta's own unit, in our minor units. */
export function ours(theirs: number, { currency, digits }: Money): number {
  const minor = theirs * 10 ** (digits - decimalsOf(currency));
  if (!Number.isSafeInteger(minor) || minor <= 0) refuse(`an amount of ${theirs} ${currency}`);
  return minor;
}

/** A budget or a bid: a whole number of Meta's smallest unit. */
export function unitsHeard(name: string, value: Json | undefined, money: Money): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return refuse(`${name} is ${JSON.stringify(value)} and no whole number`);
  }
  return ours(value, money);
}

/** The limit of an account: whole units of the currency with its decimals, another unit than a budget's.
 *  0 would take the limit away, which nothing of ours means. */
export function capHeard(value: Json | undefined, money: Money): number {
  const decimals = decimalsOf(money.currency);
  const [, whole, part = ''] =
    /^(\d+)(?:\.(\d\d?))?$/.exec(typeof value === 'string' ? value : '') ?? [];
  if (whole === undefined || part.length > decimals) {
    return refuse(`spend_cap is ${JSON.stringify(value)} in ${money.currency}`);
  }
  return ours(Number(whole + part.padEnd(decimals, '0')), money);
}

/** How far a zone is from UTC at an instant, in minutes. */
function offsetAt(instant: number, timeZone: string): number {
  const text = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find(({ type }) => type === 'timeZoneName')?.value;
  const [, sign, hours, minutes] = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(text ?? '') ?? [];
  if (sign === undefined) return 0;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

const localDay = (instant: number, timeZone: string) =>
  new Date(instant + offsetAt(instant, timeZone) * 60_000).toISOString().slice(0, 10);

/** The last second of a day in a zone, as Meta writes a time: `2027-01-31T23:59:59-0500`. */
export function lastSecond(day: string, timeZone: string): string {
  const asUtc = Date.parse(`${day}T23:59:59Z`);
  // `Date.parse` takes the 30th of February for the 2nd of March.
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 10) !== day) {
    cannotSay(`the day ${day}`);
  }
  // Where the clock goes back at midnight, this second comes twice: the day ends with the later one.
  const [offset] = [-DAY, DAY]
    .map((far) => offsetAt(asUtc + far, timeZone))
    .filter((one) => offsetAt(asUtc - one * 60_000, timeZone) === one)
    .sort((one, other) => one - other);
  if (offset === undefined) return cannotSay(`the end of ${day} in ${timeZone}`);
  const two = (part: number) => String(part).padStart(2, '0');
  const far = Math.abs(offset);
  return `${day}T23:59:59${offset < 0 ? '-' : '+'}${two(Math.floor(far / 60))}${two(far % 60)}`;
}
const DAY = 24 * 60 * 60_000;

/** The day a time begins or ends in the zone of the account. Any other second of the day, or an offset
 *  the zone does not have then, is refused: Meta would take it and run for longer or shorter. */
export function dayHeard(
  name: string,
  value: Json | undefined,
  edge: 'first' | 'last',
  timeZone: string,
): string {
  const [text = '', day = '', time, sign, hours, minutes] =
    /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)([+-])(\d\d)(\d\d)$/.exec(String(value)) ?? [];
  const instant = Date.parse(`${day}T${time}${sign}${hours}:${minutes}`);
  if (Number.isNaN(instant)) refuse(`${name} is ${JSON.stringify(value)}, which is no time`);
  const offset = (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
  if (offset !== offsetAt(instant, timeZone) || localDay(instant, timeZone) !== day) {
    refuse(`${name} is ${text}, which is no time in ${timeZone}`);
  }
  if (localDay(instant + (edge === 'last' ? 1000 : -1000), timeZone) === day) {
    refuse(`${name} is ${text}, which is not the ${edge} second of the day`);
  }
  return day;
}

interface Fault {
  message: string;
  type?: string;
  data?: Json;
  /** No page says which status belongs to a code; 400 where nothing else is settled. */
  status?: number;
  transient?: true;
}
/** What the wire calls by a word of its own. */
const WORDS: Readonly<Record<string, string>> = { account_limit: '3979' };
const UNREACHABLE =
  'Unsupported get request. Object with ID <id> does not exist, cannot be loaded due to missing permissions, or does not support this operation.';
const FAULTS: ReadonlyMap<string, Fault> = new Map(
  Object.entries<Fault>({
    '2': { message: 'Service temporarily unavailable', status: 500, transient: true },
    '4': { message: 'Application request limit reached' },
    '17': { message: 'User request limit reached' },
    '32': { message: '(#32) Page request limit reached' },
    '100': { message: 'Invalid parameter' },
    '100/33': { message: UNREACHABLE, type: 'GraphMethodException' },
    '100/1487534': {
      message: 'Please reduce the amount of data you are asking for.',
      type: 'CodeException',
    },
    '100/3858079': {
      message: 'Invalid parameter',
      type: 'FacebookApiException',
      // Text that holds JSON, on Meta's page.
      data: '{"blame_field_specs":[["dsa_payor"]]}',
    },
    '17/1885172': {
      message:
        'You can only change your account spending limit 10 times per day. Please wait to make more changes.',
    },
    '190': { message: 'Invalid OAuth 2.0 Access Token', status: 401 },
    '190/463': {
      message: 'Error validating access token: the session has expired.',
      status: 401,
    },
    '200': { message: 'Permissions error' },
    '210': { message: 'User not visible' },
    '368': {
      message: 'The action attempted has been deemed abusive or is otherwise disallowed',
    },
    '389': { message: 'Unable to fetch video file from URL.' },
    '500': { message: 'Message contains banned content' },
    '613': { message: 'Calls to this api have exceeded the rate limit.' },
    '613/1487632': {
      message:
        'You can only change your ad set budget 4 times per hour. Please wait to make more changes.',
    },
    '803': { message: '(#803) Some of the aliases you requested do not exist: <id>' },
    '3979': {
      message:
        'You have exceeded the number of allowed ad accounts for your Business Manager at this time.',
    },
    '6200': { message: 'A pixel already exists for this account' },
    '6202': { message: 'More than one pixel exist for this account' },
    '6001': { message: 'There was a problem uploading your video. Please try again.' },
    '80004': {
      message: 'There have been too many calls to this ad-account. Wait a bit and try again.',
    },
    '80005': {
      message: 'There have been too many leadgen api calls to this Page account.',
    },
    '1487033': {
      message:
        "Your campaign's end date must be in the future. Please choose a different end date and try again.",
    },
    '1487901': {
      message: 'The budget for your Ad-Set is too low.  It must be at least $1.00 per day.',
      type: 'Exception',
      data: { blame_field_specs: [['daily_budget']] },
    },
    '1885204': {
      message:
        'You need to set your bid to automatic for the chosen optimization. Remove any billing or bid info or change your optimization.',
    },
  }),
);

/** `100/33` is code 100 with the subcode 33; `http_500` is an answer that is not Meta's own error. */
export function errorAnswer(code: string, id: string | null): WireResponse {
  const [, status] = /^http_([45]\d\d)$/.exec(code) ?? [];
  if (status) return { status: Number(status), headers: {}, body: new Uint8Array() };
  const written = WORDS[code] ?? code;
  const [, main, sub] = /^(-?[1-9]\d*)(?:\/([1-9]\d*))?$/.exec(written) ?? [];
  if (!main) return cannotSay(`the error ${JSON.stringify(code)}`);
  const known = FAULTS.get(written) ?? FAULTS.get(main);
  const {
    message,
    type,
    data,
    status: own,
    transient,
  } = known ?? { message: `(#${main}) An error` };
  return jsonAnswer(
    {
      error: {
        message: message.replace('<id>', id ?? 'me'),
        type: type ?? 'OAuthException',
        code: Number(main),
        ...(sub ? { error_subcode: Number(sub) } : {}),
        ...(data === undefined ? {} : { error_data: data }),
        ...(transient ? { is_transient: true } : {}),
        fbtrace_id: 'Aspeaker',
      },
    },
    own ?? 400,
  );
}
