// What stands in a request, and the same request spoiled.
import { startOfLocalDay } from '@erp/scheduling';
import type {
  WireContext,
  WireRequest,
} from '../../../../../src/advertising/transport/wire-types.ts';
import { type Branch, isBranch, isObject, textsOf, valuesAt, wholesOf } from './values.ts';

type Reviver = Parameters<typeof JSON.parse>[1];
/** Node has it; the library types do not know it yet. */
export const { rawJSON, isRawJSON } = JSON as unknown as {
  rawJSON(text: string): unknown;
  isRawJSON(value: unknown): boolean;
};

/** The value of a JSON text, each whole number too long for JavaScript as `long` makes it; else undefined. */
export function parsed(text: string, long: (digits: string) => unknown): unknown {
  const exact = (_key: string, value: unknown, { source }: { source?: string }) =>
    Number.isInteger(value) && !Number.isSafeInteger(value) ? long(String(source)) : value;
  try {
    return JSON.parse(text, exact as Reviver);
  } catch {
    return undefined;
  }
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
/** In a query a plus is a space. */
const queryValue = (part: string, name: string): string =>
  decoded(part.slice(name.length + 1).replaceAll('+', ' '));
const isForm = ({ headers }: WireRequest): boolean =>
  Object.entries(headers).some(
    ([name, value]) => name.toLowerCase() === 'content-type' && /x-www-form-urlencoded/.test(value),
  );

/** Every text and number with its place. A member's name is a text too: some platforms put an id there. */
function* leavesOf(value: unknown, place: string): Generator<[place: string, text: string]> {
  if (isBranch(value)) {
    const { year, month, day } = value;
    if ([year, month, day].every(Number.isInteger)) yield [place, dayText(year, month, day)];
    for (const [name, part] of Object.entries(value)) {
      if (isObject(value)) yield [`${place}.${name}#`, name];
      yield* leavesOf(part, `${place}.${name}`);
    }
  } else if (typeof value === 'string' || typeof value === 'number') yield [place, String(value)];
}
const dayText = (...parts: unknown[]) => parts.map((x) => String(x).padStart(2, '0')).join('-');

function* queryLeaves(query: string, place: string): Generator<[place: string, text: string]> {
  for (const [at, part] of query.split('&').filter(Boolean).entries()) {
    const [name = ''] = part.split('=', 1);
    const text = queryValue(part, name);
    // The same name twice is a list.
    const twice = query.split('&').filter((one) => one.startsWith(`${name}=`)).length > 1;
    const here = `${place}.${decoded(name)}${twice ? `.${at}` : ''}`;
    yield [here, text];
    const inner = /^[[{]/.test(text) ? parsed(text, String) : undefined;
    if (inner !== undefined) yield* leavesOf(inner, here);
    // LinkedIn's records: (year:2026,month:1,day:5).
    for (const [, year, month, day] of text.matchAll(/year:(\d+),month:(\d+),day:(\d+)/g)) {
      yield [here, dayText(year, month, day)];
    }
  }
}

/** An instant as `@<epoch ms>`, however it is written; a local time counts as if it were UTC. */
function instantOf(text: string): string | null {
  if (/^\d{10}$/.test(text)) return `@${text}000`;
  if (/^\d{13}$/.test(text)) return `@${text}`;
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/.test(text)) return null;
  const iso = text.replace(' ', 'T').replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  const at = Date.parse(/(Z|T.*[+-]\d\d:\d\d)$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(at) ? null : `@${at}`;
}

/** Each place of the address, the query, the headers and the body with every whole value that stands there. */
export type Places = ReadonlyMap<string, ReadonlySet<string>>;

export function placesOf(request: WireRequest): Places {
  const { url, headers, body } = request;
  const [address = '', ...query] = url.split('?');
  const out = new Map<string, Set<string>>();
  const add = (place: string, text: string) => {
    const there = out.get(place) ?? new Set();
    out.set(place, there);
    for (const one of wholesOf(text)) there.add(one);
    const instant = instantOf(text);
    if (instant !== null) there.add(instant);
  };
  const path = address.replace(/^https?:\/\/[^/]*\/?/, '');
  for (const [at, part] of path.split('/').entries()) add(`path.${at}`, decoded(part));
  for (const [place, text] of queryLeaves(query.join('?'), 'query')) add(place, text);
  for (const [name, text] of Object.entries(headers)) add(`header.${name}`, text);
  if (body instanceof Uint8Array) add('body', Buffer.from(body).toString('base64'));
  else if (body !== undefined && isForm(request)) {
    for (const [place, text] of queryLeaves(body, 'body')) add(place, text);
  } else if (body !== undefined) {
    const value = parsed(body, String);
    for (const [place, text] of leavesOf(value ?? body, 'body')) add(place, text);
  }
  return out;
}

const DAY = 86_400_000;

/**
 * The forms in which a platform writes a text: as it is, in capitals, minor units with a decimal point,
 * a day as the instant it begins or ends at, in UTC or in the account's zone.
 */
export function formsOf(text: string, { timeZone }: Pick<WireContext, 'timeZone'>): string[] {
  const out = [text, text.toUpperCase()];
  if (/^-?\d+$/.test(text) && Number.isSafeInteger(Number(text))) {
    for (const digits of [2, 3]) {
      const amount = Number(text) / 10 ** digits;
      out.push(amount.toFixed(digits), ...(Number.isInteger(amount) ? [] : [String(amount)]));
    }
  }
  if (/^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text))) {
    const next = new Date(Date.parse(text) + DAY).toISOString().slice(0, 10);
    for (const zone of ['UTC', timeZone]) {
      const [from, to] = [text, next].map((day) => startOfLocalDay(day, zone).getTime());
      out.push(...[from ?? 0, to ?? 0, (to ?? 0) - 1000, (to ?? 0) - 1].map((at) => `@${at}`));
    }
  } else {
    const instant = instantOf(text);
    if (instant !== null) out.push(instant, `${instant.slice(0, -3)}000`);
  }
  return out;
}

/** The first of the forms that stands at each place where one does. */
export function* standsAt(places: Places, forms: readonly string[]) {
  for (const [place, there] of places) {
    const form = forms.find((one) => there.has(one));
    if (form !== undefined) yield { place, form };
  }
}

/** A value that was given, and what was made of it: the input with its request, or an answer's value with the answer. */
export interface Shown {
  ctx: WireContext;
  root: unknown;
  places: Places;
}

/**
 * Where a text of the member at `path` stands all the same. A place does not count when another one has
 * another value of that member and the same text there.
 */
export function* standsAnyway(
  { ctx, places }: Shown,
  path: string,
  text: string,
  others: readonly Shown[],
): Generator<string> {
  for (const { place, form } of standsAt(places, formsOf(text, ctx))) {
    const byChance = others.some((other) => {
      const values = valuesAt(other.root, path);
      const itsForms = textsOf(values).flatMap((one) => formsOf(one, other.ctx));
      const sameText = other.places.get(place)?.has(form) === true;
      return values.length > 0 && !itsForms.includes(form) && sameText;
    });
    if (!byChance) yield place;
  }
}
export const stands = (places: Places, id: string): boolean =>
  [...places.values()].some((there) => there.has(id));

// ---------- spoiled ----------

export interface Spoiled {
  wrong: string;
  request: WireRequest;
}
const UNKNOWN = 'zzz_unknown';

/** The digits of an id as a bare number; an id without digits becomes 7. */
const asNumber = (id: string): unknown =>
  rawJSON((/\d+(?=\D*$)/.exec(id)?.[0] ?? '7').replace(/^0+(?=\d)/, ''));

/** One JSON text for each object with an unknown member, and one for each id that is a number. */
function* spoiledJson(text: string, ids: ReadonlySet<string>, at: string) {
  const root = parsed(text, rawJSON);
  if (!isBranch(root) || isRawJSON(root)) return;
  function* visit(value: Branch, place: string): Generator<{ wrong: string; text: string }> {
    if (isObject(value)) {
      value[UNKNOWN] = 1;
      yield { wrong: `an unknown member in ${place}`, text: JSON.stringify(root) };
      delete value[UNKNOWN];
    }
    for (const [name, part] of Object.entries(value)) {
      const here = `${place}.${name}`;
      if (isRawJSON(part)) continue;
      if (isBranch(part)) yield* visit(part, here);
      const id = typeof part === 'string' ? wholesOf(part).find((one) => ids.has(one)) : undefined;
      if (id === undefined) continue;
      value[name] = asNumber(id);
      yield {
        wrong: `a number in place of the text of an id in ${here}`,
        text: JSON.stringify(root),
      };
      value[name] = part;
    }
  }
  yield* visit(root, at);
}

/** The request with one thing wrong each: a platform refuses every one of them. */
export function* spoiledRequests(
  request: WireRequest,
  ids: ReadonlySet<string>,
): Generator<Spoiled> {
  const { url, headers, body } = request;
  const host = /^https:\/\/([^/?]+)/.exec(url)?.[1] ?? '';
  for (const other of ['other.invalid', `${host}.invalid`, `other-${host}`]) {
    yield { wrong: `the host ${other}`, request: { ...request, url: url.replace(host, other) } };
  }
  for (const name of Object.keys(headers)) {
    const { [name]: _missing, ...rest } = headers;
    yield { wrong: `no header ${name}`, request: { ...request, headers: rest } };
  }
  const [address = '', ...rest] = url.split('?');
  const query = rest.join('?');
  const asked = `${address}?${query ? `${query}&` : ''}${UNKNOWN}=1`;
  yield { wrong: 'an unknown member in the query', request: { ...request, url: asked } };
  const parts = query.split('&');
  for (const [at, part] of parts.entries()) {
    const [name = ''] = part.split('=', 1);
    const value = queryValue(part, name);
    for (const { wrong, text } of spoiledJson(value, ids, `query.${decoded(name)}`)) {
      const changed = parts.with(at, `${name}=${encodeURIComponent(text)}`).join('&');
      yield { wrong, request: { ...request, url: `${address}?${changed}` } };
    }
  }
  if (typeof body !== 'string') return;
  if (isForm(request)) {
    const wrong = 'an unknown member in the body';
    yield { wrong, request: { ...request, body: `${body}&${UNKNOWN}=1` } };
    return;
  }
  for (const { wrong, text } of spoiledJson(body, ids, 'body')) {
    yield { wrong, request: { ...request, body: text } };
  }
}
