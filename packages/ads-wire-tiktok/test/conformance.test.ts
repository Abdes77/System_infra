// @vitest-environment node
// What every member of the wire must keep (KAD14, Q41.920). A step that builds a member writes its
// fixtures and its note, takes its name out of `OPEN` and changes nothing here: the form of a
// fixture is the first comment of `support.ts`. The second half runs the same checks over the toys
// of `toy/`, good ones and faulty ones, to prove that they pass and fail where they should.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { errorOf } from '../src/errors.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { WireNote } from '../src/notes.ts';
import { get, post } from '../src/request.ts';
import type {
  SendResultsInput,
  SendResultsOutput,
  WireError,
  WireErrorClass,
  WireLeadHook,
  WireOperation,
  WireRequest,
  WireResponse,
} from '../src/wire.ts';
import { OPEN } from './open.ts';
import {
  bytesOf,
  expectRequest,
  FIXTURES,
  KINDS,
  type LeadHookFixture,
  loadFixtures,
  loadLeadHookFixtures,
  type OperationFixture,
  type SignatureFixture,
} from './support.ts';
import { createToy, listToys, type ToyInput, toyHook, toyNote, toySignature } from './toy/toy.ts';

type Operation = WireOperation<unknown, unknown>;
interface OperationMember {
  name: string;
  operation: Operation;
  note: WireNote | undefined;
  fixtures: OperationFixture[];
}
interface HookMember {
  name: string;
  hook: WireLeadHook;
  note: WireNote | undefined;
  fixtures: LeadHookFixture[];
}

const DAMAGES = 2_000;
const SEED = 20_261_222;
const MAX_BODY = 262_144;
const MAX_IMAGE_BODY = 6_291_456;
const MAX_RESPONSE = 8_388_608;
const TOKEN = '{{secret:oauthAccessToken}}';
/** What the gate fills (packages/egress/src/request.ts), and every spelling near it. */
const FILLED = /\{\{secret:([^{}]*)\}\}/g;
const NEAR = /\{\{\s*secret\s*:/i;
const PAGE =
  /^https:\/\/(?:business-api\.tiktok\.com\/portal\/docs\?id=\d{16}$|ads\.tiktok\.com\/\S+$)/;

// ---------- notes and fixtures ----------

function checkNote(note: WireNote | undefined, where: string): void {
  expect(note, `${where}: no note`).toBeDefined();
  const { page, read, confirmed, note: text } = note as WireNote;
  expect(page, `${where}: page`).toMatch(PAGE);
  expect(read, `${where}: read`).toMatch(/^20\d\d-\d\d-\d\d$/);
  const day = new Date(`${read}T00:00:00Z`);
  const exists = !Number.isNaN(day.getTime()) && day.toISOString().startsWith(read);
  expect(exists, `${where}: read is no day`).toBe(true);
  expect(typeof confirmed, `${where}: confirmed`).toBe('boolean');
  expect(typeof text, `${where}: note`).toBe('string');
  if (!confirmed) expect(text.trim(), `${where}: not confirmed, and no reason`).not.toBe('');
}

function checkKinds({ name, note, fixtures }: OperationMember | HookMember): void {
  for (const kind of KINDS) {
    const count = fixtures.filter((fixture) => fixture.kind === kind).length;
    expect(count, `${name}: no ${kind} fixture`).toBeGreaterThan(0);
  }
  for (const { file, source } of fixtures) checkNote(source, `${name}/${file}: source`);
  checkNote(note, `${name}: WIRE_NOTES`);
  // Who reads only the note must learn that a shape is a guess.
  const doubts = fixtures.filter(({ source }) => !source.confirmed).map(({ file }) => file);
  const told = doubts.length === 0 || note?.confirmed === false;
  expect(told, `${name}: WIRE_NOTES says confirmed, ${doubts.join(', ')} not`).toBe(true);
}

/** So that a member which writes into its input throws. */
function freeze<T>(value: T): T {
  if (ArrayBuffer.isView(value)) return value; // bytes cannot be frozen
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) freeze(entry);
  }
  return value;
}

/** An operation against its fixtures and the rules for every request and answer. */
function checkOperation(member: OperationMember): void {
  const { name, operation, fixtures } = member;
  checkKinds(member);
  const verb = name.replace('manager.', '');
  const effect = /^(?:list|get|find|read|videoState)/.test(verb) ? 'read' : 'change';
  expect(operation.effect, `${name}: effect`).toBe(effect);

  for (const fixture of fixtures) {
    const where = `${name}/${fixture.file}`;
    const { ctx, input } = freeze(fixture);
    if (fixture.kind === 'build') {
      const request = operation.build(ctx, input);
      checkRequest(request, where);
      checkPersonalData(request, input, where);
      if (/^create/.test(verb) && !['createConversion', 'manager.createAccount'].includes(name)) {
        checkStatus(request, input, where);
        // A campaign is always made paused (design A5); the other two must follow what is asked.
        for (const status of name === 'createCampaign' ? [] : ['active', 'paused']) {
          const asked = { ...(input as object), status };
          checkStatus(operation.build(ctx, asked), asked, `${where}, ${status}`);
        }
      }
      expectRequest(request, fixture.request, `${where}: request`);
      expect(operation.build(ctx, input), `${where}: built again`).toStrictEqual(request);
      const account = wire.accountOf(request);
      expect(account, `${where}: account`).toBe(fixture.account);
      // Only discovery reads other accounts than the one it is asked for.
      const own = account === ctx.accountId || (name === 'sendResults' && account === null);
      expect(own || name === 'listAccounts', `${where}: the account of ctx`).toBe(true);
      continue;
    }
    const answer = operation.parse(ctx, input, fixture.response);
    if (fixture.kind === 'error') {
      expect(answer, `${where}: error`).toStrictEqual({ ok: false, error: fixture.error });
      expect(errorFault(fixture.error), `${where}: error`).toBeNull();
      continue;
    }
    expect(answer, `${where}: value`).toStrictEqual({ ok: true, value: fixture.value });
    const { cursor } = (input ?? {}) as { cursor?: string | null };
    const { nextCursor } = (fixture.value ?? {}) as { nextCursor?: string | null };
    if (typeof cursor === 'string' && name !== 'listLeads') {
      expect(nextCursor, `${where}: the cursor it was given`).not.toBe(cursor);
    }
    // The same answer with another code. Partly done (20001) is no success for a change and no
    // whole list for a reading; `sendResults` says it per result.
    for (const code of [20001, 40002, 50000]) {
      const response = withCode(fixture.response, code);
      if (response === null) continue;
      const read = operation.parse(ctx, input, response);
      if (name === 'sendResults' && code === 20001 && read.ok) {
        checkResults(read.value, input, `${where}: code 20001`);
        const good = (read.value as SendResultsOutput).filter(({ error }) => error === null);
        expect(good, `${where}: code 20001 read as success`).toEqual([]);
      } else {
        expect(read.ok, `${where}: code ${code} read as success`).toBe(false);
      }
    }
    if (name === 'sendResults') {
      checkResults(fixture.value, input, where);
    } else if (effect === 'change') {
      // Code 0 alone does not say that anything was changed (Q41.904, Q41.911).
      for (const body of ['{"code":0}', '{"code":0,"message":"OK","data":{}}']) {
        const read = operation.parse(ctx, input, { ...fixture.response, body: bytesOf(body) });
        expect(read.ok, `${where}: ${body} read as success`).toBe(false);
      }
    }
  }
}

/** One entry per result, in the order they were given. */
function checkResults(value: unknown, input: unknown, where: string): void {
  const { results } = input as SendResultsInput;
  const keys = (value as SendResultsOutput).map(({ key }) => key);
  expect(keys, `${where}: one entry per result`).toEqual(results.map(({ key }) => key));
}

function checkRequest(request: WireRequest, where: string): void {
  const { method, url, headers, body, secrets, maxRequestBytes, maxResponseBytes } = request;
  const { protocol, host, hash, username, password } = new URL(url);
  expect(protocol, `${where}: protocol`).toBe('https:');
  expect(wire.hosts, `${where}: host`).toContain(host);
  expect(hash + username + password, `${where}: url`).toBe('');

  const filled = [url, ...Object.values(headers)].join('\n').matchAll(FILLED);
  const used = [...new Set([...filled].map((match) => match[1]))].sort();
  expect([...secrets].sort(), `${where}: secrets are those used`).toEqual(used);
  expect(decodeURIComponent(url), `${where}: a placeholder in the url`).not.toMatch(NEAR);
  const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
  expect(text, `${where}: a placeholder in the body`).not.toMatch(NEAR);
  expect(headers['Access-Token'], `${where}: Access-Token`).toBe(TOKEN);
  const others = Object.entries(headers).filter(([name]) => name !== 'Access-Token');
  expect(others.flat().join('\n'), `${where}: a placeholder elsewhere`).not.toMatch(NEAR);

  expect(body === undefined, `${where}: a body with ${method}`).toBe(method === 'GET');
  const size = typeof body === 'string' ? bytesOf(body).length : (body?.length ?? 0);
  expect(size, `${where}: size`).toBeLessThanOrEqual(maxRequestBytes ?? MAX_BODY);
  if (maxRequestBytes !== undefined) {
    expect(where, 'only uploadImage has maxRequestBytes').toMatch(/^uploadImage\//);
    expect(maxRequestBytes, `${where}: maxRequestBytes`).toBeLessThanOrEqual(MAX_IMAGE_BODY);
  }
  expect(maxResponseBytes ?? 1, `${where}: maxResponseBytes`).toBeLessThanOrEqual(MAX_RESPONSE);
}

/** No plain e-mail in any request; of a result also no part of one and no telephone number. */
function checkPersonalData(request: WireRequest, input: unknown, where: string): void {
  const { url, body = '' } = request;
  const sent = `${decodeURIComponent(url)}\n${typeof body === 'string' ? body : new TextDecoder().decode(body)}`;
  expect(sent, `${where}: a plain e-mail`).not.toMatch(/[\w.+-]@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/i);
  const { results = [] } = (input ?? {}) as {
    results?: { email: string | null; phone: string | null }[];
  };
  for (const { email, phone } of results) {
    const name = email?.trim().split('@')[0]?.toLowerCase() ?? '';
    const digits = phone?.replace(/\D/g, '').slice(-7) ?? '';
    // A shorter one could stand in a hash by chance.
    const plain = [name, digits].filter((part) => part.length >= 5);
    for (const part of plain) {
      expect(sent.toLowerCase().includes(part), `${where}: plain personal data`).toBe(false);
    }
  }
}

/** TikTok starts what is made without a status. */
function checkStatus({ body }: WireRequest, input: unknown, where: string): void {
  const sent = JSON.parse(body as string) as { operation_status?: unknown };
  const { status } = input as { status: string };
  const asked = { active: 'ENABLE', paused: 'DISABLE' }[status];
  expect(asked, `${where}: input.status`).toBeDefined();
  expect(sent.operation_status, `${where}: operation_status`).toBe(asked);
}

/** The lead hook against its fixtures. */
function checkHook(member: HookMember): void {
  const { name, hook, fixtures } = member;
  checkKinds(member);
  const valid = fixtures.filter((fixture) => 'valid' in fixture && fixture.valid);
  expect(valid.length, `${name}: no valid signature`).toBeGreaterThan(0);
  for (const fixture of fixtures) {
    const where = `${name}/${fixture.file}`;
    if ('valid' in fixture) {
      const { headers, body, secret } = fixture;
      expect(hook.verify(freeze(headers), body, secret), `${where}: valid`).toBe(fixture.valid);
    } else {
      expect(hook.read(fixture.body), `${where}: value`).toStrictEqual(fixture.value);
    }
  }
}

// ---------- the form of an answer ----------

const CLASSES: Record<WireErrorClass, true> = {
  auth: true,
  permission: true,
  rate: true,
  quota: true,
  policy: true,
  billing: true,
  invalid: true,
  notFound: true,
  conflict: true,
  transient: true,
  unknown: true,
};

/** What is wrong with `error` as a `WireError`, or null. */
function errorFault(error: WireError): string | null {
  if (typeof error !== 'object' || error === null) return 'no error';
  const { class: cls, code, message, retryAfterMs, field, outcome } = error;
  if (Object.keys(error).length !== 6) return 'keys';
  if (!Object.hasOwn(CLASSES, cls)) return 'class';
  if (typeof code !== 'string' || code === '' || code.length > 100) return 'code';
  if (typeof message !== 'string' || message.length > 1_000) return 'message';
  if (/\p{Cc}/u.test(message)) return 'a control character in the message';
  const wait = retryAfterMs === null || (Number.isSafeInteger(retryAfterMs) && retryAfterMs >= 0);
  if (!wait) return 'retryAfterMs';
  if (field !== null && typeof field !== 'string') return 'field';
  if (outcome !== 'unknown' && outcome !== 'not_applied') return 'outcome';
  if ((cls === 'transient' || cls === 'unknown') && outcome !== 'unknown') return 'outcome';
  return null;
}

function routesFault(routes: ReturnType<WireLeadHook['read']>): string | null {
  if (routes === null) return null;
  if (!Array.isArray(routes)) return 'no list';
  for (const { routeKind, routeId, leadIds } of routes) {
    if (!['account', 'page', 'form'].includes(routeKind)) return 'routeKind';
    // TikTok's ids are digits; 0 stands for "none". An id that went through a double or an object
    // (`7.3e+18`, `[object Object]`) is none.
    if (typeof routeId !== 'string' || !/^\d+$/.test(routeId) || routeId === '0') return 'routeId';
    if (!Array.isArray(leadIds) || leadIds.length === 0) return 'leadIds';
    if (!leadIds.every((id) => typeof id === 'string' && /^\d+$/.test(id))) return 'leadIds';
  }
  return null;
}

// ---------- damage ----------

type Random = (below: number) => number;

/** Whole numbers from 0, always the same for one seed (mulberry32). */
function randomOf(seed: number): Random {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

const pick = <T>(random: Random, list: readonly T[]): T => list[random(list.length)] as T;

/** A JSON text as a tree whose numbers are still their own text. */
type Tree = { number: string } | string | boolean | null | Tree[] | Map<string, Tree>;

function treeOf(bytes: Uint8Array): Tree | undefined {
  const reviver = (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value === 'number') return { number: context?.source };
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    return new Map(Object.entries(value));
  };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return JSON.parse(text, reviver as Parameters<typeof JSON.parse>[1]) as Tree;
  } catch {
    return undefined;
  }
}

/** The tree as JSON text; its `at`th node is written as `text`. */
function write(tree: Tree, at = -1, text = '', count = { nodes: 0 }): string {
  if (count.nodes++ === at) return text;
  const next = (node: Tree) => write(node, at, text, count);
  if (Array.isArray(tree)) return `[${tree.map(next).join(',')}]`;
  if (tree instanceof Map) {
    return `{${[...tree].map(([key, node]) => `${JSON.stringify(key)}:${next(node)}`).join(',')}}`;
  }
  return typeof tree === 'object' && tree !== null ? tree.number : JSON.stringify(tree);
}

/** The response with another `code`, or null when it is not JSON with one (a file). */
function withCode(response: WireResponse, code: number): WireResponse | null {
  const tree = treeOf(response.body);
  if (!(tree instanceof Map) || !tree.has('code')) return null;
  const changed = new Map(tree).set('code', { number: String(code) });
  return { ...response, body: bytesOf(write(changed)) };
}

const SWAPS = [
  ...['null', 'true', 'false', '0', '-1', '1.5', '1e400', '20001', '7000000000000000009'],
  ...['""', '"x"', '"0"', '"\\ud83d"', '[]', '{}', '[null]', '[[]]', '{"list":null}'],
  ...['{"__proto__":null}', '{"constructor":1,"length":3}'],
];
const DEPTHS = [3, 60, 1_000, 6_000];

/** `bytes` cut, with flipped bytes, with a value of another type or nested deeply, in turn. */
function damage(bytes: Uint8Array, turn: number, random: Random): [string, Uint8Array] {
  const tree = turn % 4 < 2 ? undefined : treeOf(bytes);
  if (turn % 4 === 0) return ['cut', bytes.slice(0, random(bytes.length + 1))];
  if (tree === undefined) {
    const copy = bytes.slice();
    for (let i = random(8); i >= 0 && copy.length > 0; i--) {
      const at = random(copy.length);
      copy[at] = (copy[at] as number) ^ (1 + random(255));
    }
    return ['flipped bytes', copy];
  }
  const count = { nodes: 0 };
  write(tree, -1, '', count);
  const at = random(count.nodes);
  if (turn % 4 === 2) return ['another type', bytesOf(write(tree, at, pick(random, SWAPS)))];
  const depth = pick(random, DEPTHS);
  const [open, close] = pick(random, [
    ['[', ']'],
    ['{"data":', '}'],
    ['{"list":[', ']}'],
  ] as const);
  // One in four is never closed.
  const end = random(4) === 0 ? '' : close.repeat(depth);
  return ['deep nesting', bytesOf(write(tree, at, `${open.repeat(depth)}0${end}`))];
}

/** Runs `check` over a damaged body; what it returns or throws is a fault, told so it can be redone. */
function attempt(where: string, bytes: Uint8Array, check: () => string | null): void {
  let fault: string | null;
  try {
    fault = check();
  } catch (error) {
    fault = `throws ${error}`;
  }
  if (fault === null) return;
  const shown = new TextDecoder().decode(bytes.slice(0, 600));
  throw new Error(`${where} (seed ${SEED}): ${fault}\n${shown}`);
}

/** `parse` never throws and always gives a whole `WireAnswer`, whatever the bytes are. */
function damageOperation({ name, operation, fixtures }: OperationMember): number {
  const random = randomOf(SEED);
  const answers = freeze(fixtures).filter((fixture) => fixture.kind !== 'build');
  expect(answers.length, `${name}: nothing to damage`).toBeGreaterThan(0);
  for (let turn = 0; turn < DAMAGES; turn++) {
    const { file, ctx, input, response } = pick(random, answers);
    const [how, body] = damage(response.body, turn, random);
    const status = random(8) === 0 ? pick(random, [0, 204, 401, 404, 500, 999]) : response.status;
    attempt(`${name}/${file}, damage ${turn}, ${how}, status ${status}`, body, () => {
      const answer = operation.parse(ctx, input, { ...response, status, body });
      if (answer?.ok === true) return 'value' in answer ? null : 'no value';
      return answer?.ok === false ? errorFault(answer.error) : 'no answer';
    });
  }
  return DAMAGES;
}

/** `read` never throws; `verify` never throws and refuses every changed body, header or secret. */
function damageHook({ name, hook, fixtures }: HookMember): number {
  const random = randomOf(SEED);
  const signed = fixtures.filter((f): f is SignatureFixture => 'valid' in f && f.valid);
  expect(signed.length, `${name}: no valid signature`).toBeGreaterThan(0);
  for (const { file, body, secret } of signed) {
    expect(hook.verify({}, body, secret), `${name}/${file}: no header at all`).toBe(false);
  }
  for (let turn = 0; turn < DAMAGES; turn++) {
    const any = pick(random, fixtures);
    const [how, read] = damage(any.body, turn, random);
    attempt(`${name}/${any.file}, damage ${turn}, ${how}, read`, read, () =>
      routesFault(hook.read(read)),
    );

    const { file, headers, body, secret } = pick(random, signed);
    const where = `${name}/${file}, damage ${turn}`;
    const other = random(2) === 0 ? damage(body, turn, random)[1] : respell(body, random);
    if (!sameBytes(other, body)) {
      attempt(`${where}, another body`, other, () => refused(hook.verify(headers, other, secret)));
    }
    const key = pick(random, ['', `${secret}x`, secret.slice(1), secret.toUpperCase()]);
    if (key !== secret) {
      attempt(`${where}, another secret`, body, () => refused(hook.verify(headers, body, key)));
    }
    const signature = pick(random, signingHeaders(hook, headers, body, secret));
    const value = headers[signature] as string;
    const bad = damageText(value, random);
    if (bad !== value) {
      const changed = { ...headers, [signature]: bad };
      attempt(`${where}, ${signature}: ${bad}`, body, () =>
        refused(hook.verify(changed, body, secret)),
      );
    }
  }
  return DAMAGES;
}

/** Other bytes that a reader could take for the same notification. */
function respell(body: Uint8Array, random: Random): Uint8Array {
  const at = random(body.length + 1);
  const tree = treeOf(body);
  return pick(random, [
    new Uint8Array([...body, 0x20]),
    new Uint8Array([...body, 0x0a]),
    new Uint8Array([0xef, 0xbb, 0xbf, ...body]),
    new Uint8Array([...body.slice(0, at), 0xff, ...body.slice(at)]),
    tree === undefined ? body : bytesOf(write(tree)),
  ]);
}

const refused = (accepted: boolean) =>
  accepted === false ? null : 'a wrong signature is accepted';

/** The headers `verify` cannot do without. */
function signingHeaders(
  hook: WireLeadHook,
  headers: Readonly<Record<string, string>>,
  body: Uint8Array,
  secret: string,
): string[] {
  const names = Object.keys(headers).filter((name) => {
    const { [name]: _, ...rest } = headers;
    return !hook.verify(rest, body, secret);
  });
  expect(names.length, 'a header the signature needs').toBeGreaterThan(0);
  return names;
}

function damageText(text: string, random: Random): string {
  const at = random(text.length);
  const char = String.fromCharCode(33 + random(94));
  return pick(random, [
    text.slice(0, at),
    text.slice(0, at) + char + text.slice(at + 1),
    text.slice(0, at) + char + text.slice(at),
    text.slice(0, at) + text.slice(at + 1),
    `${text},${text}`,
    text.toUpperCase(),
  ]);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// ---------- the wire ----------

const operations = Object.entries({
  ...wire.operations,
  ...Object.fromEntries(Object.entries(wire.manager ?? {}).map(([k, v]) => [`manager.${k}`, v])),
}) as [string, Operation][];
const members = [...operations.map(([name]) => name), 'leadHook'];
const isBuilt = (name: string) => !OPEN.includes(name);

describe('the wire', () => {
  it('has 28 members, and OPEN and the fixtures name no other', () => {
    expect(new Set(members).size).toBe(28);
    for (const name of OPEN) expect(members, 'test/open.ts').toContain(name);
    const folders = existsSync(FIXTURES) ? readdirSync(FIXTURES) : [];
    for (const folder of folders) expect(members, 'test/fixtures').toContain(folder);
  });

  for (const [name, operation] of operations.filter(([name]) => isBuilt(name))) {
    const load = () => ({ name, operation, note: WIRE_NOTES[name], fixtures: loadFixtures(name) });
    it(`${name} agrees with its fixtures`, () => checkOperation(load()));
    it(`${name} reads ${DAMAGES} damaged answers without a throw (seed ${SEED})`, () => {
      expect(damageOperation(load())).toBe(DAMAGES);
    });
  }

  if (isBuilt('leadHook')) {
    const load = () => ({
      name: 'leadHook',
      hook: wire.leadHook as WireLeadHook,
      note: WIRE_NOTES.leadHook,
      fixtures: loadLeadHookFixtures(),
    });
    it('leadHook agrees with its fixtures', () => checkHook(load()));
    it(`leadHook withstands ${DAMAGES} damaged notifications (seed ${SEED})`, () => {
      expect(damageHook(load())).toBe(DAMAGES);
    });
  }

  it('prints the table of fixtures and the share KAD14', () => {
    const rows = members.map((name) => {
      const fixtures = name === 'leadHook' ? loadLeadHookFixtures() : loadFixtures(name);
      const counts = KINDS.map((kind) => fixtures.filter((f) => f.kind === kind).length);
      const whole = isBuilt(name) && !counts.includes(0) && name in WIRE_NOTES;
      return { name, counts, whole };
    });
    const built = rows.filter(({ whole }) => whole).length;
    const line = (cells: unknown[]) =>
      cells.map((cell, i) => String(cell).padEnd(i === 0 ? 24 : 8)).join('');
    const table = rows.map(({ name, counts }) =>
      line([name, ...counts, name in WIRE_NOTES ? 'yes' : 'no', isBuilt(name) ? 'built' : 'open']),
    );
    const share = ((100 * built) / members.length).toFixed(1);
    console.log(
      [
        line(['member', ...KINDS, 'note', 'state']),
        ...table,
        `damaged answers per built member: ${DAMAGES}, seed ${SEED}`,
        `KAD14 ${built}/${members.length} ${share} %`,
      ].join('\n'),
    );
    expect(built, 'every member that is not open has its fixtures and its note').toBe(
      members.filter(isBuilt).length,
    );
  });
});

// ---------- the checks themselves ----------

const TOYS = join(dirname(fileURLToPath(import.meta.url)), 'toy', 'fixtures');
const toy = (): OperationMember => ({
  name: 'createToy',
  operation: createToy as Operation,
  note: toyNote,
  fixtures: loadFixtures('createToy', TOYS),
});
const list = (): OperationMember => ({
  name: 'listToys',
  operation: listToys as Operation,
  note: toyNote,
  fixtures: loadFixtures('listToys', TOYS),
});
const hook = (changes: Partial<WireLeadHook> = {}): HookMember => ({
  name: 'leadHook',
  hook: { ...toyHook, ...changes },
  note: toyNote,
  fixtures: loadLeadHookFixtures(TOYS),
});

/** The toy with a builder that changes the request, and fixtures that agree with it. */
function toyWith(change: (request: WireRequest) => WireRequest, base = toy()): OperationMember {
  const { build } = base.operation;
  return {
    ...base,
    operation: { ...base.operation, build: (ctx, input) => change(build(ctx, input)) },
    fixtures: base.fixtures.map((f) =>
      f.kind === 'build' ? { ...f, request: change(f.request) } : f,
    ),
  };
}
const inBody = (request: WireRequest, more: object): WireRequest => ({
  ...request,
  body: JSON.stringify({ ...JSON.parse(request.body as string), ...more }),
});
const withParse = (parse: Operation['parse'], base = toy()): OperationMember => ({
  ...base,
  operation: { ...base.operation, parse },
});

describe('the checks pass', () => {
  it.each([
    ['createToy', toy],
    ['listToys', list],
  ])('%s, built as the real ones are', (_name, member) => {
    checkOperation(member());
    expect(damageOperation(member())).toBe(DAMAGES);
  });

  it('an operation whose answer is a file', () => {
    const [fixture] = list().fixtures.filter((f) => f.kind === 'answer');
    const response = { status: 200, headers: {}, body: bytesOf('lead id,name\n1,Kite\n') };
    const base = { ...list(), fixtures: [{ ...fixture, response } as OperationFixture] };
    expect(damageOperation(base)).toBe(DAMAGES);
  });

  it('a lead hook', () => {
    checkHook(hook());
    expect(damageHook(hook())).toBe(DAMAGES);
  });

  it('a list that waits, which only listLeads may do', () => {
    const waiting = list();
    for (const f of waiting.fixtures) {
      if (f.kind === 'answer') Object.assign(f, { input: { cursor: 'page:2' } });
    }
    const parse: Operation['parse'] = (ctx, input, response) => {
      const answer = listToys.parse(ctx, { cursor: null }, response);
      return answer.ok ? answer : listToys.parse(ctx, input as { cursor: null }, response);
    };
    const member = withParse(parse, waiting);
    expect(() => checkOperation(member)).toThrow('the cursor it was given');
    expect(() => checkOperation({ ...member, name: 'listLeads' })).not.toThrow();
  });
});

/** Made-up results: `output` says what the operation answers for a code and the keys it got. */
function results(output: (code: number, keys: string[]) => SendResultsOutput): OperationMember {
  const build = loadFixtures('createToy', TOYS).filter((f) => f.kind === 'build');
  const [answer] = loadFixtures('createToy', TOYS).filter((f) => f.kind === 'answer');
  const [error] = loadFixtures('createToy', TOYS).filter((f) => f.kind === 'error');
  const input = { conversionId: 'crm:1', results: [{ key: 'a' }, { key: 'b' }] };
  const response = { status: 200, headers: {}, body: bytesOf('{"code":0,"data":{}}') };
  const value = ['a', 'b'].map((key) => ({ key, error: null }));
  return {
    name: 'sendResults',
    note: toyNote,
    fixtures: [
      ...build,
      { ...answer, input, response, value } as OperationFixture,
      error as OperationFixture,
    ],
    operation: {
      effect: 'change',
      build: toy().operation.build,
      parse(ctx, given, { body, ...rest }) {
        const { code } = JSON.parse(new TextDecoder().decode(body));
        const keys = (given as SendResultsInput).results?.map(({ key }) => key);
        if (keys !== undefined && (code === 0 || code === 20001)) {
          return { ok: true, value: output(code, keys) };
        }
        return toy().operation.parse(ctx, given, { body, ...rest });
      },
    },
  };
}
const PARTLY = errorOf('20001', 'Partly done');

describe('the checks of sendResults', () => {
  const told = (code: number, key: string) => ({ key, error: code === 0 ? null : PARTLY });

  it('pass when each result has its entry and its error', () => {
    const member = results((code, keys) => keys.map((key) => told(code, key)));
    expect(() => checkOperation(member)).not.toThrow();
  });

  it.each<[string, (code: number, keys: string[]) => SendResultsOutput, string]>([
    [
      'a part answer read as sent',
      (_code, keys) => keys.map((key) => told(0, key)),
      'code 20001 read as success',
    ],
    [
      'a part answer that says it for one only',
      (code, keys) => keys.map((key, i) => told(i === 0 ? code : 0, key)),
      'code 20001 read as success',
    ],
    [
      'a part answer without an entry for each',
      (code, keys) => keys.slice(code === 0 ? 0 : 1).map((key) => told(code, key)),
      'one entry per result',
    ],
  ])('refuse %s', (_name, output, reason) => {
    expect(() => checkOperation(results(output))).toThrow(reason);
  });
});

describe('the checks refuse an operation', () => {
  const without = (kind: string) => ({
    ...toy(),
    fixtures: toy().fixtures.filter((f) => f.kind !== kind),
  });
  const source = (changes: object) => ({
    ...toy(),
    fixtures: toy().fixtures.map((f) => ({ ...f, source: { ...f.source, ...changes } })),
  });
  const otherAccount = '7000000000000000002';
  const fail = { ok: false, error: { class: 'unknown', code: 'x', message: '' } };

  it.each<[string, () => OperationMember, string]>([
    ['without a build fixture', () => without('build'), 'no build fixture'],
    ['without an answer fixture', () => without('answer'), 'no answer fixture'],
    ['without an error fixture', () => without('error'), 'no error fixture'],
    ['without any', () => ({ ...toy(), fixtures: [] }), 'no build fixture'],
    ['without a note', () => ({ ...toy(), note: undefined }), 'no note'],
    [
      'with a note that gives no reason',
      () => ({ ...toy(), note: { ...toyNote, note: '' } }),
      'no reason',
    ],
    [
      'with a note that hides what a fixture calls unconfirmed',
      () => ({ ...toy(), note: { ...toyNote, confirmed: true } }),
      'WIRE_NOTES says confirmed',
    ],
    ['with a fixture that names no page', () => source({ page: 'https://example.com/' }), 'page'],
    ['with a fixture read on no day', () => source({ read: '2026-02-30' }), 'no day'],
    [
      'with a secret in the body',
      () => toyWith((r) => inBody(r, { token: TOKEN })),
      'a placeholder in the body',
    ],
    [
      'with a secret in the url',
      () => toyWith((r) => ({ ...r, url: `${r.url}&token=${TOKEN}` }), list()),
      'a placeholder in the url',
    ],
    [
      'with a secret it does not name',
      () => toyWith((r) => ({ ...r, secrets: [] })),
      'secrets are those used',
    ],
    [
      'with a secret it does not use',
      () => toyWith((r) => ({ ...r, secrets: ['oauthAccessToken', 'developerToken'] })),
      'secrets are those used',
    ],
    [
      'without the credential',
      () => toyWith((r) => ({ ...r, headers: {}, secrets: [] })),
      'Access-Token',
    ],
    [
      'on another host',
      () => toyWith((r) => ({ ...r, url: r.url.replace('business-api', 'ads') })),
      'host',
    ],
    [
      'with a body over the limit',
      () => toyWith((r) => inBody(r, { toy_name: 'x'.repeat(MAX_BODY) })),
      'size',
    ],
    [
      'with a limit only an image may have',
      () => toyWith((r) => ({ ...r, maxRequestBytes: 300_000 })),
      'only uploadImage',
    ],
    ['with a plain e-mail', () => toyWith((r) => inBody(r, { a: 'eva@example.com' })), 'e-mail'],
    [
      'whose fixture has a wrong account',
      () => ({
        ...toy(),
        fixtures: toy().fixtures.map((f) =>
          f.kind === 'build' ? { ...f, account: otherAccount } : f,
        ),
      }),
      'account',
    ],
    [
      'whose request and fixture name another account than ctx',
      () => {
        const member = toyWith((r) => inBody(r, { advertiser_id: otherAccount }));
        for (const f of member.fixtures) if (f.kind === 'build') f.account = otherAccount;
        return member;
      },
      'the account of ctx',
    ],
    [
      'without a status',
      () => toyWith((r) => inBody(r, { operation_status: undefined })),
      'operation_status',
    ],
    [
      'with another status than asked',
      () => toyWith((r) => inBody(r, { operation_status: 'ENABLE' })),
      'operation_status',
    ],
    [
      'that always sends one status, as its only fixture has it',
      () => {
        const base = { ...toy(), name: 'createAd' };
        base.fixtures = base.fixtures.filter((f) => f.file !== 'build-active.json');
        return toyWith((r) => inBody(r, { operation_status: 'DISABLE' }), base);
      },
      'build.json, active: operation_status',
    ],
    [
      'whose request is not the fixture',
      () => {
        const member = toyWith((r) => inBody(r, { toy_name: 'Kite' }));
        return { ...member, fixtures: toy().fixtures };
      },
      'request',
    ],
    [
      'that changes its input',
      () => {
        const build: Operation['build'] = (ctx, input) => {
          (input as ToyInput).name += '!';
          return createToy.build(ctx, input as ToyInput);
        };
        return { ...toy(), operation: { ...toy().operation, build } };
      },
      'read only',
    ],
    [
      'that is a change and says read',
      () => ({ ...toy(), operation: { ...toy().operation, effect: 'read' } }),
      'effect',
    ],
    [
      'that takes a part answer for success',
      () => withParse(() => ({ ok: true, value: { id: '7300000000000000001' } })),
      'code 20001 read as success',
    ],
    [
      'that takes a part of a list for the whole',
      () => {
        const parse: Operation['parse'] = (ctx, input, response) => {
          const text = new TextDecoder().decode(response.body).replace(/20001/, '0');
          return listToys.parse(ctx, input as never, { ...response, body: bytesOf(text) });
        };
        return withParse(parse, list());
      },
      'code 20001 read as success',
    ],
    [
      'that takes code 0 alone for success',
      () => {
        const parse: Operation['parse'] = (ctx, input, response) => {
          const answer = createToy.parse(ctx, input as ToyInput, response);
          const bare = !answer.ok && answer.error.code === 'answer_incomplete';
          return bare ? { ok: true, value: { id: '' } } : answer;
        };
        return withParse(parse);
      },
      '{"code":0} read as success',
    ],
    [
      'that gives another error than its fixture',
      () => {
        const parse: Operation['parse'] = (ctx, input, response) => {
          const answer = createToy.parse(ctx, input as ToyInput, response);
          return answer.ok ? answer : { ok: false, error: { ...answer.error, class: 'auth' } };
        };
        return withParse(parse);
      },
      'error.json: error',
    ],
  ])('%s', (_name, member, reason) => {
    expect(() => checkOperation(member())).toThrow(reason);
  });

  it.each<[string, Operation['parse'], string]>([
    [
      'whose parse throws',
      (_ctx, _input, { body }) => {
        const { data } = JSON.parse(new TextDecoder().decode(body));
        return { ok: true, value: { id: String(data.toy_id) } };
      },
      'throws SyntaxError',
    ],
    [
      'whose parse throws only for a deep answer',
      (ctx, input, response) => {
        if (new TextDecoder().decode(response.body).includes('['.repeat(900)))
          throw new RangeError();
        return createToy.parse(ctx, input as ToyInput, response);
      },
      'throws RangeError',
    ],
    ['whose parse gives nothing', () => undefined as never, 'no answer'],
    ['whose errors lack parts', () => fail as never, 'keys'],
  ])('%s, over the damaged answers', (_name, parse, reason) => {
    expect(() => damageOperation(withParse(parse))).toThrow(reason);
  });

  it('with a plain name or number of a person in the results', () => {
    const results = [{ email: 'Ingrid@example.com', phone: '+46 70 123 45 67' }];
    for (const text of ['x ingrid x', '46701234567', '0701234567']) {
      const request = post('/event/track/', { data: [{ a: text }] });
      expect(() => checkPersonalData(request, { results }, 'sendResults')).toThrow(
        'plain personal',
      );
    }
    const clean = post('/event/track/', { data: [{ a: 'c0ffee' }] });
    expect(() => checkPersonalData(clean, { results }, 'sendResults')).not.toThrow();
  });
});

describe('the checks refuse a lead hook', () => {
  it.each<[string, Partial<WireLeadHook>]>([
    ['that accepts everything', { verify: () => true }],
    [
      'that compares the first half only',
      {
        verify(headers, body, secret) {
          const given = headers['x-toy-signature'] ?? '';
          const right = toySignature(body, secret);
          return given.slice(0, 32) === right.slice(0, 32) && given.length === right.length;
        },
      },
    ],
    [
      'that takes capitals too',
      {
        verify: (headers, body, secret) =>
          toyHook.verify(
            { 'x-toy-signature': (headers['x-toy-signature'] ?? '').toLowerCase() },
            body,
            secret,
          ),
      },
    ],
    [
      'that signs the body it read, not the bytes that came',
      {
        verify(headers, body, secret) {
          const text = new TextDecoder().decode(body).replaceAll('\ufffd', '');
          return toyHook.verify(headers, bytesOf(text), secret);
        },
      },
    ],
  ])('%s', (_name, changes) => {
    expect(() => damageHook(hook(changes))).toThrow(/no header at all|wrong signature is accepted/);
  });

  it('that disagrees with a fixture, or has none', () => {
    expect(() => checkHook(hook({ verify: () => true }))).toThrow('error-signature.json: valid');
    expect(() => checkHook(hook({ verify: () => false }))).toThrow('build.json: valid');
    expect(() => checkHook(hook({ read: () => null }))).toThrow('answer.json: value');
    expect(() => checkHook({ ...hook(), note: undefined })).toThrow('no note');
    for (const kind of KINDS) {
      const fixtures = hook().fixtures.filter((f) => f.kind !== kind);
      expect(() => checkHook({ ...hook(), fixtures })).toThrow(`no ${kind} fixture`);
    }
  });

  it('that throws, or gives something else than routes', () => {
    const read = (body: Uint8Array) => JSON.parse(new TextDecoder().decode(body));
    expect(() => damageHook(hook({ read }))).toThrow(/throws SyntaxError|: (?:no list|routeKind)/);
    const verify: WireLeadHook['verify'] = (headers, body, secret) => {
      if (body.length < 10) throw new Error('short');
      return toyHook.verify(headers, body, secret);
    };
    expect(() => damageHook(hook({ verify }))).toThrow('throws Error: short');
  });

  it('that gives an id which is none', () => {
    const route = { routeKind: 'account' as const, routeId: '7', leadIds: ['8'] };
    for (const routeId of ['', '0', 'undefined', '[object Object]', '7.3e+18']) {
      expect(() => damageHook(hook({ read: () => [{ ...route, routeId }] }))).toThrow(': routeId');
    }
    for (const id of ['', 'null', '7.3e+18']) {
      const read = () => [{ ...route, leadIds: ['8', id] }];
      expect(() => damageHook(hook({ read }))).toThrow(': leadIds');
    }
  });
});

describe('the loader', () => {
  const root = mkdtempSync(join(tmpdir(), 'ads-wire-tiktok-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const read = (name: string, file: string) =>
    JSON.parse(readFileSync(join(TOYS, name, file), 'utf8'));
  let folders = 0;
  /** Loads one file, given as text or value, from a folder of its own. */
  function load(file: string, content: unknown, name = 'createToy') {
    const own = join(root, String(folders++));
    mkdirSync(join(own, name), { recursive: true });
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    writeFileSync(join(own, name, file), text);
    return name === 'leadHook' ? loadLeadHookFixtures(own) : loadFixtures(name, own);
  }
  const build = read('createToy', 'build.json');
  const answer = read('createToy', 'answer.json');
  const signature = read('leadHook', 'build.json');

  it('gives nothing for a member without a folder', () => {
    expect(loadFixtures('setStatus', TOYS)).toEqual([]);
    expect(loadLeadHookFixtures(root)).toEqual([]);
  });

  it('gives the request as it is sent, and a body as text, value or bytes', () => {
    const fixture = loadFixtures('listToys', TOYS).find((f) => f.kind === 'build');
    expect(fixture?.kind === 'build' && fixture.request).toEqual(
      listToys.build(fixture?.ctx as never, { cursor: 'page:2' }),
    );
    const bodies = [{ body: { a: 1 } }, { bodyText: '{"a":1}' }, { bodyBase64: 'eyJhIjoxfQ==' }];
    for (const body of bodies) {
      const [loaded] = load('answer-1.json', { ...answer, response: { status: 200, ...body } });
      const response = loaded && 'response' in loaded ? loaded.response : undefined;
      expect(response).toEqual({ status: 200, headers: {}, body: bytesOf('{"a":1}') });
    }
  });

  it.each<[string, () => unknown, string]>([
    ['another file name', () => load('built.json', build), 'the name is'],
    ['text that is no JSON', () => load('build.json', '{'), 'JSON'],
    [
      'a key of no form',
      () => load('build.json', { ...build, acount: null }),
      'acount is not a key',
    ],
    [
      'a missing account',
      () => load('build.json', { ...build, account: undefined }),
      'lacks account',
    ],
    ['a missing source', () => load('build.json', { ...build, source: undefined }), 'lacks source'],
    [
      'half a context',
      () => load('build.json', { ...build, ctx: { ...build.ctx, now: undefined } }),
      'ctx: lacks now',
    ],
    [
      'a request with two bodies',
      () => load('build.json', { ...build, request: { ...build.request, bodyText: '{}' } }),
      'has body and bodyText',
    ],
    [
      'a request with two queries',
      () =>
        load('build.json', {
          ...build,
          request: { ...build.request, url: `${build.request.url}?a=1`, query: { b: 1 } },
        }),
      'a query in url and in query',
    ],
    [
      'an answer without a body',
      () => load('answer.json', { ...answer, response: { status: 200 } }),
      'lacks one of body',
    ],
    [
      'a header the wire never sees in capitals',
      () =>
        load('answer.json', {
          ...answer,
          response: { ...answer.response, headers: { 'X-A': '1' } },
        }),
      'X-A is not in lower case',
    ],
    [
      'an id that JSON would change',
      () => load('answer.json', '{"value":{"id":7000000000000000001}}'),
      'JSON changes the number 7000000000000000001',
    ],
    [
      'a valid signature among the errors',
      () => load('error.json', signature, 'leadHook'),
      'valid: true belongs to build*',
    ],
    [
      'an answer of the lead hook that is null',
      () =>
        load('answer.json', { source: signature.source, bodyText: '', value: null }, 'leadHook'),
      'null belongs to error*',
    ],
  ])('refuses %s', (_name, run, reason) => {
    expect(run).toThrow(reason);
  });
});

describe('two requests', () => {
  const request = post('/toy/create/', { a: '7000000000000000001', b: { c: 1, d: [2] } });
  const listed = get('/toy/get/', { a: 'x', filtering: { b: 1, c: 2 } });

  it('are the same whatever the order of keys', () => {
    expectRequest({ ...request, body: '{"b":{"d":[2],"c":1},"a":"7000000000000000001"}' }, request);
    expectRequest(get('/toy/get/', { filtering: { c: 2, b: 1 }, a: 'x' }), listed);
  });

  it.each<[string, WireRequest, WireRequest]>([
    [
      'an id as a number',
      { ...request, body: '{"a":7000000000000000001,"b":{"c":1,"d":[2]}}' },
      request,
    ],
    ['a missing key', { ...request, body: '{"a":"7000000000000000001"}' }, request],
    ['a name given twice', { ...listed, url: `${listed.url}&a=x` }, listed],
    ['another path', get('/toy/list/', { a: 'x', filtering: { b: 1, c: 2 } }), listed],
    ['another value deep in the query', get('/toy/get/', { a: 'x', filtering: { b: 1 } }), listed],
    ['one more header', { ...listed, headers: { ...listed.headers, 'x-a': '1' } }, listed],
    ['a limit for the answer', { ...listed, maxResponseBytes: 5 }, listed],
  ])('differ by %s', (_name, actual, expected) => {
    expect(() => expectRequest(actual, expected)).toThrow('request');
  });
});
