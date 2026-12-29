// The run that measures KAD14: every fixture against the operation it describes. Pure functions:
// operations, files and `open.json` come in, problems and the KAD14 line go out.
// A fixture is one JSON file `<operation>/<build|answer|error>[-<case>].json`.

import { isUrl } from '../../src/url.ts';
import type { WireContext, WireRequest, WireResponse } from '../../src/wire.ts';
import { defaultContext } from './context.ts';

/** The operations of this wire and the effect each must name (Q41.704). */
export const EFFECTS: Readonly<Record<string, 'read' | 'change'>> = {
  listAccounts: 'read',
  getAccount: 'read',
  listIdentities: 'read',
  listObjects: 'read',
  getObject: 'read',
  findByMarker: 'read',
  findTargets: 'read',
  readFigures: 'read',
  createCampaign: 'change',
  createAdGroup: 'change',
  createAd: 'change',
  setStatus: 'change',
  setBudget: 'change',
  setEndDay: 'change',
  setBid: 'change',
  setAccountCap: 'change',
  uploadImage: 'change',
  uploadVideo: 'change',
  videoState: 'read',
  listLeadForms: 'read',
  createLeadForm: 'change',
  subscribeLeads: 'change',
  listLeads: 'read',
  getLead: 'read',
  listConversions: 'read',
  createConversion: 'change',
  sendResults: 'change',
  createAccount: 'change',
  findAccounts: 'read',
  requestIdentity: 'change',
  identityState: 'read',
};
export const OPERATION_NAMES: readonly string[] = Object.keys(EFFECTS);

/** The operations outside the contract (Q41.1544): `metaAds`, `metaInstagram`, `metaLeadSubscription`. */
export const EXTRA_EFFECTS: Readonly<Record<string, 'read' | 'change'>> = {
  readDsaDefaults: 'read',
  setDsaDefaults: 'change',
  readPageInstagram: 'read',
  createPageInstagram: 'change',
  createAdOnInstagram: 'change',
  // Last, so that the seeds of harden.test.ts stay as they were for the others.
  readSpendByCountry: 'read',
  readPageFields: 'read',
  removeLeadField: 'change',
  readAccountCounter: 'read',
};

/** Any operation of the wire; the input is what the fixture holds. */
export interface AnyOperation {
  effect: string;
  build(ctx: WireContext, input: never): WireRequest;
  parse(ctx: WireContext, input: never, response: WireResponse): unknown;
}
export type AnyOperations = Readonly<Record<string, AnyOperation | undefined>>;

export interface Conformance {
  /** One line each; empty when everything holds. */
  problems: string[];
  /** All kinds present, built, and every fixture passes. */
  complete: string[];
  line: string;
}

const KINDS = ['build', 'answer', 'error'] as const;
type Kind = (typeof KINDS)[number];
type Json = Record<string, unknown>;

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const SECRET = '{{secret:';
const REQUEST_NEEDS = ['method', 'url', 'headers', 'secrets'];
const REQUEST_MAY = ['body', 'maxRequestBytes', 'maxResponseBytes'];

// ---------- exact JSON ----------

/** A bare whole number that JavaScript cannot hold, by its digits. */
class LongNumber {
  readonly digits: string;
  constructor(digits: string) {
    this.digits = digits;
  }
}

const isObject = (v: unknown): v is Json => {
  if (typeof v !== 'object' || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Reads JSON without losing a digit; throws on text that is no JSON or names a member twice. */
function readJson(text: string): unknown {
  let members = 0;
  const reviver = (_key: string, value: unknown, context?: { source?: string }): unknown => {
    if (isObject(value)) members += Object.keys(value).length;
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    // A fraction stays a number; what is beyond the safe whole numbers stays text.
    if (Number.isFinite(value) && !Number.isInteger(value)) return value;
    if (context?.source === undefined) throw new Error('JSON.parse gives no source text');
    return new LongNumber(context.source);
  };
  const value: unknown = JSON.parse(text, reviver);
  const strings = text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/g);
  const named = [...strings].filter((m) => m[1] !== undefined).length;
  if (named !== members) throw new Error('a member stands twice in one object');
  return value;
}

/** Turns the one marker allowed at this place into what it stands for; throws on any other. */
function revive(value: unknown, allowed: '$bytes' | '$int' | null): unknown {
  if (value instanceof LongNumber) {
    throw new Error(`the bare number ${value.digits} is too long: use $int or bodyText`);
  }
  if (Array.isArray(value)) return value.map((v) => revive(v, allowed));
  if (!isObject(value)) return value;
  const marker = ['$bytes', '$int'].find((name) => Object.hasOwn(value, name));
  if (marker === undefined) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v, allowed)]));
  }
  const text = value[marker];
  if (marker !== allowed) throw new Error(`${marker} is not allowed here`);
  if (Object.keys(value).length !== 1 || typeof text !== 'string') {
    throw new Error(`${marker} must stand alone and hold text`);
  }
  if (marker === '$bytes') {
    const bytes = Buffer.from(text, 'base64');
    if (bytes.toString('base64') !== text) throw new Error('$bytes is not base64');
    return new Uint8Array(bytes);
  }
  if (!/^-?[1-9]\d*$/.test(text) || Number.isSafeInteger(Number(text))) {
    throw new Error(`$int ${text} is no whole number beyond the safe ones`);
  }
  return new LongNumber(text);
}

// ---------- comparing ----------

function show(value: unknown): string {
  if (value === undefined) return 'nothing';
  if (value instanceof LongNumber) return value.digits;
  let text: string | undefined;
  try {
    text = JSON.stringify(value, (_k, v) => (v instanceof LongNumber ? { $int: v.digits } : v));
  } catch {
    // Not JSON (a bigint, a circle): its plain text will do.
  }
  text ??= String(value);
  return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}

/** Every difference between two values, by path. A member that is undefined is a difference. */
function differences(want: unknown, have: unknown, at: string): string[] {
  const other = [`${at}: want ${show(want)}, have ${show(have)}`];
  if (want instanceof LongNumber) {
    return have instanceof LongNumber && have.digits === want.digits ? [] : other;
  }
  if (Array.isArray(want)) {
    if (!Array.isArray(have) || have.length !== want.length) return other;
    return want.flatMap((v, i) => differences(v, have[i], `${at}[${i}]`));
  }
  if (isObject(want)) {
    if (!isObject(have)) return other;
    const names = new Set([...Object.keys(want), ...Object.keys(have)]);
    return [...names].flatMap((name) => {
      const path = `${at}.${name}`;
      if (!Object.hasOwn(have, name)) return [`${path}: missing, want ${show(want[name])}`];
      if (!Object.hasOwn(want, name)) return [`${path}: unexpected ${show(have[name])}`];
      return differences(want[name], have[name], path);
    });
  }
  return Object.is(want, have) ? [] : other;
}

/** The same entries in any order, each as often. */
function sameEntries(want: readonly string[], have: readonly string[], at: string): string[] {
  const left = [...have];
  const missing = want.filter((entry) => {
    const i = left.indexOf(entry);
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
  return [
    ...missing.map((entry) => `${at}: missing ${entry}`),
    ...left.map((entry) => `${at}: unexpected ${entry}`),
  ];
}

interface Address {
  origin: string;
  path: string;
  query: string[];
}

/** Takes an address apart by its raw text: `new URL` would repair what must be right. */
function readAddress(raw: unknown): Address {
  if (typeof raw !== 'string') throw new Error('no text');
  if (!/^[\x21-\x7e]+$/.test(raw)) throw new Error('holds a character that must be encoded');
  const m = /^(https:\/\/[^/?#]+)(\/[^?#]*)(?:\?([^#]*))?$/.exec(raw);
  if (!m || !isUrl(raw)) throw new Error(`${raw} is no plain https address`);
  const [, origin = '', path = '', search] = m;
  const parts = search === undefined ? [] : search.split('&');
  if (parts.filter((part) => part === PROOF).length !== 1) {
    throw new Error(`must hold ${PROOF} plainly, once`);
  }
  const decode = (text: string) => decodeURIComponent(text.replaceAll('+', ' '));
  const query = parts.map((part) => {
    const cut = part.indexOf('=');
    const pair = cut < 0 ? [part] : [part.slice(0, cut), part.slice(cut + 1)];
    const decoded = pair.map(decode);
    if (decoded.join('=').split(SECRET).length !== part.split(SECRET).length) {
      throw new Error(`the placeholder in ${part} is encoded`);
    }
    return JSON.stringify(decoded);
  });
  return { origin, path, query };
}

function compareAddress(want: unknown, have: unknown): string[] {
  const wanted = readAddress(want);
  let found: Address;
  try {
    found = readAddress(have);
  } catch (error) {
    return [`request.url: ${reason(error)}`];
  }
  return [
    ...differences(wanted.origin, found.origin, 'request.url host'),
    ...differences(wanted.path, found.path, 'request.url path'),
    ...sameEntries(wanted.query, found.query, 'request.url query'),
  ];
}

function compareBody(want: Json, have: Json): string[] {
  if (!Object.hasOwn(want, 'body')) {
    return have.body === undefined ? [] : [`request.body: unexpected ${show(have.body)}`];
  }
  const { body } = have;
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
    return [`request.body: want JSON text, have ${show(body)}`];
  }
  let read: unknown;
  try {
    const text = typeof body === 'string' ? body : decoder.decode(body);
    read = readJson(text);
  } catch (error) {
    return [`request.body: ${reason(error)}`];
  }
  return differences(want.body, read, 'request.body');
}

function compareRequest(want: Json, have: unknown): string[] {
  if (!isObject(have)) return [`request: want an object, have ${show(have)}`];
  const known = [...REQUEST_NEEDS, ...REQUEST_MAY];
  const secrets = Array.isArray(have.secrets) ? have.secrets : [have.secrets];
  return [
    ...Object.keys(have)
      .filter((name) => !known.includes(name))
      .map((name) => `request.${name}: not in the contract`),
    ...differences(want.method, have.method, 'request.method'),
    ...compareAddress(want.url, have.url),
    ...differences(want.headers, have.headers, 'request.headers'),
    ...sameEntries((want.secrets as unknown[]).map(show), secrets.map(show), 'request.secrets'),
    ...compareBody(want, have),
    ...differences(want.maxRequestBytes, have.maxRequestBytes, 'request.maxRequestBytes'),
    ...differences(want.maxResponseBytes, have.maxResponseBytes, 'request.maxResponseBytes'),
  ];
}

// ---------- reading a fixture ----------

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const isDay = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const at = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(v);
};

function demand(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

function demandMembers(value: unknown, needs: string[], may: string[], at: string): Json {
  demand(isObject(value), `${at} must be an object`);
  for (const name of needs) demand(Object.hasOwn(value, name), `${at} has no ${name}`);
  for (const name of Object.keys(value)) {
    demand([...needs, ...may].includes(name), `${at} has the unknown member ${name}`);
  }
  return value;
}

function demandHeaders(value: unknown, at: string): Record<string, string> {
  demand(isObject(value), `${at} must be an object`);
  for (const [name, text] of Object.entries(value)) {
    demand(name === name.toLowerCase(), `${at}: ${name} must be in lower case`);
    demand(typeof text === 'string', `${at}: ${name} must be text`);
  }
  return value as Record<string, string>;
}

type Fixture = { ctx: WireContext; input: never } & (
  | { request: Json }
  | { response: WireResponse; answer: unknown }
);

/** Reads one file; throws with the first thing that is wrong with it. */
function readFixture(kind: Kind, text: string): Fixture {
  const common = ['page', 'read', 'confirmed', 'note', 'input'];
  const members = {
    build: [['request'], []],
    answer: [['response', 'value'], []],
    error: [['response'], ['error', 'value']],
  }[kind] as [string[], string[]];
  const file = demandMembers(
    readJson(text),
    [...common, ...members[0]],
    ['ctx', ...members[1]],
    'the file',
  );
  const { page } = file;
  demand(
    typeof page === 'string' && /^https:\/\/developers\.facebook\.com\/./.test(page),
    'page must be an address on developers.facebook.com',
  );
  demand(isDay(file.read), 'read must be a day (YYYY-MM-DD)');
  demand(typeof file.confirmed === 'boolean', 'confirmed must be true or false');
  demand(typeof file.note === 'string', 'note must be text');
  demand(isObject(file.input), 'input must be an object');
  const over = demandMembers(file.ctx ?? {}, [], Object.keys(defaultContext), 'ctx');
  const ctx = { ...defaultContext, ...(revive(over, null) as Partial<WireContext>) };
  const input = revive(file.input, '$bytes') as never;

  if (kind === 'build') {
    const request = demandMembers(file.request, REQUEST_NEEDS, REQUEST_MAY, 'request');
    const { body, ...rest } = request;
    const plain = revive(rest, null) as Json;
    const headers = demandHeaders(plain.headers, 'request.headers');
    demand(Array.isArray(plain.secrets), 'request.secrets must be a list');
    try {
      readAddress(plain.url);
    } catch (error) {
      throw new Error(`request.url: ${reason(error)}`);
    }
    // The contract: `secrets` are exactly the placeholders used in the address and the headers.
    const texts = [plain.url as string, ...Object.values(headers)].join('\n');
    const used = new Set([...texts.matchAll(/\{\{secret:([^{}]*)\}\}/g)].map((m) => m[1] ?? ''));
    const wrong = sameEntries([...used].map(show), plain.secrets.map(show), 'request.secrets');
    demand(wrong.length === 0, `${wrong.join('; ')} (by the placeholders used)`);
    const hasBody = Object.hasOwn(request, 'body');
    return { ctx, input, request: hasBody ? { ...plain, body: revive(body, '$int') } : plain };
  }

  const response = demandMembers(
    file.response,
    ['status', 'headers'],
    ['body', 'bodyText'],
    'response',
  );
  const { status, body, bodyText } = response;
  demand(Number.isInteger(status), 'response.status must be a whole number');
  const headers = demandHeaders(response.headers, 'response.headers');
  const asText = Object.hasOwn(response, 'bodyText');
  demand(asText !== Object.hasOwn(response, 'body'), 'response needs either body or bodyText');
  demand(!asText || typeof bodyText === 'string', 'response.bodyText must be text');
  const bytes = encoder.encode(asText ? (bodyText as string) : JSON.stringify(revive(body, null)));
  const isError = Object.hasOwn(file, 'error');
  demand(isError !== Object.hasOwn(file, 'value'), 'the file needs either error or value');
  demand(!isError || isObject(file.error), 'error must be an object');
  return {
    ctx,
    input,
    response: { status: status as number, headers, body: bytes },
    answer: isError
      ? { ok: false, error: revive(file.error, null) }
      : { ok: true, value: revive(file.value, null) },
  };
}

function runFixture(operation: AnyOperation, fixture: Fixture): string[] {
  const { ctx, input } = fixture;
  if ('request' in fixture) {
    let request: unknown;
    try {
      request = operation.build(ctx, input);
    } catch (error) {
      return [`build threw: ${reason(error)}`];
    }
    return compareRequest(fixture.request, request);
  }
  let answer: unknown;
  try {
    answer = operation.parse(ctx, input, fixture.response);
  } catch (error) {
    return [`parse threw: ${reason(error)}`];
  }
  return differences(fixture.answer, answer, 'answer');
}

// ---------- the run ----------

/** Both lists of `open.json` must say exactly what is open: no name too many, none too few. */
function checkOpen(open: unknown, truth: Record<'fixtures' | 'code', string[]>): string[] {
  if (!isObject(open) || Object.keys(open).sort().join() !== 'code,fixtures') {
    return ['open.json must hold the lists fixtures and code, and nothing else'];
  }
  return (['fixtures', 'code'] as const).flatMap((list) => {
    const listed = open[list];
    if (!Array.isArray(listed)) return [`open.json: ${list} must be a list`];
    return sameEntries(truth[list].map(show), listed.map(show), `open.json ${list}`);
  });
}

/**
 * @param operations the built operations, the account's and the manager's together
 * @param files the text of each fixture by its path below `test/fixtures`
 * @param open the content of `open.json`
 * @param of the operations the run is about and the name in its line
 */
export function runConformance(
  operations: AnyOperations,
  files: Readonly<Record<string, string>>,
  open: unknown,
  { effects, label }: { effects: typeof EFFECTS; label: string } = {
    effects: EFFECTS,
    label: 'KAD14 meta',
  },
): Conformance {
  const names = Object.keys(effects);
  const problems: string[] = [];
  const failed = new Set<string>();
  const kinds = new Map<string, Set<Kind>>(names.map((name) => [name, new Set()]));
  const built = (name: string) => Object.hasOwn(operations, name) && Boolean(operations[name]);
  const fail = (name: string, found: string[], at = name) => {
    if (found.length > 0) failed.add(name);
    problems.push(...found.map((text) => `${at}: ${text}`));
  };

  for (const name of Object.keys(operations)) {
    if (!names.includes(name)) problems.push(`${name}: not an operation of this wire`);
  }
  for (const name of names) {
    if (built(name)) fail(name, differences(effects[name], operations[name]?.effect, 'effect'));
  }
  for (const [path, text] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const m = /^([^/]+)\/(build|answer|error)(?:-[a-z0-9-]+)?\.json$/.exec(path);
    const name = m?.[1] ?? '';
    const found = kinds.get(name);
    if (!m || !found) {
      problems.push(`${path}: not <operation>/<build|answer|error>[-<case>].json`);
      continue;
    }
    const kind = m[2] as Kind;
    let fixture: Fixture;
    try {
      fixture = readFixture(kind, text);
    } catch (error) {
      fail(name, [reason(error)], path);
      continue;
    }
    // Only a file that can be read counts as the fixture of its kind.
    found.add(kind);
    const operation = built(name) ? operations[name] : undefined;
    if (operation) fail(name, runFixture(operation, fixture), path);
  }

  const lacksFixtures = names.filter((name) => kinds.get(name)?.size !== KINDS.length);
  const lacksCode = names.filter((name) => !built(name));
  problems.push(...checkOpen(open, { fixtures: lacksFixtures, code: lacksCode }));

  const complete = names.filter(
    (name) => !lacksFixtures.includes(name) && !lacksCode.includes(name) && !failed.has(name),
  );
  const left = names.filter((name) => !complete.includes(name));
  const total = names.length;
  const percent = Math.floor((complete.length * 100) / total);
  const line =
    `${label}: ${complete.length} of ${total} operations complete (${percent} %)` +
    (left.length > 0 ? `; open: ${left.join(', ')}` : '');
  return { problems, complete, line };
}
