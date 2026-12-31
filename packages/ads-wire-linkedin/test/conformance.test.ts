// @vitest-environment node
// Q41.1026: every fixture against `wire`, and the rules each request must keep. No gap is left
// (KAD14): the operations of `wire` are exactly the 28, each with its fixtures and its note. All of it
// runs a second time over `linkedinAds`, LinkedIn's own operations beside the contract (Q41.1586).
import { inspect, isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { LINKEDIN_NOTES, linkedinAds, WIRE_NOTES, wire } from '../src/index.ts';
import { isUrl } from '../src/url.ts';
import type { WireError, WireOperation, WireRequest } from '../src/wire.ts';
import {
  answerFixture,
  BASE_CONTEXT,
  buildFixture,
  type FixtureFile,
  fixtureFiles,
  fixtureFolders,
} from './fixtures.ts';
import { EXTRAS, MANAGER_OPERATIONS, OPERATIONS } from './operations.ts';

/** The names of a set of operations. */
type Names = readonly string[];
const NAMES: Names = [...OPERATIONS, ...MANAGER_OPERATIONS.map((m) => `manager.${m}`)];
const DOC = 'https://learn.microsoft.com/en-us/linkedin/';
const KINDS = ['build', 'answer', 'error'] as const;

type Operation = WireOperation<unknown, unknown>;
type Holder = Readonly<Record<string, Operation | undefined>>;
interface Wire {
  operations: object;
  manager: object | null;
}

function operationOf(from: Wire, name: string): Operation | undefined {
  const manager = name.startsWith('manager.');
  const holder = (manager ? from.manager : from.operations) as Holder | null;
  return holder?.[manager ? name.slice('manager.'.length) : name];
}
const kindOf = (file: FixtureFile) =>
  KINDS.find((kind) => new RegExp(`^${kind}(-[a-z0-9-]+)?\\.json$`).test(file.name));

// ---------- the rules of a request (Q41.1007, and the limits of the contract and the gate) ----------

const PLACEHOLDER = /\{\{secret:([A-Za-z]+)\}\}/g;
const REFUSED = ['host', 'connection', 'transfer-encoding', 'upgrade', 'te'];

function requestProblems(request: WireRequest): string[] {
  const { url, headers, body, secrets } = request;
  const bad: string[] = [];
  const need = (ok: boolean, problem: string) => ok || bad.push(problem);

  // Read from the text: `URL` drops port 443, an empty user and an empty fragment.
  const host = /^https:\/\/([^/?#]*)\/[\x21-\x7e]*$/.exec(url)?.[1] ?? '';
  need(wire.hosts.includes(host), `address: not https on a host of wire.hosts: ${url}`);
  need(!url.includes('#'), 'address: has a fragment');

  for (const name of Object.keys(headers)) {
    need(!REFUSED.includes(name.toLowerCase()), `header ${name}: refused by the gate`);
  }
  const { 'X-RestLi-Method': _method, ...always } = headers;
  const Authorization = 'Bearer {{secret:oauthAccessToken}}';
  if (host === 'api.linkedin.com') {
    // `pathname` too: it has the dots resolved.
    const inRest = url.startsWith(`https://${host}/rest/`) && isUrl(url);
    need(inRest && new URL(url).pathname.startsWith('/rest/'), 'address: path outside /rest/');
    const wanted = {
      Authorization,
      'LinkedIn-Version': wire.apiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    };
    need(isDeepStrictEqual(always, wanted), `headers of api.linkedin.com: ${inspect(headers)}`);
  } else {
    const wanted = { Authorization, 'Content-Type': headers['Content-Type'] };
    const exact = isDeepStrictEqual({ ...headers }, wanted) && !!wanted['Content-Type'];
    need(exact, `headers of ${host}: ${inspect(headers)}`);
  }

  const bytes = Buffer.from(body ?? '');
  const most = request.maxRequestBytes ?? 262_144;
  need(bytes.length <= most && most <= 6_291_456, `body: ${bytes.length} bytes, at most ${most}`);
  need((request.maxResponseBytes ?? 0) <= 8_388_608, 'maxResponseBytes: over 8 388 608');
  need(!bytes.includes('{{secret:'), 'body: has a placeholder');
  const open = [url, ...Object.values(headers)].join('\n');
  const used = [...new Set([...open.matchAll(PLACEHOLDER)].map((m) => m[1]))].sort();
  need(isDeepStrictEqual([...secrets].sort(), used), `secrets: ${secrets}, but used: ${used}`);
  need(!open.replace(PLACEHOLDER, '').includes('{{secret:'), 'secrets: a broken placeholder');
  return bad;
}

// ---------- the form of a fixture ----------

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isDay = (x: unknown) =>
  typeof x === 'string' && x.length === 10 && new Date(x).toJSON()?.startsWith(x) === true;

/** `members`: all that must be there; `more`: what may be. */
function membersProblems(at: string, x: unknown, members: string, more = ''): string[] {
  if (!isRecord(x)) return [`${at}: missing or not an object`];
  const must = members.split(' ').filter(Boolean);
  const may = [...must, ...more.split(' ')];
  return [
    ...must.filter((m) => !Object.hasOwn(x, m)).map((m) => `${at}: member ${m} is missing`),
    ...Object.keys(x)
      .filter((m) => !may.includes(m))
      .map((m) => `${at}: member ${m} is not known`),
  ];
}

/** Numbers `JSON.parse` may have changed before a test sees them. */
function lossy(x: unknown, fractions: boolean): boolean {
  if (typeof x === 'number') return !Number.isSafeInteger(x) && (fractions || Number.isInteger(x));
  return typeof x === 'object' && x !== null && Object.values(x).some((v) => lossy(v, fractions));
}

function formProblems(file: FixtureFile, names: Names): string[] {
  const kind = kindOf(file);
  if (!names.includes(file.operation)) return [`${file.operation} is not an operation`];
  if (!kind) return [`${file.name} is not a build, answer or error file`];
  const f: unknown = JSON.parse(file.text);
  const parts = kind === 'build' ? 'request' : 'response expected';
  const bad = membersProblems('fixture', f, `page read confirmed note ctx input ${parts}`);
  if (!isRecord(f)) return bad;
  const need = (ok: boolean, problem: string) => ok || bad.push(problem);
  need(typeof f.page === 'string' && f.page.startsWith(DOC), "page: not one of the vendor's");
  need(isDay(f.read), 'read: not a day');
  need(typeof f.confirmed === 'boolean', 'confirmed: not true or false');
  need(typeof f.note === 'string' && (f.confirmed === true || f.note !== ''), 'note: missing');
  bad.push(...membersProblems('ctx', f.ctx, '', Object.keys(BASE_CONTEXT).join(' ')));
  need(!lossy(f.input, false), 'input: a number that JSON.parse rounds');
  if (kind === 'build') {
    const more = 'body maxRequestBytes maxResponseBytes';
    bad.push(...membersProblems('request', f.request, 'method url headers secrets', more));
    need(!lossy(f.request, false), 'request: a number that JSON.parse rounds');
    return bad;
  }
  bad.push(...membersProblems('response', f.response, 'status headers', 'body bodyText'));
  const response = isRecord(f.response) ? f.response : {};
  const lower = Object.keys(response.headers ?? {}).every((h) => h === h.toLowerCase());
  need(lower, 'response: a header name is not in lower case');
  need(!('body' in response && 'bodyText' in response), 'response: both body and bodyText');
  need(!lossy(response.body, true), 'response: a number in body that needs bodyText');
  const ok = kind === 'answer';
  bad.push(...membersProblems('expected', f.expected, ok ? 'ok value' : 'ok error'));
  if (!isRecord(f.expected)) return bad;
  need(f.expected.ok === ok, `expected: ok is not ${ok}`);
  const error = 'class code message retryAfterMs field outcome';
  if (!ok) bad.push(...membersProblems('error', f.expected.error, error));
  return bad;
}

// ---------- a fixture against the wire ----------

/** JSON bodies as values, bytes as bytes; a member that is undefined is not there. */
function comparable(request: WireRequest): object {
  const { body, ...rest } = Object.fromEntries(
    Object.entries(request).filter(([, value]) => value !== undefined),
  );
  if (body === undefined) return rest;
  if (typeof body === 'string') return { ...rest, json: JSON.parse(body) };
  return { ...rest, bytes: Buffer.from(body as Uint8Array).toString('hex') };
}

const difference = (what: string, got: unknown, wanted: unknown): string[] => {
  const show = (x: unknown) => inspect(x, { depth: null, maxStringLength: 2_000 });
  return isDeepStrictEqual(got, wanted) ? [] : [`${what}\n${show(got)}\nexpected\n${show(wanted)}`];
};

function runProblems(file: FixtureFile, operation: Operation | undefined): string[] {
  if (kindOf(file) === 'build') {
    const { ctx, input, request } = buildFixture(file);
    const bad = requestProblems(request);
    if (!operation) return bad;
    const built = operation.build(ctx, input);
    const different = difference('build gave', comparable(built), comparable(request));
    return [...bad, ...requestProblems(built).map((p) => `built: ${p}`), ...different];
  }
  const { ctx, input, response, expected } = answerFixture(file);
  if (!operation) return [];
  return difference('parse gave', operation.parse(ctx, input, response), expected);
}

/** Everything wrong with one file; an exception is a problem too. */
function problemsOf(file: FixtureFile, from: Wire, names: Names): string[] {
  try {
    const bad = formProblems(file, names);
    return bad.length > 0 ? bad : runProblems(file, operationOf(from, file.operation));
  } catch (error) {
    return [`threw ${inspect(error)}`];
  }
}

// ---------- the table ----------

/** `title`: what the last line counts. */
function coverage(files: readonly FixtureFile[], from: Wire, names: Names, title: string): string {
  let complete = 0;
  const rows = names.map((name) => {
    const own = files.filter((f) => f.operation === name);
    const counts = KINDS.map((kind) => own.filter((f) => kindOf(f) === kind).length);
    const open = own.filter((f) => JSON.parse(f.text).confirmed !== true).length;
    const code = operationOf(from, name) !== undefined;
    if (code && counts.every((n) => n > 0)) complete += 1;
    const confirmed = own.length === 0 ? '-' : open === 0 ? 'yes' : `no (${open})`;
    return [name, ...counts.map((n) => (n === 0 ? 'missing' : `${n}`)), confirmed, code];
  });
  const head = ['operation', ...KINDS, 'confirmed', 'code'];
  const line = (cells: readonly unknown[]) =>
    cells
      .map((c) => (c === true ? 'yes' : c === false ? 'no' : `${c}`))
      .map((c, i) => c.padEnd(i === 0 ? 24 : 10))
      .join('')
      .trimEnd();
  return [...[head, ...rows].map(line), `${title} ${complete} of ${names.length}`].join('\n');
}

type Notes = Readonly<Record<string, unknown>>;

/** A set of operations that must have no gap. */
interface Suite {
  title: string;
  names: Names;
  /** What has a note: the operations, and the hook of the contract. */
  noted: Names;
  from: Wire;
  notes: Notes;
}
const CONTRACT: Suite = {
  title: 'KAD14',
  names: NAMES,
  noted: [...NAMES, 'leadHook'],
  from: wire,
  notes: WIRE_NOTES,
};
const BESIDE: Suite = {
  title: 'KAD14 extras',
  names: EXTRAS,
  noted: EXTRAS,
  from: { operations: linkedinAds, manager: null },
  notes: LINKEDIN_NOTES,
};
const SUITES = [CONTRACT, BESIDE] as const;

/** One line for whatever is missing, or there and unknown: code, a fixture, or a part of a note. */
function gaps(
  files: readonly FixtureFile[],
  from: Wire,
  notes: Notes,
  { names, noted }: Pick<Suite, 'names' | 'noted'>,
): string[] {
  const there = [
    ...Object.keys(from.operations),
    ...Object.keys(from.manager ?? {}).map((name) => `manager.${name}`),
  ];
  const bad = [
    ...there
      .filter((name) => !names.includes(name))
      .map((name) => `${name}: not one of the ${names.length}`),
    ...Object.keys(notes)
      .filter((name) => !noted.includes(name))
      .map((name) => `${name}: a note of nothing`),
  ];
  for (const name of names) {
    if (!operationOf(from, name)) bad.push(`${name}: no code`);
    const kinds = files.filter((f) => f.operation === name).map(kindOf);
    for (const kind of KINDS) if (!kinds.includes(kind)) bad.push(`${name}: no ${kind} fixture`);
  }
  for (const name of noted) {
    const note = notes[name];
    const problems = membersProblems(name, note, 'page read confirmed note');
    bad.push(...problems);
    if (!isRecord(note) || problems.length > 0) continue;
    if (typeof note.page !== 'string' || !note.page.startsWith(DOC)) bad.push(`${name}: no page`);
    if (!isDay(note.read)) bad.push(`${name}: no day`);
    if (typeof note.confirmed !== 'boolean') bad.push(`${name}: not said whether confirmed`);
    if (typeof note.note !== 'string' || note.note.trim() === '') bad.push(`${name}: no note`);
  }
  return bad;
}

// ---------- the fixtures of the package ----------

const folders = fixtureFolders();
const filesOf = (names: Names) =>
  folders.filter((name) => names.includes(name)).flatMap(fixtureFiles);

describe('the fixtures', () => {
  it('lie in folders with the name of an operation', () => {
    const names = SUITES.flatMap((suite) => suite.names);
    expect(folders.filter((name) => !names.includes(name))).toEqual([]);
  });

  const cases = SUITES.flatMap(({ from, names }) =>
    filesOf(names).map((f) => [`${f.operation}/${f.name}`, f, from, names] as const),
  );
  it.each(cases)('%s', (_, file, from, names) => {
    expect(problemsOf(file, from, names).join('\n')).toBe('');
  });

  it('leave no gap: 28 operations with code, fixtures and notes, and the note of the hook', () => {
    const files = filesOf(NAMES);
    const table = coverage(files, wire, NAMES, 'KAD14');
    console.log(`\n${table}\n`);
    expect(gaps(files, wire, WIRE_NOTES, CONTRACT)).toEqual([]);
    expect(table).toMatch(/^KAD14 28 of 28$/m);
  });

  it('leave no gap beside the contract: 7 operations with code, fixtures and notes', () => {
    const { title, names, from, notes } = BESIDE;
    const files = filesOf(names);
    const table = coverage(files, from, names, title);
    console.log(`\n${table}\n`);
    expect(gaps(files, from, notes, BESIDE)).toEqual([]);
    expect(table).toMatch(/^KAD14 extras 7 of 7$/m);
  });
});

// ---------- the harness bites ----------

type Json = Record<string, unknown>;
interface Sample {
  file: FixtureFile;
  json: Json;
}
const sample = (operation: string, kind: string, parts: Json): Sample => {
  const json = { page: DOC, read: '2026-12-22', confirmed: true, note: '', ctx: {}, ...parts };
  return { json, file: { operation, name: `${kind}.json`, text: JSON.stringify(json) } };
};
/** The file with `change` laid over its member `part`, or over the whole. */
const vary = ({ file, json }: Sample, change: Json, part?: string): FixtureFile => {
  const changed = part ? { [part]: { ...(json[part] as Json), ...change } } : change;
  return { ...file, text: JSON.stringify({ ...json, ...changed }) };
};

const Authorization = 'Bearer {{secret:oauthAccessToken}}';
const PLAIN = { 'LinkedIn-Version': '202611', 'X-Restli-Protocol-Version': '2.0.0' };
const POST = { Authorization, ...PLAIN, 'Content-Type': 'application/json' };
const PUT = { Authorization, 'Content-Type': 'image/png' };
const API = 'https://api.linkedin.com/rest/adAccounts/1';
const UPLOAD = 'https://www.linkedin.com/dms-uploads/a/0?ut=b';
const secrets: WireRequest['secrets'] = ['oauthAccessToken'];

const post = sample('createAd', 'build', {
  input: { name: 'a' },
  request: { method: 'POST', url: API, headers: POST, body: { name: 'a', n: 1 }, secrets },
});
const put = sample('uploadImage', 'build-png', {
  input: { bytes: { $base64: 'AAH/' } },
  request: { method: 'PUT', url: UPLOAD, headers: PUT, body: { $base64: 'AAH/' }, secrets },
});
const answer = sample('manager.findAccounts', 'answer', {
  input: {},
  response: { status: 200, headers: {}, bodyText: '{"id":6755260984438374400}' },
  expected: { ok: true, value: { id: '6755260984438374400', currency: 'USD' } },
});

const error: WireError = {
  class: 'unknown',
  code: 'unreadable',
  message: '',
  retryAfterMs: null,
  field: null,
  outcome: 'unknown',
};
const failed = sample('manager.findAccounts', 'error', {
  input: {},
  response: { status: 500, headers: {} },
  expected: { ok: false, error },
});

const toy: Operation = {
  effect: 'change',
  build: (_, input) => {
    const { name, bytes } = input as { name: string; bytes?: Uint8Array };
    if (bytes) return { method: 'PUT', url: UPLOAD, headers: PUT, body: bytes, secrets };
    const body = `{ "n": 1, "name": ${JSON.stringify(name)} }`;
    return { method: 'POST', url: API, headers: POST, body, secrets, maxResponseBytes: undefined };
  },
  parse: (ctx, _, { status, body }) => {
    if (status !== 200) return { ok: false, error };
    const id = /\d+/.exec(new TextDecoder().decode(body))?.[0];
    return { ok: true, value: { id, currency: ctx.currency } };
  },
};
const toys: Wire = {
  operations: { createAd: toy, uploadImage: toy, setBid: toy },
  manager: { findAccounts: toy },
};

/** The sample as one of another operation. */
const as = (operation: string, { file, json }: Sample): Sample => ({
  json,
  file: { ...file, operation },
});
/** What the planted faults need of a set: samples under its names, and toys for its code. */
interface Planted {
  suite: Suite;
  post: Sample;
  put: Sample;
  answer: Sample;
  failed: Sample;
  toys: Wire;
  /** A name of the set, and the toys without its code. */
  spare: string;
  bare: Wire;
  /** The table of the good fixtures. */
  rows: readonly RegExp[];
}
const PLANTED: readonly Planted[] = [
  {
    suite: CONTRACT,
    ...{ post, put, answer, failed, toys, spare: 'listLeads', bare: toys },
    rows: [
      /^manager\.findAccounts +1 +1 +1 +yes +yes$/m,
      /^listLeads +missing +1 +missing +yes +no$/m,
      /^setBid +missing +missing +missing +- +yes$/m,
      /^KAD14 1 of 28$/m,
    ],
  },
  {
    suite: BESIDE,
    post: as('setRun', post),
    put: as('setGroupTotal', put),
    answer: as('readState', answer),
    failed: as('readState', failed),
    toys: { operations: { readState: toy, setRun: toy, setGroupTotal: toy }, manager: null },
    spare: 'setGroupTotal',
    bare: { operations: { readState: toy, setRun: toy }, manager: null },
    rows: [
      /^readState +1 +1 +1 +yes +yes$/m,
      /^setRun +1 +missing +missing +yes +yes$/m,
      /^setGroupTotal +1 +1 +missing +yes +no$/m,
      /^deleteDraft +missing +missing +missing +- +no$/m,
      /^pageNames +missing +missing +missing +- +no$/m,
      /^KAD14 extras 1 of 7$/m,
    ],
  },
];

describe.each(PLANTED)('the harness over $suite.title', (planted) => {
  const { post, put, answer, failed, toys, spare, bare, rows, suite } = planted;
  const { names, noted } = suite;

  it('passes good fixtures: JSON in another order, bytes, raw text, a manager operation', () => {
    const good = [post, put, answer, failed].map((s) => s.file);
    good.push({ ...post.file, operation: answer.file.operation });
    good.push({ ...answer.file, operation: spare });
    expect(good.flatMap((f) => problemsOf(f, bare, names))).toEqual([]);
    const table = coverage(good, bare, names, suite.title);
    for (const row of rows) expect(table).toMatch(row);
  });

  const wrong = { ok: true, value: { id: '6755260984438374401', currency: 'USD' } };
  const rounded = { status: 200, headers: {}, body: { id: 2 ** 60 } };
  it.each<[string, FixtureFile, RegExp]>([
    ['a wrong value', vary(answer, { expected: wrong }), /^parse gave/],
    ['a wrong error', vary(failed, { error: { ...error, code: '1' } }, 'expected'), /^parse gave/],
    ['a wrong context', vary(answer, { currency: 'JPY' }, 'ctx'), /^parse gave/],
    ['a wrong body', vary(post, { input: { name: 'b' } }), /^build gave/],
    ['a wrong byte', vary(put, { body: { $base64: 'AAH+' } }, 'request'), /^build gave/],
    ['bytes for JSON', vary(post, { body: { $base64: 'AAH/' } }, 'request'), /^build gave/],
    ['text that is not base64', vary(put, { body: { $base64: 'A' } }, 'request'), /^threw/],
    ['an unknown folder', { ...post.file, operation: 'getEverything' }, /is not an operation/],
    ['an unknown file', { ...post.file, name: 'case.json' }, /is not a build/],
    ['an unknown member', vary(post, { expcted: 1 }), /expcted is not known/],
    ['an unknown context', vary(post, { zone: 1 }, 'ctx'), /zone is not known/],
    ['a page of another site', vary(post, { page: 'https://example.com/' }), /^page/],
    ['a day that does not exist', vary(post, { read: '2026-02-30' }), /^read/],
    ['no note', vary(post, { confirmed: false }), /^note/],
    ['a rounded number in the input', vary(post, { n: 2 ** 60 }, 'input'), /^input/],
    ['a rounded id', vary(answer, { response: rounded }), /bodyText/],
    ['an error that is ok', { ...answer.file, name: 'error.json' }, /error is missing/],
    ['a header in capitals', vary(answer, { headers: { 'X-Id': '1' } }, 'response'), /lower case/],
  ])('finds %s', (_, bad, problem) => {
    expect(problemsOf(bad, toys, names).join('\n')).toMatch(problem);
  });

  it.each([post, answer])('finds each missing member, $file.name', (good) => {
    for (const member of Object.keys(good.json)) {
      const found = problemsOf(vary(good, { [member]: undefined }), toys, names);
      expect(found).toContain(`fixture: member ${member} is missing`);
    }
  });

  it('finds each gap', () => {
    const without = (holder: object, name: string) =>
      Object.fromEntries(Object.entries(holder).filter(([key]) => key !== name));
    const { operations, manager } = suite.from;
    const all = { operations, manager };
    const files = filesOf(names);
    const found = (change: { files?: FixtureFile[]; from?: Wire; notes?: Notes }) =>
      gaps(change.files ?? files, change.from ?? all, change.notes ?? suite.notes, suite);
    expect(found({})).toEqual([]);

    for (const name of names) {
      for (const kind of KINDS) {
        const left = files.filter((f) => f.operation !== name || kindOf(f) !== kind);
        expect(found({ files: left })).toEqual([`${name}: no ${kind} fixture`]);
      }
      const short = name.replace('manager.', '');
      const from =
        short === name
          ? { operations: without(operations, name), manager }
          : { operations, manager: without(manager ?? {}, short) };
      expect(found({ from })).toEqual([`${name}: no code`]);
    }
    const managed = names.filter((name) => name.startsWith('manager.'));
    expect(managed).toHaveLength(suite === CONTRACT ? MANAGER_OPERATIONS.length : 0);
    expect(found({ from: { operations, manager: null } })).toHaveLength(managed.length);
    expect(found({ from: { operations: { ...operations, getLead: toy }, manager } })).toEqual([
      `getLead: not one of the ${names.length}`,
    ]);

    for (const name of noted) {
      expect(found({ notes: without(suite.notes, name) })).toHaveLength(1);
      const note = suite.notes[name] as Json;
      const wrong: [string, unknown][] = [
        ['page', 'https://example.com/'],
        ['read', '2026-02-30'],
        ['confirmed', 'yes'],
        ['note', ' '],
      ];
      for (const [member, value] of wrong) {
        for (const x of [value, undefined]) {
          const notes = { ...suite.notes, [name]: { ...note, [member]: x } };
          expect(found({ notes }), `${name}.${member}`).toHaveLength(1);
        }
        const notes = { ...suite.notes, [name]: without(note, member) };
        expect(found({ notes })).toEqual([`${name}: member ${member} is missing`]);
      }
    }
    expect(found({ notes: { ...suite.notes, getLead: WIRE_NOTES.leadHook } })).toHaveLength(1);
  });

  const at = (url: string): [Sample, Json] => [post, { url }];
  const api = (headers: Json): [Sample, Json] => [post, { headers: { ...POST, ...headers } }];
  const www = (headers: Json): [Sample, Json] => [put, { headers: { ...PUT, ...headers } }];
  const X_METHOD = 'X-RestLi-Method';
  it.each<[string, [Sample, Json], RegExp]>([
    ['http', at(API.replace('https', 'http')), /^address: not https/],
    ['another host', at('https://example.com/rest/a'), /^address: not https/],
    ['a user', at('https://a@api.linkedin.com/rest/a'), /^address: not https/],
    ['a port', at('https://api.linkedin.com:443/rest/a'), /^address: not https/],
    ['a blank', at(`${API}?a=b c`), /^address: not https/],
    ['a fragment', at(`${API}#`), /fragment/],
    ['another path', at('https://api.linkedin.com/v2/a'), /outside \/rest\//],
    ['a path with dots', at('https://api.linkedin.com/rest/../v2/a'), /outside \/rest\//],
    ['a refused header', api({ 'Transfer-Encoding': 'chunked' }), /refused by the gate/],
    ['no version', api({ 'LinkedIn-Version': undefined }), /^headers of api/],
    ['a wrong version', api({ 'LinkedIn-Version': '202610' }), /^headers of api/],
    ['a wrong protocol', api({ 'X-Restli-Protocol-Version': '1.0.0' }), /^headers of api/],
    ['a wrong token', api({ Authorization: '{{secret:oauthAccessToken}}' }), /^headers of api/],
    ['an unknown header', api({ 'X-Other': '1' }), /^headers of api/],
    ['a body without its type', api({ 'Content-Type': undefined }), /^headers of api/],
    ['a type without a body', [post, { body: undefined }], /^headers of api/],
    ['a version at the upload', www(PLAIN), /^headers of www/],
    ['no type at the upload', www({ 'Content-Type': undefined }), /^headers of www/],
    ['a method at the upload', www({ [X_METHOD]: 'FINDER' }), /^headers of www/],
    ['a long body', [post, { body: 'a'.repeat(262_143) }], /^body: 262145 bytes/],
    ['a long limit', [put, { maxRequestBytes: 6_291_457 }], /^body: 3 bytes/],
    ['a long answer', [post, { maxResponseBytes: 8_388_609 }], /^maxResponseBytes/],
    ['a secret in the body', [post, { body: '{{secret:clientId}}' }], /^body: has a placeholder/],
    ['a secret not named', [post, { secrets: [] }], /^secrets/],
    ['a secret not used', [post, { secrets: [...secrets, 'clientId'] }], /^secrets/],
    ['a broken placeholder', at(`${API}?a={{secret:`), /broken placeholder/],
  ])('refuses a request with %s, also without code', (_, [good, change], problem) => {
    const bad = { ...vary(good, change, 'request'), operation: spare };
    expect(problemsOf(bad, bare, names).join('\n')).toMatch(problem);
  });

  it('takes the method of Rest.li, and holds the rules for what `build` gives too', () => {
    const finder = vary(post, { headers: { ...POST, [X_METHOD]: 'FINDER' } }, 'request');
    expect(problemsOf(finder, { operations: {}, manager: null }, names)).toEqual([]);
    const build = () => ({ ...buildFixture(post.file).request, url: 'x' });
    const from = { operations: { [post.file.operation]: { ...toy, build } }, manager: null };
    expect(problemsOf(post.file, from, names).join('\n')).toMatch(/^built: address/);
  });
});
