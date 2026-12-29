// The connector and the source `jobber`, attacked (TIMPVJS08): by someone with a Jobber account and
// names, notes, ids and cursors of their own choosing, by a saved state changed by hand, and by a
// vendor whose answers are wrong. The describes J1 to J16 are the rows of the step's report; what
// another Jobber test shows already is named there and not written again here. What the runner does
// for every source is in harden.test.ts.
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createConnection,
  readConnection,
  readOAuthStatus,
} from '../../../src/connectors/index.ts';
import { openTokens, storeTokens } from '../../../src/connectors/oauth/store.ts';
import { ConnectorInputError } from '../../../src/connectors/registry.ts';
import {
  jobber as connector,
  JOBBER_DOCUMENTS,
  JOBBER_HOST,
} from '../../../src/connectors/types/jobber.ts';
import {
  askSource,
  type CallOutcome,
  getIntakeSource,
  joinFields,
  type Outcome,
  openSource,
  type PageQuery,
  type ReadState,
  readPage,
  readSlice,
  type SliceResult,
  type SourceContext,
  type SourceField,
  type SourceNotice,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import {
  cellsOf,
  customFieldsOf,
  standardFields,
} from '../../../src/intake/sources/jobber-fields.ts';
import { seedTenant } from '../../../src/testing.ts';
import { foundIn } from '../../connectors/needles.ts';
import { gid, type JobberWorld, jobberFake, jobberWorld } from './fakes/jobber.ts';
import {
  type Drive,
  type DriveOptions,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

vi.setConfig({ testTimeout: 60_000 });

const found = getIntakeSource('jobber');
if (found === undefined) throw new Error('the source jobber is not registered');
const jobber = found;

const OBJECTS = jobberFake.objects.map(({ key }) => key);
const LINES = 'quote_lines';
const NOTES = 'client_notes';
const client = (n: number) => gid('Client', n);
const PLACEHOLDER = '{{secret:oauthAccessToken}}';

let s: StartedSource;
let world: JobberWorld;
let logged: string[] = [];
beforeAll(prepareKit, 60_000);
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A signed-in connection of the kit for every test of the describe. */
function throughTheGate(): void {
  beforeEach(async () => {
    s = await startSource(jobber, jobberFake);
    world = s.world as JobberWorld;
  });
  afterEach(() => s.close());
}

// ---------- the connector and the source without the gate ----------

const operationOf = (key: string) => {
  const one = connector.operations.find((o) => o.key === key);
  if (one === undefined) throw new Error(`no operation ${key}`);
  return one;
};
const VIEW = { host: JOBBER_HOST, settings: {} };
const build = (operation: string, input: JsonObject) => operationOf(operation).build(VIEW, input);

interface Sent {
  query: string;
  variables: JsonObject;
}
const sentIn = (req: Pick<RecordedRequest, 'body'>): Sent => JSON.parse(req.body);

const JSON_TYPE = { 'content-type': 'application/json' };
const says = (body: Json, status = 200): TestReply => ({
  status,
  headers: JSON_TYPE,
  body: JSON.stringify(body),
});
/** A page of the list a request asks for, under the name the document gives it. */
function listSays(
  req: Pick<RecordedRequest, 'body'>,
  nodes: Json[],
  next: string | null = null,
  totalCount: Json = nodes.length,
): TestReply {
  const root = /\) \{ (\w+)[:(]/.exec(sentIn(req).query)?.[1] ?? '';
  const pageInfo = { hasNextPage: next !== null, endCursor: next };
  return says({ data: { [root]: { nodes, totalCount, pageInfo } } });
}

type Answers = (req: RecordedRequest) => TestReply;
const TOKENS: ReadonlySet<string> = new Set(['t']);
const ofWorld =
  (one: JobberWorld): Answers =>
  (req) =>
    one.answer(req, TOKENS);

/** What the source is given, with the connector's own code and no gate, token or database. */
function deskOf(answers: Answers) {
  const calls: { operation: string; sent: Sent }[] = [];
  const outcomes: CallOutcome[] = [];
  const ctx: SourceContext = {
    connector: 'jobber',
    now: new Date(),
    async call(operation, input) {
      const { body = '', headers } = build(operation, input);
      const sent = JSON.parse(body as string) as Sent;
      calls.push({ operation, sent });
      const reply = answers({
        method: 'POST',
        path: '/api/graphql',
        url: '/api/graphql',
        query: {},
        headers: { ...headers, authorization: 'Bearer t' },
        body: body as string,
      });
      if ('hang' in reply) throw new Error('a hang needs the gate');
      const { status } = reply;
      const outcome = ((): CallOutcome => {
        if (status >= 400) return { ok: false, code: 'refused', status };
        const value = operationOf(operation).read({
          status,
          headers: reply.headers ?? {},
          body: Buffer.from(reply.body ?? ''),
          ms: 0,
          call: { method: 'POST', host: JOBBER_HOST, path: '/api/graphql' },
        } as never);
        return 'error' in value
          ? { ok: false, code: value.error as never, status }
          : { ok: true, value };
      })();
      outcomes.push(outcome);
      return outcome;
    },
  };
  return { ctx, calls, outcomes };
}

const PARAMS = { params: {} };
const fieldsAt = async (ctx: SourceContext, object: string) => {
  const pages = [];
  let cursor: string | null = null;
  do {
    const answer: Awaited<ReturnType<typeof jobber.fields>> = await jobber.fields(ctx, {
      object,
      cursor,
      ...PARAMS,
    });
    if (!answer.ok) throw new Error(`fields: ${answer.code}`);
    pages.push(answer.value);
    ({ cursor } = answer.value);
  } while (cursor !== null);
  return joinFields(pages).fields;
};
/** The saved fields of each object, as the unchanged Jobber gives them. */
const FIELDS = new Map<string, SourceField[]>();
beforeAll(async () => {
  for (const object of OBJECTS) {
    FIELDS.set(object, await fieldsAt(deskOf(ofWorld(jobberWorld())).ctx, object));
  }
});
const savedFields = (object: string): SourceField[] => FIELDS.get(object) as SourceField[];

function usersOf(ctx: SourceContext, cursor: string | null) {
  if (jobber.users === undefined) throw new Error('the source has no users');
  return jobber.users(ctx, { cursor, ...PARAMS });
}

interface Asking {
  size?: number;
  since?: string | null;
  cursor?: string | null;
}
const ask = (
  ctx: SourceContext,
  object: string,
  { size = 50, since = null, cursor }: Asking = {},
) =>
  jobber.read(ctx, {
    object,
    fields: savedFields(object),
    ...PARAMS,
    size,
    since: since === null ? null : { at: since },
    cursor: cursor ?? null,
  });

/** A read to its end or its code, page by page; `between` runs after each page. */
async function readWith(
  ctx: SourceContext,
  object: string,
  asking: Asking = {},
  between: (pages: number) => void = () => {},
  most = 400,
) {
  const pages: SourcePage[] = [];
  let cursor: string | null = null;
  do {
    const answer: Outcome<SourcePage> = await ask(ctx, object, { ...asking, cursor });
    if (!answer.ok) return { pages, code: answer.code };
    pages.push(answer.value);
    ({ cursor } = answer.value);
    if (cursor !== null) between(pages.length);
    if (pages.length > most) throw new Error(`${object} does not end`);
  } while (cursor !== null);
  return { pages, code: null };
}
const idsOf = (pages: readonly SourcePage[]) => pages.flatMap(({ ids }) => ids);
const noticesOf = (pages: readonly { notices?: SourceNotice[] }[]) =>
  pages.flatMap(({ notices = [] }) => notices);
const codesOf = (notices: readonly SourceNotice[]) => new Set(notices.map(({ code }) => code));
/** What the notices say of rows that may be missing. */
const lost = (notices: readonly SourceNotice[]) =>
  notices.filter(({ code }) => /^rows_/.test(code)).map(({ code, count }) => [code, count]);

// ---------- through the gate ----------

const sized = (size: number, more: Partial<ReadState> = {}): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
  ...more,
});
async function read(object: string, options: DriveOptions = {}): Promise<Drive> {
  const d = await s.drive(object, options);
  expect(d.end.state).toBe('done');
  return d;
}
const pageAt = async (object: string, q: Asking = {}) =>
  s.page(await s.open(), {
    object,
    fields: savedFields(object),
    cursor: q.cursor ?? null,
    size: q.size ?? 50,
    since: q.since === undefined || q.since === null ? null : { at: q.since },
  });
async function goodPage(object: string, q: Asking = {}): Promise<SourcePage> {
  const answer = await pageAt(object, q);
  if (!answer.ok) throw new Error(`${object}: ${answer.code}`);
  return answer.value.page;
}
const question = async (
  what: 'fields' | 'users',
  cursor: string | null = null,
  object = 'jobs',
) => {
  const q: PageQuery & { object: string } = { cursor, object, ...PARAMS };
  return askSource(await s.open(), what, q);
};
/** Reads by slices with a limit of rows of its own; how it ended and how many calls it took. */
async function limited(object: string, rows: number, state: ReadState | null = null) {
  const open = await s.open();
  const from = s.handed.length;
  let read = state;
  for (let runs = 0; runs < 200; runs += 1) {
    const answer: SliceResult = await readSlice(
      open,
      { object, fields: savedFields(object), ...PARAMS, since: null, state: read },
      { clock: s.clock, onPage: async () => {}, limits: { rows } },
    );
    if (answer.state !== 'again') return { answer, calls: s.handed.length - from };
    read = answer.read;
    s.clock.advance(answer.afterSeconds * 1_000);
  }
  throw new Error(`${object} does not end`);
}
/** Changes the JSON of Jobber's own answers. */
const changing =
  // biome-ignore lint/suspicious/noExplicitAny: an answer is changed as it comes
    (change: (body: any, sent: Sent) => void): Fault =>
    async (req, real) => {
      const reply = await real();
      if ('hang' in reply || typeof reply.body !== 'string') return reply;
      const body = JSON.parse(reply.body);
      change(body, sentIn(req));
      return { ...reply, body: JSON.stringify(body) };
    };
const isRest = ({ query }: Sent) => query.startsWith('query ($id: EncodedId!');

/** Tokens of the test's own on the connection, as a person's sign-in stores them. */
const signInWith = (accessToken: string, refreshToken: string, of: StartedSource = s) =>
  storeTokens(of.db, of.actor, {
    connectionId: of.connectionId,
    flow: 'code',
    tokens: {
      accessToken,
      refreshToken,
      expiresAt: new Date(Date.now() + 7_200_000),
      scopes: [],
    },
    kind: 'connect',
  });

// ---------- J1 ----------

describe('J1', () => {
  throughTheGate();

  /** Every way to ask, and the names each operation takes. */
  const SAMPLES = Object.entries(jobberFake.inputs).flatMap(([operation, some]) =>
    some.map((input): [string, JsonObject] => [
      operation,
      operation.endsWith('_account') ? {} : input,
    ]),
  );
  const NAMES = ['list', 'object', 'kind', 'first', 'cursor', 'id', 'updated_since'];
  const FLAGS = ['newest_first', 'ids_only'];

  /** What a build gives, or the error it throws. */
  const tried = (operation: string, input: JsonObject) => {
    try {
      return build(operation, input);
    } catch (error) {
      expect(error).toBeInstanceOf(ConnectorInputError);
      return null;
    }
  };

  it('no input changes the host, the path, a header or the text of a document', () => {
    const values: Json[] = [
      ...['../../admin', '//foreign.example.test', '@foreign.example.test/', '?x=1#'],
      ...['x\r\nx-sent-by: attacker', '$after', '$since', '"}) { id } }', '") mutation {'],
      ...['clients', 'jobs', 'quote_lines', 'TEXT', 'team', '__proto__', 'constructor'],
      ...['2026-03-02T10:29:59Z', '\\u0022', 'a'.repeat(3_000), PLACEHOLDER, 1, 100, 0.5, 1e308],
      ...[true, false, null, [], {}, ['clients'], { query: 'x' }],
    ];
    const strange = ['url', 'host', 'path', 'headers', 'method', 'policy', '__proto__'];
    let taken = 0;
    for (const [operation, sample] of SAMPLES) {
      for (const name of [...NAMES, ...FLAGS, ...strange]) {
        for (const value of values) {
          const input: JsonObject = { ...sample };
          // As `JSON.parse` does, so that `__proto__` is a name like any other.
          Object.defineProperty(input, name, { value, enumerable: true, configurable: true });
          const built = tried(operation, input);
          if (built === null) continue;
          taken += 1;
          const { body, ...rest } = built;
          expect(rest).toEqual({
            method: 'POST',
            url: 'https://api.getjobber.com/api/graphql',
            headers: {
              authorization: `Bearer ${PLACEHOLDER}`,
              'x-jobber-graphql-version': '2026-09-25',
              'content-type': 'application/json',
            },
            policy: { timeoutMs: 10_000, maxResponseBytes: 4_194_304 },
          });
          const sent = JSON.parse(body as string) as Sent;
          expect(Object.keys(sent)).toEqual(['query', 'variables']);
          expect(JOBBER_DOCUMENTS.has(sent.query)).toBe(true);
          // The one text of ours that is filled in stands in the header, never in the body.
          expect(body).not.toContain('{{secret:');
        }
      }
    }
    expect(taken).toBeGreaterThan(500);
  });

  it('the names of a GraphQL request are no inputs, at any operation', async () => {
    for (const [operation, sample] of SAMPLES) {
      for (const name of ['query', 'variables', 'operationName', 'extensions']) {
        for (const value of ['mutation { x }', { first: 1 }, 1] as Json[]) {
          expect(tried(operation, { ...sample, [name]: value }), `${operation} ${name}`).toBeNull();
        }
      }
    }
    expect(s.handed).toEqual([]);
  });

  it('the placeholder of the token is taken in no input and from no answer', async () => {
    for (const [operation, sample] of SAMPLES) {
      for (const name of [...NAMES, ...FLAGS]) {
        for (const value of [PLACEHOLDER, `a${PLACEHOLDER}`, PLACEHOLDER.replace('{{', '{')]) {
          expect(tried(operation, { ...sample, [name]: value }), `${operation} ${name}`).toBeNull();
        }
      }
    }
    // Given by Jobber as an id: a row keeps it as text, and a parent with more is not asked for.
    s.fault = (req) => listSays(req, [{ id: PLACEHOLDER, title: PLACEHOLDER }]);
    const row = await goodPage('visits');
    expect([row.ids, row.table.rows[0]?.[1]]).toEqual([[PLACEHOLDER], PLACEHOLDER]);
    const goingOn = { nodes: [], totalCount: 11, pageInfo: { hasNextPage: true, endCursor: 'c' } };
    s.fault = (req) => listSays(req, [{ id: PLACEHOLDER, notes: goingOn }]);
    expect(await pageAt(NOTES)).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = (req) => listSays(req, [{ id: 'a' }], PLACEHOLDER, 9);
    expect(await pageAt('visits')).toEqual({ ok: false, code: 'bad_answer' });
    expect(s.handed).toHaveLength(3);
    for (const { body, url } of s.requests) {
      expect(body).not.toContain(s.planted.oauthAccessToken);
      expect([body.includes('{{secret:'), url]).toEqual([false, '/api/graphql']);
    }
  });

  it('a redirect is not followed, wherever it leads', async () => {
    const body = JSON.stringify({ data: { account: { id: 'a', name: 'b' } } });
    for (const status of [301, 302, 303, 307, 308]) {
      for (const location of ['/api/other', 'https://foreign.example.test/api/graphql']) {
        const from = s.requests.length;
        const handed = s.handed.length;
        s.fault = () => ({ status, headers: { ...JSON_TYPE, location }, body });
        const open = await s.open();
        expect(await askSource(open, 'account', {})).toEqual({ ok: false, code: 'bad_answer' });
        expect(await pageAt('visits')).toEqual({ ok: false, code: 'bad_answer' });
        expect(s.requests.slice(from).map(({ path }) => path)).toEqual([
          '/api/graphql',
          '/api/graphql',
        ]);
        expect(s.handed.length - handed).toBe(2);
      }
    }
  });
});

// ---------- J2 ----------

describe('J2', () => {
  throughTheGate();
  const EXPIRED = { ok: false, code: 'cursor_expired' };

  it('a cursor of parents changed by hand is refused without a call', async () => {
    const place = JSON.parse((await goodPage(NOTES)).cursor as string);
    const [first] = place.more as [string, string, number, number][];
    if (first === undefined) throw new Error('nobody waits');
    const [id, next, total, seen] = first;
    const from = s.handed.length;
    const more = (one: Json) => ({ ...place, more: [one] });
    const wrong: [string, unknown][] = [
      ['10,000 parents', { ...place, more: Array(10_000).fill(first) }],
      ['101 parents', { ...place, more: Array(101).fill(first) }],
      ['an id with a line of its own', more(['a") { id } }', next, total, seen])],
      ['an id that is the token', more([PLACEHOLDER, next, total, seen])],
      ['an id of 501 characters', more(['a'.repeat(501), next, total, seen])],
      ['an id that is an object', more([{ id }, next, total, seen])],
      ['a fifth member', more([id, next, total, seen, 1])],
      ['no list', { ...place, more: { 0: first, length: 1 } }],
      ...[-1, 1e300, 2 ** 53, 0.5, '11', null, [11]].flatMap((bad): [string, unknown][] => [
        [`total ${bad}`, { ...place, total: bad }],
        [`seen ${bad}`, { ...place, seen: bad }],
        [`the total of a parent ${bad}`, more([id, next, bad as Json, seen])],
        [`the count of a parent ${bad}`, more([id, next, total, bad as Json])],
      ]),
    ];
    for (const [what, one] of wrong) {
      expect(await pageAt(NOTES, { cursor: JSON.stringify(one) }), what).toEqual(EXPIRED);
    }
    expect(s.handed).toHaveLength(from);
  });

  it('a cursor of a list, of users or of fields changed by hand is refused without a call', async () => {
    const page = await goodPage('clients');
    const asked = await question('users');
    // The first page of a kind that goes on.
    for (let n = 1; n < 60; n += 1) world.addField('jobs');
    const fields = await question('fields');
    if (!asked.ok || !fields.ok) throw new Error('no first page');
    const from = s.handed.length;
    const written: [string | null, (cursor: string) => Promise<unknown>][] = [
      [page.cursor, (cursor) => pageAt('clients', { cursor })],
      [asked.value.cursor, (cursor) => question('users', cursor)],
      [fields.value.cursor, (cursor) => question('fields', cursor)],
    ];
    for (const [cursor, again] of written) {
      const place = JSON.parse(cursor as string) as JsonObject;
      expect(Object.keys(place)).toEqual(expect.arrayContaining(['next', 'total', 'seen']));
      const wrong = ['total', 'seen'].flatMap((name): JsonObject[] =>
        [-1, 1e300, 2 ** 53, 0.5, '50', null, [50]].map((value) => ({ ...place, [name]: value })),
      );
      // One member taken out: the others do not go together without it.
      for (const name of ['next', 'total', 'seen', 'last']) {
        if (!Object.hasOwn(place, name)) continue;
        const { [name]: _, ...others } = place;
        wrong.push(others);
      }
      if (Object.hasOwn(place, 'last')) wrong.push({ ...place, seen: 0 });
      for (const one of wrong) {
        const text = JSON.stringify(one);
        expect(await again(text), text).toEqual(EXPIRED);
      }
    }
    expect(s.handed).toHaveLength(from);
  });

  it('names of the prototype in a cursor, and the cursors of other sources, are refused', async () => {
    const written: Record<string, string> = {};
    for (const object of ['clients', NOTES]) {
      written[object] = (await goodPage(object)).cursor as string;
    }
    const asked = await question('users');
    const fields = await question('fields');
    if (!asked.ok || !fields.ok) throw new Error('no first page');
    const from = s.handed.length;
    const own = [
      ...Object.entries(written).map(([object, cursor]) => ({
        cursor,
        ask: (text: string) => pageAt(object, { cursor: text }),
      })),
      { cursor: asked.value.cursor as string, ask: (text: string) => question('users', text) },
      { cursor: fields.value.cursor as string, ask: (text: string) => question('fields', text) },
    ];
    for (const one of own) {
      for (const name of ['__proto__', 'constructor', 'toString', 'then']) {
        for (const value of ['{"list":"clients"}', '1', 'null']) {
          const text = one.cursor.replace(/^\{/, `{"${name}":${value},`);
          expect(Object.hasOwn(JSON.parse(text), name)).toBe(true);
          expect(await one.ask(text), text).toEqual(EXPIRED);
        }
      }
      for (const text of [
        // Those of Pipedrive, and what other sources may write.
        ...['{"part":"persons","at":{"cursor":"abc"}}', '{"part":"leads","at":{"start":50}}'],
        ...['{"cursor":"abc"}', '{"offset":50}', '50', '"abc"', 'null', '[]', '{}'],
        `[${one.cursor}]`,
        '['.repeat(60_000),
      ]) {
        expect(await one.ask(text), text.slice(0, 60)).toEqual(EXPIRED);
      }
      // The members of a cursor handed down by its prototype are no members of it.
      const inherited = `{"__proto__":${one.cursor}}`;
      expect(await one.ask(inherited)).toEqual(EXPIRED);
    }
    expect(s.handed).toHaveLength(from);
  });

  it('a foreign id in the queue is asked under the same token and gives that parent only', async () => {
    const place = JSON.parse((await goodPage(NOTES)).cursor as string);
    const with_ = (id: string) => JSON.stringify({ ...place, more: [[id, null, null, 0]] });
    for (const [id, ids] of [
      [client(131), 2],
      [gid('Quote', 1), 0],
      ['nobody', 0],
    ] as const) {
      const got = await goodPage(NOTES, { cursor: with_(id) });
      expect(got.ids).toHaveLength(ids);
      expect(noticesOf([got])).toEqual(
        ids > 0 ? [] : [{ code: 'parent_gone', object: NOTES, count: 1 }],
      );
      const sent = sentIn(s.requests.at(-1) as RecordedRequest);
      expect(sent.variables).toEqual({ id, first: 10 });
    }
  });

  it('another account signed in after page 1 is named by `account`', async () => {
    const [access, refresh] = ['at-other-account-0123456789', 'rt-other-account-0123456789'];
    const id = gid('Account', 2);
    const other = jobberWorld({ id, name: 'Sydkaj Service AB' });
    s.fault = (req, real) =>
      req.headers.authorization === `Bearer ${access}`
        ? other.answer(req, new Set([access]))
        : real();
    const account = async () => askSource(await s.open(), 'account', {});
    expect(await account()).toEqual({
      ok: true,
      value: { id: gid('Account', 1), label: 'Nordkaj Service AB' },
    });
    const { cursor } = await goodPage('clients');
    await signInWith(access, refresh);
    expect(await account()).toEqual({ ok: true, value: { id, label: 'Sydkaj Service AB' } });
    // What the old cursor gives now is Jobber's to say, and is not expected here (Q40.339).
    const old = await pageAt('clients', { cursor });
    expect(sentIn(s.requests.at(-1) as RecordedRequest).variables.after).toBeDefined();
    expect(typeof old.ok).toBe('boolean');
    expect(s.requests.at(-1)?.headers.authorization).toBe(`Bearer ${access}`);
  });

  it('no cursor holds a name or a text of the customer', async () => {
    const NEEDLE = 'Kvarnholmen';
    const texts = new Set(jobberFake.freeText);
    const marked = (value: unknown, key = ''): unknown => {
      if (Array.isArray(value)) return value.map((item) => marked(item, key));
      if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, marked(v, k)]));
      }
      return typeof value === 'string' && texts.has(key) ? `${NEEDLE} ${value}` : value;
    };
    const answers = ofWorld(jobberWorld());
    const { ctx } = deskOf((req) => {
      const reply = answers(req) as { body: string };
      return { status: 200, body: JSON.stringify(marked(JSON.parse(reply.body))) };
    });
    const cursors: string[] = [];
    let cells = '';
    for (const object of OBJECTS) {
      const { pages, code } = await readWith(ctx, object, { size: 7 });
      expect(code).toBeNull();
      cells += JSON.stringify(pages.map(({ table }) => table.rows));
      cursors.push(...pages.map(({ cursor }) => cursor ?? ''));
      let at: string | null = null;
      do {
        const page: Awaited<ReturnType<typeof jobber.fields>> = await jobber.fields(ctx, {
          object,
          cursor: at,
          ...PARAMS,
        });
        if (!page.ok) throw new Error(page.code);
        at = page.value.cursor;
        cursors.push(at ?? '');
      } while (at !== null);
    }
    let at: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof usersOf>> = await usersOf(ctx, at);
      if (!page.ok) throw new Error(page.code);
      at = page.value.cursor;
      cursors.push(at ?? '');
    } while (at !== null);
    expect(cells).toContain(NEEDLE);
    expect(cursors.length).toBeGreaterThan(150);
    expect(cursors.filter((cursor) => cursor.includes(NEEDLE))).toEqual([]);
  });
});

// ---------- J4 ----------

/** What stands in the place of a member; `undefined` leaves it out. */
const DEEP_30 = JSON.parse(`${'['.repeat(30)}${']'.repeat(30)}`) as Json;
const WRONG: (Json | undefined)[] = [
  ...[undefined, null, 7, -1, 0.5, 1e308, true, '', 'text', '\u0000', '|', '__proto__'],
  ...[[], [[]], [null], ['a', 7], {}, { a: 1 }, { nodes: 'x' }, { nodes: [7] }, DEEP_30],
];

/** Every place of a member in a value: of a list only its first entry. */
function placesIn(value: Json, path: (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value)) {
    const [first] = value;
    return first === undefined ? [] : [[...path, 0], ...placesIn(first, [...path, 0])];
  }
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) => [
    [...path, key],
    ...placesIn(inner as Json, [...path, key]),
  ]);
}
/** A copy with another value at a place. */
function put(value: Json, [key, ...rest]: (string | number)[], other: Json | undefined): Json {
  const copy = (Array.isArray(value) ? [...value] : { ...(value as JsonObject) }) as JsonObject;
  const name = String(key);
  if (rest.length > 0) copy[name] = put(copy[name] as Json, rest, other);
  else if (other === undefined) delete copy[name];
  else copy[name] = other;
  return Array.isArray(value) ? Object.values(copy) : copy;
}
/** A page as the runner takes it, else what is wrong with it. */
function faultOf(object: string, page: SourcePage): string | null {
  const { table, ids, changedAt, cursor, waitMs, notices = [] } = page;
  const wide = savedFields(object).length;
  if (table.name !== object || table.columns.length !== wide) return 'the table';
  if (table.rows.length !== ids.length || changedAt.length !== ids.length) return 'the rows';
  if (table.rows.some((row) => row.length !== wide)) return 'the width';
  const isCell = (cell: unknown) => cell === null || (typeof cell === 'string' && cell !== '');
  if (!table.rows.flat().every(isCell)) return 'a cell';
  if (ids.some((id) => typeof id !== 'string' || id === '')) return 'an id';
  if (cursor !== null && (cursor === '' || cursor.length > 65_536)) return 'the cursor';
  if (waitMs !== undefined && !(waitMs >= 0 && waitMs <= 86_400_000)) return 'the wait';
  for (const { code, count, column } of notices) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(code)) return 'a code';
    if (!Number.isSafeInteger(count) || count < 1) return `the count of ${code}`;
    if (column !== undefined && !table.columns.includes(column)) return 'a column';
  }
  return null;
}

/** Members of an account, a user or a field that are not of the kind the runner takes. */
function oddIn(answer: JsonObject): string[] {
  const text = (value: unknown) => typeof value === 'string';
  const textOrNull = (value: unknown) => value === null || text(value);
  const kinds: Record<string, (value: unknown) => boolean> = {
    ...{ key: text, column: text, name: text, email: textOrNull },
    ...{ label: textOrNull, id: textOrNull, active: (value) => typeof value === 'boolean' },
    role: (value) => [null, 'owner', 'admin'].includes(value as string | null),
  };
  const one = (item: JsonObject) =>
    Object.entries(item).flatMap(([name, value]) => (kinds[name]?.(value) === false ? [name] : []));
  return Array.isArray(answer.items) ? (answer.items as JsonObject[]).flatMap(one) : one(answer);
}

describe('J4', () => {
  /** The answer to the first page of an object, with one or two rows. */
  async function answerTo(object: string): Promise<Json> {
    let body: Json = null;
    const answers = ofWorld(jobberWorld());
    const { ctx } = deskOf((req) => {
      const reply = answers(req) as { body: string };
      body = JSON.parse(reply.body);
      return { status: 200, body: reply.body };
    });
    await ask(ctx, object, { size: 1 });
    return body;
  }

  it.each(OBJECTS)('no wrong value at any member of a page of %s throws', async (object) => {
    const good = await answerTo(object);
    const places = placesIn(good);
    expect(places.length).toBeGreaterThan(15);
    const codes = new Set<string>();
    let pages = 0;
    for (const place of places) {
      for (const value of WRONG) {
        const what = `${place.join('.')} = ${JSON.stringify(value)?.slice(0, 40)}`;
        const body = JSON.stringify(put(good, place, value));
        const answer = await ask(deskOf(() => ({ status: 200, body })).ctx, object, { size: 1 });
        if (answer.ok) {
          pages += 1;
          expect(faultOf(object, answer.value), what).toBeNull();
        } else codes.add(answer.code);
      }
    }
    expect(pages).toBeGreaterThan(50);
    // Errors that are no list, or one of another shape, among them.
    expect([...codes].filter((code) => code !== 'bad_answer' && code !== 'refused')).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('no wrong value in an answer to a question, or to one parent, throws', async () => {
    const pageInfo = { hasNextPage: true, endCursor: 'c2' };
    const list = (...nodes: Json[]) => ({ nodes, totalCount: 9, pageInfo });
    const row = { id: 'a', name: 'b', unit: 'm', dropdownOptions: ['x'] };
    const user = {
      id: 'a',
      name: { first: 'b', last: 'c', full: 'b c' },
      email: { raw: 'e' },
      phone: { raw: 'p' },
      status: 'ACTIVATED',
      isAccountOwner: true,
      isAccountAdmin: false,
    };
    const rest = JSON.stringify({
      ...{ list: NOTES, next: 'c1', total: 163, seen: 50, last: client(50), since: null },
      more: [[client(3), 'c0', 11, 10]],
    });
    const going = { kind: 'DROPDOWN', next: 'c1', total: 9, seen: 1, pages: 5 };
    const fields = (object: string) => (ctx: SourceContext) =>
      jobber.fields(ctx, { object, cursor: JSON.stringify({ object, ...going }), ...PARAMS });
    const asks: [Json, (ctx: SourceContext) => Promise<Outcome<unknown>>][] = [
      [{ data: { account: { id: 'a', name: 'b' } } }, (ctx) => jobber.account(ctx)],
      [{ data: { customFieldConfigurations: list(row) } }, fields('jobs')],
      [{ data: { customFieldConfigurations: list(row) } }, fields('users')],
      [{ data: { users: list(user) } }, (ctx) => usersOf(ctx, null)],
      [
        { data: { client: { notes: list({ id: 'n', message: 'm', createdAt: 'x' }) } } },
        (ctx) => ask(ctx, NOTES, { cursor: rest }),
      ],
    ];
    for (const [good, asked] of asks) {
      expect((await asked(deskOf(() => says(good)).ctx)).ok).toBe(true);
      for (const place of placesIn(good)) {
        for (const value of WRONG) {
          const answer = await asked(deskOf(() => says(put(good, place, value))).ctx);
          const what = `${place.join('.')} = ${JSON.stringify(value)?.slice(0, 40)}`;
          // A sum that is not that of the page before begins the question anew.
          const codes = place.at(-1) === 'totalCount' ? ['cursor_expired'] : [];
          if (!answer.ok) expect(['bad_answer', ...codes], what).toContain(answer.code);
          else expect(oddIn(answer.value as JsonObject), what).toEqual([]);
        }
      }
    }
  });
});

describe('J4', () => {
  throughTheGate();

  /** Every user in both lists, as if Jobber did not filter; `status` changes what a row says. */
  const unfiltered = async (status?: (old: string) => Json | undefined) => {
    const rows: JsonObject[] = [];
    const answers = ofWorld(jobberWorld());
    const { ctx } = deskOf((req) => {
      const reply = answers(req) as { body: string };
      rows.push(...JSON.parse(reply.body).data.users.nodes);
      return reply as TestReply;
    });
    await readWith(ctx, 'users');
    expect(rows).toHaveLength(75);
    const all = rows.map((row): JsonObject => {
      const { status: old, ...others } = row;
      const said = status === undefined ? old : status(old as string);
      return said === undefined ? others : { ...others, status: said };
    });
    s.fault = (req) => {
      const from = Number(String(sentIn(req).variables.after ?? 'c0').slice(1));
      const next = from + 50 < all.length ? `c${from + 50}` : null;
      return listSays(req, all.slice(from, from + 50), next, all.length);
    };
    return (await s.all('users')).flatMap(({ items }) => items);
  };

  it('a user’s own state decides when Jobber does not filter the lists', async () => {
    const users = await unfiltered();
    expect(users).toHaveLength(150);
    for (const { id, active } of users) {
      const want = jobberFake.users?.find((user) => user.id === id)?.active;
      expect([id, active]).toEqual([id, want]);
    }
  });

  it.each<[string, Json | undefined]>([
    ['missing', undefined],
    ['null', null],
    ['of a third kind', 'PENDING'],
    ['in small letters', 'activated'],
    ['a list', ['DEACTIVATED']],
    ['a name of the prototype', '__proto__'],
  ])('a state %s leaves it to the list the user came in', async (_what, status) => {
    const users = await unfiltered(() => status);
    expect(users.map(({ active }) => active)).toEqual([
      ...Array(75).fill(true),
      ...Array(75).fill(false),
    ]);
  });
});

// ---------- J5 ----------

describe('J5', () => {
  throughTheGate();
  const TURNS: [string, (n: number) => string][] = [
    ['new cursors for ever', (n) => `c${n}`],
    ['two cursors in turn', (n) => `c${n % 2}`],
  ];

  it.each(TURNS)('%s with rows end at the runner’s limit of rows', async (_what, nextOf) => {
    let n = 0;
    s.fault = (req) => {
      n += 1;
      return listSays(req, [{ id: `v${n % 7}` }], nextOf(n), 1_000_000);
    };
    const { answer, calls } = await limited('visits', 40);
    // One row a call: the 41st is not handed on. At 250,000 rows that is as many calls.
    expect(answer).toMatchObject({ state: 'stopped', code: 'too_many_rows', read: { rows: 40 } });
    expect(calls).toBe(41);
  });

  it.each(TURNS)(
    '%s in the list of one parent end too, with and without rows',
    async (_what, to) => {
      for (const rows of [true, false]) {
        let n = 0;
        s.fault = async (req, real) => {
          const { variables } = sentIn(req);
          if (!isRest(sentIn(req))) return real();
          n += 1;
          const nodes = rows ? [{ id: `n${n}` }] : [];
          const pageInfo = { hasNextPage: true, endCursor: to(n) };
          const notes = { nodes, totalCount: 1_000_000, pageInfo };
          return says({ data: { client: { id: variables.id as string, notes } } });
        };
        const { cursor } = await goodPage(NOTES);
        const state = sized(50, { cursor, rows: 31, emptyPages: 5_990 });
        const { answer, calls } = await limited(NOTES, 60, state);
        // Rows: 31 and 29 more. None: the 6,001st page in a row without one.
        expect(answer).toMatchObject({
          state: 'stopped',
          code: rows ? 'too_many_rows' : 'bad_answer',
        });
        expect(calls).toBe(rows ? 30 : 11);
      }
    },
  );

  it('a list that grows by what was read of it ends at the limit of rows', async () => {
    const quote = gid('Quote', 45);
    const { cursor } = await goodPage(LINES, {
      cursor: JSON.stringify({ list: LINES, seen: 0, bare: true, since: null }),
      size: 1,
    });
    const place = JSON.parse(cursor as string);
    const more = [[quote, null, null, 0]];
    s.fault = async (_req, real) => {
      world.addLines(quote, 20);
      return real();
    };
    const state = sized(50, { cursor: JSON.stringify({ ...place, more }) });
    const { answer, calls } = await limited(LINES, 200, state);
    expect(answer).toMatchObject({ state: 'stopped', code: 'too_many_rows', read: { rows: 200 } });
    expect(calls).toBe(11);
  });
});

// ---------- J6 ----------

describe('J6', () => {
  /** The list of the fake a change is made in, for each object. */
  const LIST_OF: Record<string, string> = { [LINES]: 'quotes', [NOTES]: 'clients' };
  const EARLY = '2020-01-01T00:00:00Z';
  /** Every kind of read, and a size that gives it a few pages. */
  const READS: [string, Asking][] = [
    ['clients', { size: 40 }],
    ['clients', { size: 40, since: EARLY }],
    ['requests', { size: 30, since: EARLY }],
    ['quotes', { size: 20, since: EARLY }],
    ['invoices', { size: 30 }],
    ['properties', { size: 30 }],
    ['visits', { size: 30 }],
    ['jobs', { size: 40 }],
    ['jobs', { size: 20, since: '2026-03-06T12:00:00Z' }],
    ['users', { size: 20 }],
    [LINES, { size: 50 }],
    [NOTES, { size: 50 }],
  ];
  /** Every quote with a line and every client with a note, so that none is passed over unseen. */
  const made = (object: string, shift: boolean): JobberWorld => {
    const w = jobberWorld();
    if (shift) w.shift();
    const parents = (list: string) =>
      jobberFake.objects.find(({ key }) => key === list)?.rows ?? [];
    if (object === LINES) for (const { id } of parents('quotes')) w.addLines(id, 1);
    if (object === NOTES) for (const { id } of parents('clients')) w.setNotes(id, ['one', 'two']);
    return w;
  };
  type Change = (w: JobberWorld, list: string, ids: string[]) => void;
  const at = (ids: string[], part: number) => ids[Math.floor(ids.length * part)] as string;
  const CHANGES: Record<string, Change> = {
    'a row goes that was read': (w, list, ids) => w.deleteRow(list, at(ids, 0)),
    'a row goes that was not read': (w, list, ids) => w.deleteRow(list, at(ids, 0.99)),
    'a row goes in the middle': (w, list, ids) => w.deleteRow(list, at(ids, 0.5)),
    'a row joins in front': (w, list) => w.insertRow(list, 'first'),
    'a row joins behind': (w, list) => w.insertRow(list, 'last'),
    'a row changes that was read': (w, list, ids) => touch(w, list, at(ids, 0)),
    'a row changes that was not read': (w, list, ids) => touch(w, list, at(ids, 0.99)),
  };
  /** The objects that carry no time of change have nothing to touch. */
  function touch(w: JobberWorld, list: string, id: string): void {
    if (['clients', 'requests', 'quotes', 'jobs', 'invoices'].includes(list)) {
      w.touch(list, id, '2026-03-20T08:00:00Z');
    }
  }
  const idsIn = async (w: JobberWorld, object: string, asking: Asking) =>
    new Set(idsOf((await readWith(deskOf(ofWorld(w)).ctx, object, asking)).pages));

  it.each(READS)('no row of %s that stays is missed without a notice (%j)', async (object, q) => {
    const list = LIST_OF[object] ?? object;
    const parents = jobberFake.objects.find(({ key }) => key === list)?.rows.map(({ id }) => id);
    const before = await idsIn(made(object, false), object, q);
    const { pages: whole } = await readWith(deskOf(ofWorld(made(object, false))).ctx, object, q);
    expect(whole.length).toBeGreaterThan(2);
    let passedOver = 0;
    for (const [what, change] of Object.entries(CHANGES)) {
      for (const shift of [false, true]) {
        for (let gap = 1; gap < whole.length; gap += 1) {
          const w = made(object, shift);
          const d = await readWith(deskOf(ofWorld(w)).ctx, object, q, (pages) => {
            if (pages === gap) change(w, list, parents ?? []);
          });
          const after = await idsIn(w, object, q);
          const got = new Set(idsOf(d.pages));
          const missed = [...before].filter((id) => after.has(id) && !got.has(id));
          const say = `${what}, after page ${gap}, shift ${shift}`;
          expect(d.code, say).toBeNull();
          // A job that changes moves to the front and comes with the next read of changes.
          const moved = q.since !== undefined && object === 'jobs' && what.includes('changes');
          if (!shift && !moved) expect(missed, say).toEqual([]);
          if (missed.length === 0) continue;
          passedOver += 1;
          if (!moved) expect(lost(noticesOf(d.pages)).length, say).toBeGreaterThan(0);
        }
      }
    }
    expect(passedOver).toBeGreaterThan(0);
  });

  it('one that joins and one that goes: two gaps give a notice, one gap none (known limit)', async () => {
    const run = async (gaps: [number, number], pick: string) => {
      const w = jobberWorld();
      w.shift();
      const { pages } = await readWith(deskOf(ofWorld(w)).ctx, 'clients', {}, (n) => {
        if (n === gaps[0]) w.insertRow('clients', 'last');
        if (n === gaps[1]) w.deleteRow('clients', pick);
      });
      return { got: new Set(idsOf(pages)), notices: lost(noticesOf(pages)) };
    };
    const two = await run([1, 2], client(40));
    expect([two.got.has(client(101)), two.notices]).toEqual([false, [['rows_fewer', 1]]]);
    const one = await run([1, 1], client(40));
    expect([one.got.has(client(51)), one.notices]).toEqual([false, []]);
  });

  it('a client read that moves behind our place hides an unchanged one (known limit)', async () => {
    const w = jobberWorld();
    w.shift();
    const { ctx } = deskOf(ofWorld(w));
    const d = await readWith(ctx, 'clients', {}, (n) => {
      if (n !== 1) return;
      w.touch('clients', client(10), '2026-03-20T08:00:00Z');
      w.moveLast('clients', client(10));
    });
    const ids = idsOf(d.pages);
    expect([ids.length, new Set(ids).size]).toEqual([163, 162]);
    expect([ids.includes(client(51)), lost(noticesOf(d.pages))]).toEqual([false, []]);
    // It did not change, so no read of changes brings it; the next full read does.
    const next = await readWith(ctx, 'clients', { since: '2026-03-19T00:00:00Z' });
    expect(idsOf(next.pages)).toEqual([client(10)]);
    expect(idsOf((await readWith(ctx, 'clients')).pages)).toContain(client(51));
  });
});

describe('J6', () => {
  throughTheGate();

  it.each([204, 304])('an empty %i to the first question about users is no end', async (status) => {
    s.fault = faults.empty(status);
    expect(await question('users')).toEqual({ ok: false, code: 'bad_answer' });
    const d = await s.drive('users', { fields: savedFields('users') });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 0]);
  });

  it('the first list of users that ends short is said, and the second is read', async () => {
    s.fault = changing((body, { query, variables }) => {
      const activated = query.includes('status: ACTIVATED');
      if (activated && variables.after !== undefined) body.data.users.nodes.splice(1, 2);
    });
    const pages = await s.all('users');
    expect(pages.map(({ items }) => items.length)).toEqual([50, 3, 20]);
    expect(pages.map(({ notices }) => notices)).toEqual([
      [],
      [{ code: 'rows_fewer', object: 'users', count: 2 }],
      [],
    ]);
    const d = await read('users', { state: sized(50) });
    expect([d.rows.size, lost(d.notices)]).toEqual([73, [['rows_fewer', 2]]]);
  });

  it('a user who goes between two pages of the second list is said', async () => {
    world.shift();
    // Eight pages of the 55 activated, then 7, 7 and 6 of the 20 others.
    const d = await read('users', {
      state: sized(7),
      afterPage: ({ pages }) => {
        if (pages === 9) world.deleteRow('users', gid('User', 57));
      },
    });
    expect(d.pages).toBe(11);
    expect(d.rows.has(gid('User', 63))).toBe(false);
    expect(lost(d.notices)).toEqual([['rows_fewer', 1]]);
  });

  /** 120 definitions of texts of jobs: `Crew` and 119 more. */
  const define = () => {
    for (let n = 1; n < 120; n += 1) world.addField('jobs');
  };
  const names = (pages: readonly { items: SourceField[] }[]) =>
    pages.flatMap(({ items }) => items.filter(({ custom }) => custom).map(({ column }) => column));

  it.each([false, true])(
    '120 unchanged definitions are read without a word (%s)',
    async (shift) => {
      define();
      if (shift) world.shift();
      const from = s.requests.length;
      const pages = await s.all('fields', 'jobs');
      expect(s.requests.length - from).toBe(3 + 5);
      expect(new Set(names(pages)).size).toBe(120);
      expect(lost(noticesOf(pages))).toEqual([]);
      const second = JSON.parse(pages[1]?.cursor as string);
      expect(second).toEqual({
        ...{ object: 'jobs', kind: 'TEXT', next: expect.any(String), total: 120, seen: 100 },
        pages: 2,
      });
    },
  );

  const GAPS = [false, true].flatMap((shift) =>
    [1, 2].flatMap((gap): ['goes' | 'joins', boolean, number][] => [
      ['goes', shift, gap],
      ['joins', shift, gap],
    ]),
  );
  it.each(GAPS)(
    'a definition that %s (offset %s, after page %i) begins the list anew',
    async (what, shift, gap) => {
      define();
      if (shift) world.shift();
      const answer = await s.tryAll('fields', 'jobs', (pages) => {
        if (pages.length !== gap) return;
        if (what === 'goes') world.deleteField('jobs', 'Added 3');
        else world.addField('jobs');
      });
      expect(answer).toEqual({ ok: false, code: 'cursor_expired' });
      const pages = await s.all('fields', 'jobs');
      expect(new Set(names(pages)).size).toBe(what === 'goes' ? 119 : 121);
      expect(lost(noticesOf(pages))).toEqual([]);
    },
  );

  it('one definition that goes and one that joins in one gap hide another (known limit)', async () => {
    define();
    world.shift();
    const before = new Set(names(await s.all('fields', 'jobs')));
    const answer = await s.tryAll('fields', 'jobs', (pages) => {
      if (pages.length !== 1) return;
      world.deleteField('jobs', 'Added 3');
      world.addField('jobs');
    });
    if (!answer.ok) throw new Error(answer.code);
    const got = new Set(names(answer.value));
    // The first one behind our place, which nobody touched. The next question has it.
    expect([...before].filter((name) => !got.has(name))).toEqual(['Added 50']);
    expect(lost(noticesOf(answer.value))).toEqual([]);
    expect(names(await s.all('fields', 'jobs'))).toContain('Added 50');
  });

  it('a kind that ends short of its sum is said, and never begins anew', async () => {
    define();
    s.fault = changing((body, { query, variables }) => {
      const list = body.data.customFieldConfigurations;
      if (query.includes('valueType: TEXT') && list.nodes.length === 20) list.nodes.splice(4, 3);
      // Sums below what came, or of a kind on one page, are no fault.
      if (query.includes('valueType: NUMERIC')) list.totalCount = 2;
      expect(variables.first).toBe(50);
    });
    const pages = await s.all('fields', 'jobs');
    expect(names(pages)).toHaveLength(117);
    const fewer = (count: number) => [{ code: 'rows_fewer', object: 'jobs', count }];
    expect(pages.slice(1).map(({ notices }) => notices)).toEqual([
      ...[[], fewer(3), fewer(2)],
      ...[[], [], [], []],
    ]);
  });

  it('the fields of the team, which are only counted, are held against no sum', async () => {
    let n = 0;
    s.fault = (req) => {
      n += 1;
      const next = n % 2 === 1 ? `c${n}` : null;
      return listSays(req, [{ id: `d${n}`, name: 'Shirt' }], next, 100 - n);
    };
    const pages = await s.all('fields', 'users');
    expect(pages).toHaveLength(12);
    expect(codesOf(noticesOf(pages))).toEqual(new Set(['custom_fields_not_read']));
  });
});

// ---------- J7 ----------

describe('J7', () => {
  const T = '2026-03-10T12:00:00.000Z';
  const job = (n: number) => gid('Job', n);

  it('115 rows of one time over three pages all come, stopped at any size', async () => {
    const w = jobberWorld();
    for (let n = 1; n <= 115; n += 1) w.touch('jobs', job(n), '2026-03-10T12:00:00Z');
    w.touch('jobs', job(116), '2026-03-10T11:59:59.999Z');
    for (const shift of [false, true]) {
      if (shift) w.shift();
      for (const size of [50, 23, 115]) {
        const { ctx, calls } = deskOf(ofWorld(w));
        const { pages } = await readWith(ctx, 'jobs', { since: T, size });
        const ids = idsOf(pages);
        expect(new Set(ids)).toEqual(new Set(Array.from({ length: 115 }, (_, i) => job(i + 1))));
        expect([ids.length, calls.length]).toEqual([115, Math.floor(115 / size) + 1]);
        expect(lost(noticesOf(pages))).toEqual([]);
        expect(codesOf(noticesOf(pages))).not.toContain('order_unsure');
      }
    }
  });

  it('jobs that are not sorted by their time are said, where the read stops at one', async () => {
    const of = (id: string, updatedAt: string | null) => ({ id, updatedAt });
    const [old, older] = ['2026-03-09T00:00:00Z', '2026-03-08T00:00:00Z'];
    const [now, later] = ['2026-03-10T12:00:00Z', '2026-03-11T00:00:00Z'];
    const page = async (rows: Json[], since: string | null = T) => {
      const answer = await ask(deskOf((req) => listSays(req, rows, 'c1', 99)).ctx, 'jobs', {
        since,
      });
      if (!answer.ok) throw new Error(answer.code);
      const { ids, cursor, notices = [] } = answer.value;
      const said = notices.filter(({ code }) => code === 'order_unsure');
      return [ids, cursor !== null, said.map(({ object, count }) => [object, count])];
    };
    // As if the sort were ignored: the two behind the old one are kept, and a third may follow.
    const mixed = [of('a', old), of('b', later), of('c', older), of('d', now)];
    expect(await page(mixed)).toEqual([['b', 'd'], false, [['jobs', 2]]]);
    // Sorted, with equal times and one without a time: nothing to say.
    const sorted = [of('a', later), of('b', now), of('c', null), of('d', now), of('e', old)];
    expect(await page(sorted)).toEqual([['a', 'b', 'c', 'd'], false, []]);
    // A full read asks for no order.
    expect(await page(mixed, null)).toEqual([['a', 'b', 'c', 'd'], true, []]);
  });

  it('a time in the future is a change of every read, and stays as it is', async () => {
    const w = jobberWorld();
    w.touch('jobs', job(5), '2999-01-01T00:00:00Z');
    w.touch('clients', client(5), '9999-12-31T23:59:59.999Z');
    const { ctx } = deskOf(ofWorld(w));
    for (const since of ['2027-01-01T00:00:00Z', '2998-01-01T00:00:00Z']) {
      const jobs = await readWith(ctx, 'jobs', { since });
      // Job 31 has no time and stands in front in the made-up Jobber.
      expect(idsOf(jobs.pages)).toEqual([job(31), job(5)]);
      expect(jobs.pages[0]?.changedAt).toEqual([null, '2999-01-01T00:00:00.000Z']);
      const clients = await readWith(ctx, 'clients', { since });
      expect(idsOf(clients.pages)).toEqual([client(5)]);
    }
  });

  it.each(['clients', 'requests', 'quotes', 'jobs', 'invoices'])(
    'a `since` of %s in another zone is the same moment',
    async (object) => {
      const reads = [];
      for (const since of [
        '2026-03-04T08:30:00.000Z',
        '2026-03-04T10:30:00+02:00',
        '2026-03-03T22:30:00.000-10:00',
      ]) {
        const { ctx, calls } = deskOf(ofWorld(jobberWorld()));
        const { pages, code } = await readWith(ctx, object, { since });
        expect(code).toBeNull();
        reads.push([idsOf(pages), calls.map(({ sent }) => sent.variables.since)]);
      }
      expect(reads[1]).toEqual(reads[0]);
      expect(reads[2]).toEqual(reads[0]);
      if (object !== 'jobs') expect(reads[0]?.[1]?.[0]).toBe('2026-03-04T08:29:59Z');
    },
  );
});

// ---------- J8 ----------

const NUMBERS: (Json | undefined)[] = [
  ...[undefined, null, 0, -1, 0.5, 5e-324, 500, 10_000, 1e308, '500', '', true, [], [1], {}],
];

describe('J8', () => {
  const costOf = (requested: Json, available: Json, maximum: Json, rate: Json): Json => ({
    cost: {
      requestedQueryCost: requested,
      throttleStatus: {
        maximumAvailable: maximum,
        currentlyAvailable: available,
        restoreRate: rate,
      },
    },
  });
  const list = { visits: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } } };
  const readOf = (body: Json) =>
    operationOf('import_page').read({
      status: 200,
      headers: {},
      body: Buffer.from(JSON.stringify(body)),
    } as never);

  it('no number of the pool gives anything but a wait of 0 to a day, or none', () => {
    const waits = new Set<unknown>();
    for (const requested of NUMBERS) {
      for (const available of NUMBERS) {
        for (const rate of NUMBERS) {
          const extensions = costOf(requested as Json, available as Json, 10_000, rate as Json);
          const { rows, total, waitMs, ...others } = readOf({ data: list, extensions });
          expect([rows, total, others]).toEqual([[], 0, {}]);
          waits.add(waitMs);
          if (waitMs === undefined) continue;
          expect(Number.isInteger(waitMs) && (waitMs as number) >= 0).toBe(true);
          expect(waitMs).toBeLessThanOrEqual(86_400_000);
        }
      }
    }
    expect(waits.size).toBeGreaterThan(5);
  });

  it('throttled is a wait or fewer rows, whatever the numbers', () => {
    const errors = [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }];
    for (const requested of NUMBERS) {
      for (const maximum of NUMBERS) {
        const extensions = costOf(requested as Json, 0, maximum as Json, 500);
        const known = [requested, maximum].every((n) => typeof n === 'number' && n >= 0);
        const never = known && (requested as number) > (maximum as number);
        const code = never ? 'too_large' : 'rate_limited';
        expect(readOf({ errors, extensions })).toEqual({ error: code });
      }
    }
  });
});

describe('J8', () => {
  throughTheGate();

  it('throttled at every page ends after a day, and keeps what was read', async () => {
    const throttled = says({
      errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }],
    });
    const start = s.clock.now().getTime();
    const d = await s.drive('clients', {
      afterPage: ({ pages }) => {
        if (pages === 2) s.fault = () => throttled;
      },
    });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    expect([d.pages, d.rows.size]).toEqual([2, 100]);
    const hours = (s.clock.now().getTime() - start) / 3_600_000;
    expect(hours).toBeGreaterThan(24);
    expect(hours).toBeLessThan(26);
    expect(d.refusals.length).toBeLessThan(50);
  });

  it('a wait of a day after every page ends after a week, and keeps what was read', async () => {
    s.fault = changing((body) => {
      const { throttleStatus } = body.extensions.cost;
      Object.assign(throttleStatus, { currentlyAvailable: 0, restoreRate: 1e-9 });
    });
    const d = await s.drive('clients', {
      fields: savedFields('clients'),
      state: sized(10),
    });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    expect(new Set(d.raw.map(({ waitMs }) => waitMs))).toEqual(new Set([86_400_000]));
    expect([d.pages, d.rows.size]).toEqual([8, 80]);
  });

  it('a document dearer than the whole pool at one row ends the object', async () => {
    // A client by itself asks for 67 points.
    world.pool(66, 66);
    const from = s.requests.length;
    const d = await s.drive('clients', { fields: savedFields('clients') });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'too_large' }, 0]);
    const firsts = s.requests.slice(from).map((req) => sentIn(req).variables.first);
    expect(firsts).toEqual([50, 25, 12, 6, 3, 1]);
  });

  it('a pool that holds the parents but not one note counts every parent as cut', async () => {
    // One bare client asks for 2 points, one note of a client for 2 + 1 x 4 = 6 and a sum.
    world.pool(4, 4);
    const d = await read(NOTES, {
      fields: savedFields(NOTES),
      state: sized(1),
      // Three pages a client: too large, by its id, and its notes.
      maxPages: 500,
    });
    expect(d.rows.size).toBe(0);
    expect(noticesOf(d.raw)).toHaveLength(163);
    expect(codesOf(d.notices)).toEqual(new Set(['parent_cut']));
  });
});

// ---------- J9 ----------

describe('J9', () => {
  throughTheGate();

  /** Jobber's token address and its data behind it: refresh tokens rotate, the old one dies. */
  function house() {
    const live = { access: new Set<string>(), refresh: new Set<string>() };
    const mode = {
      /** What the token address answers in place of tokens, once; `spend` rotates all the same. */
      once: null as { reply: TestReply; spend: boolean } | null,
      /** Whether an answer names a new refresh token. */
      renews: true,
      scope: null as string | null,
    };
    let n = 0;
    const sent: URLSearchParams[] = [];
    const issue = (renews = true) => {
      n += 1;
      const [access_token, refresh_token] = [`at-house-number-${n}-x`, `rt-house-number-${n}-x`];
      live.access.add(access_token);
      if (renews) live.refresh.add(refresh_token);
      return { access_token, ...(renews && { refresh_token }) };
    };
    s.fault = (req) => {
      if (req.path !== '/api/oauth/token') return world.answer(req, live.access);
      const form = new URLSearchParams(req.body);
      sent.push(form);
      const { once } = mode;
      mode.once = null;
      if (once !== null && !once.spend) return once.reply;
      if (!live.refresh.has(form.get('refresh_token') ?? '')) {
        return says({ error: 'invalid_grant' }, 400);
      }
      if (mode.renews) live.refresh.clear();
      live.access.clear();
      const { scope } = mode;
      const tokens = { ...issue(mode.renews), token_type: 'bearer', expires_in: 3_600 };
      return once?.reply ?? says({ ...tokens, ...(scope !== null && { scope }) });
    };
    return {
      ...{ live, mode, sent },
      /** A person signs in: tokens of this house, which run out at once. */
      async signIn() {
        const { access_token, refresh_token = '' } = issue();
        await signInWith(access_token, refresh_token);
        await runsOut();
      },
    };
  }
  const runsOut = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [s.db.tenantId]);
      await c.query(
        `update tenant.integration_oauth set expires_at = now() + interval '10 seconds'
          where connection_id = $1::uuid`,
        [s.connectionId],
      );
      await c.query('commit');
    });
  const account = async () => askSource(await s.open(), 'account', {});
  const boxed = async () => {
    const row = await readConnection(s.db, s.connectionId);
    if (row === null) throw new Error('no connection');
    return openTokens(row, connector);
  };

  it('a refused refresh leaves the stored token, and a new sign-in goes on where it stopped', async () => {
    const vendor = house();
    await vendor.signIn();
    const before = await boxed();
    vendor.mode.once = { reply: says({ error: 'invalid_grant' }, 400), spend: false };
    const d = await s.drive('clients', { fields: savedFields('clients') });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'signed_out' }, 0]);
    expect(await boxed()).toEqual(before);
    // Not asked again until a person signs in.
    expect(await account()).toEqual({ ok: false, code: 'signed_out' });
    expect(vendor.sent).toHaveLength(1);
    await vendor.signIn();
    expect((await read('clients', { fields: savedFields('clients') })).rows.size).toBe(163);
    expect(vendor.sent).toHaveLength(2);
  });

  it('an answer without a new refresh token keeps the old one, between two pages too', async () => {
    const vendor = house();
    await vendor.signIn();
    vendor.mode.renews = false;
    const { refreshToken } = await boxed();
    const d = await read('clients', {
      fields: savedFields('clients'),
      cut: true,
      afterPage: () => runsOut(),
    });
    expect(d.log.map(({ id }) => id)).toEqual(Array.from({ length: 163 }, (_, i) => client(i + 1)));
    // One before each of the four pages, all with the one refresh token.
    expect(vendor.sent.map((form) => form.get('refresh_token'))).toEqual(
      Array(vendor.sent.length).fill(refreshToken),
    );
    expect(vendor.sent.length).toBeGreaterThanOrEqual(4);
    expect((await boxed()).refreshToken).toBe(refreshToken);
  });

  it('an answer lost after the rotation needs a new sign-in (known limit)', async () => {
    const vendor = house();
    await vendor.signIn();
    vendor.mode.once = { reply: { status: 502, body: '' }, spend: true };
    expect(await account()).toEqual({ ok: false, code: 'unavailable' });
    expect(await account()).toEqual({ ok: false, code: 'signed_out' });
    expect(await readOAuthStatus(s.db, s.connectionId)).toMatchObject({
      refreshFailedCode: 'oauth_invalid_grant',
    });
    await vendor.signIn();
    expect(await account()).toMatchObject({ ok: true });
  });

  it('scopes that write open nothing: every request stays one that reads', async () => {
    const vendor = house();
    await vendor.signIn();
    vendor.mode.scope = 'read_clients write_clients write_invoices';
    await read('clients', { fields: savedFields('clients') });
    await read(NOTES, { fields: savedFields(NOTES) });
    expect((await readOAuthStatus(s.db, s.connectionId))?.scopes).toContain('write_clients');
    const asked = s.requests.filter(({ path }) => path === '/api/graphql').map(sentIn);
    expect(asked.length).toBeGreaterThan(8);
    for (const { query } of asked) {
      expect(JOBBER_DOCUMENTS.has(query)).toBe(true);
      expect(query).toMatch(/^query /);
    }
    for (const form of vendor.sent) {
      expect([...form.keys()].sort()).toEqual([
        ...['client_id', 'client_secret', 'grant_type', 'refresh_token'],
      ]);
    }
  });
});

// ---------- J10 ----------

describe('J10', () => {
  throughTheGate();

  it('with a feature off the source cannot be opened, and nothing is asked', async () => {
    for (const off of ['intake.jobber', 'connectors.oauth', 'connectors.core']) {
      const features = s.features.filter((key) => key !== off);
      const input = { connectionId: s.connectionId, source: jobber, features };
      expect(await openSource(s.db, s.actor, input), off).toEqual({
        ok: false,
        code: 'connection_off',
      });
    }
    expect(s.handed).toEqual([]);
  });

  it('two connections of two tenants, read in turn, share nothing', async () => {
    const tag = newId().replaceAll('-', '').slice(-12);
    const users = [`j${tag}@example.test`];
    const { tenantId } = await seedTenant({ subdomain: `j${tag}`, plan: `j${tag}`, users });
    const db = getTenantDb(tenantId);
    const connectionId = newId();
    const actor = { userId: null, staffId: null, requestId: `req-${tag}` };
    await createConnection(
      db,
      actor,
      { id: connectionId, key: `j_${tag}`, name: 'Jobber', connector: 'jobber', settings: {} },
      { features: s.features },
    );
    const token = 'at-second-tenant-0123456789';
    await signInWith(token, 'rt-second-tenant-0123456789', { db, actor, connectionId } as never);
    // The second Jobber: another account, other names, choices and one more field.
    const other = jobberWorld({ id: gid('Account', 2), name: 'Sydkaj Service AB' });
    other.addField('clients');
    const second: Fault = async (req) => {
      const reply = other.answer(req, new Set([token])) as { body: string };
      return { ...reply, body: reply.body.replaceAll('Green', 'Gron') } as TestReply;
    };
    s.fault = (req, real) =>
      req.headers.authorization === `Bearer ${token}` ? second(req, real) : real();

    const input = { source: jobber, features: s.features };
    const theirs = await openSource(db, actor, { ...input, connectionId });
    if (!theirs.ok) throw new Error(theirs.code);
    const opens = [await s.open(), theirs.value];
    const state = opens.map(() => ({
      fields: [] as SourceField[],
      cursor: null as string | null,
      ids: [] as string[],
      color: null as string | null,
    }));
    /** One question of each, in turn, both at once. */
    const both = <T>(ask: (open: (typeof opens)[number], i: number) => Promise<T>) =>
      Promise.all(opens.map((open, i) => ask(open, i)));
    let at: (string | null)[] = [null, null];
    const lists: SourceField[][] = [[], []];
    do {
      at = await both(async (open, i) => {
        if (lists[i]?.length !== 0 && at[i] === null) return null;
        const q = { object: 'clients', cursor: at[i] ?? null, ...PARAMS };
        const page = await askSource(open, 'fields', q);
        if (!page.ok) throw new Error(page.code);
        lists[i]?.push(...page.value.items);
        return page.value.cursor;
      });
    } while (at.some((cursor) => cursor !== null));
    for (const [i, one] of state.entries()) {
      one.fields = joinFields([{ items: lists[i] ?? [], cursor: null }]).fields;
    }
    expect(state.map(({ fields }) => fields.length)).toEqual([37, 38]);
    for (let n = 0; n < 4; n += 1) {
      await both(async (open, i) => {
        const one = state[i] as (typeof state)[number];
        const { fields, cursor } = one;
        const q = { object: 'clients', fields, cursor, size: 50, since: null, ...PARAMS };
        const page = await readPage(open, q);
        if (!page.ok) throw new Error(page.code);
        const { ids, table } = page.value.page;
        one.cursor = page.value.page.cursor;
        one.ids.push(...ids);
        const row = table.rows[ids.indexOf(client(51))];
        if (row !== undefined) one.color = row[table.columns.indexOf('Color_2')] ?? null;
      });
    }
    expect(state.map(({ ids, cursor, color }) => [ids.length, cursor, color])).toEqual([
      [163, null, 'Green'],
      [163, null, 'Gron'],
    ]);
    expect(await both((open) => askSource(open, 'account', {}))).toMatchObject([
      { value: { label: 'Nordkaj Service AB' } },
      { value: { label: 'Sydkaj Service AB' } },
    ]);
    // Neither may open the connection of the other.
    const swapped = await openSource(db, actor, { ...input, connectionId: s.connectionId });
    expect(swapped).toEqual({ ok: false, code: 'connection_off' });
  });
});

// ---------- J11 ----------

describe('J11', () => {
  throughTheGate();
  // Signs that an address and JSON each write in a way of their own. That the access token's form
  // of JSON letters (`\u`) is not cleaned is known, and is the gate's (TIMPVGS10a).
  const ACCESS = 'at/Kq8+w"Zt3/mX+7"Lp/9vB+';
  const REFRESH = 'rt/Hc4+s"Jd6/nY+2"Gf/8uE+';
  /** Every form an answer can hold them in here, as a cell, a cursor or a log would show it. */
  const NEEDLES = [ACCESS, REFRESH].flatMap((value) => {
    const json = JSON.stringify(value).slice(1, -1);
    return [
      ...[value, encodeURI(value), encodeURIComponent(value), json, json.replaceAll('/', '\\/')],
      ...[Buffer.from(value).toString('base64'), Buffer.from(value).toString('hex')],
    ].map((form, i) => ({ label: `${value.slice(0, 2)} ${i}`, value: form }));
  });

  it('no token in a cell, a label, a cursor, a notice, a log line or a record', async () => {
    await signInWith(ACCESS, REFRESH);
    const live = new Set([ACCESS]);
    const ours: Fault = async (req) => world.answer(req, live);
    const echo = faults.echo(jobberFake, [ACCESS, REFRESH]);
    s.fault = (req) => echo(req, () => ours(req, async () => says({})) as Promise<TestReply>);
    const seen: unknown[] = [await askSource(await s.open(), 'account', {})];
    seen.push(await s.tryAll('users'));
    for (const object of ['clients', 'visits', 'invoices', LINES, NOTES]) {
      const fields = await s.fields(object);
      const d = await read(object, { fields });
      seen.push(fields, d.raw, d.state, d.end);
    }
    const good = textOf(seen);
    // The mark of the gate: what Jobber wrote back did come as far as cells and labels.
    expect(good.split('[secret]').length).toBeGreaterThan(1_000);
    for (const token of [ACCESS, REFRESH]) {
      const next = token.replaceAll('"', '');
      s.fault = (req) => listSays(req, [{ id: 'a', title: token }], `c${token}`, 9);
      const page = await goodPage('visits');
      seen.push(page);
      expect(page.cursor).toContain('c[secret]');
      expect(next).not.toBe(token);
      for (const status of [200, 400, 401, 500]) {
        const errors = [{ message: `bad ${token}`, extensions: { code: token } }];
        s.fault = () => ({ ...says({ errors }, status), headers: { 'x-echo': encodeURI(token) } });
        seen.push(await pageAt('visits'), await question('users'), await question('fields'));
      }
    }
    seen.push(await recordsOf(s), logged, s.outcomes);
    expect(foundIn(textOf(seen), NEEDLES)).toEqual([]);
  });

  it('nothing of Jobber’s own error texts comes out, with any status', async () => {
    const NEEDLE = 'Kvarnholmen';
    const extensions = { code: `${NEEDLE}_CODE`, [NEEDLE]: 1 };
    const body = { errors: [{ message: `${NEEDLE} hidden due to permissions`, extensions }] };
    const seen: unknown[] = [];
    for (const status of [200, 302, 400, 403, 404, 422, 429, 500, 503]) {
      s.fault = () => ({ ...says(body, status), headers: { 'x-why': NEEDLE } });
      seen.push(await askSource(await s.open(), 'account', {}), await question('users'));
      seen.push(await question('fields'), await question('fields', null, 'users'));
      for (const object of ['jobs', LINES]) seen.push(await pageAt(object));
      seen.push(await s.drive('visits', { fields: savedFields('visits') }));
    }
    s.fault = () => ({ status: 200, body: `<html>${NEEDLE}` });
    seen.push(await pageAt('jobs'));
    expect(seen).toHaveLength(9 * 7 + 1);
    seen.push(await recordsOf(s), logged);
    expect(textOf(seen)).not.toContain(NEEDLE);
  });
});

// ---------- J12 ----------

/** The least processor time of five runs, in milliseconds. */
function msOf(work: () => void): number {
  const runs = Array.from({ length: 5 }, () => {
    const from = process.cpuUsage();
    work();
    const { user, system } = process.cpuUsage(from);
    return (user + system) / 1_000;
  });
  return Math.min(...runs);
}

describe('J12', () => {
  it('no regular expression of the three files is slow on 100,000 characters', () => {
    const files = [
      ...['connectors/types/jobber.ts', 'intake/sources/jobber-fields.ts'],
      'intake/sources/jobber.ts',
    ];
    const literal =
      /(?<=[=(,&|]\s*)\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\s*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])*)\/([a-z]*)/g;
    const patterns = files.flatMap((file) => {
      const text = readFileSync(new URL(`../../../src/${file}`, import.meta.url), 'utf8');
      const code = text.split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line));
      return code.flatMap((line) =>
        [...line.matchAll(literal)].map(([, source = '', flags]) => new RegExp(source, flags)),
      );
    });
    // CURSOR, ID and TIME; the two of a side of an area; Jobber's cursor and the id of a parent.
    expect(patterns).toHaveLength(7);
    const many = (text: string) => text.repeat(Math.ceil(100_000 / text.length));
    const texts = [
      ...['a', '!', '|', '_', '0', ' ', '\n', '\u0000', '😀', '_length', '_width_', '{{', '~}'],
      ...['2026-03-02T10:29:59.', '.1', 'Z', '+00:00', '_lengt', '"\\'],
    ].flatMap((text) => [
      many(text),
      `2026-03-02T10:29:59.${many(text)}`,
      `${many(text)}_lengthx`,
      `${many(text)}\n`,
    ]);
    for (const pattern of patterns) {
      for (const text of texts) {
        const ms = msOf(() => {
          pattern.lastIndex = 0;
          pattern.test(text);
          text.replace(pattern, '');
        });
        expect(ms, `${pattern} on ${JSON.stringify(text.slice(0, 30))}`).toBeLessThan(50);
      }
    }
  });

  const pageInfo = { hasNextPage: false, endCursor: null };
  const answerOf = (list: string, nodes: Json[]) =>
    JSON.stringify({ data: { [list]: { nodes, totalCount: nodes.length, pageInfo } } });
  /** As many copies as fit an answer near its limit of 4 MiB. */
  const fill = (one: Json): Json[] => {
    const each = JSON.stringify(one).length + 1;
    return Array.from({ length: Math.floor(4_100_000 / each) }, () => one);
  };
  const text = (label: string, valueText: string) => ({
    ...{ __typename: 'CustomFieldText', label, valueText },
  });

  it.each<[string, string, () => Json[]]>([
    [
      'one client with an endless list of addresses',
      'clients',
      () => [{ id: 'a', emails: fill({ address: '"\\', primary: false }) }],
    ],
    [
      'one client whose address is a list of quotes',
      'clients',
      () => [{ id: 'a', billingAddress: fill('"\\"\\') }],
    ],
    [
      'one client with custom values nobody asked for',
      'clients',
      () => [{ id: 'a', customFields: fill(text('Gate code', '')) }],
    ],
    [
      'one client with an endless list of tags',
      'clients',
      () => [{ id: 'a', tags: { nodes: fill({ label: '|' }), pageInfo } }],
    ],
    [
      '40 clients with a name of 100,000 signs',
      'clients',
      () => Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, name: '=<|'.repeat(33_333) })),
    ],
    [
      'one invoice with an endless list of jobs',
      'invoices',
      () => [{ id: 'a', jobs: { nodes: fill({ id: 'j' }), pageInfo } }],
    ],
    [
      'one visit with members nobody asked for',
      'visits',
      () => [
        {
          id: 'a',
          ...Object.fromEntries(
            fill('x')
              .slice(0, 300_000)
              .map((x, i) => [`${i}`, x]),
          ),
        },
      ],
    ],
  ])('an answer near 4 MiB, %s, is read in time', async (_what, object, rows) => {
    const body = answerOf(object, rows());
    expect(body.length).toBeGreaterThan(3_000_000);
    expect(body.length).toBeLessThan(4_194_304);
    const { ctx } = deskOf(() => ({ status: 200, body }));
    const answers: Outcome<SourcePage>[] = [];
    let least = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 5; run += 1) {
      const from = process.cpuUsage();
      answers.push(await ask(ctx, object));
      const { user, system } = process.cpuUsage(from);
      least = Math.min(least, (user + system) / 1_000);
    }
    expect(answers.map(({ ok }) => ok)).toEqual(Array(5).fill(true));
    // A slice has 15 s, and the read of a page is a small part of it.
    expect(least).toBeLessThan(3_000);
  });

  it('1,000 rows of 500 columns become cells in time', () => {
    const standard = standardFields('clients');
    const names = Array.from({ length: 500 - standard.length }, (_, i) => `Custom ${i}`);
    const custom = names.map((name): JsonObject => ({ id: `d ${name}`, name }));
    const fields = [...standard, ...customFieldsOf('clients', 'TEXT', custom)];
    expect(fields).toHaveLength(500);
    const rows = Array.from({ length: 1_000 }, (_, i): JsonObject => {
      const values = names.map((name) => text(name, `${i} ${name}`));
      return { id: `${i}`, customFields: values };
    });
    let cells: ReturnType<ReturnType<typeof cellsOf>>[] = [];
    const ms = msOf(() => {
      cells = rows.map(cellsOf('clients', fields));
    });
    expect([cells.length, cells.at(-1)?.length]).toEqual([1_000, 500]);
    expect(cells.at(-1)?.at(-1)).toBe(`999 ${names.at(-1)}`);
    expect(ms).toBeLessThan(3_000);
  });

  it('a list of 20,000 choices is gone through once, not for each row', () => {
    const options = Array.from({ length: 20_000 }, (_, i) => `Choice ${i}`);
    const definitions: JsonObject[] = [{ id: 'd', name: 'Color', dropdownOptions: options }];
    const rows = Array.from({ length: 1_000 }, (_, i): JsonObject => {
      const valueDropdown = `Choice ${19_999 - i}`;
      return {
        id: `${i}`,
        customFields: [{ __typename: 'CustomFieldDropdown', label: 'Color', valueDropdown }],
      };
    });
    let last: string | null | undefined;
    const ms = msOf(() => {
      const custom = customFieldsOf('clients', 'DROPDOWN', definitions);
      const fields = [...standardFields('clients'), ...custom];
      last = rows.map(cellsOf('clients', fields)).at(-1)?.at(-1);
    });
    expect(last).toBe('Choice 19000');
    expect(ms).toBeLessThan(500);
  });
});

// ---------- J13 ----------

describe('J13', () => {
  throughTheGate();
  /** Client 150 has one note more than an answer may hold, and one before and behind it. */
  const fat = () => world.setNotes(client(150), ['before', 'x'.repeat(4_200_000), 'after']);

  it('one fat parent in a read of changes, stopped at every call: only parent_cut', async () => {
    fat();
    const others = jobberFake.objects.find(({ key }) => key === NOTES)?.rows.map(({ id }) => id);
    const since = { at: '2026-03-06T12:00:00.000Z' };
    const fields = savedFields(NOTES);
    for (const cut of [false, true]) {
      const d = await read(NOTES, { fields, since, cut, maxPages: 100 });
      const messages = [...d.rows.values()].map(({ cells }) => cells.get('message'));
      expect(messages.filter((text) => !text?.startsWith('Note '))).toEqual(['before']);
      expect([...d.rows.keys()].filter((id) => others?.includes(id))).toHaveLength(49);
      expect(d.notices).toEqual([{ code: 'parent_cut', object: NOTES, count: 1 }]);
      expect(d.askedAfterEnd).toBe(0);
    }
  });

  it('more than 6,000 parents in a row without a note end the object (known limit)', async () => {
    const fields = savedFields(NOTES);
    // Clients 5 to 130 have no note. At size 1 each is a page without rows.
    let cursor: string | null = null;
    for (let n = 0; n < 4; n += 1) ({ cursor } = await goodPage(NOTES, { cursor, size: 1 }));
    const near = await goodPage(NOTES, { cursor, size: 1 });
    const place = JSON.parse(near.cursor as string);
    cursor = JSON.stringify(
      Object.fromEntries(Object.entries(place).filter(([k]) => k !== 'more')),
    );
    const state = (emptyPages: number) => sized(1, { cursor, rows: 47, emptyPages });
    const d = await s.drive(NOTES, { fields, state: state(5_990), maxPages: 50 });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 10]);
    // With fewer behind it the same place is read to the end.
    const good = await read(NOTES, { fields, state: state(5_800), maxPages: 300 });
    expect(lost(good.notices)).toEqual([]);
  });
});

// ---------- J14 ----------

describe('J14', () => {
  it('a count that is only told never costs a row, whatever it is', async () => {
    const counts: (Json | undefined)[] = [
      ...[undefined, null, 0, -1, 0.5, 1e300, 9e15, 2 ** 53 - 1, 2 ** 53, '7', [], {}, true],
    ];
    for (const object of ['requests', 'quotes', 'jobs', 'visits', 'invoices']) {
      for (const first of counts) {
        for (const second of counts) {
          const rows = [first, second].map((totalCount, i): JsonObject => {
            const list: JsonObject = totalCount === undefined ? {} : { totalCount };
            return { id: `r${i}`, notes: list, lineItems: list };
          });
          const answer = await ask(deskOf((req) => listSays(req, rows)).ctx, object);
          const what = `${object} ${JSON.stringify([first, second])}`;
          if (!answer.ok) throw new Error(`${what}: ${answer.code}`);
          expect(answer.value.ids, what).toEqual(['r0', 'r1']);
          expect(faultOf(object, answer.value), what).toBeNull();
        }
      }
    }
  });

  it('a sum that jumps between two pages is told and stops nothing', async () => {
    const most = Number.MAX_SAFE_INTEGER;
    const sums = [5, most, 0, most, 3, 3];
    let n = 0;
    const { ctx } = deskOf((req) => {
      n += 1;
      return listSays(req, [{ id: `r${n}` }], n < sums.length ? `c${n}` : null, sums[n - 1]);
    });
    const d = await readWith(ctx, 'visits');
    expect([d.code, idsOf(d.pages).length]).toEqual([null, 6]);
    expect(d.pages.map((page) => [faultOf('visits', page), lost(page.notices ?? [])])).toEqual([
      ...[
        [null, []],
        [null, []],
        [null, [['rows_fewer', most]]],
        [null, []],
        [null, [['rows_fewer', most - 3]]],
        [null, []],
      ],
    ]);
    // Lines of two quotes whose sums are together beyond the safe numbers.
    const lineItems = { nodes: [], totalCount: most, pageInfo: { hasNextPage: false } };
    const rows = ['a', 'b'].map((id): JsonObject => ({ id, lineItems }));
    const page = await ask(deskOf((req) => listSays(req, rows)).ctx, LINES);
    if (!page.ok) throw new Error(page.code);
    expect(faultOf(LINES, page.value)).toBeNull();
    expect(lost(page.value.notices ?? [])).toEqual(Array(2).fill(['rows_fewer', most]));
  });

  it('every cursor the source writes is one it takes', async () => {
    /** Mulberry32, so that a failure can be made again. */
    let seed = 40_805;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    let n = 0;
    const fits = () => pick([`i${n++}`, 'x'.repeat(500), '"'.repeat(500), '\\', '|~!', 'same']);
    // One in thirty is an id no cursor can hold: too long, or not to be sent back to Jobber.
    const plainId = () => (random() < 1 / 30 ? pick(['a b', '{x}', 'x'.repeat(501)]) : fits());
    const rowId = (): Json => pick<Json>([plainId(), 7, 0, 'å😀\ud800', 'a\u0000b', ' ', '\n']);
    const next = () => pick([`c${n++}`, '"\\'.repeat(1_024), `${n++}`.padEnd(2_048, '~')]);
    const total = () => pick([0, 1, 50, 9e15, Number.MAX_SAFE_INTEGER]);
    const some = (most: number) => Array.from({ length: Math.floor(random() * (most + 1)) });
    const list = (nodes: Json[]): JsonObject => ({
      nodes,
      totalCount: total(),
      pageInfo: random() < 0.6 ? { hasNextPage: true, endCursor: next() } : { hasNextPage: false },
    });
    const { ctx, calls } = deskOf((req) => {
      const { query, variables } = sentIn(req);
      const first = Math.min(variables.first as number, 12);
      const children = (most: number) => list(some(most).map(() => ({ id: rowId() })));
      if (isRest(sentIn(req))) {
        if (random() < 0.1) return says({ data: { quote: null } });
        const [parent, member] = query.includes('quote(')
          ? ['quote', 'lineItems']
          : ['client', 'notes'];
        return says({ data: { [parent]: { [member]: children(first) } } });
      }
      const nodes = some(first).map((): Json => {
        return { id: plainId(), lineItems: children(3), notes: children(3) };
      });
      const root = /\) \{ (\w+)[:(]/.exec(query)?.[1] ?? '';
      return says({ data: { [root]: list(nodes) } });
    });
    let written = 0;
    for (let run = 0; run < 300; run += 1) {
      const object = pick([LINES, NOTES, 'clients', 'jobs', 'users', 'visits']);
      const since = pick([null, '2020-01-01T00:00:00Z']);
      let cursor: string | null = null;
      for (let pages = 0; pages < 12; pages += 1) {
        const from = calls.length;
        const answer: Outcome<SourcePage> = await ask(ctx, object, { cursor, since });
        // Refused as not ours it would be refused before a call.
        expect([answer.ok || answer.code, calls.length - from]).not.toContain('cursor_expired');
        expect(calls.length - from).toBe(1);
        if (!answer.ok) break;
        ({ cursor } = answer.value);
        if (cursor === null) break;
        written += 1;
      }
    }
    expect(written).toBeGreaterThan(500);
  });
});

// ---------- J15 ----------

describe('J15', () => {
  it('a plain number as an id is its digits', async () => {
    const rows: JsonObject[] = [{ id: 7, client: { id: 8 } }, { id: 0 }, { id: -3 }];
    const answer = await ask(deskOf((req) => listSays(req, rows)).ctx, 'visits');
    if (!answer.ok) throw new Error(answer.code);
    const { ids, table } = answer.value;
    expect(ids).toEqual(['7', '0', '-3']);
    expect(table.rows.map((row) => row[0])).toEqual(['7', '0', '-3']);
    expect(table.rows[0]?.[table.columns.indexOf('client')]).toBe('8');
    // It is not sent back to Jobber as another kind of value.
    const pageInfo = { hasNextPage: true, endCursor: 'c' };
    const parent = { id: 7, notes: { nodes: [], totalCount: 11, pageInfo } };
    expect(await ask(deskOf((req) => listSays(req, [parent])).ctx, NOTES)).toEqual({
      ok: false,
      code: 'bad_answer',
    });
  });

  it('an id with a pipe is the id of its row, and never two ids', async () => {
    const rows: JsonObject[] = [
      {
        id: 'a|b',
        jobs: { nodes: [{ id: 'j|k' }, { id: 'l' }], pageInfo: { hasNextPage: false } },
      },
      { id: 'a' },
      { id: 'b' },
    ];
    const answer = await ask(deskOf((req) => listSays(req, rows)).ctx, 'invoices');
    if (!answer.ok) throw new Error(answer.code);
    const { ids, table, notices } = answer.value;
    expect(ids).toEqual(['a|b', 'a', 'b']);
    expect(table.rows[0]?.[table.columns.indexOf('jobs')]).toBe('l');
    expect(notices).toContainEqual({
      code: 'list_cut',
      object: 'invoices',
      column: 'jobs',
      count: 1,
    });
  });

  it('refused without a status stays refused, also on a used cursor', async () => {
    /** The answers of our own gate, which name no status, and those of Jobber, which do. */
    const cases: [number | undefined, string][] = [
      ...([
        [undefined, 'refused'],
        [422, 'refused'],
        [400, 'cursor_expired'],
        [200, 'cursor_expired'],
      ] as [number | undefined, string][]),
    ];
    const read_ = { list: 'visits', next: 'c1', total: 9, seen: 1, last: 'a', since: null };
    const users_ = { list: 'users_activated', next: 'c1', total: 9, seen: 1, last: 'a', pages: 1 };
    const fields_ = { object: 'jobs', kind: 'TEXT', next: 'c1', total: 9, seen: 1, pages: 1 };
    for (const [status, code] of cases) {
      const ctx: SourceContext = {
        ...{ connector: 'jobber', now: new Date() },
        call: async () => ({
          ...{ ok: false, code: 'refused' },
          ...(status !== undefined && { status }),
        }),
      };
      const failed = { ok: false, code };
      expect(await ask(ctx, 'visits', { cursor: JSON.stringify(read_) })).toEqual(failed);
      expect(await usersOf(ctx, JSON.stringify(users_))).toEqual(failed);
      const q = { object: 'jobs', cursor: JSON.stringify(fields_), ...PARAMS };
      expect(await jobber.fields(ctx, q)).toEqual(failed);
      // Without a cursor of Jobber's there is nothing that could have expired.
      expect(await ask(ctx, 'visits')).toEqual({ ok: false, code: 'refused' });
    }
  });
});

describe('J15', () => {
  throughTheGate();

  it('no notice, code, log line or record holds a name a customer typed', async () => {
    const NEEDLE = 'Kvarnholmen';
    // Everything a customer can name is the needle: definitions, choices, labels, states, names.
    const typed = new Set([...jobberFake.freeText, 'quoteStatus', 'jobStatus', 'requestStatus']);
    const marked = (value: unknown, key = ''): unknown => {
      if (Array.isArray(value)) return value.map((item) => marked(item, key));
      if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, marked(v, k)]));
      }
      return typeof value === 'string' && typed.has(key) ? `${NEEDLE} ${value.length}` : value;
    };
    s.fault = changing((body) => {
      if (body.data !== undefined) body.data = marked(body.data);
    });
    const seen: unknown[] = [];
    let cells = '';
    const codes = new Set<string>();
    for (const object of OBJECTS) {
      const asked = await s.all('fields', object);
      const { fields, notices } = joinFields(asked);
      const d = await read(object, { fields });
      for (const { code } of d.notices) codes.add(code);
      cells += JSON.stringify([fields, d.raw.map(({ table }) => table)]);
      seen.push(
        notices,
        d.notices,
        d.end,
        d.state,
        asked.map(({ cursor }) => cursor),
      );
    }
    const users = await s.all('users');
    seen.push(users.map(({ cursor, notices }) => [cursor, notices]));
    for (const { notices } of users) for (const { code } of notices ?? []) codes.add(code);
    // And as an answer nobody can read.
    s.fault = changing((body) => {
      body.data = { [NEEDLE]: marked(body.data) };
    });
    seen.push(await pageAt('clients'), await question('users'), await question('fields'));
    seen.push(logged, await recordsOf(s));
    expect(cells.split(NEEDLE).length).toBeGreaterThan(1_000);
    expect([...codes]).toEqual(expect.arrayContaining(['unknown_choice', 'list_cut']));
    expect(textOf(seen)).not.toContain(NEEDLE);
  });
});

// ---------- J16 ----------

describe('J16', () => {
  throughTheGate();
  const HOSTILE = [
    '=cmd|x',
    '=HYPERLINK("https://foreign.example.test","x")',
    '+1+1',
    '-1+1',
    '@SUM(A1)',
    '\t=1',
    '\r=1',
    '<script>x()</script>',
    '"><img src=x onerror=x()>',
    'a\u202eb',
    'a\u2066b\u2069',
    'a\u0007b',
    'a\u2028b\u2029',
    'javascript:x()',
    '{{secret:oauthAccessToken}}',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the planted text is a template.
    '${x}',
  ];

  it.each(HOSTILE)('%j is unchanged in its cell and stands nowhere else', async (text) => {
    const columns = ['companyName', 'name', 'secondaryName', 'jobberWebUri', 'billingAddress_city'];
    s.fault = changing((body) => {
      const { nodes } = body.data[Object.keys(body.data)[0] as string];
      for (const row of nodes) {
        Object.assign(row, { companyName: text, name: text, secondaryName: text });
        Object.assign(row, { jobberWebUri: text, billingAddress: { city: text } });
        row.emails = [{ address: text, primary: true }];
        row.customFields = [{ __typename: 'CustomFieldText', label: 'Gate code', valueText: text }];
      }
    });
    const { page, cutCells } = await s.goodPage(await s.open(), {
      object: 'clients',
      fields: savedFields('clients'),
    });
    expect([page.ids.length, cutCells]).toEqual([50, 0]);
    for (const row of page.table.rows) {
      const cells = [...columns, 'emails', 'Gate code'].map(
        (name) => row[page.table.columns.indexOf(name)],
      );
      expect(cells).toEqual(cells.map(() => text));
    }
    const { table: _, ...others } = page;
    const around = textOf([others, logged, await recordsOf(s)]);
    expect(around).not.toContain(text);
    expect(around).not.toContain(JSON.stringify(text).slice(1, -1));
  });

  it('as the name of a field, a choice and an account it is a label and nothing more', async () => {
    for (const text of HOSTILE) {
      s.fault = (req) =>
        sentIn(req).query.includes('valueType: DROPDOWN')
          ? listSays(req, [{ id: 'd', name: text, unit: null, dropdownOptions: [text] }])
          : listSays(req, []);
      const custom = (await s.fields('jobs')).filter((field) => field.custom);
      expect(custom).toEqual([
        {
          ...{ key: 'd', column: text, label: text, custom: true, type: 'choice' },
          // In a label a pipe is written as a slash, since it parts two choices in a cell.
          options: [{ value: text, label: text.replaceAll('|', '/') }],
        },
      ]);
      s.fault = () => says({ data: { account: { id: 'a', name: text } } });
      expect(await askSource(await s.open(), 'account', {})).toEqual({
        ok: true,
        value: { id: 'a', label: text },
      });
    }
    expect(logged).toEqual([]);
  });
});
