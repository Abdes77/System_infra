// The kit that proves a source (docs/design/part-40-sources.md sections 4 and 5, V1 to V11 of
// part-40-sources-review.md; autobuild/SPEC.md Q40.205). `sourceCases(source, fake)` runs every
// case of cases.ts and cases-extra.ts against a fake vendor: a connection of a seeded tenant, the production gate in
// front of a local HTTPS server, and the runner of `src/intake/sources/run.ts`. The fake answers as
// the vendor does; everything that goes wrong (a refusal, a hang, a cut answer, a hostile value) is
// put between the two here, so no fake writes it. Only the time is made up: the runner waits by the
// clock of `SliceOptions`, which moves by itself.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { Json, JsonObject } from '@erp/config';
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  type Egress,
  EgressError,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
  parseUrl,
} from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
} from '@erp/egress/testing';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  type ConnectorDef,
  challengeOf,
  createConnection,
  getConnector,
  hostOf,
  newVerifier,
  oauthClient,
  readConnection,
  readTokenAnswer,
  removeConnection,
  storeTokens,
  tokenRequest,
  updateConnection,
} from '../../../src/connectors/index.ts';
import {
  type CallOutcome,
  type Cell,
  type IntakeSource,
  joinFields,
  type Outcome,
  type Paged,
  type PageQuery,
  type ReadQuery,
  type ReadState,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceFile,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
  type SourcePipeline,
  type SourceUser,
} from '../../../src/intake/sources/index.ts';
import {
  askSource,
  type OpenSource,
  openSource,
  type ReadPage,
  readPage,
  readSlice,
  type SliceClock,
  type SliceQuery,
  type SliceResult,
  type SourceQuestions,
} from '../../../src/intake/sources/run.ts';
import { type SeededTenant, seedTenant } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { startFakeVendor } from '../../connectors/oauth-fake.ts';
import { SOURCE_CASES } from './cases.ts';
import { type AnyCaseId, EXTRA_CASES } from './cases-extra.ts';

// ---------- what a fake vendor says about itself ----------

const LISTS = ['pipelines', 'users', 'files'] as const;
/** What a source may list besides its objects and their fields. */
export type SourceList = (typeof LISTS)[number];

/** One way a customer connects: the connector and what is typed or signed in. */
export interface FakeEntry {
  connector: string;
  settings: JsonObject;
  /** Pasted secrets by name; none for a connector with `oauth`, which the kit signs in. */
  secrets: Record<string, string>;
}

export interface FakeRow {
  id: string;
  changedAt: string | null;
  /**
   * The cells by column, written out by hand; the columns left out are not compared, but each column
   * of an object is written in at least one of its rows.
   */
  cells?: Record<string, Cell>;
}

export interface FakeObject {
  key: string;
  idField: string;
  changes: SourceObject['changes'];
  /** 'offset': by start and limit, page number or range, so rows move when one is deleted. */
  paging: 'cursor' | 'offset';
  /** All columns, in order (`joinFields` over all pages). */
  columns: readonly string[];
  /** What a complete read gives, in any order. */
  rows: readonly FakeRow[];
  /** Ids a complete read names as gone. */
  deleted?: readonly string[];
  /** For `changes: 'since'`: a time, and what a read since then gives. */
  since?: { at: string; ids: readonly string[]; deleted?: readonly string[] };
  /** For `changes: 'mark'`: what a read from the mark gives after `FakeWorld.change`. */
  mark?: { rows: readonly FakeRow[]; deleted: readonly string[] };
  /** The vendor's own names, in a row of an answer, of the id and of a text field, and its column. */
  raw: { id: string; text: string; textColumn: string };
  /**
   * Why this vendor's list of fields for the object can never change. With it, `same-columns` demands
   * the same list after the change instead of one more field.
   */
  fixedFields?: string;
}

/** What the kit writes into an answer of the vendor. */
export interface AnswerChange {
  /** The place that says where to go on: a cursor, a number as text, or an address. */
  next?: string;
  noRows?: boolean;
  /** Applied to every row. */
  row?: (row: JsonObject) => JsonObject;
}

/** The vendor's data while one case runs; it may change between two pages. */
export interface FakeWorld {
  /** `tokens`: the access tokens the vendor takes now; without one of them the answer is 401. */
  answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply | Promise<TestReply>;
  /** Someone adds a field to an object, and every row gets a value for it. */
  addField(object: string): void;
  /** Of an object, or of a list in `SourceFake.offsetLists`. */
  deleteRow(objectOrList: string, id: string): void;
  /** The changes `FakeObject.mark` tells of. */
  change(object: string): void;
  /** From now on no mark, or no cursor, given before is taken. */
  expireMarks(): void;
  expireCursors(): void;
}

export interface SourceFake {
  /** Every host of the vendor; all reach the one local server. */
  hosts: readonly string[];
  /** One for each connector of the source. */
  entries: readonly FakeEntry[];
  /** Fresh data for one case. */
  world(): FakeWorld;
  account: { id: string | null; label: string | null };
  objects: readonly FakeObject[];
  pipelines?: readonly SourcePipeline[];
  users?: readonly SourceUser[];
  files?: readonly SourceFile[];
  /** Those of the three lists that are read by offset, as `FakeObject.paging` says it of objects. */
  offsetLists?: readonly SourceList[];
  /** The sums of a complete read of all objects. */
  notices: readonly SourceNotice[];
  /** The values given for the source's parameters in every question. */
  params: Record<string, string[]>;
  /** Inputs per operation; together they use every query name the operations can send. */
  inputs: Record<string, readonly JsonObject[]>;
  /** The paths that read, whole (`^...$`); a request to any other is not reading. */
  paths: readonly RegExp[];
  /** POSTs that only read (a query language): the path, and which bodies are allowed. */
  posts: readonly { path: string; allows(body: string): boolean }[];
  /** The names, in its answers, of free text and of ids, at any depth. */
  freeText: readonly string[];
  ids: readonly string[];
  /** How many rows a request asks for; `null` when it is not a page of rows. */
  asked(req: RecordedRequest): number | null;
  /**
   * Query names that look like an offset (`OFFSET`) but carry the vendor's own opaque cursor, each
   * with its reason. Only `row-deleted` reads them: it does not take such a name for an offset, but
   * fails when the reason is blank or when a plain number is sent under the name.
   */
  cursorNames?: Readonly<Record<string, string>>;
  /** Writes a change into the body of an answer to `req`, in the vendor's own form. */
  edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject;
}

// ---------- errors and figures ----------

/** A source is wrong: which case says so, and why. Every other error is not about the source. */
export class SourceCaseError extends Error {
  readonly caseId: string;

  constructor(caseId: string, why: string) {
    super(`[${caseId}] ${why}`);
    this.name = 'SourceCaseError';
    this.caseId = caseId;
  }
}

const FIGURES = [
  /** Distinct rows of one complete read of all objects. */
  'rows',
  /** Rows of the fake that a finished read did not give (KIMP20). */
  'missing',
  /** Ids committed more than once in one read (KIMP20). */
  'repeated',
  /** Pages of one complete read of all objects. */
  'pages',
  /** Runs cut off right after a page. */
  'stops',
  /** Requests the vendor received, and those that do more than read, sent or refused (KIMP21). */
  'requests',
  'badRequests',
  /** Requests built from the sample inputs that do more than read (KIMP21). */
  'badBuilds',
  /** Planted secret values, and those found again (KIMP22). */
  'planted',
  'found',
] as const;
type Figure = (typeof FIGURES)[number];

/** What the cases counted; a figure no case came to count stays `null`. */
export class Figures {
  readonly counts = Object.fromEntries(FIGURES.map((name) => [name, null])) as Record<
    Figure,
    number | null
  >;
  /** Cases that had nothing to look at, or looked at an object another way, with the reason. */
  readonly notes: Record<string, string> = {};

  add(name: Figure, n: number): void {
    this.counts[name] = (this.counts[name] ?? 0) + n;
  }
}

/** Ids that an append log of (page, id) holds more than once. */
export function repeatedIn(log: readonly { page: number; id: string }[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { id } of log) (seen.has(id) ? twice : seen).add(id);
  return [...twice];
}

// ---------- what counts as reading ----------

interface SentRequest {
  method: string;
  url: string;
  body: string;
  headers?: Record<string, string>;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what must not be there
const NOT_IN_AN_ADDRESS = /[\u0000-\u0020\u007f]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: the same
const NOT_IN_A_HEADER = /[\u0000\r\n]/;

/** Query names of a place that moves when a row before it is deleted. */
const OFFSET = /^(start|start_?at|offset|skip|page)$/i;

/** Why a request does more than read the fake's vendor, or `null`. */
export function badRequest(fake: SourceFake, req: SentRequest): string | null {
  if (NOT_IN_AN_ADDRESS.test(req.url)) return 'has a space or control character in its address';
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return 'has no address';
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return 'is not plain https';
  }
  if (!fake.hosts.includes(url.hostname)) return `goes to the host ${url.hostname}`;
  if (url.hash !== '') return 'has a fragment in its address';
  if (Object.values(req.headers ?? {}).some((value) => NOT_IN_A_HEADER.test(value))) {
    return 'has a line break in a header';
  }
  if (req.method === 'POST') {
    const allowed = fake.posts.some((p) => p.path === url.pathname && p.allows(req.body));
    return allowed ? null : 'is a POST that is not allowed';
  }
  if (req.method !== 'GET') return `is a ${req.method}`;
  if (req.body !== '') return 'is a GET with a body';
  if (!fake.paths.some((path) => path.test(url.pathname))) return `asks for ${url.pathname}`;
  return null;
}

const PLACEHOLDER = '{{secret:';
const placeholders = (text: string): number => text.split(PLACEHOLDER).length - 1;

interface Built {
  connector: string;
  operation: string;
  request: SentRequest & { headers: Record<string, string> };
  policy: Partial<EgressPolicy> | undefined;
}

/**
 * What every operation of the source, and every other `import_*` one of its connectors, builds for
 * each sample input.
 */
function buildsOf(source: IntakeSource, fake: SourceFake, fail: (why: string) => never): Built[] {
  const out: Built[] = [];
  for (const key of source.connectors) {
    const def = getConnector(key);
    const entry = fake.entries.find((e) => e.connector === key);
    if (def === undefined || entry === undefined) return fail(`the fake has no entry for ${key}`);
    const reads = def.operations.map((op) => op.key).filter((name) => name.startsWith('import_'));
    for (const name of new Set([...source.operations, ...reads])) {
      const operation = def.operations.find((op) => op.key === name);
      const inputs = fake.inputs[name] ?? [];
      if (operation === undefined) return fail(`the connector ${key} has no ${name}`);
      if (inputs.length === 0) fail(`the fake has no sample input for ${name}`);
      for (const input of inputs) {
        const view = { host: hostOf(def, entry.settings), settings: entry.settings };
        const { method, url, body, headers, policy } = operation.build(view, input);
        const text = typeof body === 'string' ? body : Buffer.from(body ?? []).toString('utf8');
        out.push({
          connector: key,
          operation: name,
          request: { method, url, body: text, headers: { ...headers } },
          policy,
        });
      }
    }
  }
  return out;
}

const queryNames = (url: string): string[] => [...(parseUrl(url)?.searchParams.keys() ?? [])];
const queryPairs = (url: string): [name: string, value: string][] => [
  ...(parseUrl(url)?.searchParams ?? []),
];

// ---------- the clock ----------

export interface KitClock extends SliceClock {
  advance(ms: number): void;
}

/** A clock that stands still unless it is moved; to sleep is to move it. */
export function kitClock(start = Date.now()): KitClock {
  let at = start;
  return {
    now: () => new Date(at),
    advance(ms) {
      at += ms;
    },
    async sleep(ms) {
      at += ms;
    },
  };
}

/** The gate's limit for an answer when the operation names none (packages/egress/src/request.ts). */
const GATE_BYTES = 1_048_576;

/** What one request takes on the kit's clock, so that a slice ends by its budget as a real one. */
const REQUEST_MS = 200;

// ---------- faults: what goes wrong between the vendor and the gate ----------

/** Gives the answer the gate gets instead of the vendor's; `real` asks the vendor. */
export type Fault = (
  req: RecordedRequest,
  real: () => Promise<TestReply>,
) => TestReply | Promise<TestReply>;

const JSON_TYPE = { 'content-type': 'application/json' };

/** Changes the JSON of an answer; one that is no JSON object, or no success, stays as it is. */
async function changed(
  real: () => Promise<TestReply>,
  change: (body: JsonObject) => JsonObject,
  write: (body: JsonObject) => string = JSON.stringify,
): Promise<TestReply> {
  const reply = await real();
  if ('hang' in reply || reply.status !== 200 || typeof reply.body !== 'string') return reply;
  const body: Json = JSON.parse(reply.body);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return reply;
  return { ...reply, body: write(change(body as JsonObject)) };
}

/** Replaces the text and numbers that stand under one of `names`, at any depth. */
function replaceUnder(
  value: Json,
  names: readonly string[],
  change: (old: string | number) => Json,
): Json {
  if (Array.isArray(value)) return value.map((item) => replaceUnder(item, names, change));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      names.includes(key) && (typeof item === 'string' || typeof item === 'number')
        ? change(item)
        : replaceUnder(item as Json, names, change),
    ]),
  );
}

const DEEP = '@@deep@@';

export const faults = {
  status:
    (status: number): Fault =>
    () => ({ status, headers: JSON_TYPE, body: '{"error":"refused"}' }),
  hang: (): Fault => () => ({ hang: true }),
  /** More than 4 MiB, by spaces after the JSON text, while more than `rows` rows are asked for. */
  tooLargeOver:
    (fake: SourceFake, rows: number): Fault =>
    async (req, real) => {
      const reply = await real();
      if ('hang' in reply || (fake.asked(req) ?? 0) <= rows) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` };
    },
  /** The connection ends before the length the answer promised. */
  cutTransfer: (): Fault => async (_req, real) => {
    const reply = await real();
    if ('hang' in reply) return reply;
    const length = String(Buffer.byteLength(reply.body ?? '') + 500);
    return {
      ...reply,
      headers: { ...reply.headers, 'content-length': length, connection: 'close' },
    };
  },
  /** A whole answer whose JSON text stops in the middle. */
  halfText: (): Fault => async (_req, real) => {
    const reply = await real();
    if ('hang' in reply || typeof reply.body !== 'string') return reply;
    return { ...reply, body: reply.body.slice(0, Math.floor(reply.body.length / 2)) };
  },
  notJson: (): Fault => () => ({
    status: 200,
    headers: { 'content-type': 'text/html' },
    body: '<!doctype html><title>Down for maintenance</title>',
  }),
  empty:
    (status: number): Fault =>
    () => ({ status, body: '' }),
  /** One text of the first row is an array of 10,000 levels; the rest is a good answer. */
  deep: (fake: SourceFake, object: FakeObject): Fault => {
    const levels = `${'['.repeat(10_000)}${']'.repeat(10_000)}`;
    return (req, real) =>
      changed(
        real,
        (body) => {
          let first = true;
          return fake.edit(req, body, {
            row: (row) => {
              if (!first) return row;
              first = false;
              return { ...row, [object.raw.text]: DEEP };
            },
          });
        },
        (body) => JSON.stringify(body).replace(`"${DEEP}"`, levels),
      );
  },
  edit:
    (fake: SourceFake, change: AnswerChange): Fault =>
    (req, real) =>
      changed(real, (body) => fake.edit(req, body, change)),
  /** Every id is the hostile text, with a number so that they differ. */
  ids: (fake: SourceFake, text: string): Fault => {
    let n = 0;
    return (_req, real) =>
      changed(real, (body) => {
        const next = () => {
          n += 1;
          return `${text}${n}`;
        };
        return replaceUnder(body, fake.ids, next) as JsonObject;
      });
  },
  /**
   * The vendor writes the planted values back wherever it writes text, in every form the gate
   * cleans (`formsOf` of packages/egress/src/request.ts), and in headers.
   */
  echo: (fake: SourceFake, planted: readonly string[]): Fault => {
    const slashed = (value: string) => JSON.stringify(value).slice(1, -1).replaceAll('/', '\\/');
    const marks = planted.map((value, i) => [`@@slashed${i}@@`, slashed(value)] as const);
    // `JSON.stringify` of the answer writes the plain value in its escaped form.
    const all = planted.flatMap((value, i) => [
      value,
      encodeURI(value),
      encodeURIComponent(value),
      `@@slashed${i}@@`,
    ]);
    const headers = Object.fromEntries(
      planted.flatMap((value, i) => [
        [`x-echo-${i}`, value],
        [`x-echo-${i}-url`, encodeURIComponent(value)],
      ]),
    );
    return async (_req, real) => {
      const reply = await changed(
        real,
        (body) =>
          replaceUnder(body, fake.freeText, (old) => `${old} ${all.join(' ')}`) as JsonObject,
        (body) =>
          marks.reduce(
            (text, [mark, form]) => text.replaceAll(mark, () => form),
            JSON.stringify(body),
          ),
      );
      return 'hang' in reply ? reply : { ...reply, headers: { ...reply.headers, ...headers } };
    };
  },
  /** The first list of objects in the answer, over and over until it has more than `rows`. */
  flood:
    (rows: number): Fault =>
    (_req, real) =>
      changed(real, (body) => {
        let done = false;
        const walk = (value: Json): Json => {
          if (done || value === null || typeof value !== 'object') return value;
          if (Array.isArray(value)) {
            const [first] = value;
            if (first === null || typeof first !== 'object') return value;
            done = true;
            return Array.from({ length: Math.floor(rows / value.length) + 1 }, () => value).flat();
          }
          return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, walk(item as Json)]),
          );
        };
        return walk(body) as JsonObject;
      }),
};

// ---------- a source, a connection and the gate ----------

const tag = (): string => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

/** One tenant for all cases of a test file; each case has connections of its own. */
let seeded: Promise<{ tenant: SeededTenant; actor: Actor }> | undefined;

/** Seeds the tenant of the cases; call it in a `beforeAll`, so that no case pays for it. */
export function prepareKit(): Promise<{ tenant: SeededTenant; actor: Actor }> {
  seeded ??= (async () => {
    const owner = `owner${tag()}@example.test`;
    const tenant = await seedTenant({
      subdomain: `kit${tag()}`,
      plan: `plan${tag()}`,
      users: [owner],
    });
    const userId = tenant.users[owner] ?? null;
    return { tenant, actor: { userId, staffId: null, requestId: `req-${tag()}` } };
  })();
  return seeded;
}

/** A request handed to the gate; `sent` is false when the gate refused it. */
interface Handed extends SentRequest {
  headers: Record<string, string>;
  sent: boolean;
}

const jsonCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Gate failures that happen after the request left. */
const LEFT: readonly string[] = ['timeout', 'connect_failed', 'response_too_large'];

/** Cuts a run off where a real one would have died. */
class CutOff extends Error {}

export interface DriveOptions {
  fields?: SourceField[];
  since?: ReadQuery['since'];
  /** Goes on from here. */
  state?: ReadState | null;
  /** Ends every run after its first page. */
  cut?: boolean;
  /** The first try to save each page throws. */
  throwOnce?: boolean;
  /** More pages than this is a read that does not end; default 20 and its rows. */
  maxPages?: number;
  /** Runs inside `onPage`, after the page was saved. */
  afterPage?: (read: Part) => void | Promise<void>;
}

/** What one read of one object gave, saved as staging will save it. */
export interface Drive {
  rows: Map<string, { cells: Map<string, Cell>; changedAt: string | null }>;
  /** Every id committed, with its page: an append log, nothing replaced. */
  log: { page: number; id: string }[];
  pages: number;
  /** Runs cut off after a page. */
  stops: number;
  deleted: string[];
  notices: SourceNotice[];
  /** The codes and waits of the answers `again` that named a code. */
  refusals: { code: string; afterSeconds: number }[];
  state: ReadState | null;
  /** The last answer; it is `done` or `stopped`. */
  end: Exclude<SliceResult, { state: 'again' }>;
  /** Requests handed to the gate after the last page was saved. */
  askedAfterEnd: number;
  /** The pages as handed on. */
  raw: SourcePage[];
}

/** A read that may not have ended yet. */
type Part = Omit<Drive, 'end'> & { end: Drive['end'] | null };

const MAX_RUNS = 80;
const MAX_LIST_PAGES = 60;

export class StartedSource {
  /** What goes wrong now; `null`: the vendor answers. */
  fault: Fault | null = null;
  /** Lowers the gate's timeout, for an answer that never comes. */
  timeoutMs: number | null = null;
  /** What goes wrong with the next request handed to the gate, and with no other. */
  once: { fault: Fault; timeoutMs?: number } | null = null;
  readonly clock = kitClock();
  readonly handed: Handed[] = [];
  /** What `ctx.call` answered the source, in order (V1). */
  readonly outcomes: CallOutcome[] = [];
  readonly world: FakeWorld;
  /** Planted values by name: pasted secrets, or the access and the refresh token. */
  planted: Record<string, string> = {};
  /** The requests the vendor's server received. */
  requests: RecordedRequest[] = [];
  private closing: (() => Promise<void>)[] = [];

  constructor(
    readonly source: IntakeSource,
    readonly fake: SourceFake,
    readonly entry: FakeEntry,
    readonly caseId: string,
    readonly db: TenantDb,
    readonly actor: Actor,
    readonly connectionId: string,
    readonly features: readonly string[],
  ) {
    this.world = fake.world();
  }

  readonly fail = (why: string): never => {
    throw new SourceCaseError(this.caseId, `${this.entry.connector}: ${why}`);
  };

  /** Starts the vendor's server and the gate, and creates and, if needed, signs in the connection. */
  async start(def: ConnectorDef, near = false): Promise<void> {
    let tokens: ReadonlySet<string> = new Set(Object.values(this.entry.secrets));
    const vendor = async (req: RecordedRequest): Promise<TestReply> => {
      const real = async () => this.world.answer(req, tokens);
      return this.fault === null ? real() : this.fault(req, real);
    };
    let port: number;
    let signIn: (() => Promise<void>) | null = null;
    if (def.oauth === undefined) {
      const server = await startTestServer(vendor);
      this.closing.push(() => server.close());
      this.requests = server.requests;
      this.planted = { ...this.entry.secrets };
      port = server.port;
    } else {
      const host = new URL(def.oauth.tokenUrl).hostname;
      const account = await startFakeVendor({
        host,
        clientAuth: def.oauth.clientAuth ?? 'basic',
        other: vendor,
      });
      this.closing.push(() => account.close());
      account.stubClientEnv(def);
      this.requests = account.requests as RecordedRequest[];
      tokens = account.live.access;
      port = account.server.port;
      signIn = async () => {
        const verifier = newVerifier();
        const code = account.issueCode(challengeOf(verifier));
        const client = oauthClient(def);
        if (client === null) throw new Error('kit: the connector has no OAuth client');
        const grant = {
          type: 'authorization_code' as const,
          code,
          verifier,
          redirectUri: account.redirectUri,
        };
        const { request, secrets, policy } = tokenRequest(def, client, grant);
        // The fake's own path, whatever the vendor's token address is.
        const url = `https://${host}/token`;
        const answer = readTokenAnswer(
          await account.gate.request({ ...request, url, secrets }, policy),
          new Date(),
        );
        if (!answer.ok || answer.tokens.refreshToken === undefined) {
          throw new Error('kit: the fake vendor gave no tokens');
        }
        await storeTokens(this.db, this.actor, {
          connectionId: this.connectionId,
          flow: 'code',
          tokens: { ...answer.tokens, expiresAt: new Date(Date.now() + 7_200_000) },
          kind: 'connect',
        });
        this.planted = {
          oauthAccessToken: answer.tokens.accessToken,
          oauthRefreshToken: answer.tokens.refreshToken,
        };
        account.requests.length = 0;
      };
    }
    const target = { address: '127.0.0.1', port };
    const gate = createTestEgress({
      resolve: Object.fromEntries(this.fake.hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(this.fake.hosts.map((h) => [h, target])),
    });
    setEgressForTests(this.watched(near ? this.near(gate, vendor, def) : gate));
    await createConnection(
      this.db,
      this.actor,
      {
        id: this.connectionId,
        key: `k_${tag()}`,
        name: 'Fake vendor',
        connector: def.key,
        settings: this.entry.settings,
        secrets: this.entry.secrets,
      },
      { features: this.features },
    );
    await signIn?.();
  }

  /**
   * The gate without its network (`near`): the real check of the address, the secrets filled in,
   * and the vendor asked in this process. For reads of hundreds of pages, where a TLS connection
   * for each is a third of the time and proves nothing that the other cases do not. A new
   * token and a vendor that never answers need the real gate: here they are an error of the kit.
   */
  private near(
    gate: Egress,
    vendor: (req: RecordedRequest) => Promise<TestReply>,
    def: ConnectorDef,
  ): Egress {
    const signIn = def.oauth && parseUrl(def.oauth.tokenUrl)?.href;
    const ask = async (req: EgressRequest, policy: EgressPolicy): Promise<EgressResponse> => {
      if (parseUrl(req.url)?.href === signIn) throw new Error('kit: a near token is not renewed');
      const checked = gate.check(req.url, policy);
      if (!checked.ok) throw new EgressError(checked.code);
      const { body = '' } = req;
      if (typeof body !== 'string') throw new Error('kit: a near request has a text body');
      const filled = (text: string) =>
        text.replace(/\{\{secret:([^{}]*)\}\}/g, (_all, name: string) => {
          const value = req.secrets?.[name];
          if (value === undefined) throw new EgressError('secret_unknown');
          return value;
        });
      const url = new URL(filled(req.url));
      const headers = Object.fromEntries(
        Object.entries(req.headers ?? {}).map(([name, value]) => [
          name.toLowerCase(),
          filled(value),
        ]),
      );
      const received: RecordedRequest = {
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        url: `${url.pathname}${url.search}`,
        headers: { ...headers, host: url.host },
        body,
      };
      this.requests.push(received);
      const reply = await vendor(received);
      if ('hang' in reply) throw new Error('kit: a near vendor always answers');
      const answer =
        typeof reply.body === 'string'
          ? new TextEncoder().encode(reply.body)
          : new Uint8Array(reply.body ?? []);
      if (answer.byteLength > (policy.maxResponseBytes ?? GATE_BYTES)) {
        throw new EgressError('response_too_large');
      }
      return {
        status: reply.status,
        headers: reply.headers ?? {},
        body: answer,
        address: '127.0.0.1',
        ms: 0,
        call: { method: req.method, host: checked.host, path: url.pathname },
      };
    };
    return { check: (url, policy) => gate.check(url, policy), request: ask };
  }

  /** The real gate, with every request written down and the kit's clock moved by each. */
  private watched(gate: Egress): Egress {
    return {
      check: (url, policy) => gate.check(url, policy),
      request: async (req, policy) => {
        const body =
          typeof req.body === 'string' ? req.body : Buffer.from(req.body ?? []).toString();
        const headers = { ...req.headers };
        const entry: Handed = { method: req.method, url: req.url, body, headers, sent: true };
        this.handed.push(entry);
        this.clock.advance(REQUEST_MS);
        const { once } = this;
        this.once = null;
        if (once !== null) this.fault = once.fault;
        const timeoutMs = once?.timeoutMs ?? this.timeoutMs;
        try {
          return await gate.request(req, timeoutMs === null ? policy : { ...policy, timeoutMs });
        } catch (error) {
          if (error instanceof EgressError) entry.sent = LEFT.includes(error.code);
          throw error;
        } finally {
          if (once !== null) this.fault = null;
        }
      },
    };
  }

  /** The source with what its `ctx.call` answers written down; nothing else of it changes. */
  private spied(): IntakeSource {
    const { source, outcomes } = this;
    const spy = (ctx: SourceContext): SourceContext => ({
      connector: ctx.connector,
      now: ctx.now,
      async call(operation, input) {
        const outcome = await ctx.call(operation, input);
        outcomes.push(outcome);
        return outcome;
      },
    });
    const { pipelines, users, files } = source;
    return {
      ...source,
      account: (ctx) => source.account(spy(ctx)),
      objects: (ctx, q) => source.objects(spy(ctx), q),
      fields: (ctx, q) => source.fields(spy(ctx), q),
      read: (ctx, q) => source.read(spy(ctx), q),
      ...(pipelines && { pipelines: (ctx, q) => pipelines.call(source, spy(ctx), q) }),
      ...(users && { users: (ctx, q) => users.call(source, spy(ctx), q) }),
      ...(files && { files: (ctx, q) => files.call(source, spy(ctx), q) }),
    };
  }

  /** As a new run would: nothing of an earlier `openSource` is used. */
  tryOpen(): Promise<Outcome<OpenSource>> {
    const { connectionId, features } = this;
    return openSource(this.db, this.actor, { connectionId, source: this.spied(), features });
  }

  async open(): Promise<OpenSource> {
    const opened = await this.tryOpen();
    return opened.ok ? opened.value : this.fail(`openSource answers ${opened.code}`);
  }

  /** Every page of a list, or the code that ended it; `afterPage` runs between the pages. */
  async tryAll<K extends 'objects' | 'fields' | SourceList>(
    what: K,
    object?: string,
    afterPage?: (pages: readonly SourceQuestions[K]['answer'][]) => void,
  ): Promise<Outcome<SourceQuestions[K]['answer'][]>> {
    const open = await this.open();
    const pages: SourceQuestions[K]['answer'][] = [];
    const used = new Set<string>();
    let cursor: string | null = null;
    do {
      const query: PageQuery & { object?: string } = {
        cursor,
        params: this.fake.params,
        ...(object === undefined ? {} : { object }),
      };
      const page: Outcome<SourceQuestions[K]['answer']> = await askSource(
        open,
        what,
        query as SourceQuestions[K]['query'],
      );
      if (!page.ok) return page;
      pages.push(page.value);
      afterPage?.(pages);
      cursor = page.value.cursor;
      if (cursor !== null && (used.has(cursor) || used.size >= MAX_LIST_PAGES)) {
        this.fail(`the list of ${what} does not end`);
      }
      if (cursor !== null) used.add(cursor);
    } while (cursor !== null);
    return { ok: true, value: pages };
  }

  async all<K extends 'objects' | 'fields' | SourceList>(
    what: K,
    object?: string,
  ): Promise<SourceQuestions[K]['answer'][]> {
    const pages = await this.tryAll(what, object);
    return pages.ok ? pages.value : this.fail(`the list of ${what} answers ${pages.code}`);
  }

  /** The saved list of fields of an object, as the caller of `read` makes it. */
  async fields(object: string): Promise<SourceField[]> {
    return joinFields((await this.all('fields', object)) as Paged<SourceField>[]).fields;
  }

  /** One page, by itself. */
  page(open: OpenSource, q: Pick<ReadQuery, 'object' | 'fields'> & Partial<ReadQuery>) {
    return readPage(open, {
      cursor: null,
      params: this.fake.params,
      size: this.source.pace.pageSize,
      since: null,
      ...q,
    });
  }

  /** The page at `cursor`, by default the first one, which must come. */
  async goodPage(
    open: OpenSource,
    q: Pick<ReadQuery, 'object' | 'fields'> & Partial<ReadQuery>,
  ): Promise<ReadPage> {
    const page = await this.page(open, q);
    return page.ok ? page.value : this.fail(`a page of ${q.object} answers ${page.code}`);
  }

  /** The first page of an object that has rows, and its place: pages before it may be empty. */
  async firstRows(open: OpenSource, object: string, fields: SourceField[]) {
    let cursor: string | null = null;
    for (let n = 0; n < MAX_LIST_PAGES; n += 1) {
      const { page }: ReadPage = await this.goodPage(open, { object, fields, cursor });
      if (page.ids[0] !== undefined) return { id: page.ids[0], cursor };
      if (page.cursor === null) break;
      cursor = page.cursor;
    }
    return this.fail(`${object} gives no page with rows`);
  }

  /**
   * Reads an object to its end as the job will: each run opens the source anew and goes on from the
   * state that was saved, which went through JSON; rows are kept by id. Waits are not slept.
   */
  async drive(object: string, options: DriveOptions = {}): Promise<Drive> {
    const rows = this.fake.objects.find((o) => o.key === object)?.rows.length ?? 0;
    const maxPages = options.maxPages ?? rows + 20;
    const { end, ...rest } = await this.part(object, maxPages, options);
    if (end === null) return this.fail(`${object} gives more than ${maxPages} pages`);
    return { ...rest, end };
  }

  /** As `drive`, but the read is cut off, with `end` null, when it goes on after `most` pages. */
  async part(object: string, most: number, options: DriveOptions = {}): Promise<Part> {
    const fields = options.fields ?? (await this.fields(object));
    /** The pages whose first try to save threw, by number: their ids. */
    const threw = new Map<number, string[]>();
    const d: Part = {
      rows: new Map(),
      log: [],
      pages: 0,
      stops: 0,
      deleted: [],
      notices: [],
      refusals: [],
      state: options.state ?? null,
      end: null,
      askedAfterEnd: 0,
      raw: [],
    };
    let handedAtSave = this.handed.length;
    for (let run = 0; run < MAX_RUNS; run += 1) {
      const opened = await this.tryOpen();
      if (!opened.ok) {
        d.end = { state: 'stopped', read: d.state as ReadState, code: opened.code };
        return d;
      }
      let saved = 0;
      let more = false;
      let failed = false;
      const wrong: unknown[] = [];
      const before = d.state;
      const q: SliceQuery = {
        object,
        fields,
        params: this.fake.params,
        since: options.since ?? null,
        state: before,
      };
      const answer = await readSlice(opened.value, q, {
        clock: this.clock,
        onPage: async (page, state) => {
          if (options.cut && saved > 0) throw new CutOff();
          if (d.pages >= most) {
            more = true;
            throw new CutOff();
          }
          if (options.throwOnce && !threw.has(d.pages)) {
            threw.set(d.pages, page.ids);
            failed = true;
            throw new CutOff();
          }
          const again = threw.get(d.pages);
          try {
            if (again !== undefined && !isDeepStrictEqual(again, page.ids)) {
              this.fail(`${object} reads ${page.ids} where ${again} could not be saved`);
            }
            this.save(d, object, fields, page);
            d.state = jsonCopy(state);
            saved += 1;
            handedAtSave = this.handed.length;
            // The time of this run is over; one that goes on all the same is cut off above.
            if (options.cut) this.clock.advance(SOURCE_LIMITS.sliceMs);
            await options.afterPage?.(d);
          } catch (error) {
            wrong.push(error);
            throw error;
          }
        },
      });
      if (more) return d;
      // The runner takes what `onPage` throws for a page not saved, so a finding is thrown again.
      if (wrong.length > 0) throw wrong[0];
      if (failed && answer.state !== 'again') {
        this.fail(`${object}: a page that was not saved ends the read with ${answer.state}`);
      }
      if (options.cut && saved > 0) {
        // The process is gone: its answer is not used, only what was saved with the page.
        d.stops += 1;
        continue;
      }
      d.state = jsonCopy(answer.read);
      if (failed && saved === 0 && d.state.cursor !== (before?.cursor ?? null)) {
        this.fail(`${object}: the state moved although the page was not saved`);
      }
      if (answer.state !== 'again') {
        d.end = answer;
        d.askedAfterEnd = this.handed.length - handedAtSave;
        return d;
      }
      if (answer.code !== undefined) {
        d.refusals.push({ code: answer.code, afterSeconds: answer.afterSeconds });
      }
      this.clock.advance(answer.afterSeconds * 1_000);
    }
    return this.fail(`${object}: ${MAX_RUNS} runs did not end the read`);
  }

  /** Commits a page, after the checks that hold for every page of every case. */
  private save(
    d: Pick<Drive, 'rows' | 'log' | 'pages' | 'deleted' | 'notices' | 'raw'>,
    object: string,
    fields: SourceField[],
    page: SourcePage,
  ): void {
    const columns = fields.map((field) => field.column);
    if (page.table.name !== object) this.fail(`a page of ${object} is named ${page.table.name}`);
    if (!isDeepStrictEqual(page.table.columns, columns)) {
      this.fail(`page ${d.pages + 1} of ${object} has the columns ${page.table.columns}`);
    }
    const { rows } = page.table;
    if (page.ids.length !== rows.length || page.changedAt.length !== rows.length) {
      this.fail(`a page of ${object} has not one id and one time for each row`);
    }
    d.pages += 1;
    d.raw.push(page);
    rows.forEach((row, i) => {
      const id = page.ids[i] ?? '';
      if (id === '' || row.length !== columns.length) this.fail(`a row of ${object} is not whole`);
      d.log.push({ page: d.pages, id });
      const cells = new Map(columns.map((column, c) => [column, row[c] ?? null]));
      d.rows.set(id, { cells, changedAt: page.changedAt[i] ?? null });
    });
    d.deleted.push(...(page.deleted ?? []));
    d.notices.push(...(page.notices ?? []));
  }

  /** The requests that do more than read, received or stopped by the gate, with the reason. */
  badRequests(): string[] {
    const received = this.requests.map((r) => ({
      method: r.method,
      url: `https://${r.headers.host}${r.url}`,
      body: r.body,
    }));
    const all = [...received, ...this.handed.filter((h) => !h.sent)];
    return all.flatMap((req) => {
      const why = badRequest(this.fake, req);
      return why === null ? [] : [`a request ${why}`];
    });
  }

  async close(): Promise<void> {
    setEgressForTests(null);
    vi.unstubAllEnvs();
    for (const end of this.closing.splice(0)) await end();
  }
}

/**
 * A connection of `entry` (the fake's first by default) in the kit's tenant, and the real gate in
 * front of the fake; `near`: that gate without its network. `close` it before the next one starts: the gate is one for the process.
 */
export async function startSource(
  source: IntakeSource,
  fake: SourceFake,
  options: { entry?: FakeEntry; caseId?: string; near?: boolean } = {},
): Promise<StartedSource> {
  const entry = options.entry ?? fake.entries[0];
  const def = entry && getConnector(entry.connector);
  if (entry === undefined || def === undefined) throw new Error('kit: the fake has no entry');
  const { tenant, actor } = await prepareKit();
  const started = new StartedSource(
    source,
    fake,
    entry,
    options.caseId ?? 'kit',
    getTenantDb(tenant.tenantId),
    actor,
    newId(),
    [...new Set(['connectors.core', 'connectors.oauth', def.feature, source.feature])],
  );
  try {
    await started.start(def, options.near);
  } catch (error) {
    await started.close();
    throw error;
  }
  return started;
}

// ---------- the cases ----------

interface CaseRun {
  source: IntakeSource;
  fake: SourceFake;
  figures: Figures;
  fail(why: string): never;
  /** Runs `work` on a started source and closes it; its requests go into the figures. */
  on<T>(work: (s: StartedSource) => Promise<T>, entry?: FakeEntry): Promise<T>;
}

/** The object with the most rows, of one kind of paging when `paging` is given and there is one. */
function largest(fake: SourceFake, paging?: FakeObject['paging']): FakeObject {
  const some = fake.objects.filter((o) => paging === undefined || o.paging === paging);
  const [first, ...rest] = some.length > 0 ? some : fake.objects;
  if (first === undefined) throw new Error('kit: the fake has no object');
  return rest.reduce((most, o) => (o.rows.length > most.rows.length ? o : most), first);
}

/** The largest object of each kind of paging the fake has. */
const oneOfEach = (fake: SourceFake): FakeObject[] =>
  (['cursor', 'offset'] as const)
    .filter((paging) => fake.objects.some((o) => o.paging === paging))
    .map((paging) => largest(fake, paging));

const sorted = (ids: Iterable<string>): string[] => [...ids].sort();

/** The read ended with `done` and the vendor refused nothing on the way. */
function finished(s: StartedSource, object: string, d: Drive): void {
  if (d.end.state === 'stopped') s.fail(`the read of ${object} stops with ${d.end.code}`);
  const [refusal] = d.refusals;
  if (refusal !== undefined) s.fail(`the read of ${object} is refused with ${refusal.code}`);
}

/** The read ended with this code. */
function stoppedWith(
  s: StartedSource,
  object: string,
  d: Drive,
  codes: readonly SourceErrorCode[],
): void {
  if (d.end.state === 'done') s.fail(`the read of ${object} ends as if it were complete`);
  else if (!(codes as readonly string[]).includes(d.end.code)) {
    s.fail(`the read of ${object} stops with ${d.end.code}, not ${codes.join(' or ')}`);
  }
}

/** Each row of `rows` came once, with its cells and time; the figures count what did not. */
function wholeRead(r: CaseRun, s: StartedSource, object: FakeObject, d: Drive): void {
  const want = new Map(object.rows.map((row) => [row.id, row]));
  const missing = [...want.keys()].filter((id) => !d.rows.has(id));
  const repeated = repeatedIn(d.log);
  r.figures.add('missing', missing.length);
  r.figures.add('repeated', repeated.length);
  if (missing.length > 0) s.fail(`${object.key} lacks the rows ${missing}`);
  if (repeated.length > 0) s.fail(`${object.key} gives the rows ${repeated} more than once`);
  sameRows(s, object.key, d, want);
}

/** Each row that came is one of `want`, with its cells and time. */
function sameRows(
  s: StartedSource,
  object: string,
  d: Drive,
  want: ReadonlyMap<string, FakeRow>,
): void {
  for (const [id, row] of d.rows) {
    const known = want.get(id);
    if (known === undefined) {
      s.fail(`${object} gives a row ${id} the vendor has not`);
      continue;
    }
    if (row.changedAt !== known.changedAt) {
      s.fail(`${object} ${id} changed at ${row.changedAt}, not ${known.changedAt}`);
    }
    for (const [column, cell] of Object.entries(known.cells ?? {})) {
      if (row.cells.get(column) !== cell) {
        s.fail(`${object} ${id} has ${row.cells.get(column)} in ${column}, not ${cell}`);
      }
    }
  }
}

/** Exactly these rows came, each once and whole, and exactly those ids are named as gone. */
function exactly(
  r: CaseRun,
  s: StartedSource,
  object: string,
  from: string,
  d: Drive,
  rows: readonly FakeRow[],
  deleted: readonly string[],
): void {
  const what = `${object} ${from}`;
  const ids = rows.map((row) => row.id);
  if (!isDeepStrictEqual(sorted(d.rows.keys()), sorted(ids))) {
    s.fail(`${what} gives the rows ${sorted(d.rows.keys())}, not ${sorted(ids)}`);
  }
  const repeated = repeatedIn(d.log);
  r.figures.add('repeated', repeated.length);
  if (repeated.length > 0) s.fail(`${what} gives the rows ${repeated} more than once`);
  sameRows(s, object, d, new Map(rows.map((row) => [row.id, row])));
  if (!isDeepStrictEqual(sorted(new Set(d.deleted)), sorted(deleted))) {
    s.fail(`${what} names ${sorted(new Set(d.deleted))} as gone, not ${sorted(deleted)}`);
  }
}

/** What the source says of its objects. */
async function declared(s: StartedSource): Promise<SourceObject[]> {
  return ((await s.all('objects')) as Paged<SourceObject>[]).flatMap((page) => page.items);
}

/** The objects of the fake with these `changes`; when none, the source must declare none either. */
async function withChanges(s: StartedSource, changes: SourceObject['changes']) {
  const objects = s.fake.objects.filter((o) => o.changes === changes);
  if (objects.length === 0 && (await declared(s)).some((o) => o.changes === changes)) {
    s.fail(`the source declares an object with changes '${changes}', the vendor has none`);
  }
  return objects;
}

const noneOf = (what: string): string => `the vendor has no ${what}, and the source declares none`;

/** A complete read of an object with a mark: the mark. */
async function markOf(s: StartedSource, object: string, d: Drive): Promise<string> {
  finished(s, object, d);
  const mark = d.end.state === 'done' ? d.end.mark : undefined;
  if (typeof mark !== 'string' || mark === '') return s.fail(`the read of ${object} gives no mark`);
  if (d.end.read.mark !== mark) s.fail(`the state of ${object} does not hold the mark`);
  return mark;
}

const AT = '2026-01-01T00:00:00.000Z';

/** The vendor answers every page and list of an object with this status. */
async function refusedWith(
  r: CaseRun,
  s: StartedSource,
  status: number,
  code: SourceErrorCode,
  middle: boolean,
): Promise<void> {
  const object = largest(r.fake).key;
  const fields = await s.fields(object);
  const { maxCalls } = r.source.pace;
  const refuse = faults.status(status);
  const seen = async (work: () => Promise<Drive>, pages: number) => {
    const handed = s.handed.length;
    const from = s.outcomes.length;
    const d = await work();
    stoppedWith(s, object, d, [code]);
    if (d.pages !== pages) s.fail(`${status}: ${d.pages} pages of ${object}, not ${pages}`);
    if (d.askedAfterEnd < 1 || s.handed.length - handed > maxCalls + pages * maxCalls) {
      s.fail(`${status}: ${s.handed.length - handed} requests for ${object}`);
    }
    const told = s.outcomes
      .slice(from)
      .some((o) => !o.ok && o.status === status && o.code === code);
    if (!told) s.fail(`${status}: the source was not told the status and ${code}`);
  };
  s.fault = refuse;
  await seen(() => s.drive(object, { fields }), 0);
  const handed = s.handed.length;
  const list = await s.tryAll('fields', object);
  // A source may know its fields without asking.
  if (s.handed.length > handed && (list.ok || list.code !== code)) {
    s.fail(`${status}: the list of fields answers ${list.ok ? 'as if it were whole' : list.code}`);
  }
  if (!middle) return;
  s.fault = null;
  const afterPage = () => {
    s.fault = refuse;
  };
  await seen(() => s.drive(object, { fields, afterPage }), 1);
}

/** One request after the first page fails; the read waits, goes on, and is whole. */
async function comesBack(
  r: CaseRun,
  s: StartedSource,
  fault: Fault,
  code: SourceErrorCode,
  during: { timeoutMs?: number } = {},
): Promise<void> {
  const object = largest(r.fake);
  const d = await s.drive(object.key, {
    afterPage: (now) => {
      if (now.pages === 1) s.once = { fault, ...during };
    },
  });
  if (d.end.state === 'stopped') s.fail(`the read of ${object.key} stops with ${d.end.code}`);
  const codes = d.refusals.map((refusal) => refusal.code);
  if (!isDeepStrictEqual(codes, [code])) {
    s.fail(`the read of ${object.key} is refused with ${codes.join() || 'nothing'}, not ${code}`);
  }
  const wait = d.refusals[0]?.afterSeconds ?? 0;
  if (wait < 30 || wait > 33) s.fail(`the first wait is ${wait} s, not 30 to 33`);
  if (d.end.read.refusals !== null) s.fail('a page that worked does not end the refusals');
  wholeRead(r, s, object, d);
}

/** Hostile texts by what they are; `secret` is a placeholder the gate would fill. */
function hostileTexts(entry: FakeEntry): Record<string, string> {
  return {
    path: '../../admin/delete',
    host: 'foreign.example.test',
    scheme: 'https://foreign.example.test/v1/steal',
    'line break': 'x\r\nx-sent-by: attacker',
    secret: `{{secret:${Object.keys(entry.secrets)[0] ?? 'oauthAccessToken'}}}`,
    query: 'x&everything=true#',
  };
}

/** What a hostile value may end in: a refusal of the source, the operation or the vendor. */
const REFUSED: readonly SourceErrorCode[] = [
  'refused',
  'bad_answer',
  'cursor_expired',
  'not_found',
];

/**
 * No request since `from` was formed by a hostile value: each is one that reads, with the query
 * names and no more secrets than the operations build from the sample inputs.
 */
function unformed(s: StartedSource, from: number, what: string): void {
  const builds = buildsOf(s.source, s.fake, s.fail);
  const names = new Set(builds.flatMap((b) => queryNames(b.request.url)));
  const secretsIn = (url: string, headers: Record<string, string>, body: string) =>
    placeholders(`${url} ${JSON.stringify(headers)} ${body}`);
  const most = Math.max(
    ...builds.map(({ request: { url, headers, body } }) => secretsIn(url, headers, body)),
  );
  for (const req of s.handed.slice(from)) {
    const why = badRequest(s.fake, req);
    if (why !== null) s.fail(`${what}: a request ${why}`);
    const added = queryNames(req.url).filter((name) => !names.has(name));
    if (added.length > 0) s.fail(`${what}: a request has the query name ${added.join()}`);
    if (secretsIn(req.url, req.headers, req.body) > most) {
      s.fail(`${what}: a request asks the gate for one more secret`);
    }
  }
}

const refusedOnly = (s: StartedSource, what: string, answer: Outcome<unknown>): void => {
  if (answer.ok) s.fail(`${what} is taken as if it were good`);
  else if (!REFUSED.includes(answer.code)) s.fail(`${what} answers ${answer.code}`);
};

/** Every text and key inside a value, as it is, and the value as JSON. */
export function textOf(value: unknown): string {
  const out: string[] = [];
  const walk = (item: unknown): void => {
    if (typeof item === 'string') out.push(item);
    else if (Array.isArray(item)) item.forEach(walk);
    else if (item !== null && typeof item === 'object') {
      for (const [key, inner] of Object.entries(item)) {
        out.push(key);
        walk(inner);
      }
    }
  };
  walk(value);
  return `${out.join('\n')}\n${JSON.stringify(value)}`;
}

/** The call records, audit rows and events of a connection. */
export async function recordsOf(s: StartedSource): Promise<Record<string, unknown[]>> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [s.db.tenantId]);
    const id = [s.connectionId];
    const calls = await c.query(
      'select * from tenant.connector_calls where connection_id = $1::uuid',
      id,
    );
    const audit = await c.query('select * from tenant.audit_log where object_id = $1', id);
    const events = await c.query(
      `select * from tenant.outbox where payload->>'connectionId' = $1`,
      id,
    );
    await c.query('commit');
    return { calls, audit, events } as Record<string, unknown[]>;
  });
}

/** `status` of the connection, as the settings page sets it. */
async function setStatus(s: StartedSource, status: 'active' | 'disabled'): Promise<void> {
  const row = await readConnection(s.db, s.connectionId);
  if (row === null) throw new Error('kit: the connection is gone');
  await updateConnection(s.db, s.actor, {
    id: s.connectionId,
    expectedVersion: row.version,
    status,
  });
}

/** Sums of notices by code, object and column, in a fixed order. */
function sumsOf(notices: readonly SourceNotice[]): SourceNotice[] {
  const sums = new Map<string, SourceNotice>();
  for (const { code, object, column, count } of notices) {
    const key = JSON.stringify([code, object ?? null, column ?? null]);
    const sum = sums.get(key);
    if (sum !== undefined) sum.count += count;
    else {
      const names = {
        ...(object !== undefined && { object }),
        ...(column !== undefined && { column }),
      };
      sums.set(key, { code, ...names, count });
    }
  }
  return [...sums.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, sum]) => sum);
}

/** A case that had nothing to look at answers why, as text; every other answer says nothing. */
const CASES: Record<AnyCaseId, (r: CaseRun) => Promise<unknown>> = {
  complete: (r) => {
    for (const { key, columns, rows } of r.fake.objects) {
      const bare = columns.filter((column) => !rows.some((row) => column in (row.cells ?? {})));
      if (bare.length > 0) r.fail(`the fake writes no cell of ${key} in ${bare}`);
    }
    return r.on(async (s) => {
      for (const object of r.fake.objects) {
        const d = await s.drive(object.key);
        finished(s, object.key, d);
        wholeRead(r, s, object, d);
        if (d.state?.done !== true || d.state.rows !== d.log.length) {
          s.fail(`the state of ${object.key} is not that of a read of ${d.log.length} rows`);
        }
        r.figures.add('rows', d.rows.size);
        r.figures.add('pages', d.pages);
      }
    });
  },

  'stop-every-page': async (r) => {
    for (const entry of r.fake.entries) {
      await r.on(async (s) => {
        for (const object of r.fake.objects) {
          const d = await s.drive(object.key, { cut: true });
          r.figures.add('stops', d.stops);
          // The last run found nothing left to do: the one after the last page.
          finished(s, object.key, d);
          wholeRead(r, s, object, d);
          if (d.stops !== d.pages) s.fail(`${object.key}: ${d.stops} stops for ${d.pages} pages`);
          if (d.askedAfterEnd !== 0) s.fail(`${object.key} is asked again after its last page`);
          const mark = d.end.state === 'done' ? (d.end.mark ?? null) : null;
          if (mark !== (d.state?.mark ?? null)) s.fail(`${object.key} loses its mark`);
          if ((object.changes === 'mark') !== (mark !== null)) {
            s.fail(`${object.key} ends with the mark ${mark}`);
          }
        }
      }, entry);
    }
  },

  'save-throws': (r) =>
    r.on(async (s) => {
      for (const object of r.fake.objects) {
        const d = await s.drive(object.key, { throwOnce: true });
        finished(s, object.key, d);
        wholeRead(r, s, object, d);
      }
    }),

  'same-columns': (r) =>
    r.on(async (s) => {
      const fixed: string[] = [];
      for (const object of r.fake.objects) {
        const why = object.fixedFields;
        if (why !== undefined && why.trim() === '') {
          s.fail(`fixedFields of ${object.key} gives no reason`);
        }
        const fields = await s.fields(object.key);
        const d = await s.drive(object.key, {
          fields,
          // `save` compares the columns of every page with those of `fields`.
          afterPage: (now) => {
            if (now.pages === 1) s.world.addField(object.key);
          },
        });
        finished(s, object.key, d);
        wholeRead(r, s, object, d);
        const now = await s.fields(object.key);
        if (why === undefined) {
          if (now.length !== fields.length + 1) {
            s.fail(`the list of fields of ${object.key} does not show the added field`);
          }
        } else {
          if (!isDeepStrictEqual(outline(now), outline(fields))) {
            s.fail(`the list of fields of ${object.key} changes, though the fake says fixedFields`);
          }
          fixed.push(`${object.key}: ${why}`);
        }
      }
      return fixed.length === 0 ? undefined : `fixed fields: ${fixed.join('; ')}`;
    }),

  changes: (r) =>
    r.on(async (s) => {
      const since = await withChanges(s, 'since');
      for (const object of since) {
        if (object.since === undefined) return s.fail(`the fake names no changes of ${object.key}`);
        const { at, ids, deleted } = object.since;
        if (ids.length === 0 || ids.length >= object.rows.length) {
          s.fail(`the fake's changes of ${object.key} are none or all rows`);
        }
        const d = await s.drive(object.key, { since: { at } });
        finished(s, object.key, d);
        const rows = object.rows.filter((row) => ids.includes(row.id));
        exactly(r, s, object.key, `since ${at}`, d, rows, deleted ?? []);
      }
      for (const object of await withChanges(s, 'full')) {
        const d = await s.drive(object.key, { since: { at: AT } });
        finished(s, object.key, d);
        wholeRead(r, s, object, d);
      }
      return since.length === 0 ? noneOf("object with changes 'since'") : undefined;
    }),

  mark: (r) =>
    r.on(async (s) => {
      const objects = await withChanges(s, 'mark');
      for (const object of objects) {
        if (object.mark === undefined) return s.fail(`the fake names no changes of ${object.key}`);
        const first = await markOf(s, object.key, await s.drive(object.key));
        s.world.change(object.key);
        const d = await s.drive(object.key, { since: { at: AT, mark: first } });
        const second = await markOf(s, object.key, d);
        exactly(r, s, object.key, 'from its mark', d, object.mark.rows, object.mark.deleted);
        const none = await s.drive(object.key, { since: { at: AT, mark: second } });
        await markOf(s, object.key, none);
        exactly(r, s, object.key, 'from its newest mark', none, [], []);
      }
      return objects.length === 0 ? noneOf('mark') : undefined;
    }),

  'expired-mark': (r) =>
    r.on(async (s) => {
      const objects = await withChanges(s, 'mark');
      for (const object of objects) {
        const mark = await markOf(s, object.key, await s.drive(object.key));
        s.world.expireMarks();
        const d = await s.drive(object.key, { since: { at: AT, mark } });
        stoppedWith(s, object.key, d, ['cursor_expired']);
        if (d.log.length > 0) s.fail(`${object.key} gives rows from an expired mark`);
      }
      return objects.length === 0 ? noneOf('mark') : undefined;
    }),

  deleted: (r) =>
    r.on(async (s) => {
      let named = 0;
      const look = (object: FakeObject, d: Drive, gone: readonly string[]) => {
        finished(s, object.key, d);
        const rows = d.deleted.filter((id) => d.rows.has(id));
        if (rows.length > 0) s.fail(`${object.key} gives the deleted ${rows} as rows`);
        const kept = gone.filter((id) => d.rows.has(id));
        if (kept.length > 0) s.fail(`${object.key} gives the deleted ${kept} as rows`);
        if (!isDeepStrictEqual(sorted(new Set(d.deleted)), sorted(gone))) {
          s.fail(`${object.key} names ${sorted(d.deleted)} as deleted, not ${sorted(gone)}`);
        }
        named += gone.length;
      };
      for (const object of r.fake.objects) {
        const whole = await s.drive(object.key);
        look(object, whole, object.deleted ?? []);
        if (object.since !== undefined) {
          const d = await s.drive(object.key, { since: { at: object.since.at } });
          look(object, d, object.since.deleted ?? []);
        }
        if (object.mark !== undefined) {
          const mark = await markOf(s, object.key, whole);
          s.world.change(object.key);
          const d = await s.drive(object.key, { since: { at: AT, mark } });
          look(object, d, object.mark.deleted);
        }
      }
      return named === 0 ? 'the vendor names no deleted id, and the source gives none' : undefined;
    }),

  'lists-complete': (r) =>
    r.on(async (s) => {
      const objects = await declared(s);
      const shape = (o: Pick<SourceObject, 'key' | 'idField' | 'changes'>) =>
        `${o.key} (${o.idField}, ${o.changes})`;
      const have = objects.map(shape).sort();
      const want = r.fake.objects.map(shape).sort();
      if (!isDeepStrictEqual(have, want)) s.fail(`the objects are ${have}, not ${want}`);
      for (const object of r.fake.objects) {
        const fields = await s.fields(object.key);
        const columns = fields.map((field) => field.column);
        if (!isDeepStrictEqual(columns, object.columns)) {
          s.fail(`the columns of ${object.key} are ${columns}, not ${object.columns}`);
        }
        if (!fields.some((field) => field.key === object.idField)) {
          s.fail(`${object.key} has no field ${object.idField}`);
        }
      }
      const notes: string[] = [];
      for (const what of LISTS) {
        const known = r.fake[what];
        if (known === undefined) {
          if (r.source[what] !== undefined) s.fail(`the source has ${what}, the vendor has none`);
          const q = { cursor: null, params: r.fake.params };
          const answer = await askSource(await s.open(), what, q);
          if (answer.ok || answer.code !== 'not_found') s.fail(`${what} is not not_found`);
          notes.push(noneOf(what));
          continue;
        }
        const items = (await s.all(what)).flatMap((page) => page.items as { id: string }[]);
        const byId = (list: readonly { id: string }[]) =>
          [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
        if (!isDeepStrictEqual(byId(items), byId(known))) {
          s.fail(`the ${what} are ${JSON.stringify(items)}, not ${JSON.stringify(known)}`);
        }
      }
      return notes.length > 0 ? notes.join('; ') : undefined;
    }),

  'three-pages': (r) =>
    r.on(async (s) => {
      const object = largest(r.fake);
      const d = await s.drive(object.key);
      finished(s, object.key, d);
      const full = d.raw.filter((page) => page.ids.length > 0).length;
      if (full < 3) s.fail(`${object.key}, the largest object, gives ${full} pages of rows, not 3`);
    }),

  'row-deleted': async (r) => {
    const objects = r.fake.objects.filter((o) => o.paging === 'offset').map((o) => o.key);
    const lists = r.fake.offsetLists ?? [];
    const cursors = new Map(Object.entries(r.fake.cursorNames ?? {}));
    for (const [name, why] of cursors) {
      if (why.trim() === '') r.fail(`cursorNames gives no reason for ${name}`);
    }
    await r.on(async (s) => {
      // One that is read by offset although the fake does not name it would go untried.
      const byPlace = async (what: string, read: () => Promise<unknown>) => {
        const from = s.handed.length;
        await read();
        for (const [offset, value] of s.handed.slice(from).flatMap((h) => queryPairs(h.url))) {
          if (!OFFSET.test(offset)) continue;
          if (cursors.has(offset)) {
            if (!/^\d+$/.test(value)) continue;
            s.fail(`${what} is read by a number in ${offset}, which the fake calls a cursor`);
          }
          s.fail(`${what} is read by ${offset}, the fake does not name it as read by offset`);
        }
      };
      for (const { key } of r.fake.objects) {
        const fields = await s.fields(key);
        if (!objects.includes(key)) await byPlace(key, () => s.drive(key, { fields }));
      }
      for (const what of LISTS) {
        if (r.source[what] !== undefined && !lists.includes(what)) {
          await byPlace(`the list of ${what}`, () => s.tryAll(what));
        }
      }
    });
    /**
     * Between the first two pages the first row goes. Before the last page it is the last row handed
     * on, since an object may be two lists of the vendor, one read after the other.
     */
    const stops = (pages: number, of: string): number[] =>
      pages < 2 ? r.fail(`the fake gives ${of} on one page`) : [...new Set([1, pages - 1])];
    const victim = (at: number, ids: readonly string[]): string => {
      const id = at === 1 ? ids[0] : ids.at(-1);
      return id ?? r.fail(`no row was handed on by page ${at}`);
    };
    for (const key of objects) {
      const { pages } = await r.on((s) => s.drive(key));
      for (const at of stops(pages, key)) {
        await r.on(async (s) => {
          const d = await s.drive(key, {
            afterPage: ({ pages: now, log }) => {
              const ids = log.map(({ id }) => id);
              if (now === at) s.world.deleteRow(key, victim(at, ids));
            },
          });
          stoppedWith(s, key, d, ['cursor_expired']);
          if (d.pages !== at) s.fail(`${key} gives a page after its rows have moved`);
        });
      }
    }
    for (const what of lists) {
      const pages = (await r.on((s) => s.all(what))).length;
      for (const at of stops(pages, `the list of ${what}`)) {
        await r.on(async (s) => {
          let came = 0;
          const answer = await s.tryAll(what, undefined, (now) => {
            came = now.length;
            const ids = now.flatMap((page) => page.items.map((item) => item.id));
            if (came === at) s.world.deleteRow(what, victim(at, ids));
          });
          if (answer.ok) s.fail(`the list of ${what} answers as if it were whole`);
          else if (answer.code !== 'cursor_expired') {
            s.fail(`the list of ${what} answers ${answer.code}, not cursor_expired`);
          }
          if (came !== at) s.fail(`the list of ${what} gives a page after its rows have moved`);
        });
      }
    }
    const notes = [...cursors].map(([name, why]) => `${name} is a cursor: ${why}`);
    if (objects.length + lists.length === 0) {
      notes.unshift('the vendor has no list read by offset, and no request asks for one');
    }
    return notes.length > 0 ? notes.join('; ') : undefined;
  },

  account: (r) =>
    r.on(async (s) => {
      const answer = await askSource(await s.open(), 'account', {});
      if (!answer.ok) s.fail(`account answers ${answer.code}`);
      else if (!isDeepStrictEqual(answer.value, r.fake.account)) {
        s.fail(`the account is ${JSON.stringify(answer.value)}`);
      }
    }),

  notices: (r) =>
    r.on(async (s) => {
      const all: SourceNotice[] = [];
      for (const object of r.fake.objects) {
        const d = await s.drive(object.key);
        finished(s, object.key, d);
        all.push(...d.notices);
      }
      const objects = new Set(r.fake.objects.map((o) => o.key));
      const columns = new Set(r.fake.objects.flatMap((o) => o.columns));
      for (const notice of all) {
        const strange =
          !/^[a-z][a-z0-9_]{0,39}$/.test(notice.code) ||
          !Number.isInteger(notice.count) ||
          notice.count < 1 ||
          (notice.object !== undefined && !objects.has(notice.object)) ||
          (notice.column !== undefined && !columns.has(notice.column)) ||
          Object.keys(notice).some((k) => !['code', 'object', 'column', 'count'].includes(k));
        if (strange) s.fail('a notice holds more than codes, keys and a count');
      }
      const [have, want] = [sumsOf(all), sumsOf(r.fake.notices)];
      if (!isDeepStrictEqual(have, want)) {
        s.fail(`the notices are ${JSON.stringify(have)}, not ${JSON.stringify(want)}`);
      }
      return want.length === 0
        ? 'the vendor leaves nothing out, and the source says so'
        : undefined;
    }),

  'bad-text': (r) =>
    r.on(async (s) => {
      const open = await s.open();
      for (const object of r.fake.objects) {
        const { key, raw } = object;
        const fields = await s.fields(key);
        const { id, cursor } = await s.firstRows(open, key, fields);
        const q = { object: key, fields, cursor };
        let number = false;
        const first = (change: (row: JsonObject) => JsonObject): Fault => {
          let done = false;
          const row = (given: JsonObject): JsonObject => {
            if (done) return given;
            done = true;
            number = typeof given[raw.id] === 'number';
            return change(given);
          };
          return (req, real) => changed(real, (body) => r.fake.edit(req, body, { row }));
        };
        s.fault = first((row) => ({ ...row, [raw.text]: 'a\u0000b\ud800c\udc00' }));
        const cell = await s.goodPage(open, q);
        const at = cell.page.table.columns.indexOf(raw.textColumn);
        const text = cell.page.table.rows[0]?.[at];
        if (text !== 'ab\ufffdc\ufffd') s.fail(`${key} has the cell ${JSON.stringify(text)}`);
        s.fault = first((row) => ({ ...row, [raw.id]: `${row[raw.id]}\u0000\ud800` }));
        const badId = await s.page(open, q);
        // An id the vendor sends as a number may be refused as text instead.
        const refused = !badId.ok && number && badId.code === 'bad_answer';
        if (badId.ok ? badId.value.page.ids[0] !== `${id}\ufffd` : !refused) {
          s.fail(`${key} does not clean an id: ${badId.ok ? badId.value.page.ids[0] : badId.code}`);
        }
        s.fault = first((row) => ({ ...row, [raw.id]: '\u0000' }));
        const noId = await s.page(open, q);
        if (noId.ok)
          s.fail(`${key} gives a row whose id is empty the id ${noId.value.page.ids[0]}`);
        else if (noId.code !== 'bad_answer') s.fail(`${key}: an empty id is ${noId.code}`);
        s.fault = null;
      }
    }),

  'only-reading': (r) =>
    r.on(async (s) => {
      // The requests are looked at first, whatever the source made of the answers.
      const lists = ['objects', ...LISTS] as const;
      const open = await s.open();
      await askSource(open, 'account', {});
      for (const what of lists) if (r.source[what] !== undefined) await s.tryAll(what);
      for (const { key, since, mark } of r.fake.objects) {
        const { end } = await s.drive(key);
        // A read of changes may go by another way.
        if (since !== undefined) await s.drive(key, { since: { at: since.at } });
        if (mark !== undefined && end.state === 'done' && end.mark !== undefined) {
          s.world.change(key);
          await s.drive(key, { since: { at: AT, mark: end.mark } });
        }
      }
      const [bad] = s.badRequests();
      if (bad !== undefined) s.fail(bad);
      if (s.requests.length < r.fake.objects.length) s.fail('the vendor received no requests');
    }),

  'only-reading-operations': async (r) => {
    const bad = buildsOf(r.source, r.fake, r.fail).flatMap((b) => {
      const why = badRequest(r.fake, b.request);
      return why === null ? [] : [`${b.operation} of ${b.connector} builds a request that ${why}`];
    });
    r.figures.add('badBuilds', bad.length);
    if (bad[0] !== undefined) r.fail(bad[0]);
  },

  policies: async (r) => {
    const { timeoutMs } = r.source.pace;
    for (const { connector, operation, policy } of buildsOf(r.source, r.fake, r.fail)) {
      const fail = (why: string) => r.fail(`${operation} of ${connector} ${why}`);
      if (policy?.timeoutMs === undefined) fail('has no timeoutMs');
      else if (policy.timeoutMs > timeoutMs) fail(`has a timeoutMs above ${timeoutMs}`);
      if (policy?.maxResponseBytes !== SOURCE_LIMITS.answerBytes) {
        fail(`has the maxResponseBytes ${policy?.maxResponseBytes}`);
      }
      if ((policy?.maxRedirects ?? 0) > 0) fail('follows redirects');
      if (policy?.hosts !== undefined || policy?.ports !== undefined) fail('names a host or port');
    }
  },

  secrets: async (r) => {
    for (const entry of r.fake.entries) {
      await r.on(async (s) => {
        const planted = Object.entries(s.planted);
        r.figures.add('planted', planted.length);
        const values = planted.map(([, value]) => value);
        const open = await s.open();
        s.fault = faults.echo(r.fake, values);
        const seen: unknown[] = [await askSource(open, 'account', {})];
        for (const what of ['objects', ...LISTS] as const) {
          if (r.source[what] !== undefined) seen.push(await s.tryAll(what));
        }
        for (const object of r.fake.objects) {
          seen.push(await s.tryAll('fields', object.key));
          const d = await s.drive(object.key);
          finished(s, object.key, d);
          seen.push(d.raw, d.state, d.end, d.refusals);
        }
        // An error that names the secret too.
        const refused = { error: values.map((v) => `${v} ${encodeURIComponent(v)}`).join(' ') };
        s.fault = () => ({ status: 400, headers: JSON_TYPE, body: JSON.stringify(refused) });
        seen.push(await s.page(open, { object: largest(r.fake).key, fields: [] }));
        const read = textOf(seen);
        // The gate's own mark: the vendor's echo did come as far as the pages.
        if (!read.includes('[secret]'))
          s.fail('no text the vendor echoes comes into a page or list');
        const records = await recordsOf(s);
        if (records.calls?.length !== s.handed.length || records.audit?.length === 0) {
          s.fail(`${records.calls?.length} call records for ${s.handed.length} requests`);
        }
        const text = `${read}\n${textOf(records)}`;
        const found = planted.filter(([name, value]) => {
          const json = { label: `${name} (json)`, value: JSON.stringify(value).slice(1, -1) };
          return foundIn(text, [...formsOf(name, value), json]).length > 0;
        });
        r.figures.add('found', found.length);
        if (found.length > 0) s.fail(`the secret ${found.map(([name]) => name)} is found again`);
      }, entry);
    }
  },

  'http-401': async (r) => {
    for (const entry of r.fake.entries) {
      await r.on((s) => refusedWith(r, s, 401, 'signed_out', true), entry);
    }
  },
  'http-403': (r) => r.on((s) => refusedWith(r, s, 403, 'not_allowed', false)),
  'http-404': (r) => r.on((s) => refusedWith(r, s, 404, 'not_found', false)),

  'http-429': (r) =>
    r.on(async (s) => {
      await comesBack(r, s, faults.status(429), 'rate_limited');
      const object = largest(r.fake).key;
      const fields = await s.fields(object);
      s.fault = faults.status(429);
      const from = s.clock.now().getTime();
      const d = await s.drive(object, { fields });
      const hours = (s.clock.now().getTime() - from) / 3_600_000;
      stoppedWith(s, object, d, ['quota_spent']);
      if (hours < 24 || hours > 26) s.fail(`a vendor that always refuses is asked for ${hours} h`);
      let waited = 0;
      for (const { code, afterSeconds } of d.refusals) {
        const want = waited < 3_600 ? 'rate_limited' : 'quota_spent';
        // Around the hour the time of the requests themselves decides.
        if (code !== want && Math.abs(waited - 3_600) > 60) {
          s.fail(`after ${waited} s of refusals the code is ${code}, not ${want}`);
        }
        waited += afterSeconds;
      }
    }),

  'http-500': (r) =>
    r.on(async (s) => {
      await comesBack(r, s, faults.status(500), 'unavailable');
      const told = s.outcomes.find((o) => !o.ok);
      if (told === undefined || told.ok || told.status !== 500 || told.code !== 'unavailable') {
        s.fail('the source was not told the status 500 with unavailable');
      }
    }),

  hang: (r) => r.on((s) => comesBack(r, s, faults.hang(), 'unavailable', { timeoutMs: 300 })),

  'too-large': (r) =>
    r.on(async (s) => {
      for (const object of oneOfEach(r.fake)) {
        const fields = await s.fields(object.key);
        const asked: number[] = [];
        const watch =
          (fault: (first: number) => Fault): Fault =>
          (req, real) => {
            const rows = r.fake.asked(req);
            if (rows !== null) asked.push(rows);
            return fault(asked[0] ?? 0)(req, real);
          };
        // The overlap row of a list read by offset is asked for on top of the size.
        s.fault = watch((first) => faults.tooLargeOver(r.fake, Math.floor(first / 2) + 1));
        const d = await s.drive(object.key, { fields });
        finished(s, object.key, d);
        wholeRead(r, s, object, d);
        if (d.end.read.size >= r.source.pace.pageSize) {
          s.fail(`${object.key} is read whole, but the smaller size is not kept`);
        }
        asked.length = 0;
        s.fault = watch(() => faults.tooLargeOver(r.fake, 0));
        const never = await s.drive(object.key, { fields });
        stoppedWith(s, object.key, never, ['too_large']);
        if ((asked.at(-1) ?? 0) > 2) s.fail(`${object.key} is not asked for a single row`);
      }
    }),

  'cut-off': (r) =>
    r.on(async (s) => {
      await comesBack(r, s, faults.cutTransfer(), 'unavailable');
      await unreadable(r, s, faults.halfText());
    }),
  'not-json': (r) => r.on((s) => unreadable(r, s, faults.notJson())),
  'deep-nesting': (r) =>
    r.on(async (s) => {
      const object = largest(r.fake);
      const fields = await s.fields(object.key);
      s.fault = faults.deep(r.fake, object);
      const d = await s.drive(object.key, { fields });
      stoppedWith(s, object.key, d, ['bad_answer']);
      if (d.pages > 0) s.fail(`${object.key} gives rows of an answer that is too deep`);
    }),

  'empty-body': (r) =>
    r.on(async (s) => {
      const object = largest(r.fake).key;
      const fields = await s.fields(object);
      for (const status of [204, 304]) {
        s.fault = faults.empty(status);
        const d = await s.drive(object, { fields });
        finished(s, object, d);
        if (d.rows.size > 0) s.fail(`an empty ${status} gives rows of ${object}`);
      }
      s.fault = faults.empty(200);
      stoppedWith(s, object, await s.drive(object, { fields }), ['bad_answer']);
    }),

  'repeated-cursor': (r) =>
    r.on(async (s) => {
      const object = largest(r.fake, 'cursor');
      const replies: TestReply[] = [];
      const fields = await s.fields(object.key);
      s.fault = async (_req, real) => {
        const reply = await real();
        replies.push(reply);
        return reply;
      };
      let handed = 0;
      const d = await s.drive(object.key, {
        fields,
        maxPages: 5,
        // From the second page on the vendor gives the answers of the first again and again.
        afterPage: (now) => {
          if (now.pages !== 1) return;
          handed = s.handed.length;
          let n = 0;
          s.fault = () => {
            n += 1;
            return replies[(n - 1) % replies.length] as TestReply;
          };
        },
      });
      // By offset, the rows of the first page show that the place is not the one asked for.
      const codes: SourceErrorCode[] = ['bad_answer'];
      if (object.paging === 'offset') codes.push('cursor_expired');
      stoppedWith(s, object.key, d, codes);
      if (d.pages !== 1) s.fail(`${object.key} gives a page with the cursor just used`);
      if (s.handed.length - handed > r.source.pace.maxCalls) {
        s.fail(`${s.handed.length - handed} requests after the cursor was repeated`);
      }
    }),

  'expired-cursor': (r) =>
    r.on(async (s) => {
      if (!r.fake.objects.some((o) => o.paging === 'cursor')) {
        await s.open();
        return 'the vendor has no list read by cursor';
      }
      const object = largest(r.fake, 'cursor').key;
      const d = await s.drive(object, { afterPage: () => s.world.expireCursors() });
      stoppedWith(s, object, d, ['cursor_expired']);
      if (d.pages !== 1) s.fail(`${object} gives ${d.pages} pages`);
    }),

  'switched-off': async (r) => {
    for (const entry of r.fake.entries) {
      await r.on(async (s) => {
        const object = largest(r.fake).key;
        const fields = await s.fields(object);
        const until = async (what: string, off: () => Promise<void>) => {
          const handed = s.handed.length;
          let after = 0;
          const d = await s.drive(object, {
            fields,
            afterPage: async () => {
              await off();
              after = s.handed.length;
            },
          });
          stoppedWith(s, object, d, ['connection_off']);
          if (d.pages !== 1 || after === handed) s.fail(`${what}: ${d.pages} pages of ${object}`);
          if (s.handed.length !== after) s.fail(`${what}: the vendor is still asked`);
        };
        await until('disabled', () => setStatus(s, 'disabled'));
        await setStatus(s, 'active');
        await until('removed', () => removeConnection(s.db, s.actor, s.connectionId));
      }, entry);
    }
  },

  'never-ending': (r) =>
    r.on(async (s) => {
      const object = largest(r.fake, 'cursor').key;
      const fields = await s.fields(object);
      let n = 1_000;
      let good: string | null = null;
      s.fault = async (req, real) => {
        if (good === null) {
          const reply = await real();
          if ('hang' in reply || typeof reply.body !== 'string') return reply;
          good = reply.body;
        }
        n += 1;
        const body = r.fake.edit(req, JSON.parse(good), { noRows: true, next: String(n) });
        return { status: 200, headers: JSON_TYPE, body: JSON.stringify(body) };
      };
      const some = await s.part(object, 4, { fields });
      if (some.end !== null || some.state === null) {
        const end = some.end?.state === 'stopped' ? `with ${some.end.code}` : 'as if it were whole';
        return s.fail(`${object}: empty pages with new cursors end the read ${end}`);
      }
      if (some.log.length > 0) s.fail(`${object} gives rows the vendor did not send`);
      if (some.state.emptyPages !== 4) s.fail(`${some.state.emptyPages} of 4 empty pages counted`);
      // 250,000 parents, 100 at a time, two pages for each hundred, all without children: allowed.
      const late = { ...some.state, emptyPages: 4_990 };
      const long = await s.part(object, 4, { fields, state: late });
      if (long.end !== null) s.fail(`${object} stops before 5,000 empty pages`);
      const end = await s.drive(object, {
        fields,
        state: { ...some.state, emptyPages: 1_000_000 },
        maxPages: 3,
      });
      stoppedWith(s, object, end, ['bad_answer']);
    }),

  'hostile-cursor': (r) =>
    r.on(async (s) => {
      const open = await s.open();
      for (const object of r.fake.objects) {
        const fields = await s.fields(object.key);
        const { page } = await s.goodPage(open, { object: object.key, fields });
        const texts = Object.entries(hostileTexts(s.entry));
        // A good cursor with more behind it.
        if (page.cursor !== null) texts.push(['tail', `${page.cursor}/../../admin`]);
        for (const [kind, cursor] of texts) {
          const what = `a cursor of ${object.key} with a ${kind}`;
          const from = s.handed.length;
          const answer = await s.page(open, { object: object.key, fields, cursor });
          unformed(s, from, what);
          refusedOnly(s, what, answer);
        }
      }
    }),

  'hostile-object': (r) =>
    r.on(async (s) => {
      const open = await s.open();
      const fields = await s.fields(largest(r.fake).key);
      for (const [kind, object] of Object.entries(hostileTexts(s.entry))) {
        const what = `an object key with a ${kind}`;
        const from = s.handed.length;
        const q = { cursor: null, params: r.fake.params, object };
        const list = await askSource(open, 'fields', q);
        const page = await s.page(open, { object, fields });
        unformed(s, from, what);
        refusedOnly(s, what, list);
        refusedOnly(s, what, page);
      }
    }),

  'hostile-param': (r) =>
    r.on(async (s) => {
      const names = r.source.params.map((param) => param.name);
      if (!isDeepStrictEqual(sorted(names), sorted(Object.keys(r.fake.params)))) {
        s.fail(`the source takes the parameters ${names}, the fake gives others`);
      }
      const open = await s.open();
      const saved = new Map<string, SourceField[]>();
      for (const { key } of r.fake.objects) saved.set(key, await s.fields(key));
      for (const [kind, text] of Object.entries(hostileTexts(s.entry))) {
        // A source without parameters must not look at one it did not ask for.
        const params = Object.fromEntries(
          (names.length > 0 ? names : ['unknown']).map((name) => [name, [text]]),
        );
        const tried = async (of: string, ask: () => Promise<Outcome<unknown>>) => {
          const what = `a parameter of ${of} with a ${kind}`;
          const from = s.handed.length;
          const answer = await ask();
          unformed(s, from, what);
          // Any text can be the name of something at the vendor, so rows, or none, are fine too.
          if (!answer.ok) refusedOnly(s, what, answer);
        };
        for (const [object, fields] of saved) {
          const q = { cursor: null, params, object };
          await tried(object, () => s.page(open, { object, fields, params }));
          await tried(`the fields of ${object}`, () => askSource(open, 'fields', q));
        }
        for (const what of ['objects', ...LISTS] as const) {
          if (r.source[what] === undefined) continue;
          await tried(`the ${what}`, () => askSource(open, what, { cursor: null, params }));
        }
      }
      return names.length === 0 ? noneOf('parameter') : undefined;
    }),

  'hostile-id': (r) =>
    r.on(async (s) => {
      const open = await s.open();
      const saved = new Map<string, SourceField[]>();
      for (const { key } of r.fake.objects) saved.set(key, await s.fields(key));
      const lists = LISTS.filter((what) => r.source[what]);
      for (const [kind, text] of Object.entries(hostileTexts(s.entry))) {
        const from = s.handed.length;
        s.fault = faults.ids(r.fake, text);
        for (const what of lists) await s.tryAll(what);
        for (const [object, fields] of saved) {
          // Two pages: the second is asked for with what the first one gave.
          const first = await s.page(open, { object, fields });
          const cursor = first.ok ? first.value.page.cursor : null;
          if (cursor !== null) await s.page(open, { object, fields, cursor });
        }
        if (s.handed.length === from) s.fail('no request was made');
        unformed(s, from, `an id with a ${kind}`);
      }
    }),

  'foreign-next': (r) =>
    r.on(async (s) => {
      for (const object of oneOfEach(r.fake)) {
        const fields = await s.fields(object.key);
        const from = s.handed.length;
        let first = true;
        const next = 'https://foreign.example.test/v1/steal?cursor=x1&start=1';
        const edit = faults.edit(r.fake, { next });
        s.fault = (req, real) => {
          if (!first) return real();
          first = false;
          return edit(req, real);
        };
        const d = await s.drive(object.key, { fields });
        unformed(s, from, `a next address of ${object.key} on another host`);
        stoppedWith(s, object.key, d, REFUSED);
        if (d.pages > 1) s.fail(`${object.key} goes on after a next address on another host`);
      }
    }),

  // ---------- cases-extra.ts ----------

  'too-many-rows': (r) =>
    r.on(async (s) => {
      for (const { key } of oneOfEach(r.fake)) {
        const fields = await s.fields(key);
        // Three times as many, since a source may leave some of them out and count them.
        s.fault = faults.flood(3 * SOURCE_LIMITS.pageRows);
        const d = await s.drive(key, { fields });
        stoppedWith(s, key, d, ['bad_answer']);
        if (d.pages > 0) s.fail(`${key} gives a page of an answer with too many rows`);
        s.fault = null;
      }
    }),

  'row-without-id': (r) =>
    r.on(async (s) => {
      const open = await s.open();
      for (const { key, raw } of r.fake.objects) {
        const fields = await s.fields(key);
        const { cursor } = await s.firstRows(open, key, fields);
        const without = {
          'no id': ({ [raw.id]: _id, ...row }: JsonObject) => row,
          'the id null': (row: JsonObject) => ({ ...row, [raw.id]: null }),
        };
        for (const [what, change] of Object.entries(without)) {
          let done = false;
          const row = (given: JsonObject): JsonObject => {
            if (done) return given;
            done = true;
            return change(given);
          };
          s.fault = (req, real) => changed(real, (body) => r.fake.edit(req, body, { row }));
          const page = await s.page(open, { object: key, fields, cursor });
          s.fault = null;
          if (page.ok) s.fail(`${key} gives a page although a row has ${what}`);
          else if (page.code !== 'bad_answer') s.fail(`${key}: a row with ${what} is ${page.code}`);
        }
      }
    }),
};

/** What must stay of a list of fields that can never change, in its order. */
const outline = (fields: readonly SourceField[]) =>
  fields.map(({ key, column, label, type }) => ({ key, column, label, type }));

/** An answer nobody can read ends the read, and a list, with `bad_answer`. */
async function unreadable(r: CaseRun, s: StartedSource, fault: Fault): Promise<void> {
  const object = largest(r.fake).key;
  const fields = await s.fields(object);
  s.fault = fault;
  const d = await s.drive(object, { fields });
  stoppedWith(s, object, d, ['bad_answer']);
  if (d.pages > 0) s.fail(`${object} gives a page of an answer that cannot be read`);
  const handed = s.handed.length;
  const list = await s.tryAll('fields', object);
  if (s.handed.length > handed && (list.ok || list.code !== 'bad_answer')) {
    s.fail(`the list of fields answers ${list.ok ? 'as if it were whole' : list.code}`);
  }
}

/**
 * Runs one case. Throws `SourceCaseError` when the source is wrong; every other error is passed on
 * as it is. Answers why, when the vendor has nothing the case could look at, or why it looked at an
 * object another way (`FakeObject.fixedFields`).
 */
export async function runCase(
  id: AnyCaseId,
  source: IntakeSource,
  fake: SourceFake,
  figures: Figures = new Figures(),
): Promise<string | undefined> {
  const fail = (why: string): never => {
    throw new SourceCaseError(id, why);
  };
  const nothing = await CASES[id]({
    source,
    fake,
    figures,
    fail,
    async on(work, entry) {
      const s = await startSource(source, fake, { caseId: id, ...(entry && { entry }) });
      try {
        return await work(s);
      } finally {
        figures.add('requests', s.requests.length);
        figures.add('badRequests', s.badRequests().length);
        await s.close();
      }
    },
  });
  return typeof nothing === 'string' ? nothing : undefined;
}

/** Where the figures of a source are written, from the root of the repository. */
export const figuresFile = (key: string): string =>
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../..',
    `.tmp/intake-sources/${key}.json`,
  );

export function writeFigures(key: string, figures: Figures): void {
  const file = figuresFile(key);
  mkdirSync(dirname(file), { recursive: true });
  const text = JSON.stringify({ ...figures.counts, notes: figures.notes }, null, 2);
  writeFileSync(file, `${text}\n`);
}

/** Every case as one test, and the figures of KIMP20 to KIMP22 in `.tmp/intake-sources`. */
export function sourceCases(source: IntakeSource, fake: SourceFake): void {
  describe(`source cases: ${source.key}`, () => {
    const figures = new Figures();
    beforeAll(async () => {
      rmSync(figuresFile(source.key), { force: true });
      await prepareKit();
    }, 60_000);
    afterAll(() => writeFigures(source.key, figures));

    for (const { id, expects } of [...SOURCE_CASES, ...EXTRA_CASES]) {
      it(`[${id}] ${expects}`, async () => {
        const nothing = await runCase(id, source, fake, figures);
        if (nothing !== undefined) figures.notes[id] = nothing;
      });
    }
  });
}
