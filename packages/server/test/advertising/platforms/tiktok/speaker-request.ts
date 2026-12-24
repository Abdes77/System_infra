// One request to TikTok, read strictly (Q41.1504): the envelope here, the members by the rule of a
// path. Written from the fixtures' requests and TikTok's pages, not from the wire's code. The
// helpers for TikTok's forms (pages, money, days) stand here too, so that every part has them.
import type { WireRequest } from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { Json } from './speaker-types.ts';

const BASE = 'https://business-api.tiktok.com/open_api/v1.3/';
const TOKEN = '{{secret:oauthAccessToken}}';

/** `id`: text of digits. `text`: any text (ids of pictures and videos too). */
export type Type =
  | 'id'
  | 'text'
  | 'number'
  | 'bool'
  | 'day'
  | { int: readonly [number, number] }
  | { one: readonly string[] }
  | { list: Type; min?: number; max?: number }
  | { object: PathRule };
export interface Member {
  type: Type;
  required: boolean;
}
/** The members of query or body of one path, by name. */
export type PathRule = Readonly<Record<string, Member>>;

export const need = (type: Type): Member => ({ type, required: true });
export const may = (type: Type): Member => ({ type, required: false });

/** A request's envelope; `raw` holds the query's texts (GET) or the body's JSON values (POST). */
export interface Envelope {
  method: 'GET' | 'POST';
  /** Below /open_api/v1.3. */
  path: string;
  raw: Readonly<Record<string, Json>>;
  headers: Readonly<Record<string, string>>;
}

export function fail(where: string, what: string): never {
  throw new Error(`TikTok would refuse ${where}: ${what}`);
}

/** JSON text with no name twice in any object. */
function strictJson(text: string, where: string): Json {
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\]:,]|[^\s{}[\]:,"]+/g) ?? [];
  const open: (Set<string> | null)[] = [];
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    return fail(where, 'not JSON');
  }
  tokens.forEach((token, i) => {
    if (token === '{') open.push(new Set());
    else if (token === '[') open.push(null);
    else if (token === '}' || token === ']') open.pop();
    else if (tokens[i + 1] === ':') {
      const name = JSON.parse(token) as string;
      const seen = open.at(-1);
      if (seen?.has(name)) fail(where, `${name} stands twice`);
      seen?.add(name);
    }
  });
  return value;
}

export function envelopeOf(request: WireRequest): Envelope {
  const { method, url, headers, body, secrets } = request;
  if (!url.startsWith(BASE)) fail(url, `not below ${BASE}`);
  if (url.includes('#')) fail(url, 'a fragment');
  const parsed = new URL(url);
  // As it was sent: `URL` would resolve `..` and hide a path of another version.
  const path = url.slice(BASE.length - 1).split('?')[0]!;
  if (!/^(\/[a-z0-9_]+)+\/$/.test(path)) fail(path, 'the path is wrong or does not end in /');
  if (method !== 'GET' && method !== 'POST') fail(path, `method ${method}`);
  if (headers['Access-Token'] !== TOKEN) fail(path, 'Access-Token is not the token placeholder');
  if (secrets.length !== 1 || secrets[0] !== 'oauthAccessToken') fail(path, 'secrets');
  for (const name of Object.keys(headers)) {
    // The region of a task of leads stands in a header; the part reads it.
    if (name === 'x-lead-region' && path.startsWith('/page/lead/task/')) continue;
    if (name !== 'Access-Token' && name !== 'Content-Type') fail(path, `header ${name}`);
  }
  const raw: Record<string, Json> = {};
  if (method === 'GET') {
    if (body !== undefined) fail(path, 'a GET with a body');
    for (const [name, value] of parsed.searchParams) {
      if (Object.hasOwn(raw, name)) fail(path, `${name} stands twice`);
      raw[name] = value;
    }
  } else {
    if (parsed.search !== '') fail(path, 'a POST with a query');
    if (headers['Content-Type'] !== 'application/json') fail(path, 'Content-Type');
    if (typeof body !== 'string') fail(path, 'the body is no JSON text');
    const value = strictJson(body, path);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      fail(path, 'the body is no object');
    }
    Object.assign(raw, value);
  }
  return { method, path, raw, headers };
}

/** A query's text as the value its type asks for. */
function ofText(type: Type, text: string, where: string): Json {
  if (typeof type === 'string') {
    if (type === 'bool') return text === 'true' ? true : text === 'false' ? false : text;
    return type === 'number' && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
  }
  if ('int' in type) return /^\d+$/.test(text) ? Number(text) : text;
  return 'one' in type ? text : strictJson(text, where);
}

function check(type: Type, value: Json, where: string): void {
  const is = (holds: boolean, what: string) => holds || fail(where, `not ${what}`);
  if (type === 'id') is(typeof value === 'string' && /^\d+$/.test(value), 'an id as text');
  else if (type === 'text') is(typeof value === 'string' && value !== '', 'a text');
  else if (type === 'number') is(typeof value === 'number' && Number.isFinite(value), 'a number');
  else if (type === 'bool') is(typeof value === 'boolean', 'true or false');
  else if (type === 'day') {
    const time = typeof value === 'string' ? Date.parse(`${value}T00:00:00Z`) : NaN;
    is(!Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value, 'a day');
  } else if ('int' in type) {
    const [from, to] = type.int;
    const whole = typeof value === 'number' && Number.isInteger(value);
    is(whole && value >= from && value <= to, `a whole number from ${from} to ${to}`);
  } else if ('one' in type) {
    is(type.one.includes(value as string), `one of ${type.one.join(', ')}`);
  } else if ('list' in type) {
    if (!Array.isArray(value)) fail(where, 'not a list');
    if (value.length < (type.min ?? 1)) fail(where, 'not a list with entries');
    if (value.length > (type.max ?? Infinity)) fail(where, `more than ${type.max} entries`);
    for (const [i, entry] of value.entries()) check(type.list, entry as Json, `${where}[${i}]`);
  } else {
    is(value !== null && typeof value === 'object' && !Array.isArray(value), 'an object');
    checkMembers(type.object, value as Record<string, Json>, `${where}.`);
  }
}

function checkMembers(
  rule: PathRule,
  values: Readonly<Record<string, Json>>,
  prefix: string,
): void {
  for (const [name, member] of Object.entries(rule)) {
    if (member.required && !Object.hasOwn(values, name)) fail(`${prefix}${name}`, 'is missing');
  }
  for (const [name, value] of Object.entries(values)) {
    const member = Object.hasOwn(rule, name) ? rule[name] : undefined;
    if (!member) fail(`${prefix}${name}`, 'is not known here');
    check(member.type, value, `${prefix}${name}`);
  }
}

/** The members as values of their types; throws when they do not fit the rule. */
export function fieldsOf(envelope: Envelope, rule: PathRule): Record<string, Json> {
  const { method, path, raw } = envelope;
  const fields: Record<string, Json> = {};
  for (const [name, value] of Object.entries(raw)) {
    const member = Object.hasOwn(rule, name) ? rule[name] : undefined;
    fields[name] =
      method === 'GET' && member ? ofText(member.type, value as string, `${path} ${name}`) : value;
  }
  checkMembers(rule, fields, `${path} `);
  return fields;
}

// ---------- TikTok's forms ----------

/**
 * TikTok's list of one page. `total_number` counts the rows so far, and one more when there is a
 * next page. `short`: a recorded answer is cut to a few rows and names them as its page size; else
 * a page before the last is full.
 */
export function pageOf(
  key: string,
  rows: readonly Json[],
  at: { page: number; size: number },
  next: boolean,
  short = false,
): Record<string, Json> {
  const { page } = at;
  const size = short && next && rows.length > 0 ? rows.length : at.size;
  if (rows.length > size) throw new Error(`TikTok gives at most ${size} rows a page`);
  if (next && rows.length < size && !short) {
    throw new Error('TikTok gives no page that is not full when there is a next one');
  }
  const total = (page - 1) * size + rows.length + (next ? 1 : 0);
  const totalPage = next ? page + 1 : Math.ceil(total / size);
  return {
    [key]: rows,
    page_info: {
      page,
      page_size: size,
      total_number: total,
      total_page: totalPage,
    },
  };
}

/** How far a zone is ahead of UTC at an instant, in ms. */
function ahead(instant: number, timeZone: string): number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const part = Object.fromEntries(format.formatToParts(instant).map((p) => [p.type, +p.value]));
  const { year, month, day, hour, minute, second } = part as Record<string, number>;
  return Date.UTC(year!, month! - 1, day, hour, minute, second) - instant;
}

/** The last second of a day of the zone, as TikTok writes an instant: UTC, `YYYY-MM-DD HH:MM:SS`. */
export function endOfDay(day: string, timeZone: string): string {
  const local = Date.parse(`${day}T23:59:59Z`);
  const near = local - ahead(local, timeZone);
  const instant = local - ahead(near, timeZone);
  return new Date(instant).toISOString().slice(0, 19).replace('T', ' ');
}

/** The day of the zone in which an instant (ms) lies, `YYYY-MM-DD`. */
export function dayIn(instant: number, timeZone: string): string {
  return new Date(instant + ahead(instant, timeZone)).toISOString().slice(0, 10);
}
