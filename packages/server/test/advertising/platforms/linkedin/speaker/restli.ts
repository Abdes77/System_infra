// How LinkedIn reads an address, a URN, an amount and a day, and how it writes an answer. Written from
// LinkedIn's pages, never with the wire's code: the same mistake in both would find nothing.
import type { WireResponse } from '@erp/ads-wire-linkedin';
import { currencyDigits, isCurrency } from '@erp/money';

/** LinkedIn answers such a request with an error. */
export function refuse(why: string): never {
  throw new TypeError(`LinkedIn refuses it: ${why}`);
}
/** LinkedIn may take it, but no input of ours says it. Unnoticed it would be a hidden mistake. */
export function unasked(why: string): never {
  throw new TypeError(`Nobody asks for it: ${why}`);
}

// ---------- objects ----------

export type Members = Record<string, unknown>;
export const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * The members of an object: all of `required`, and beside `optional` nothing else. Among the required are
 * a few that LinkedIn has a default for: the wire always says them, so one that is missing is a mistake.
 */
export function members(
  x: unknown,
  what: string,
  required: readonly string[],
  optional: readonly string[] = [],
): Members {
  if (!isObject(x)) return refuse(`${what} is no object`);
  for (const name of required) {
    if (!Object.hasOwn(x, name)) refuse(`${what} lacks the member ${name}`);
  }
  for (const name of Object.keys(x)) {
    if (!required.includes(name) && !optional.includes(name)) {
      refuse(`${what} has a member that does not belong there: ${name}`);
    }
  }
  return x;
}

export function listIn(x: unknown, what: string): unknown[] {
  return Array.isArray(x) ? x : refuse(`${what} is no list`);
}
export function textIn(x: unknown, what: string): string {
  return typeof x === 'string' && x.trim() !== ''
    ? x
    : refuse(`${what} is no text, or an empty one`);
}
/** The input's word for LinkedIn's. */
export function wordIn<T>(x: unknown, words: Readonly<Record<string, T>>, what: string): T {
  const text = textIn(x, what);
  const word = Object.hasOwn(words, text) ? words[text] : undefined;
  return word === undefined ? unasked(`${what} is ${text}`) : word;
}

// ---------- addresses ----------

export type RestValue = string | RestValue[] | { [name: string]: RestValue };

/** One value of Rest.li 2.0: `List(a,b)`, `(name:a,name:b)` or a text with its signs encoded. */
export function restValue(text: string): RestValue {
  let at = 0;
  const take = (sign: string) => {
    if (!text.startsWith(sign, at)) return false;
    at += sign.length;
    return true;
  };
  const match = (form: RegExp, what: string) => {
    form.lastIndex = at;
    const found = form.exec(text)?.[0] ?? refuse(`${what} is expected in ${text}`);
    at += found.length;
    return found;
  };
  /** What `one` reads, between commas, up to the closing bracket. */
  const upToBracket = (one: () => void) => {
    if (take(')')) return;
    do one();
    while (take(','));
    if (!take(')')) refuse(`A bracket is not closed in ${text}`);
  };
  const value = (): RestValue => {
    if (take('List(')) {
      const items: RestValue[] = [];
      upToBracket(() => items.push(value()));
      return items;
    }
    if (take('(')) {
      const record: { [name: string]: RestValue } = {};
      upToBracket(() => {
        const name = match(/[A-Za-z][A-Za-z0-9]*/y, 'A name');
        if (!take(':')) refuse(`A name without a value in ${text}`);
        if (Object.hasOwn(record, name)) refuse(`${name} comes twice in ${text}`);
        record[name] = value();
      });
      return record;
    }
    try {
      return decodeURIComponent(match(/(?:[A-Za-z0-9_.~-]|%[0-9A-F]{2})+/y, 'An encoded value'));
    } catch (error) {
      if (error instanceof URIError) return refuse(`Broken encoding in ${text}`);
      throw error;
    }
  };
  const whole = value();
  return at === text.length ? whole : refuse(`Signs that are not encoded in ${text}`);
}

export interface Address {
  /** After `/rest/`: collection, key, collection, key. */
  path: RestValue[];
  query: { [name: string]: RestValue };
}

const REST = 'https://api.linkedin.com/rest/';

/** The limits are LinkedIn's: 8 KB for the address, 4 KB for the query and for one segment. */
export function readAddress(url: string): Address {
  if (!url.startsWith(REST)) refuse('The address is not one of its versioned API');
  if (url.length > 8_192) refuse('414, the address is too long');
  const [path = '', query, ...more] = url.slice(REST.length).split('?');
  if (more.length > 0) refuse('The address has two queries');
  if (query === '') refuse('The query is empty');
  if ((query ?? '').length > 4_096) refuse('414, the query is too long');
  const read: Address['query'] = {};
  for (const part of query?.split('&') ?? []) {
    const [, name = '', text = ''] =
      /^([A-Za-z]+)=(.+)$/s.exec(part) ?? refuse(`${part} in the query`);
    if (Object.hasOwn(read, name)) refuse(`${name} comes twice in the query`);
    // The one parameter that is a plain list: names with commas between them.
    read[name] = name === 'fields' ? text.split(',').map(restValue) : restValue(text);
  }
  const segments = path.split('/').map((segment) => {
    if (segment.length > 4_096) refuse('414, a segment of the path is too long');
    return segment === '.' || segment === '..' ? refuse('The path has dots') : restValue(segment);
  });
  return { path: segments, query: read };
}

// ---------- ids ----------

/** LinkedIn's numbers are longs. */
const LONG = '[1-9][0-9]{0,18}';
const KEY = '[A-Za-z0-9_-]{1,100}';
const IDS = {
  sponsoredAccount: LONG,
  sponsoredCampaignGroup: LONG,
  sponsoredCampaign: LONG,
  sponsoredCreative: LONG,
  organization: LONG,
  adForm: LONG,
  llaPartnerConversion: LONG,
  image: KEY,
  person: KEY,
  leadGenFormResponse: KEY,
};

/** A number in an address, where LinkedIn takes no URN. */
export function numberId(x: unknown, what: string): string {
  return typeof x === 'string' && new RegExp(`^${LONG}$`).test(x) ? x : refuse(`${what} is no id`);
}
/** The bare id in a URN of this kind. */
export function idIn(x: unknown, kind: keyof typeof IDS, what: string): string {
  const space = kind === 'llaPartnerConversion' ? 'lla' : 'li';
  const form = new RegExp(`^urn:${space}:${kind}:(${IDS[kind]})$`);
  const id = typeof x === 'string' ? form.exec(x)?.[1] : undefined;
  return id ?? refuse(`${what} is no URN of the kind ${kind}`);
}
/** The URN of a bare id; an id of another form is refused. */
export function urnOf(kind: keyof typeof IDS, id: unknown, what: string): string {
  const text = `urn:${kind === 'llaPartnerConversion' ? 'lla' : 'li'}:${kind}:${String(id)}`;
  idIn(text, kind, what);
  return text;
}
/** The list without repeats. */
export function noneTwice<T>(items: readonly T[], what: string): readonly T[] {
  return new Set(items).size === items.length ? items : unasked(`${what} names one twice`);
}

// ---------- money ----------

/** `{ amount: "18.00", currencyCode: "USD" }`: a text, with no more decimals than the currency has. */
export function moneyIn(x: unknown, what: string): { minor: number; currency: string } {
  const { amount, currencyCode } = members(x, what, ['amount', 'currencyCode']);
  if (typeof currencyCode !== 'string' || !isCurrency(currencyCode)) {
    return refuse(`${what} has no currency`);
  }
  const parts = typeof amount === 'string' ? /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(amount) : null;
  if (!parts) return refuse(`${what} is no decimal text`);
  const [, whole = '', decimals = ''] = parts;
  const digits = currencyDigits(currencyCode);
  if (decimals.length > digits) refuse(`${what} has too many decimals for ${currencyCode}`);
  const minor = Number(whole + decimals.padEnd(digits, '0'));
  return Number.isSafeInteger(minor)
    ? { minor, currency: currencyCode }
    : refuse(`${what} is too large`);
}
export function budgetIn(x: unknown, what: string): number {
  const { minor } = moneyIn(x, what);
  return minor > 0 ? minor : refuse(`${what} is not above zero`);
}

// ---------- time ----------

const DAY = 86_400_000;

/** Epoch milliseconds. A smaller number is seconds, or a day before 2002. */
export function instantIn(x: unknown, what: string): number {
  const good = typeof x === 'number' && Number.isInteger(x) && x >= 1e12 && x < 253_402_300_800_000;
  return good ? x : refuse(`${what} is no instant in milliseconds`);
}
export const isoOf = (ms: number): string => new Date(ms).toISOString();
export const dayOf = (ms: number): string => isoOf(ms).slice(0, 10);

/** The last day that runs. LinkedIn's end is the first instant that does not run any more. */
export function lastDayOf(end: number): string {
  return end % DAY === 0 ? dayOf(end - DAY) : unasked('an end in the middle of a day');
}
/** `{ start, end }` with the end after the start. */
export function rangeIn(x: unknown, what: string): { start: number; end: number } {
  const range = members(x, what, ['start', 'end']);
  const [start, end] = [
    instantIn(range.start, `${what}, start`),
    instantIn(range.end, `${what}, end`),
  ];
  return end > start ? { start, end } : refuse(`${what} ends before it starts`);
}
/** `(year:2026,month:12,day:7)` */
export function dayIn(x: unknown, what: string): string {
  const { year, month, day } = members(x, what, ['year', 'month', 'day']);
  const [y, m, d] = [year, month, day].map((part) => Number(numberId(part, what)));
  const text = [`${y}`.padStart(4, '0'), `${m}`.padStart(2, '0'), `${d}`.padStart(2, '0')].join(
    '-',
  );
  const ms = Date.parse(`${text}T00:00:00Z`);
  // 30 February is refused, or read as a day of March.
  return !Number.isNaN(ms) && dayOf(ms) === text ? text : refuse(`${what} is no day`);
}

// ---------- answers ----------

export const bareAnswer = (status: number, headers: Record<string, string> = {}): WireResponse => ({
  status,
  headers,
  body: new Uint8Array(),
});
export const textAnswer = (
  status: number,
  text: string,
  headers: Record<string, string>,
): WireResponse => ({ status, headers, body: new TextEncoder().encode(text) });
export const jsonAnswer = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WireResponse =>
  textAnswer(status, JSON.stringify(body), { 'content-type': 'application/json', ...headers });

/** TypeScript's library does not know it; Node 22 has it. */
const { rawJSON } = JSON as unknown as { rawJSON(text: string): unknown };
/** An id that LinkedIn writes as a number: digit by digit, also over the safe range. */
export const longOf = (id: unknown, what: string): unknown => rawJSON(numberId(id, what));
