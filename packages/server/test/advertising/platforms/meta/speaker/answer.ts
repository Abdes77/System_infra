// Answers in Meta's form: JSON bodies, `paging`, errors, amounts and times. Written from
// docs/research/advertising-wire-meta.md and the pages it names; opened again on 24 December 2026:
// https://developers.facebook.com/docs/graph-api/results and
// https://developers.facebook.com/documentation/ads-commerce/marketing-api/currencies.
import type { WireResponse } from '@erp/ads-wire-meta';
import type { Money } from './look.ts';
import { HOST, VERSION } from './request.ts';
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

/** Meta's table of currencies: these have the offset 1, all others 100, those with three decimals too. */
const WHOLE = 'CLP COP CRC HUF ISK IDR JPY KRW PYG TWD VND'.split(' ');

/** Our minor units as Meta writes them: numeric text in its own unit, rounded down. */
export function amount(minor: number, { currency, digits }: Money): string {
  if (!Number.isSafeInteger(minor) || minor < 0) cannotSay(`an amount of ${minor}`);
  const decimals = WHOLE.includes(currency) ? 0 : 2;
  const theirs =
    digits >= decimals
      ? Math.floor(minor / 10 ** (digits - decimals))
      : minor * 10 ** (decimals - digits);
  return String(theirs);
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

/** The last second of a day in a zone, as Meta writes a time: `2027-01-31T23:59:59-0500`. */
export function lastSecond(day: string, timeZone: string): string {
  const asUtc = Date.parse(`${day}T23:59:59Z`);
  // `Date.parse` takes the 30th of February for the 2nd of March.
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 10) !== day) {
    cannotSay(`the day ${day}`);
  }
  // A change of clocks can lie between the two instants, so the offset is asked for a second time.
  const near = offsetAt(asUtc, timeZone);
  const offset = offsetAt(asUtc - near * 60_000, timeZone);
  const two = (part: number) => String(part).padStart(2, '0');
  const far = Math.abs(offset);
  return `${day}T23:59:59${offset < 0 ? '-' : '+'}${two(Math.floor(far / 60))}${two(far % 60)}`;
}

interface Fault {
  message: string;
  type?: string;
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
    '190': { message: 'Invalid OAuth 2.0 Access Token', status: 401 },
    '190/463': {
      message: 'Error validating access token: the session has expired.',
      status: 401,
    },
    '200': { message: 'Permissions error' },
    '803': { message: '(#803) Some of the aliases you requested do not exist: <id>' },
    '3979': {
      message:
        'You have exceeded the number of allowed ad accounts for your Business Manager at this time.',
    },
    '80004': {
      message: 'There have been too many calls to this ad-account. Wait a bit and try again.',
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
  const { message, type, status: own, transient } = known ?? { message: `(#${main}) An error` };
  return jsonAnswer(
    {
      error: {
        message: message.replace('<id>', id ?? 'me'),
        type: type ?? 'OAuthException',
        code: Number(main),
        ...(sub ? { error_subcode: Number(sub) } : {}),
        ...(transient ? { is_transient: true } : {}),
        fbtrace_id: 'Aspeaker',
      },
    },
    own ?? 400,
  );
}
