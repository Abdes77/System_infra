// The format of all fixtures and the loader that runs code against them (Q41.823). For tests that
// begin `// @vitest-environment node`.
//
// `fixtures/<operation>/<kind>*.json`, one case per file. Every file has `operation`, `page`, `read`
// and `confirmed`, a `note` where one helps (always when `confirmed` is false), `ctx` with only the
// members that differ from BASE_CONTEXT, and `input` (bytes as `{ "$base64": "…" }`). Then by kind:
//   build           `request` (`json` for the body as a value, or `body: null`) and `account`
//   answer, error   `response` (one of `json`, `text`, `base64`) and `result`, the whole WireAnswer
//   throws          `code` and `field` of the WireError in the TypeError's `cause`
// `fixtures/{errors,changes,accountOf}/cases.json` are lists of cases for one function each.
//
// A message of our own is left out of the file: then 1 to 1,000 characters are asked for. A message
// from Microsoft stands in the file and is compared exactly.
// `field` of an `unreadable` answer: the top-level member of the answer that is missing or cannot be
// read, or null when the body is no JSON object at all.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect, isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { WireContext, WireOperation, WireRequest, WireResponse } from '../src/wire.ts';

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/** Invented. Manager operations put our own customer's id into `accountId`. */
export const BASE_CONTEXT: WireContext = {
  accountId: '9000000101',
  managerId: '9000000201',
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2027-01-04T15:00:00Z',
};

/** The request as a file has it: `json` is the body as a value, `body: null` says there is none. */
export type ExpectedRequest = Omit<WireRequest, 'body'> & ({ json: unknown } | { body: null });
export interface BuildFixture {
  kind: 'build';
  file: string;
  ctx: WireContext;
  input: unknown;
  request: ExpectedRequest;
  account: string | null;
}
export interface AnswerFixture {
  kind: 'answer' | 'error';
  file: string;
  ctx: WireContext;
  input: unknown;
  response: WireResponse;
  /** A WireAnswer; a WireError in it may lack `message`. */
  result: unknown;
}
export interface ThrowsFixture {
  kind: 'throws';
  file: string;
  ctx: WireContext;
  input: unknown;
  code: string;
  field: string | null;
}
export type Fixture = BuildFixture | AnswerFixture | ThrowsFixture;
export type AccountOf = (request: WireRequest) => string | null;

type Members = Record<string, unknown>;

const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const show = (value: unknown) =>
  inspect(value, { depth: 4, breakLength: 200, maxStringLength: 200 });

// ---------- comparing ----------

/** Where two values differ. `isDeepStrictEqual` decides; the walk only names the places. */
function differences(path: string, expected: unknown, actual: unknown): string[] {
  if (isDeepStrictEqual(actual, expected)) return [];
  const found: string[] = [];
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) {
      found.push(`${path}: ${expected.length} entries expected, got ${actual.length}`);
    }
    for (let i = 0; i < Math.min(expected.length, actual.length); i += 1) {
      found.push(...differences(`${path}[${i}]`, expected[i], actual[i]));
    }
  } else if (isObject(expected) && isObject(actual)) {
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      const at = `${path}.${key}`;
      if (!Object.hasOwn(actual, key)) found.push(`${at}: missing`);
      else if (!Object.hasOwn(expected, key))
        found.push(`${at}: not expected, ${show(actual[key])}`);
      else found.push(...differences(at, expected[key], actual[key]));
    }
  }
  if (found.length > 0) return found;
  return [`${path}: expected ${show(expected)}, got ${show(actual)}`];
}

const messageProblems = (path: string, message: unknown): string[] =>
  typeof message === 'string' && message.length >= 1 && message.length <= 1000
    ? []
    : [`${path}.message: expected a text of 1 to 1,000 characters, got ${show(message)}`];

const isErrorWithoutMessage = (value: Members) =>
  ['class', 'code', 'outcome'].every((key) => Object.hasOwn(value, key)) &&
  !Object.hasOwn(value, 'message');

/** The expected value with the code's own messages filled in, each checked for its length. */
function withOwnMessages(
  path: string,
  expected: unknown,
  actual: unknown,
  problems: string[],
): unknown {
  if (Array.isArray(expected)) {
    const other = Array.isArray(actual) ? actual : [];
    return expected.map((e, i) => withOwnMessages(`${path}[${i}]`, e, other[i], problems));
  }
  if (!isObject(expected)) return expected;
  const other = isObject(actual) ? actual : {};
  if (isErrorWithoutMessage(expected)) {
    problems.push(...messageProblems(path, other.message));
    // Without a message the length check above has spoken; the rest is still compared.
    return Object.hasOwn(other, 'message') ? { ...expected, message: other.message } : expected;
  }
  return Object.fromEntries(
    Object.entries(expected).map(([key, value]) => [
      key,
      withOwnMessages(`${path}.${key}`, value, other[key], problems),
    ]),
  );
}

/** What `parse`, or any function that gives a WireError, answered against what the file says. */
export function answerProblems(expected: unknown, actual: unknown): string[] {
  const problems: string[] = [];
  const whole = withOwnMessages('result', expected, actual, problems);
  return [...problems, ...differences('result', whole, actual)];
}

const REQUEST_MEMBERS = [
  'method',
  'url',
  'headers',
  'secrets',
  'maxRequestBytes',
  'maxResponseBytes',
];

function bodyProblems(expected: ExpectedRequest, body: unknown): string[] {
  if (!('json' in expected)) {
    return body === undefined ? [] : [`request.body: expected none, got ${show(body)}`];
  }
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
    return [`request.body: expected JSON, got ${show(body)}`];
  }
  let value: unknown;
  try {
    // `ignoreBOM` keeps a byte order mark in the text, where JSON.parse refuses it.
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    value = JSON.parse(typeof body === 'string' ? body : decoder.decode(body));
  } catch {
    return [`request.body: not JSON, ${show(body)}`];
  }
  return differences('request.body', expected.json, value);
}

/** What `build` gave against the file, and with `accountOf` which account it reads from that. */
export function requestProblems(
  expected: Pick<BuildFixture, 'request' | 'account'>,
  actual: unknown,
  accountOf?: AccountOf,
): string[] {
  if (!isObject(actual)) return [`request: expected an object, got ${show(actual)}`];
  const problems: string[] = [];
  const wanted = expected.request as unknown as Members;
  for (const key of REQUEST_MEMBERS) {
    problems.push(...differences(`request.${key}`, wanted[key], actual[key]));
  }
  for (const key of Object.keys(actual)) {
    if (key !== 'body' && !REQUEST_MEMBERS.includes(key)) {
      problems.push(`request.${key}: no member of WireRequest`);
    }
  }
  problems.push(...bodyProblems(expected.request, actual.body));
  if (accountOf) {
    try {
      const account = accountOf(actual as unknown as WireRequest);
      problems.push(...differences('account', expected.account, account));
    } catch (error) {
      problems.push(`account: accountOf threw ${show(error)}`);
    }
  }
  return problems;
}

/** Runs `run`, which must refuse: a TypeError whose `cause` is the WireError of a refusal. */
export function refusalProblems(
  expected: Pick<ThrowsFixture, 'code' | 'field'>,
  run: () => unknown,
): string[] {
  let thrown: unknown;
  try {
    const value = run();
    return [`throws: expected a TypeError, got the value ${show(value)}`];
  } catch (error) {
    thrown = error;
  }
  if (!(thrown instanceof TypeError)) return [`throws: expected a TypeError, got ${show(thrown)}`];
  const { cause } = thrown;
  if (!isObject(cause))
    return [`cause: expected a WireError, got ${show(cause)} (${thrown.message})`];
  const whole = {
    class: 'invalid',
    code: expected.code,
    message: cause.message,
    retryAfterMs: null,
    field: expected.field,
    outcome: 'not_applied',
  };
  return [...messageProblems('cause', cause.message), ...differences('cause', whole, cause)];
}

/** All that is wrong with an operation by one file; empty when it does what the file says. */
export function fixtureProblems(
  fixture: Fixture,
  operation: WireOperation<never, unknown>,
  accountOf?: AccountOf,
): string[] {
  const { ctx } = fixture;
  const input = fixture.input as never;
  if (fixture.kind === 'throws') {
    return refusalProblems(fixture, () => operation.build(ctx, input));
  }
  try {
    return fixture.kind === 'build'
      ? requestProblems(fixture, operation.build(ctx, input), accountOf)
      : answerProblems(fixture.result, operation.parse(ctx, input, fixture.response));
  } catch (error) {
    const cause = error instanceof Error ? show(error.cause) : 'none';
    return [`${fixture.kind === 'build' ? 'build' : 'parse'} threw ${show(error)}, cause ${cause}`];
  }
}

/** One test per file of `fixtures/<name>`. */
export function runFixtures(
  name: string,
  operation: WireOperation<never, unknown>,
  accountOf?: AccountOf,
  root = FIXTURES,
): void {
  const fixtures = loadFixtures(name, root);
  describe(`fixtures of ${name}`, () => {
    for (const fixture of fixtures) {
      it(fixture.file, () => {
        expect(fixtureProblems(fixture, operation, accountOf)).toEqual([]);
      });
    }
  });
}

// ---------- the format ----------

const KIND = /^(build|answer|error|throws).*\.json$/;
const HEAD = ['operation', 'page', 'read', 'confirmed', 'note', 'ctx', 'input'];
const BY_KIND: Record<Fixture['kind'], string[]> = {
  build: ['request', 'account'],
  answer: ['response', 'result'],
  error: ['response', 'result'],
  throws: ['code', 'field'],
};
const CLASSES =
  'auth permission rate quota policy billing invalid notFound conflict transient unknown'.split(
    ' ',
  );
const ERROR_MEMBERS = ['class', 'code', 'message', 'retryAfterMs', 'field', 'outcome'];
/** `not_supported`, `unreadable`, `http_503`: Microsoft's codes are numbers or CamelCase names. */
const OWN_CODE = /^[a-z]+(_[a-z0-9]+)*$/;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTextOrNull = (value: unknown) => value === null || typeof value === 'string';

function memberProblems(at: string, value: Members, needed: string[], optional: string[] = []) {
  return [
    ...needed.filter((k) => !Object.hasOwn(value, k)).map((k) => `${at}: "${k}" is missing`),
    ...Object.keys(value)
      .filter((k) => !needed.includes(k) && !optional.includes(k))
      .map((k) => `${at}: "${k}" is no member of the format`),
  ];
}

function sourceProblems(at: string, value: Members): string[] {
  const problems: string[] = [];
  if (!isText(value.page) || !/^https:\/\/learn\.microsoft\.com\/\S+$/.test(value.page)) {
    problems.push(`${at}: "page" is no page of learn.microsoft.com`);
  }
  const day = isText(value.read) && /^20\d\d-\d\d-\d\d$/.test(value.read) ? value.read : '';
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) {
    problems.push(`${at}: "read" is no date`);
  }
  if (typeof value.confirmed !== 'boolean')
    problems.push(`${at}: "confirmed" is not true or false`);
  if (Object.hasOwn(value, 'note') && !isText(value.note))
    problems.push(`${at}: "note" is no text`);
  if (value.confirmed === false && !isText(value.note)) {
    problems.push(`${at}: "note" must name the open part of what is not confirmed`);
  }
  return problems;
}

const isRow = (value: unknown): value is Record<string, string> =>
  isObject(value) && Object.values(value).every((v) => typeof v === 'string');

function requestShapeProblems(at: string, value: unknown, rawBody = false): string[] {
  if (!isObject(value)) return [`${at}: no object`];
  const hasJson = Object.hasOwn(value, 'json');
  const problems = memberProblems(
    at,
    value,
    ['method', 'url', 'headers', 'secrets', hasJson ? 'json' : 'body'],
    ['maxRequestBytes', 'maxResponseBytes'],
  );
  if (!hasJson && value.body !== null && !(rawBody && typeof value.body === 'string')) {
    problems.push(`${at}: "body" is null or left out for "json"`);
  }
  if (!/^(GET|POST|PUT|PATCH|DELETE)$/.test(String(value.method))) problems.push(`${at}: "method"`);
  if (!/^https:\/\//.test(String(value.url))) problems.push(`${at}: "url" is no https address`);
  if (!isRow(value.headers)) return [...problems, `${at}: "headers" are not texts`];
  const holders = [value.url, ...Object.values(value.headers)].join('\n');
  const named = [...holders.matchAll(/\{\{secret:(\w+)\}\}/g)].map((m) => m[1]);
  const { secrets } = value;
  if (
    !Array.isArray(secrets) ||
    !isDeepStrictEqual([...secrets].sort(), [...new Set(named)].sort())
  ) {
    problems.push(`${at}: "secrets" are not the placeholders in the address and the headers`);
  }
  return problems;
}

function responseShapeProblems(at: string, value: unknown): string[] {
  if (!isObject(value)) return [`${at}: no object`];
  const bodies = ['json', 'text', 'base64'].filter((key) => Object.hasOwn(value, key));
  const problems = memberProblems(at, value, ['status', 'headers'], ['json', 'text', 'base64']);
  if (bodies.length !== 1) problems.push(`${at}: needs exactly one of "json", "text" and "base64"`);
  if (!Number.isInteger(value.status)) problems.push(`${at}: "status" is no whole number`);
  if (!isRow(value.headers)) problems.push(`${at}: "headers" are not texts`);
  else if (Object.keys(value.headers).some((name) => name !== name.toLowerCase())) {
    problems.push(`${at}: "headers" need lower-case names`);
  }
  if (Object.hasOwn(value, 'text') && typeof value.text !== 'string') {
    problems.push(`${at}: "text" is no text`);
  }
  if (Object.hasOwn(value, 'base64') && !isBase64(value.base64)) {
    problems.push(`${at}: "base64" is no base64`);
  }
  return problems;
}

/** A `Message` or `ErrorMessage` that is not empty, at any depth. */
const holdsMessage = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.some(holdsMessage)
    : isObject(value) &&
      Object.entries(value).some(
        ([k, v]) => (/^(Error)?Message$/.test(k) && isText(v)) || holdsMessage(v),
      );

/** The body of a file's response as a value, also where it stands there as `text`. */
function bodyValue(response: unknown): unknown {
  if (!isObject(response)) return undefined;
  if (typeof response.text !== 'string') return response.json;
  try {
    return JSON.parse(response.text);
  } catch {
    return undefined;
  }
}

/** Every WireError in an expected value is whole; `message` lacks only where it is our own. */
export function errorShapeProblems(at: string, value: unknown, response: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => errorShapeProblems(`${at}[${i}]`, v, response));
  }
  if (!isObject(value)) return [];
  if (!['class', 'code', 'outcome'].some((key) => Object.hasOwn(value, key))) {
    return Object.entries(value).flatMap(([k, v]) => errorShapeProblems(`${at}.${k}`, v, response));
  }
  const needed = ERROR_MEMBERS.filter((key) => key !== 'message');
  const problems = memberProblems(at, value, needed, ['message']);
  if (!CLASSES.includes(String(value.class))) problems.push(`${at}: "class" ${show(value.class)}`);
  if (!isText(value.code) || value.code.length > 100) problems.push(`${at}: "code"`);
  if (value.outcome !== 'unknown' && value.outcome !== 'not_applied') {
    problems.push(`${at}: "outcome" ${show(value.outcome)}`);
  }
  if (!isTextOrNull(value.field)) problems.push(`${at}: "field"`);
  if (value.retryAfterMs !== null && !Number.isInteger(value.retryAfterMs)) {
    problems.push(`${at}: "retryAfterMs"`);
  }
  if (Object.hasOwn(value, 'message')) {
    problems.push(...messageProblems(at, value.message));
  } else if (isText(value.code) && !OWN_CODE.test(value.code) && holdsMessage(response)) {
    problems.push(`${at}: Microsoft's message must stand here`);
  }
  return problems;
}

/** A list with entries, and an error in each: `errorShapeProblems` looks at the errors themselves. */
function allRefusedProblems(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) return ['result.value: no list with entries'];
  return value.flatMap((entry, i) =>
    isObject(entry) && isObject(entry.error) && Object.hasOwn(entry.error, 'class')
      ? []
      : [`result.value[${i}]: has no error, but the whole call failed`],
  );
}

function resultShapeProblems(raw: Members, kind: 'answer' | 'error'): string[] {
  const { result } = raw;
  if (!isObject(result)) return ['result: no object'];
  // A fault of `sendResults` stands on every entry of an answer that is `ok` (Q41.820).
  const onEntries = kind === 'error' && raw.operation === 'sendResults';
  // Microsoft has no search for targets: the only operation whose normal answer is an error.
  const ok = onEntries || (kind === 'answer' && raw.operation !== 'findTargets');
  const problems = memberProblems('result', result, ['ok', ok ? 'value' : 'error']);
  if (result.ok !== ok) problems.push(`result: "ok" must be ${ok} here`);
  if (!ok && !isObject(result.error)) problems.push('result: "error" is no object');
  if (onEntries) problems.push(...allRefusedProblems(result.value));
  const response = bodyValue(raw.response);
  return [...problems, ...errorShapeProblems('result', result, response)];
}

function contextProblems(ctx: unknown): string[] {
  if (!isObject(ctx)) return ['ctx: no object'];
  return Object.entries(ctx).flatMap(([key, value]) => {
    if (!Object.hasOwn(BASE_CONTEXT, key)) return [`ctx: "${key}" is no member of WireContext`];
    const same = isDeepStrictEqual(BASE_CONTEXT[key as keyof WireContext], value);
    return same ? [`ctx: "${key}" is the same as in BASE_CONTEXT`] : [];
  });
}

/** What is wrong with the form of one file of `fixtures/<operation>`. */
export function shapeProblems(operation: string, file: string, raw: unknown): string[] {
  const kind = KIND.exec(file)?.[1] as Fixture['kind'] | undefined;
  if (!kind) return ['the name says no known kind (build, answer, error, throws)'];
  if (!isObject(raw)) return ['no JSON object'];
  const optional = ['note', 'ctx'];
  const needed = [...HEAD.filter((k) => !optional.includes(k)), ...BY_KIND[kind]];
  const problems = [
    ...memberProblems('file', raw, needed, optional),
    ...sourceProblems('file', raw),
    ...(Object.hasOwn(raw, 'ctx') ? contextProblems(raw.ctx) : []),
  ];
  if (raw.operation !== operation) problems.push(`file: "operation" is not ${operation}`);
  if (kind === 'build') {
    problems.push(...requestShapeProblems('request', raw.request));
    if (!isTextOrNull(raw.account)) problems.push('file: "account" is no text and not null');
  } else if (kind === 'throws') {
    if (!isText(raw.code)) problems.push('file: "code" is no text');
    if (!isTextOrNull(raw.field)) problems.push('file: "field" is no text and not null');
  } else {
    problems.push(...responseShapeProblems('response', raw.response));
    problems.push(...resultShapeProblems(raw, kind));
  }
  return problems;
}

// ---------- loading ----------

const isBase64 = (value: unknown): value is string =>
  typeof value === 'string' && Buffer.from(value, 'base64').toString('base64') === value;

/** Plain bytes, as the wire gets them: never a `Buffer`. */
function bytesOf(base64: unknown): Uint8Array {
  if (!isBase64(base64)) throw new Error(`no base64: ${show(base64)}`);
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

function withBytes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withBytes);
  if (!isObject(value)) return value;
  if (Object.hasOwn(value, '$base64') && Object.keys(value).length === 1) {
    return bytesOf(value.$base64);
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withBytes(v)]));
}

function responseOf(raw: Members): WireResponse {
  const text = Object.hasOwn(raw, 'json') ? JSON.stringify(raw.json) : raw.text;
  return {
    status: raw.status as number,
    headers: raw.headers as Record<string, string>,
    body: Object.hasOwn(raw, 'base64')
      ? bytesOf(raw.base64)
      : Uint8Array.from(new TextEncoder().encode(text as string)),
  };
}

function readFile(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : error}`);
  }
}

function refuseProblems(path: string, problems: string[]): void {
  if (problems.length > 0) throw new Error(`${path}:\n  ${problems.join('\n  ')}`);
}

/** All files of one operation, by name. Throws for no file, an unknown kind and a broken form. */
export function loadFixtures(operation: string, root = FIXTURES): Fixture[] {
  const folder = join(root, operation);
  const files = readdirSync(folder).sort();
  if (files.length === 0) throw new Error(`${folder}: no fixture`);
  return files.map((file): Fixture => {
    const path = join(folder, file);
    refuseProblems(path, KIND.test(file) ? [] : shapeProblems(operation, file, null));
    const raw = readFile(path) as Members;
    refuseProblems(path, shapeProblems(operation, file, raw));
    const base = {
      file,
      ctx: { ...BASE_CONTEXT, ...(raw.ctx as Partial<WireContext> | undefined) },
      input: withBytes(raw.input),
    };
    const kind = KIND.exec(file)?.[1] as Fixture['kind'];
    if (kind === 'build') {
      const request = raw.request as ExpectedRequest;
      return { ...base, kind, request, account: raw.account as string | null };
    }
    if (kind === 'throws') {
      return { ...base, kind, code: raw.code as string, field: raw.field as string | null };
    }
    return { ...base, kind, response: responseOf(raw.response as Members), result: raw.result };
  });
}

/** What is wrong with the form of one entry of a `cases.json`. */
export function caseProblems(folder: CaseFolder, raw: unknown): string[] {
  if (!isObject(raw)) return ['no JSON object'];
  const problems = isText(raw.name) ? [] : ['case: "name" is no text'];
  if (folder === 'accountOf') {
    const last = Object.hasOwn(raw, 'throws') ? 'throws' : 'account';
    problems.push(...memberProblems('case', raw, ['name', 'request', last]));
    problems.push(...requestShapeProblems('request', raw.request, true));
    if (last === 'throws' && raw.throws !== true) problems.push('case: "throws" is not true');
    if (last === 'account' && !isTextOrNull(raw.account)) problems.push('case: "account"');
    return problems;
  }
  problems.push(...responseShapeProblems('response', raw.response));
  const response = bodyValue(raw.response);
  if (folder === 'errors') {
    const members = ['name', 'page', 'read', 'confirmed', 'response', 'error'];
    problems.push(
      ...memberProblems('case', raw, members, ['note']),
      ...sourceProblems('case', raw),
    );
    if (raw.error !== null && !isObject(raw.error)) problems.push('case: "error"');
    return [...problems, ...errorShapeProblems('error', raw.error, response)];
  }
  problems.push(...memberProblems('case', raw, ['name', 'member', 'count', 'response', 'result']));
  if (raw.member !== 'PartialErrors' && raw.member !== 'NestedPartialErrors') {
    problems.push('case: "member"');
  }
  if (!Number.isInteger(raw.count) || Number(raw.count) < 1) problems.push('case: "count"');
  const { result } = raw;
  if (!isObject(result)) return [...problems, 'result: no object'];
  problems.push(
    ...memberProblems('result', result, ['ok', result.ok === true ? 'errors' : 'error']),
  );
  if (result.ok === true && (!Array.isArray(result.errors) || result.errors.length !== raw.count)) {
    problems.push('result: "errors" has not "count" places');
  }
  return [...problems, ...errorShapeProblems('result', result, response)];
}

export type CaseFolder = 'errors' | 'changes' | 'accountOf';
/** `error`: null, or a WireError for `answerProblems`. */
export interface ErrorCase {
  name: string;
  response: WireResponse;
  error: unknown;
}
/** `result`: for `answerProblems`. */
export interface ChangeCase {
  name: string;
  member: 'PartialErrors' | 'NestedPartialErrors';
  count: number;
  response: WireResponse;
  result: unknown;
}
export type AccountCase = { name: string; request: WireRequest } & (
  | { account: string | null }
  | { throws: true }
);

function loadCases(folder: CaseFolder, root: string): Members[] {
  const path = join(root, folder, 'cases.json');
  const cases = readFile(path);
  if (!Array.isArray(cases) || cases.length === 0) throw new Error(`${path}: no case`);
  refuseProblems(
    path,
    cases.flatMap((c, i) => caseProblems(folder, c).map((p) => `${i} ${show(c?.name)}: ${p}`)),
  );
  const names = cases.map((c) => c.name);
  refuseProblems(
    path,
    names.filter((n, i) => names.indexOf(n) !== i).map((n) => `the name ${show(n)} stands twice`),
  );
  return cases;
}

export const loadErrorCases = (root = FIXTURES): ErrorCase[] =>
  loadCases('errors', root).map((c) => ({
    name: c.name as string,
    response: responseOf(c.response as Members),
    error: c.error,
  }));

export const loadChangeCases = (root = FIXTURES): ChangeCase[] =>
  loadCases('changes', root).map((c) => ({
    ...(c as unknown as ChangeCase),
    response: responseOf(c.response as Members),
  }));

export const loadAccountCases = (root = FIXTURES): AccountCase[] =>
  loadCases('accountOf', root).map((c) => {
    const { json, body, ...rest } = c.request as Members;
    const text = Object.hasOwn(c.request as Members, 'json') ? JSON.stringify(json) : body;
    const request = { ...rest, ...(text === null ? {} : { body: text }) } as unknown as WireRequest;
    return { ...(c as unknown as AccountCase), request };
  });
