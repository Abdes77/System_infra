// Loads the fixtures under `test/fixtures/<operation>/` and compares a built request with one.
// Only tests import this file. A fixture is written from Google's pages, never from the code.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { writeCursor } from '../src/cursor.ts';
import { isUrl } from '../src/url.ts';
import type { WireContext, WireLeadHook, WireRequest, WireResponse } from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';

export const CONTEXT: WireContext = {
  accountId: '1234567890',
  managerId: '9876543210',
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-21T15:00:00.000Z',
};

/** A currency of the account with so many digits after the point: any other pair is a TypeError. */
export function currencyWith(digits: number): Pick<WireContext, 'currency' | 'currencyDigits'> {
  const currency = { 0: 'JPY', 2: 'USD', 3: 'KWD', 4: 'UYW' }[digits];
  if (currency === undefined) throw new Error(`no currency has ${digits} digits`);
  return { currency, currencyDigits: digits };
}

export interface Fixture {
  /** `<operation>/<kind>[-<case>].json` */
  file: string;
  kind: 'build' | 'answer' | 'error';
  page: string;
  read: string;
  confirmed: boolean;
  note: string;
  context: WireContext;
  input: unknown;
  request?: unknown;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  answer?: unknown;
}

type Json = Record<string, unknown>;

const FOLDER = fileURLToPath(new URL('./fixtures/', import.meta.url));
const FILE = /^(build|answer|error)(?:-\w[\w.-]*)?\.json$/;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------- loading ----------

function bytesOf(base64: unknown): Uint8Array {
  const bytes = Buffer.from(String(base64), 'base64');
  if (bytes.toString('base64') !== base64) throw new Error('$base64 is not base64');
  return new Uint8Array(bytes);
}

const MARKERS: Readonly<Record<string, (value: unknown) => unknown>> = {
  $base64: bytesOf,
  $cursor: (value) => {
    const { stage, token, ...rest } = value as { stage: string; token: string };
    if (Object.keys(rest).length > 0) throw new Error('$cursor has a stage and a token only');
    return writeCursor(stage, token);
  },
  $text: (value) => {
    if (typeof value !== 'string') throw new Error('$text is not a text');
    return new TextEncoder().encode(value);
  },
};

/** Puts values in place of `{ "$…": … }`. A marker that is not allowed here throws. */
function resolved(value: unknown, allowed: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => resolved(item, allowed));
  if (!isObject(value)) return value;
  const names = Object.keys(value);
  const marker = names.find((name) => name.startsWith('$'));
  if (marker === undefined) {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, resolved(item, allowed)]),
    );
  }
  if (names.length > 1 || !allowed.includes(marker)) {
    throw new Error(`${marker} cannot stand here`);
  }
  return MARKERS[marker]?.(value[marker]);
}

/** A body: JSON as it is, or bytes for `$text` and `$base64`, which stand for the whole body. */
const resolvedBody = (body: unknown): unknown =>
  isObject(body) && ('$text' in body || '$base64' in body)
    ? resolved(body, ['$text', '$base64'])
    : resolved(body, []);

/** One file's content, `raw`, as a fixture. `fixturesOf` does this for each file of a folder. */
export function readFixture(file: string, raw: Json): Fixture {
  const kind = FILE.exec(file.slice(file.lastIndexOf('/') + 1))?.[1];
  if (kind === undefined) throw new Error(`${file} is not named <kind>[-<case>].json`);
  const fixture = {
    ...raw,
    file,
    kind,
    context: { ...CONTEXT, ...(raw.context as Partial<WireContext> | undefined) },
    input: resolved(raw.input, ['$base64', '$cursor']),
  } as Fixture;
  if ('answer' in raw) fixture.answer = resolved(raw.answer, ['$cursor']);
  if ('body' in raw) fixture.body = resolvedBody(raw.body);
  if (isObject(raw.request) && 'body' in raw.request) {
    fixture.request = { ...raw.request, body: resolvedBody(raw.request.body) };
  }
  return fixture;
}

/** The files of one operation as they stand on disk, sorted by name. */
export function rawFixturesOf(operation: string): { file: string; raw: Json }[] {
  const folder = `${FOLDER}${operation}/`;
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .sort()
    .map((name) => {
      const file = `${operation}/${name}`;
      if (!FILE.test(name)) throw new Error(`${file} is not named <kind>[-<case>].json`);
      return { file, raw: JSON.parse(readFileSync(`${folder}${name}`, 'utf8')) as Json };
    });
}

export function fixtureFolders(): string[] {
  return readdirSync(FOLDER, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/**
 * The requests and answers of one operation. A notification is neither, so `leadHook` has none here:
 * see `leadHookFixtures`.
 */
export function fixturesOf(operation: string, kind?: Fixture['kind']): Fixture[] {
  if (operation === 'leadHook') return [];
  return rawFixturesOf(operation)
    .map(({ file, raw }) => readFixture(file, raw))
    .filter((fixture) => kind === undefined || fixture.kind === kind);
}

/** A notification of Google, and what `verify` and `read` of the `leadHook` have to say to it. */
export interface LeadHookFixture {
  /** `leadHook/<answer|error>[-<case>].json` */
  file: string;
  note: string;
  /** The bytes as Google sent them. */
  body: Uint8Array;
  /** The key we hold for the form: the `secret` of `verify`. */
  key: string;
  verify: boolean;
  leads: ReturnType<WireLeadHook['read']>;
}

/** The notifications. `leadHook/build.json` is none: it holds the `webhook` that sets the key. */
export function leadHookFixtures(): LeadHookFixture[] {
  return rawFixturesOf('leadHook')
    .filter(({ file }) => !file.startsWith('leadHook/build'))
    .map(({ file, raw }) => ({
      ...(raw as unknown as Omit<LeadHookFixture, 'file' | 'body'>),
      file,
      body: new TextEncoder().encode(raw.body as string),
    }));
}

const encoded = (body: unknown): Uint8Array => {
  if (body instanceof Uint8Array) return body;
  return new TextEncoder().encode(body === undefined || body === null ? '' : JSON.stringify(body));
};

/** Google's answer of a fixture. A body `null` is an empty one. */
export function responseOf(f: Fixture): WireResponse {
  if (f.status === undefined || f.headers === undefined) {
    throw new Error(`${f.file} holds no answer of Google`);
  }
  return { status: f.status, headers: f.headers, body: encoded(f.body) };
}

type WantedRequest = Omit<WireRequest, 'body' | 'secrets'> & { body?: unknown };

function wantedOf(f: Fixture): WantedRequest {
  if (f.kind !== 'build' || !isObject(f.request)) throw new Error(`${f.file} holds no request`);
  return f.request as unknown as WantedRequest;
}

/** The request of a build fixture as the code has to build it. */
export function requestOf(f: Fixture): WireRequest {
  const { body, ...rest } = wantedOf(f);
  const request: WireRequest = { ...rest, secrets: ['oauthAccessToken'] };
  if (body === undefined || body === null) return request;
  return { ...request, body: body instanceof Uint8Array ? body : JSON.stringify(body) };
}

// ---------- comparing ----------

function lowerCased(headers: Readonly<Record<string, string>>): Record<string, string> {
  const names = Object.keys(headers).map((name) => name.toLowerCase());
  expect(new Set(names).size, 'a header stands twice').toBe(names.length);
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
}

function expectQuery(query: unknown, wanted: string): void {
  expect(query, 'query').toBeTypeOf('string');
  const got = readQuery(query as string);
  const want = readQuery(wanted);
  const conditions = ({ where }: typeof got) => [...new Set(where.map(({ text }) => text))].sort();
  // A segment splits the rows, so one more changes every figure; another field only adds to a row.
  const segments = ({ select }: typeof got) =>
    [...new Set(select.filter((field) => field.startsWith('segments.')))].sort();
  expect(got.from, 'FROM').toBe(want.from);
  expect(conditions(got), 'WHERE').toEqual(conditions(want));
  expect(got.orderBy, 'ORDER BY').toEqual(want.orderBy);
  expect(got.limit, 'LIMIT').toBe(want.limit);
  expect(got.select, 'SELECT').toEqual(expect.arrayContaining(want.select));
  expect(segments(got), 'segments').toEqual(segments(want));
}

/**
 * Fails unless `request` is the request of the build fixture `f`. A query is compared by its parts:
 * the order of its fields and conditions is free, and it may read more fields.
 */
export function expectRequest(request: WireRequest, f: Fixture): void {
  const wanted = wantedOf(f);
  const others = Object.keys(request).filter(
    (name) => ![...REQUEST, ...LIMITS, 'secrets'].includes(name),
  );
  expect(others, 'members a request does not have').toEqual([]);
  expect(request.method, 'method').toBe(wanted.method);
  expect(request.url, 'url').toBe(wanted.url);
  // Strictly: a header without a value is not the same as no header.
  expect(lowerCased(request.headers), 'headers').toStrictEqual(lowerCased(wanted.headers));
  expect(request.maxRequestBytes, 'maxRequestBytes').toBe(wanted.maxRequestBytes);
  expect(request.maxResponseBytes, 'maxResponseBytes').toBe(wanted.maxResponseBytes);
  expect(request.secrets, 'secrets').toEqual(['oauthAccessToken']);

  if (wanted.body === undefined || wanted.body === null) {
    expect(request.body, 'body').toBeUndefined();
    return;
  }
  if (wanted.body instanceof Uint8Array) {
    expect(request.body, 'body').toBeDefined();
    const { body } = request;
    const got = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    expect([...(got as Uint8Array)], 'body').toEqual([...wanted.body]);
    return;
  }
  const got = jsonBody(request);
  if (isObject(got) && isObject(wanted.body) && typeof wanted.body.query === 'string') {
    const { query, ...rest } = got;
    const { query: wantedQuery, ...wantedRest } = wanted.body;
    expect(rest, 'body beside the query').toEqual(wantedRest);
    expectQuery(query, wantedQuery as string);
    return;
  }
  expect(got, 'body').toEqual(wanted.body);
}

// ---------- the rules every fixture keeps ----------

const DEFINITIONS = ['googleads.googleapis.com', 'datamanager.googleapis.com'];
/** These answer every request with a refusal, so their `answer` holds an error too. */
const REFUSING = ['setAccountCap', 'manager.closeAccount'];
const SOURCE = ['page', 'read', 'confirmed', 'note'];
const HEAD = [...SOURCE, 'context', 'input'];
const ANSWER = ['status', 'headers', 'body', 'answer'];
const REQUEST = ['method', 'url', 'headers', 'body'];
const LIMITS = ['maxRequestBytes', 'maxResponseBytes'];
const ERROR = ['class', 'code', 'field', 'message', 'outcome', 'retryAfterMs'];
const HOOK = ['body', 'key', 'verify', 'leads'];
const ROUTE = ['routeKind', 'routeId', 'leadIds'];

function isGooglePage(page: unknown): boolean {
  if (typeof page !== 'string' || !isUrl(page)) return false;
  const { protocol, host, pathname } = new URL(page);
  if (protocol !== 'https:') return false;
  return (
    host.endsWith('.google.com') || (DEFINITIONS.includes(host) && pathname === '/$discovery/rest')
  );
}

function isDay(day: unknown): boolean {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day);
}

/** The `webhook` of a lead form in the request that would set it. */
const webhookRequest = (webhook: unknown): WireRequest => ({
  method: 'POST',
  url: 'https://googleads.googleapis.com/v26/customers/1234567890/assets:mutate',
  headers: {},
  secrets: [],
  body: JSON.stringify({
    operations: [{ create: { leadFormAsset: { deliveryMethods: [{ webhook }] } } }],
  }),
});

/** What is wrong with the members: one is missing, not known, or of the wrong form. */
function formProblems(file: string, raw: Json): string[] {
  const problems: string[] = [];
  const check = (right: boolean, problem: string): void => {
    if (!right) problems.push(problem);
  };
  const members = (value: unknown, needed: string[], optional: string[], where: string): void => {
    if (!isObject(value)) {
      problems.push(`${where} is not an object`);
      return;
    }
    for (const name of needed) check(name in value, `${where} lacks ${name}`);
    for (const name of Object.keys(value)) {
      check([...needed, ...optional].includes(name), `${where} has the unknown member ${name}`);
    }
  };
  const [operation = '', name = ''] = file.split('/');
  const kind = FILE.exec(name)?.[1];

  check(isGooglePage(raw.page), 'page is not an address of Google');
  check(isDay(raw.read), 'read is not a day');
  check(typeof raw.confirmed === 'boolean', 'confirmed is not true or false');
  check(typeof raw.note === 'string' && raw.note.trim() !== '', 'note is empty');
  if (operation === 'leadHook') {
    if (kind === 'build') {
      members(raw, [...SOURCE, 'webhook'], [], 'the fixture');
      members(raw.webhook, ['advertiserWebhookUrl', 'googleSecret'], [], 'webhook');
      for (const unknown of unknownNames(webhookRequest(raw.webhook))) {
        problems.push(`Google does not know ${unknown}`);
      }
      return problems;
    }
    // A notification and what `verify` and `read` say to it.
    members(raw, [...SOURCE, ...HOOK], [], 'the fixture');
    check(typeof raw.body === 'string', 'body is not the raw text');
    check(typeof raw.key === 'string', 'key is not a text');
    check(typeof raw.verify === 'boolean', 'verify is not true or false');
    check(raw.leads === null || Array.isArray(raw.leads), 'leads is not a list or null');
    for (const route of Array.isArray(raw.leads) ? raw.leads : []) {
      members(route, ROUTE, [], 'a route');
      if (!isObject(route)) continue;
      check(route.routeKind === 'form', 'routeKind is not form');
      check(
        typeof route.routeId === 'string' && /^\d+$/.test(route.routeId),
        'routeId is not a number as text',
      );
      const { leadIds } = route;
      const texts = Array.isArray(leadIds) && leadIds.every((id) => typeof id === 'string');
      check(texts && leadIds.length > 0, 'leadIds are not texts');
    }
    return problems;
  }

  members(raw, [...HEAD, ...(kind === 'build' ? ['request'] : ANSWER)], [], 'the fixture');
  members(raw.context, [], Object.keys(CONTEXT), 'context');
  for (const [member, value] of Object.entries(raw.context ?? {})) {
    check(value !== CONTEXT[member as keyof WireContext], `context repeats ${member}`);
  }
  if (kind === 'build') {
    members(raw.request, REQUEST, LIMITS, 'request');
    if (problems.length > 0) return problems;
    const fixture = readFixture(file, raw);
    const request = requestOf(fixture);
    problems.push(...unknownNames(request).map((unknown) => `Google does not know ${unknown}`));
    expectRequest(request, fixture);
    return problems;
  }
  const { status, headers, answer } = raw;
  check(Number.isInteger(status) && Number(status) >= 100 && Number(status) < 600, 'status');
  check(
    isObject(headers) &&
      Object.entries(headers).every(
        ([header, value]) => header === header.toLowerCase() && typeof value === 'string',
      ),
    'headers are not texts with names in lower case',
  );
  const ok = kind === 'answer' && !REFUSING.includes(operation);
  members(answer, ['ok', ok ? 'value' : 'error'], [], 'answer');
  if (!isObject(answer)) return problems;
  check(answer.ok === ok, `answer.ok is not ${ok}`);
  if (!ok) members(answer.error, ERROR, [], 'answer.error');
  if (problems.length === 0) readFixture(file, raw);
  return problems;
}

/** The JSON object or list a text holds, or undefined. */
function jsonIn(text: string): unknown {
  if (!/^\s*[[{]/.test(text)) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Every text and number in the file with the names above it, also inside `$base64` and JSON text. */
function* textsOf(value: unknown, path: readonly string[] = []): Generator<[string, string[]]> {
  if (typeof value === 'number') yield [String(value), [...path]];
  if (typeof value === 'string') {
    yield [value, [...path]];
    yield* textsOf(jsonIn(value), path);
  }
  if (Array.isArray(value)) for (const item of value) yield* textsOf(item, path);
  if (!isObject(value)) return;
  if (typeof value.$base64 === 'string') {
    yield* textsOf(Buffer.from(value.$base64, 'base64').toString('latin1'), path);
  }
  // `{ fieldType: 'PHONE_NUMBER', fieldValue: … }`: the value beside is a phone number.
  const label = Object.values(value).some((item) => /^\w*phone\w*$/i.test(String(item)));
  for (const [name, item] of Object.entries(value)) {
    yield [name, [...path]];
    yield* textsOf(item, [...path, name, ...(label ? ['phone'] : [])]);
  }
}

const SECRET = '{{secret:oauthAccessToken}}';
const INVENTED_TOKENS = ['ya29.invented', '1//invented'];
const bearer = (token: string): string => `Bearer ${token}`;
const TOKENS = [
  /\{\{[^}]*\}\}/g,
  /\bBearer\s+(?!realm=)[^\s"']+/gi,
  /\bya29\.[\w-]*(?:\.[\w-]+)*/g,
  /(?<![\w.:])1\/\/[\w-]+/g,
  /\bAIza[\w-]{8,}/g,
  /\bGOCSPX-[\w-]+/g,
  /\beyJ[\w-]{8,}\.[\w-]+/g,
  /\b(?:sk|pk|rk|whsec)_[\w-]{8,}/g,
  /\bgh[a-z]_\w{8,}/g,
  /-----BEGIN [A-Z ]+/g,
];
const TOKEN_MEMBER =
  /^(?:(?:access|refresh|id|developer|bearer|oauth)[-_ ]?token|client[-_ ]?secret|api[-_ ]?key|password)$/i;

const EMAIL = /([^\s@<>()[\]"',;:=&/]{1,64})\s*(?:@|%40)\s*((?:[\p{L}\d-]+\.)+[\p{L}\d-]+)/giu;
const isInventedEmail = (local: string, domain: string): boolean => {
  if (/^(?:.+\.)?example\.com$/i.test(domain)) return true;
  return /^(?:gmail|googlemail)\.com$/i.test(domain) && /^janedoe/i.test(local.replaceAll('.', ''));
};

const PHONES = [
  /(?:\+|%2B)\d[\d ().-]{6,}\d/gi,
  /(?<![\w-])\(?\d{3}\)?[ .-]\s?\d{3}[ .-]\d{4}(?![\w-])/g,
];
/** `555-01xx` with an area code; Google's own example `+18005550199` is one of these. */
const isInventedPhone = (phone: string): boolean =>
  /^1?\d{3}55501\d{2}$/.test(phone.replace(/^%2B/i, '').replace(/\D/g, ''));
/** The two accounts as Google's pages write them. */
const ACCOUNTS = ['123-456-7890', '987-654-3210'];

/** Texts that could be a real token, a real person's address or number, or a real site. */
function privacyProblems(file: string, raw: Json): string[] {
  const problems: string[] = [];
  const invented = file.startsWith('errors/') ? INVENTED_TOKENS : [];
  for (const [text, path] of textsOf(raw)) {
    const place = path.join('.') || 'the fixture';
    for (const pattern of TOKENS) {
      for (const [found] of text.matchAll(pattern)) {
        const allowed = [SECRET, bearer(SECRET), ...invented, ...invented.map(bearer)];
        if (!allowed.includes(found.replace(/[.,;)]+$/, '')))
          problems.push(`${place} holds a token`);
      }
    }
    if (TOKEN_MEMBER.test(text)) problems.push(`${place} names a token`);
    for (const [, local = '', domain = ''] of text.matchAll(EMAIL)) {
      if (!isInventedEmail(local, domain)) problems.push(`${place} holds an e-mail address`);
    }
    for (const pattern of PHONES) {
      for (const [found] of text.matchAll(pattern)) {
        if (!ACCOUNTS.includes(found) && !isInventedPhone(found)) {
          problems.push(`${place} holds a phone number`);
        }
      }
    }
    // A number without `+`, in a member that says it is one.
    if (
      /phone/i.test(path.at(-1) ?? '') &&
      /^[\d ().-]{7,}$/.test(text) &&
      !isInventedPhone(text)
    ) {
      problems.push(`${place} holds a phone number`);
    }
    if (['page', 'note'].includes(path[0] ?? '')) continue;
    for (const [address] of text.matchAll(/https?:\/\/[^\s"'<>\\]+/gi)) {
      const host = isUrl(address) ? new URL(address).hostname : '';
      if (!/^(?:.+\.)?(?:example\.com|google\.com|googleapis\.com)$/.test(host)) {
        problems.push(`${place} holds a web address outside example.com`);
      }
    }
  }
  return problems;
}

/** Everything wrong with one file as it stands on disk; empty when it is right. */
export function fixtureProblems(file: string, raw: Json): string[] {
  return [...formProblems(file, raw), ...privacyProblems(file, raw)];
}
