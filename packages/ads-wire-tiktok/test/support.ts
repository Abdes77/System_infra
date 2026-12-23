// The fixtures of the wire: their form, their loader and how a request is compared.
//
// A fixture is written from TikTok's page before the code. It is
// `test/fixtures/<member>/<kind><-name>.json`: the member is the operation's name, `manager.<name>`
// or `leadHook`, the kind is `build`, `answer` or `error`, and every member has at least one of
// each. No other file stands in the folder and no other key in a file.
//
// Every file has `source: { page, read, confirmed, note }`: the page
// (`https://business-api.tiktok.com/portal/docs?id=<16 digits>`), the day it was read, whether the
// page settles the shape, and if not, why, in `note`.
//
// An operation, all three kinds: `ctx` (a whole `WireContext`) and `input`, and
//   build*   `request` and `account`
//   answer*  `response` and `value`, what `parse` gives with `ok: true`
//   error*   `response` and `error`, the whole `WireError` that `parse` gives
//
// `request` is the whole `WireRequest`. For reading, its query may stand beside `url` as `query`,
// an object whose lists and objects are sent as JSON text:
//   { "method": "GET", "url": "https://business-api.tiktok.com/open_api/v1.3/campaign/get/",
//     "query": { "advertiser_id": "7000000000000000001", "filtering": { "campaign_ids": ["1"] } },
//     "headers": { "Access-Token": "{{secret:oauthAccessToken}}" },
//     "secrets": ["oauthAccessToken"] }
// `account` is what `accountOf` says of that request, or null.
//
// `response` is `{ status, headers, body }`; `headers` may be left out. Their names are in lower
// case, as the wire gets them.
//
// A body, of a request or a response, stands as one of
//   body        a JSON value
//   bodyText    the text itself: where the page writes an id of 16 digits and more as a number
//               (which JSON would change here without a word), for a CSV and for text that is no JSON
//   bodyBase64  bytes
//
// `leadHook` has no `ctx` and no `input`:
//   build*   `headers` (lower-case names), `bodyText`, a made-up `secret`, `valid`: what `verify`
//            says. At least one is `true`.
//   answer*  `bodyText` and `value`, what `read` gives
//   error*   as build with `valid: false`, or as answer with `value: null`
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import type { WireContext, WireError, WireRequest, WireResponse } from '../src/wire.ts';

export type Kind = 'build' | 'answer' | 'error';
export const KINDS: readonly Kind[] = ['build', 'answer', 'error'];

export interface Source {
  page: string;
  read: string;
  confirmed: boolean;
  note: string;
}
interface Fixture {
  /** The file's name. */
  file: string;
  source: Source;
}
interface OperationCase extends Fixture {
  ctx: WireContext;
  input: unknown;
}
export type OperationFixture =
  | (OperationCase & { kind: 'build'; request: WireRequest; account: string | null })
  | (OperationCase & { kind: 'answer'; response: WireResponse; value: unknown })
  | (OperationCase & { kind: 'error'; response: WireResponse; error: WireError });

export interface SignatureFixture extends Fixture {
  kind: 'build' | 'error';
  headers: Record<string, string>;
  body: Uint8Array;
  secret: string;
  valid: boolean;
}
export interface NotificationFixture extends Fixture {
  kind: 'answer' | 'error';
  body: Uint8Array;
  value: unknown;
}
export type LeadHookFixture = SignatureFixture | NotificationFixture;

/** The folder of the wire's own fixtures. */
export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

const CONTEXT = [
  'accountId',
  'managerId',
  'currency',
  'currencyDigits',
  'timeZone',
  'identityId',
  'now',
];
const SOURCE = ['page', 'read', 'confirmed', 'note'];
const BODIES = ['body', 'bodyText', 'bodyBase64'];

/** The fixtures of an operation, by file name; none when it has no folder. Throws for a wrong form. */
export function loadFixtures(name: string, root = FIXTURES): OperationFixture[] {
  return readFolder(join(root, name)).map(({ where, file, kind, data }): OperationFixture => {
    const own = { build: ['request', 'account'], answer: ['value'], error: ['error'] }[kind];
    checkKeys(
      data,
      [...own, 'source', 'ctx', 'input'],
      kind === 'build' ? [] : ['response'],
      where,
    );
    checkKeys(data.ctx, CONTEXT, [], `${where}: ctx`);
    const { ctx, input } = data as { ctx: WireContext; input: unknown };
    const common = { file, source: sourceOf(data, where), ctx, input };
    if (kind === 'build') {
      const account = data.account as string | null;
      return { ...common, kind, request: requestOf(data.request, `${where}: request`), account };
    }
    const response = responseOf(data.response, `${where}: response`);
    if (kind === 'answer') return { ...common, kind, response, value: data.value };
    return { ...common, kind, response, error: data.error as WireError };
  });
}

/** The fixtures of the lead hook, by file name. Throws for a wrong form. */
export function loadLeadHookFixtures(root = FIXTURES): LeadHookFixture[] {
  return readFolder(join(root, 'leadHook')).map(({ where, file, kind, data }): LeadHookFixture => {
    const signature = kind === 'build' || (kind === 'error' && 'valid' in data);
    const own = signature ? ['headers', 'secret', 'valid'] : ['value'];
    checkKeys(data, [...own, 'source', 'bodyText'], [], where);
    const common = { file, source: sourceOf(data, where), body: bytesOf(data.bodyText as string) };
    if (!signature) {
      const isNull = data.value === null;
      if (isNull !== (kind === 'error')) wrong(where, 'null belongs to error*, a value to answer*');
      return { ...common, kind: kind as 'answer' | 'error', value: data.value };
    }
    if (typeof data.valid !== 'boolean') wrong(where, 'valid is true or false');
    if (kind === 'error' && data.valid !== false) wrong(where, 'valid: true belongs to build*');
    const headers = data.headers as Record<string, string>;
    checkHeaders(headers, where);
    const { secret, valid } = data as { secret: string; valid: boolean };
    return { ...common, kind: kind as 'build' | 'error', headers, secret, valid };
  });
}

export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Expects `actual` to be the request `expected`. JSON, as body or as a value of the query, is
 * compared as a value, so that the order of keys does not count; an id sent as a number is not the
 * same as that id as text.
 */
export function expectRequest(actual: WireRequest, expected: WireRequest, where = 'request'): void {
  expect(comparable(actual), where).toStrictEqual(comparable(expected));
}

// ---------- reading a file ----------

type Data = Record<string, unknown>;

function wrong(where: string, what: string): never {
  throw new Error(`fixture ${where}: ${what}`);
}

function readFolder(folder: string): { where: string; file: string; kind: Kind; data: Data }[] {
  if (!existsSync(folder)) return [];
  const files = readdirSync(folder).sort();
  return files.map((file) => {
    const where = join(folder, file).split('/').slice(-2).join('/');
    const kind = /^(build|answer|error)(?:-[\w-]+)?\.json$/.exec(file)?.[1];
    if (kind === undefined) wrong(where, 'the name is build, answer or error, then -name.json');
    let data: unknown;
    let changed: unknown;
    const reviver = (_key: string, value: unknown, context?: Context) => {
      const exact = exactNumber(value, context);
      if (exact !== value) changed = exact;
      return value;
    };
    try {
      data = JSON.parse(readFileSync(join(folder, file), 'utf8'), reviver as Reviver);
    } catch (error) {
      return wrong(where, (error as Error).message);
    }
    if (changed !== undefined) wrong(where, `JSON changes ${changed}: write the body as bodyText`);
    return { where, file, kind: kind as Kind, data: data as Data };
  });
}

/** `value` is an object with all of `required` and nothing else but `optional`. */
function checkKeys(value: unknown, required: string[], optional: string[], where: string): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    wrong(where, 'is not an object');
  }
  const keys = Object.keys(value);
  for (const key of required) if (!keys.includes(key)) wrong(where, `lacks ${key}`);
  for (const key of keys) {
    if (![...required, ...optional].includes(key)) wrong(where, `${key} is not a key of the form`);
  }
}

function sourceOf(data: Data, where: string): Source {
  checkKeys(data.source, SOURCE, [], `${where}: source`);
  return data.source as Source;
}

function requestOf(value: unknown, where: string): WireRequest {
  const optional = ['query', 'maxRequestBytes', 'maxResponseBytes', ...BODIES];
  checkKeys(value, ['method', 'url', 'headers', 'secrets'], optional, where);
  const { query, body, bodyText, bodyBase64, ...rest } = value as Data;
  const request = rest as unknown as WireRequest;
  if (query !== undefined) {
    if (request.url.includes('?')) wrong(where, 'a query in url and in query');
    const parts = Object.entries(query as Data).map(([name, entry]) => {
      const text = typeof entry === 'string' ? entry : JSON.stringify(entry);
      return `${encodeURIComponent(name)}=${encodeURIComponent(text)}`;
    });
    request.url += `?${parts.join('&')}`;
  }
  const sent = bodyOf(value as Data, where);
  return sent === undefined ? request : { ...request, body: sent };
}

function responseOf(value: unknown, where: string): WireResponse {
  checkKeys(value, ['status'], ['headers', ...BODIES], where);
  const { status, headers = {} } = value as WireResponse;
  checkHeaders(headers, where);
  const body = bodyOf(value as Data, where) ?? wrong(where, `lacks one of ${BODIES.join(', ')}`);
  return { status, headers, body: typeof body === 'string' ? bytesOf(body) : body };
}

function checkHeaders(headers: Readonly<Record<string, string>>, where: string): void {
  for (const name of Object.keys(headers)) {
    if (name !== name.toLowerCase()) wrong(where, `${name} is not in lower case`);
  }
}

function bodyOf(value: Data, where: string): string | Uint8Array | undefined {
  const given = BODIES.filter((key) => key in value);
  if (given.length > 1) wrong(where, `has ${given.join(' and ')}`);
  if ('body' in value) return JSON.stringify(value.body);
  if ('bodyText' in value) return value.bodyText as string;
  if ('bodyBase64' in value)
    return new Uint8Array(Buffer.from(value.bodyBase64 as string, 'base64'));
  return undefined;
}

// ---------- comparing ----------

type Reviver = Parameters<typeof JSON.parse>[1];
/** The library types of ES2023 do not know the reviver's third argument. */
type Context = { source?: string };

/** A number, or its own text, marked, when a double would hold another one. */
function exactNumber(value: unknown, context?: Context): unknown {
  if (typeof value !== 'number') return value;
  const source = context?.source ?? '';
  const digits = source.replace(/e.*$/i, '').replace(/\D/g, '');
  return String(value) === source || digits.length <= 15 ? value : `the number ${source}`;
}

/** The value of a JSON text, or the text itself when it is none. */
function jsonOr(text: string): unknown {
  const reviver = (_key: string, value: unknown, context?: Context) => exactNumber(value, context);
  try {
    return JSON.parse(text, reviver as Reviver);
  } catch {
    return text;
  }
}

function comparable(request: WireRequest): Data {
  const [address, query] = request.url.split(/\?(.*)/s) as [string, string?];
  const { body, headers, url: _, ...rest } = request;
  return {
    ...rest,
    address,
    // As a list, so that a name given twice shows.
    query: [...new URLSearchParams(query ?? '')]
      .map(([name, value]) => [name, /^[[{]/.test(value) ? jsonOr(value) : value])
      .sort(([a], [b]) => ((a as string) < (b as string) ? -1 : 1)),
    headers: { ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? jsonOr(body) : body }),
  };
}
