// The runner of the sources (docs/design/part-40-sources.md section 4, with the lines V1 to V11 of
// part-40-sources-review.md): the only code between a source and `callConnector`. A source is
// bound to one connection of one tenant (`openSource`) and gets, for the time of one question, a
// `ctx` that can call its own read operations and nothing else (S1). What it answers is judged
// against `SOURCE_LIMITS` and cleaned before anyone sees it, and nothing it throws leaves here (V2):
// a log line names the source and the class of an error, never its text, which may be a vendor's.
import type { Json, JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import type { Cell } from '@erp/intake';
import {
  CONNECTORS_CORE_FEATURE,
  type ConnectorCallResult,
  ConnectorInputError,
  callConnector,
  getConnector,
  OAUTH_REFRESH_WITHIN_SECONDS,
  oauthFlowUsable,
  oauthUsable,
  readConnection,
  refreshConnection,
} from '../../connectors/index.ts';
import { cellOf, cleanText, isoTime } from './cells.ts';
import {
  type CallOutcome,
  type IntakeSource,
  type Outcome,
  type Paged,
  type PageQuery,
  READ_OPERATION,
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
} from './define.ts';
import { nextWait } from './wait.ts';

export interface OpenSourceInput {
  connectionId: string;
  /** The source itself, not its key: the kit opens sources that are not registered. */
  source: IntakeSource;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
}

/**
 * One source bound to one connection of one tenant. What the source is given for a question is
 * not part of this type: nobody but the runner can call the vendor through it.
 */
export interface OpenSource {
  /** The key of the source. */
  readonly source: string;
  /** Which of the source's connectors is connected. */
  readonly connector: string;
}

/** Everything a source can be asked but pages of rows: the question and the answer by name. */
export interface SourceQuestions {
  account: {
    query: Record<string, never>;
    answer: { id: string | null; label: string | null };
  };
  objects: { query: PageQuery; answer: Paged<SourceObject> };
  fields: { query: PageQuery & { object: string }; answer: Paged<SourceField> };
  pipelines: { query: PageQuery; answer: Paged<SourcePipeline> };
  users: { query: PageQuery; answer: Paged<SourceUser> };
  files: { query: PageQuery; answer: Paged<SourceFile> };
}

export interface ReadPage {
  /** The page after every check, its text cleaned. */
  page: SourcePage;
  /** Cells of this page cut at `SOURCE_LIMITS.cellChars`. */
  cutCells: number;
}

/** What one read of one object asks for, and where it stands. */
export interface SliceQuery extends Pick<ReadQuery, 'object' | 'fields' | 'params' | 'since'> {
  /** The state the caller saved with the last page; `null` starts the read. */
  state: ReadState | null;
}

/** The time a slice lives by. */
export interface SliceClock {
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export interface SliceOptions {
  /**
   * The time of the slice, everything counted (V4); default 15,000 ms. A page starts only while its
   * worst case, `pace.maxCalls` times `pace.timeoutMs`, still fits: a budget at or below that reads
   * nothing. A larger one needs a job that lives longer than 20 s.
   */
  budgetMs?: number;
  /** Rows and bytes of cells of one object; default `objectRows`, `objectBytes` of SOURCE_LIMITS. */
  limits?: Partial<{ rows: number; bytes: number }>;
  /**
   * Saves the rows of a page and the state after it, both or neither. It is called for a page
   * without rows too, since the state has moved. When it throws, the slice ends with `again` and
   * the state before that page: the same page is read again.
   */
  onPage(page: SourcePage, state: ReadState): Promise<void>;
  /** The real clock by default. */
  clock?: SliceClock;
}

export type SliceCode = SourceErrorCode | 'too_many_rows' | 'too_many_bytes';

/** How a slice ended; `read` is the state to save and to go on from. */
export type SliceResult =
  /** Everything was handed on; `mark` for an object whose changes are read by mark. */
  | { state: 'done'; read: ReadState; mark?: string }
  /** To be called again after this time; `code` when the vendor refused. */
  | { state: 'again'; read: ReadState; afterSeconds: number; code?: SliceCode }
  /**
   * Trying again does not help; what was handed on stays. `cursor_expired`: the object is read anew,
   * from its first page.
   */
  | { state: 'stopped'; read: ReadState; code: SliceCode };

// ---------- faults ----------

/** An answer of a source that breaks a rule of `SOURCE_LIMITS` or of its type. */
class BadAnswerError extends Error {}

const bad = (): never => {
  throw new BadAnswerError();
};

/**
 * The class of an error, for the log. It is read from the prototype: an own `name` or
 * `constructor` could hold what a vendor sent.
 */
function classOf(error: unknown): string {
  const name: unknown =
    error instanceof Error ? Object.getPrototypeOf(error)?.constructor?.name : typeof error;
  return typeof name === 'string' ? name : 'Error';
}

function logFault(source: string, where: string, error: unknown): void {
  console.error(`intake source ${source}: ${where} threw ${classOf(error)}`);
}

/** What JavaScript itself throws for wrong code or a value it cannot read. */
const CODE_ERRORS = [
  TypeError,
  RangeError,
  SyntaxError,
  ReferenceError,
  URIError,
  EvalError,
] as const;

/**
 * Codes Node itself gives, but for those of a connection that broke: a TLS alert while the driver
 * connects is a plain `Error` with a code like `ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR`.
 */
const NODE_CODE = /^ERR_(?!(?:SSL|TLS|SOCKET|STREAM)_)/;

/**
 * Whether an error out of `callConnector` is a fault of our own database or its connection, and not
 * of the connector's code that builds a request or reads an answer. The two are told apart by the
 * error, since both leave `callConnector` the same way: the database driver, the sockets under it
 * and `@erp/db` put a text `code` on every error they throw (a SQLSTATE, `CONNECT_TIMEOUT`,
 * `ECONNRESET`, `ERR_SSL_*`, `TRANSACTION_TIMEOUT`). Code that fails on an answer throws one of
 * JavaScript's own errors (Node gives some of them an `ERR_` code) or one without a code;
 * `ConnectorInputError` has a code but belongs to the connectors. In doubt the answer is judged
 * bad: a read never goes on for a day over an answer nobody can read.
 */
function isOurFault(error: unknown): boolean {
  if (!(error instanceof Error) || error instanceof ConnectorInputError) return false;
  if (CODE_ERRORS.some((type) => error instanceof type)) return false;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' && !NODE_CODE.test(code);
}

// ---------- the codes ----------

/** Every code a source, or an operation in `{ error }`, may answer. */
const SOURCE_CODES: Record<SourceErrorCode, true> = {
  signed_out: true,
  not_allowed: true,
  not_found: true,
  rate_limited: true,
  quota_spent: true,
  unavailable: true,
  cursor_expired: true,
  too_large: true,
  bad_answer: true,
  connection_off: true,
  refused: true,
};

const isSourceCode = (value: unknown): value is SourceErrorCode =>
  typeof value === 'string' && Object.hasOwn(SOURCE_CODES, value);

/** The codes of `callConnector` and `refreshConnection` a source is told apart (V5). */
const CODES_OF_CALLS: ReadonlyMap<string, SourceErrorCode> = new Map([
  ['oauth_refresh_failed', 'signed_out'],
  ['oauth_not_connected', 'signed_out'],
  ['oauth_no_refresh_token', 'signed_out'],
  ['secrets_unavailable', 'signed_out'],
  // The gate found no value for a token the request names: it was taken out of the box.
  ['secret_unknown', 'signed_out'],
  ['http_401', 'signed_out'],
  ['connection_missing', 'connection_off'],
  ['connection_disabled', 'connection_off'],
  ['connector_off', 'connection_off'],
  ['http_403', 'not_allowed'],
  ['http_404', 'not_found'],
  ['http_429', 'rate_limited'],
  ['response_too_large', 'too_large'],
  // What an operation refuses with a `ConnectorInputError`: `callConnector` catches it.
  ['invalid_answer', 'bad_answer'],
]);

const codeOfCall = ({ code, transient }: { code: string; transient: boolean }): SourceErrorCode =>
  CODES_OF_CALLS.get(code) ?? (transient ? 'unavailable' : 'refused');

/**
 * The code an operation's `readError` read in the body of a failed call, for a vendor that says
 * "limit reached" only there. `bad_answer` is what `readAnswer` gives for any body nobody can
 * read, so it says nothing: a passing 502 with HTML must not end the read.
 */
function codeOfDetail(detail: JsonObject | undefined): SourceErrorCode | undefined {
  if (detail === undefined || !Object.hasOwn(detail, 'error')) return undefined;
  const { error } = detail;
  return isSourceCode(error) && error !== 'bad_answer' ? error : undefined;
}

// ---------- one connection ----------

/** What an `OpenSource` stands for; it never leaves this file. */
interface Bound {
  db: TenantDb;
  actor: Actor;
  connectionId: string;
  source: IntakeSource;
  connector: string;
  /** The connector signs in with OAuth, so its token can run out. */
  oauth: boolean;
  features: readonly string[];
  operations: ReadonlySet<string>;
}

const bounds = new WeakMap<OpenSource, Bound>();

function boundOf(open: OpenSource): Bound {
  const bound = bounds.get(open);
  // A mistake of the caller, not of a source or a vendor.
  if (bound === undefined) throw new TypeError('source runner: not a result of openSource');
  return bound;
}

/**
 * Binds a source to a connection of the tenant of `db`. `connection_off` unless the connection
 * exists, is active, is of one of the source's connectors, and `connectors.core`, the connector's
 * own feature (with `connectors.oauth` when it signs in) and the source's are all on.
 *
 * It does NOT check what the person may do: the caller has checked the right to use the connection
 * and the project before, at the start of a read and again in each job slice (TIMPVW).
 */
export async function openSource(
  db: TenantDb,
  actor: Actor,
  input: OpenSourceInput,
): Promise<Outcome<OpenSource>> {
  const { connectionId, source } = input;
  const features = [...input.features];
  const off = { ok: false, code: 'connection_off' } as const;
  let row: Awaited<ReturnType<typeof readConnection>>;
  try {
    row = await readConnection(db, connectionId);
  } catch (error) {
    logFault(source.key, 'openSource', error);
    return { ok: false, code: 'unavailable' };
  }
  if (row === null || row.status !== 'active') return off;
  if (!source.connectors.includes(row.connector)) return off;
  const def = getConnector(row.connector);
  if (def === undefined) return off;
  const usable = def.oauth === undefined ? oauthUsable : oauthFlowUsable;
  if (!features.includes(CONNECTORS_CORE_FEATURE) || !features.includes(source.feature)) return off;
  if (!usable(def, features)) return off;
  const open: OpenSource = Object.freeze({ source: source.key, connector: def.key });
  bounds.set(open, {
    db,
    actor,
    connectionId: row.id,
    source,
    connector: def.key,
    oauth: def.oauth !== undefined,
    features,
    // `defineIntakeSource` refuses any other, but a source need not have gone through it.
    operations: new Set(source.operations.filter((name) => READ_OPERATION.test(name))),
  });
  return { ok: true, value: open };
}

/** What a token must live beyond the gate's own 60 s and the time of a slice. */
const REFRESH_MARGIN_SECONDS = 5;

/**
 * Refreshes the token of a connector that signs in when it would run out during the next
 * `forMs`, so that no call in that time stops for it (V4). The code when that fails, else `null`.
 */
async function freshToken(bound: Bound, forMs: number): Promise<SourceErrorCode | null> {
  if (!bound.oauth) return null;
  const longest = Math.max(forMs, SOURCE_LIMITS.sliceMs);
  const within = OAUTH_REFRESH_WITHIN_SECONDS + Math.ceil(longest / 1_000) + REFRESH_MARGIN_SECONDS;
  try {
    const { db, actor, connectionId, features } = bound;
    const fresh = await refreshConnection(db, actor, connectionId, { within, features });
    return fresh.ok ? null : codeOfCall(fresh);
  } catch (error) {
    // Nothing of a source runs in there: whatever throws is ours.
    logFault(bound.source.key, 'the token refresh', error);
    return 'unavailable';
  }
}

// ---------- one call, one question ----------

type FailedCall = Extract<ConnectorCallResult, { ok: false }>;

interface Called {
  outcome: CallOutcome;
  /** The gate gave up waiting for the vendor. */
  timedOut: boolean;
  /** How long the vendor asked to wait with a refusal, in milliseconds; 0 when it did not say. */
  askedMs: number;
}

/**
 * The wait a refused call asks for: the vendor's `Retry-After`, or the `waitMs` its operation read of
 * the answer (`readError`); the longer of both, at most `SOURCE_LIMITS.waitMs`.
 */
function askedWait({ retryAfterSeconds = 0, detail }: FailedCall): number {
  const said = detail?.waitMs;
  const read = typeof said === 'number' && said > 0 ? said : 0;
  return Math.min(Math.max(retryAfterSeconds * 1_000, read), SOURCE_LIMITS.waitMs);
}

/**
 * One call through the gate, never an error; a failure keeps the vendor's status (V1) and the wait
 * it asks for. An operation may name the reason of an error answer as it may inside a 200: one of
 * our own codes as `error` of its `readError`.
 */
async function callVendor(bound: Bound, operation: string, input: JsonObject): Promise<Called> {
  try {
    const { db, actor, connectionId, features } = bound;
    const result: ConnectorCallResult = await callConnector(db, actor, {
      connectionId,
      operation,
      input,
      source: 'import',
      features,
    });
    const { status } = result;
    const failed = (code: SourceErrorCode): CallOutcome => ({
      ok: false,
      code,
      ...(status !== undefined && { status }),
    });
    if (!result.ok) {
      return {
        outcome: failed(codeOfDetail(result.detail) ?? codeOfCall(result)),
        timedOut: result.code === 'timeout',
        askedMs: askedWait(result),
      };
    }
    const value = recordOf(result.output) as Record<string, Json>;
    // A vendor's error inside a 200, or an answer nobody can read (`readAnswer`).
    const outcome: CallOutcome = Object.hasOwn(value, 'error')
      ? failed(isSourceCode(value.error) ? value.error : 'bad_answer')
      : { ok: true, value };
    return { outcome, timedOut: false, askedMs: 0 };
  } catch (error) {
    logFault(bound.source.key, 'a call', error);
    const code = isOurFault(error) ? 'unavailable' : 'bad_answer';
    return { outcome: { ok: false, code }, timedOut: false, askedMs: 0 };
  }
}

interface Asked<T> {
  outcome: Outcome<T>;
  /** Calls made for the question. */
  calls: number;
  /** One of them ran into the gate's timeout. */
  timedOut: boolean;
  /** The longest wait the vendor asked for with a refusal, whatever the source made of it. */
  askedMs: number;
}

/**
 * Asks the source one question and judges the answer: the one way to a source. Its `ctx` works
 * until the question has ended and for `pace.maxCalls` calls; everything thrown, by the source or
 * by `judge`, is `bad_answer`.
 */
async function question<T>(
  bound: Bound,
  now: Date,
  ask: (ctx: SourceContext) => Promise<unknown>,
  judge: (value: unknown) => T,
): Promise<Asked<T>> {
  let calls = 0;
  let timedOut = false;
  let askedMs = 0;
  let ended = false;
  const running: Promise<Called>[] = [];
  const ctx: SourceContext = Object.freeze({
    connector: bound.connector,
    now: new Date(now),
    async call(operation: string, input: JsonObject): Promise<CallOutcome> {
      if (ended || !bound.operations.has(operation) || calls >= bound.source.pace.maxCalls) {
        return { ok: false, code: 'refused' };
      }
      calls += 1;
      const called = callVendor(bound, operation, input);
      running.push(called);
      const done = await called;
      timedOut ||= done.timedOut;
      askedMs = Math.max(askedMs, done.askedMs);
      return done.outcome;
    },
  });
  let outcome: Outcome<T>;
  try {
    const answer = recordOf(await ask(ctx));
    ended = true;
    if (answer.ok === true) outcome = { ok: true, value: judge(answer.value) };
    else if (answer.ok === false && isSourceCode(answer.code)) {
      outcome = { ok: false, code: answer.code };
    } else outcome = bad();
  } catch (error) {
    ended = true;
    logFault(bound.source.key, 'a question', error);
    outcome = { ok: false, code: 'bad_answer' };
  }
  // A call the source did not wait for is over before the caller goes on, and counts as time.
  await Promise.all(running);
  return { outcome, calls, timedOut, askedMs };
}

// ---------- judging and cleaning an answer ----------

function recordOf(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return bad();
  return value as Record<string, unknown>;
}

function listOf<T>(value: unknown, most: number, item: (value: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > most) return bad();
  // Not `map`, which passes over the holes of a sparse list.
  return Array.from(value, (one) => item(one));
}

/** Text, cleaned (V3), of at most `most` characters. */
function textOf(value: unknown, most: number = SOURCE_LIMITS.cellChars): string {
  if (typeof value !== 'string') return bad();
  const text = cleanText(value);
  return text.length > most ? bad() : text;
}

/** A key or a place: text that is not empty, also after the cleaning. */
const nameOf = (value: unknown, most?: number): string => textOf(value, most) || bad();
/**
 * The most characters of an id. Rows are stored and found by it, and PostgreSQL refuses an index
 * entry over 2,704 bytes: with a longer id the same page would fail to be saved for ever.
 */
const ID_CHARS = 500;
/** The vendor's id of a row, a user, a file and so on. */
const idOf = (value: unknown): string => nameOf(value, ID_CHARS);
const keyOf = (value: unknown): string => nameOf(value, SOURCE_LIMITS.objectKeyChars);
const textOrNull = (value: unknown): string | null => (value === null ? null : textOf(value));
const flagOf = (value: unknown): boolean => (typeof value === 'boolean' ? value : bad());

function numberOf(value: unknown, least: number, most: number): number {
  return typeof value === 'number' && value >= least && value <= most ? value : bad();
}

/** A whole number from `least` on. */
const countOf = (value: unknown, least: number): number =>
  Number.isSafeInteger(value) ? numberOf(value, least, Number.MAX_SAFE_INTEGER) : bad();

function oneOf<T extends string>(value: unknown, words: Record<T, true>): T {
  return typeof value === 'string' && Object.hasOwn(words, value) ? (value as T) : bad();
}

/** Where to go on (V7): never the place just used, which would be read without end. */
function cursorOf(value: unknown, used: string | null): string | null {
  if (value === null) return null;
  const cursor = nameOf(value, SOURCE_LIMITS.cursorChars);
  return cursor === used ? bad() : cursor;
}

const NOTICE_CODE = /^[a-z][a-z0-9_]{0,39}$/;

/** What was left out (V8): a code, keys and a count, and nothing else a source may have added. */
function noticesOf(value: unknown): { notices?: SourceNotice[] } {
  if (value === undefined) return {};
  const notices = listOf(value, SOURCE_LIMITS.pageRows, (one): SourceNotice => {
    const { code, object, column, count } = recordOf(one);
    if (typeof code !== 'string' || !NOTICE_CODE.test(code)) return bad();
    return {
      code,
      ...(object !== undefined && { object: keyOf(object) }),
      ...(column !== undefined && { column: nameOf(column) }),
      count: countOf(count, 1),
    };
  });
  return { notices };
}

const CHANGES: Record<SourceObject['changes'], true> = { since: true, mark: true, full: true };

const FIELD_TYPES: Record<SourceField['type'], true> = {
  text: true,
  longText: true,
  number: true,
  money: true,
  currency: true,
  date: true,
  dateTime: true,
  boolean: true,
  email: true,
  phone: true,
  url: true,
  choice: true,
  multiChoice: true,
  reference: true,
  user: true,
  other: true,
};

const OUTCOMES = { open: true, won: true, lost: true } as const;

function objectOf(value: unknown): SourceObject {
  const { key, label, idField, count, changes } = recordOf(value);
  return {
    key: keyOf(key),
    label: textOf(label),
    idField: nameOf(idField),
    count: count === null ? null : countOf(count, 0),
    changes: oneOf(changes, CHANGES),
  };
}

function fieldOf(value: unknown): SourceField {
  const { key, column, label, custom, type, options, refersTo } = recordOf(value);
  return {
    key: nameOf(key),
    // Empty is allowed: `joinFields` gives such a column its name.
    column: textOf(column),
    label: textOf(label),
    custom: flagOf(custom),
    type: oneOf(type, FIELD_TYPES),
    ...(options !== undefined && {
      options: listOf(options, Number.POSITIVE_INFINITY, (one) => {
        const option = recordOf(one);
        return { value: textOf(option.value), label: textOf(option.label) };
      }),
    }),
    ...(refersTo !== undefined && { refersTo: keyOf(refersTo) }),
  };
}

function pipelineOf(value: unknown): SourcePipeline {
  const { id, label, object, field, stages } = recordOf(value);
  return {
    id: idOf(id),
    label: textOf(label),
    object: keyOf(object),
    field: nameOf(field),
    stages: listOf(stages, SOURCE_LIMITS.pageRows, (one) => {
      const stage = recordOf(one);
      return {
        id: idOf(stage.id),
        label: textOf(stage.label),
        order: numberOf(stage.order, -Number.MAX_VALUE, Number.MAX_VALUE),
        outcome: stage.outcome === null ? null : oneOf(stage.outcome, OUTCOMES),
      };
    }),
  };
}

function userOf(value: unknown): SourceUser {
  const { id, name, email, active, role } = recordOf(value);
  return {
    id: idOf(id),
    name: textOf(name),
    email: textOrNull(email),
    active: flagOf(active),
    role: textOrNull(role),
  };
}

function fileOf(value: unknown): SourceFile {
  const { id, name, size, object, recordId } = recordOf(value);
  return {
    id: idOf(id),
    name: textOf(name),
    size: size === null ? null : countOf(size, 0),
    object: keyOf(object),
    recordId: idOf(recordId),
  };
}

/** A page of a list: as many items as a page has rows, and a cursor as a page has one. */
const pagedOf =
  <T>(item: (value: unknown) => T) =>
  (value: unknown, used: string | null): Paged<T> => {
    const { items, cursor, notices } = recordOf(value);
    return {
      items: listOf(items, SOURCE_LIMITS.pageRows, item),
      cursor: cursorOf(cursor, used),
      ...noticesOf(notices),
    };
  };

/** How the answer to each question is judged; `used` is the cursor of the question. */
const JUDGES: {
  [K in keyof SourceQuestions]: (
    value: unknown,
    used: string | null,
  ) => SourceQuestions[K]['answer'];
} = {
  account(value) {
    const { id, label } = recordOf(value);
    return { id: id === null ? null : idOf(id), label: textOrNull(label) };
  },
  objects: pagedOf(objectOf),
  fields: pagedOf(fieldOf),
  pipelines: pagedOf(pipelineOf),
  users: pagedOf(userOf),
  files: pagedOf(fileOf),
};

/** The first `most` characters, one less where a surrogate pair would be split. */
function cutAt(text: string, most: number): string {
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most);
}

function judgePage(value: unknown, q: ReadQuery): ReadPage {
  const L = SOURCE_LIMITS;
  const answer = recordOf(value);
  const { name, columns, rows } = recordOf(answer.table);
  const want = q.fields.map((field) => field.column);
  const have = listOf(columns, L.columns, textOf);
  if (name !== q.object || have.length !== want.length) bad();
  if (have.some((column, i) => column !== want[i])) bad();
  let cutCells = 0;
  const cell = (given: unknown): Cell => {
    if (given === null) return null;
    if (typeof given !== 'string') return bad();
    const text = cellOf(given);
    if (text === null || text.length <= L.cellChars) return text;
    cutCells += 1;
    return cutAt(text, L.cellChars);
  };
  const cells = listOf(rows, L.pageRows, (row) => {
    const read = listOf(row, want.length, cell);
    return read.length === want.length ? read : bad();
  });
  const ids = listOf(answer.ids, L.pageRows, (id) => idOf(id));
  const changedAt = listOf(answer.changedAt, L.pageRows, (at) =>
    // What `isoTime` wrote reads back as itself; anything else did not go through it.
    at === null || (typeof at === 'string' && isoTime(at) === at) ? at : bad(),
  );
  if (ids.length !== cells.length || changedAt.length !== cells.length) bad();
  const cursor = cursorOf(answer.cursor, q.cursor);
  const { deleted, mark, waitMs, notices } = answer;
  if (mark !== undefined && cursor !== null) bad();
  const page: SourcePage = {
    table: { name: q.object, columns: want, rows: cells },
    ids,
    changedAt,
    ...(deleted !== undefined && { deleted: listOf(deleted, L.pageRows, (id) => idOf(id)) }),
    cursor,
    ...(mark !== undefined && { mark: nameOf(mark, L.markChars) }),
    ...(waitMs !== undefined && { waitMs: numberOf(waitMs, 0, L.waitMs) }),
    ...noticesOf(notices),
  };
  return { page, cutCells };
}

// ---------- the questions ----------

/**
 * Asks the source one question that is not a page of rows. `not_found` when the source has no such
 * member. The token is refreshed first when it would run out meanwhile; when that took so long that
 * the worst case of the question no longer fits into the time of a slice, the answer is
 * `unavailable`, and the next try finds the new token (V4). The answer is checked and cleaned as a
 * page is.
 */
export async function askSource<K extends keyof SourceQuestions>(
  open: OpenSource,
  what: K,
  q: SourceQuestions[K]['query'],
): Promise<Outcome<SourceQuestions[K]['answer']>> {
  const bound = boundOf(open);
  const { source } = bound;
  const member = source[what] as ((ctx: SourceContext, q: unknown) => Promise<unknown>) | undefined;
  if (member === undefined) return { ok: false, code: 'not_found' };
  const started = Date.now();
  const stale = await freshToken(bound, SOURCE_LIMITS.pageMs);
  if (stale !== null) return { ok: false, code: stale };
  const worstMs = source.pace.maxCalls * source.pace.timeoutMs;
  if (Date.now() - started + worstMs >= SOURCE_LIMITS.sliceMs) {
    return { ok: false, code: 'unavailable' };
  }
  const used = 'cursor' in q ? q.cursor : null;
  const { outcome, askedMs } = await question(
    bound,
    new Date(),
    (ctx) => member.call(source, ctx, { ...q }),
    (value): SourceQuestions[K]['answer'] => JUDGES[what](value, used),
  );
  return outcome.ok || askedMs <= 0 ? outcome : { ...outcome, waitMs: askedMs };
}

const askPage = (bound: Bound, q: ReadQuery, now: Date): Promise<Asked<ReadPage>> =>
  question(
    bound,
    now,
    (ctx) => bound.source.read(ctx, { ...q }),
    (value) => judgePage(value, q),
  );

/**
 * One page of an object, checked against `SOURCE_LIMITS` and the fields given, its text cleaned
 * (V3). What does not hold is `bad_answer`, and so is everything the source throws (V2). It does
 * not look after the token: `readSlice` does so once for all its pages, and a call by itself is
 * refreshed by `callConnector`.
 */
export async function readPage(open: OpenSource, q: ReadQuery): Promise<Outcome<ReadPage>> {
  return (await askPage(boundOf(open), q, new Date())).outcome;
}

// ---------- the slice ----------

/** The longest wait inside a slice; a longer one is the caller's. */
const WAIT_IN_SLICE_MS = 2_000;
/** Timeouts in a row after which fewer rows are asked for. */
const TIMEOUTS_TO_HALVE = 2;
/**
 * Pages in a row with neither rows nor deleted ids before a read counts as one that never ends.
 * 250,000 parents, 100 at a time and two pages for each hundred, are 5,000 pages that may all be
 * empty. A page with deleted ids gives something, as one with rows does: a vendor may list many
 * thousand deletions, a few on each page.
 */
const EMPTY_PAGES = 6_000;
/**
 * Pages without rows in the whole read, however many rows stand between them: one row after every
 * 5,999 empty pages would otherwise keep a read alive for years. Two for each of 250,000 parents
 * read one at a time. Pages with deleted ids only count here too: deletions are held against no
 * other limit, so this is the only end of a read whose cursors take turns while it repeats them.
 */
const EMPTY_IN_ALL = 500_000;
/**
 * The most a vendor may make one read wait in all, a week: a page that works ends the count of
 * refusals, so a vendor that asks for a day after every page, or refuses for hours between any two,
 * would otherwise keep a read alive for years. The read then stops with `quota_spent`.
 */
const WAITS_MS = 7 * 86_400_000;
/** What the clocks of two workers may differ by, and more. */
const CLOCKS_MS = 3_600_000;

const realClock: SliceClock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const half = (size: number): number => Math.max(1, Math.floor(size / 2));
const secondsOf = (ms: number): number => Math.max(0, Math.ceil(ms / 1_000));

/** The bytes of the cells of a page. */
function bytesOf(rows: readonly Cell[][]): number {
  let bytes = 0;
  for (const row of rows) for (const cell of row) bytes += Buffer.byteLength(cell ?? '');
  return bytes;
}

const firstState = (size: number): ReadState => ({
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
});

/**
 * Whether a saved state is one this runner may have written. It comes back from storage, and one
 * wrong member would undo a limit: rows that are text are never too many, and a refusal of next year
 * is never a day old.
 */
function isState(value: unknown, now: number): value is ReadState {
  try {
    const {
      cursor,
      done,
      mark,
      notBefore,
      size,
      refusals,
      waitedMs = 0,
      emptyInAll = 0,
      ...rest
    } = recordOf(value);
    const { rows, bytes, cutCells, emptyPages } = rest;
    /** A time no later than this one. */
    const until = (time: unknown, latest: number): void => {
      if (typeof time !== 'string' || !(Date.parse(time) <= latest)) bad();
    };
    if (cursor !== null) nameOf(cursor, SOURCE_LIMITS.cursorChars);
    if (mark !== null) nameOf(mark, SOURCE_LIMITS.markChars);
    // Only the last page has no place after it, and only it has a mark: with a place left to read,
    // a read that calls itself done would lose the rest without a word.
    if (flagOf(done) ? cursor !== null : mark !== null) bad();
    countOf(size, 1);
    for (const count of [rows, bytes, cutCells, emptyPages, emptyInAll, waitedMs]) {
      countOf(count, 0);
    }
    if (notBefore !== null) until(notBefore, now + SOURCE_LIMITS.waitMs + CLOCKS_MS);
    if (refusals !== null) {
      const { tries, firstRefusedAt, timeouts } = recordOf(refusals);
      countOf(tries, 1);
      countOf(timeouts, 0);
      until(firstRefusedAt, now + CLOCKS_MS);
    }
    return true;
  } catch {
    return false;
  }
}

const doneWith = (read: ReadState): SliceResult => ({
  state: 'done',
  read,
  ...(read.mark !== null && { mark: read.mark }),
});

/** The end of a read. Refusals and waits go: a run that is resumed later waits from the beginning. */
function stoppedWith({ waitedMs: _, ...read }: ReadState, code: SliceCode): SliceResult {
  return { state: 'stopped', read: { ...read, refusals: null }, code };
}

/** What the read has waited for the vendor when it waits `ms` more. */
function waitedWith({ waitedMs = 0 }: ReadState, ms: number): { waitedMs?: number } {
  const all = Math.ceil(waitedMs + ms);
  return all > 0 ? { waitedMs: all } : {};
}

/**
 * After a refusal at `now`: waits by `nextWait`, at least `leastMs`, or stops. Every second timeout
 * in a row also halves the size, since a page may simply be too slow to build.
 */
function refusedWith(
  read: ReadState,
  code: SourceErrorCode,
  now: Date,
  timedOut = false,
  leastMs = 0,
): SliceResult {
  const { tries = 0, firstRefusedAt = now.toISOString(), timeouts = 0 } = read.refusals ?? {};
  const next = nextWait(code, tries + 1, firstRefusedAt, now);
  if (!next.again) return stoppedWith(read, next.code);
  const inRow = timedOut ? timeouts + 1 : 0;
  const halve = inRow >= TIMEOUTS_TO_HALVE;
  const waitMs = Math.max(next.afterSeconds * 1_000, leastMs);
  const waited = waitedWith(read, waitMs);
  if ((waited.waitedMs ?? 0) > WAITS_MS) return stoppedWith(read, 'quota_spent');
  return {
    state: 'again',
    read: {
      ...read,
      size: halve ? half(read.size) : read.size,
      notBefore: new Date(now.getTime() + waitMs).toISOString(),
      refusals: { tries: tries + 1, firstRefusedAt, timeouts: halve ? 0 : inRow },
      ...waited,
    },
    afterSeconds: secondsOf(waitMs),
    code: next.code,
  };
}

/**
 * Reads pages of one object and hands each to `onPage` until the object ends, the time is used, the
 * vendor refuses or a limit is reached. All time counts, the token refresh and `onPage` included
 * (V4): a page starts only while its worst case still fits, so a slice whose time went elsewhere
 * answers `again` without a page. The state moves only after `onPage` returned, so nothing is
 * handed on twice.
 */
export async function readSlice(
  open: OpenSource,
  q: SliceQuery,
  options: SliceOptions,
): Promise<SliceResult> {
  const bound = boundOf(open);
  const { pace, key } = bound.source;
  const { onPage, clock = realClock, budgetMs = SOURCE_LIMITS.sliceMs } = options;
  const {
    rows: mostRows = SOURCE_LIMITS.objectRows,
    bytes: mostBytes = SOURCE_LIMITS.objectBytes,
  } = options.limits ?? {};
  const started = clock.now().getTime();
  const worstMs = pace.maxCalls * pace.timeoutMs;

  let read: ReadState = q.state ?? firstState(pace.pageSize);
  // As for a cursor the vendor no longer takes: the object is read anew, from its first page.
  if (!isState(read, started)) return stoppedWith(firstState(pace.pageSize), 'cursor_expired');
  if (read.done) return doneWith(read);
  const msLeft = (): number =>
    read.notBefore === null ? 0 : Date.parse(read.notBefore) - clock.now().getTime();
  const again = (): SliceResult => ({ state: 'again', read, afterSeconds: secondsOf(msLeft()) });
  if (msLeft() > 0) return again();

  const stale = await freshToken(bound, budgetMs);
  if (stale !== null) return refusedWith(read, stale, clock.now());

  for (;;) {
    const waitMs = Math.max(0, msLeft());
    const usedMs = clock.now().getTime() - started;
    if (waitMs > WAIT_IN_SLICE_MS || usedMs + waitMs + worstMs >= budgetMs) return again();
    if (waitMs > 0) {
      await clock.sleep(waitMs);
      continue;
    }

    const { object, fields, params, since } = q;
    const { cursor } = read;
    // A state saved before the source asked for less.
    const size = Math.min(read.size, pace.pageSize);
    const query: ReadQuery = { object, fields, params, since, cursor, size };
    const { outcome, calls, timedOut, askedMs } = await askPage(bound, query, clock.now());
    const now = clock.now();
    // The calls of a page are not held apart, which its worst case would not allow; the page after
    // it waits for all of them.
    const paceMs = calls * pace.minIntervalMs;
    const notBefore = (ms: number): string | null =>
      ms > 0 ? new Date(now.getTime() + ms).toISOString() : null;

    if (!outcome.ok) {
      const { code } = outcome;
      if (code !== 'too_large') {
        // The size that was asked for is the one that was too slow.
        const from = { ...read, size };
        const leastMs = Math.max(paceMs, askedMs);
        return refusedWith(from, code, now, timedOut && code === 'unavailable', leastMs);
      }
      if (size <= 1) return stoppedWith(read, code);
      const waited = waitedWith(read, askedMs);
      if ((waited.waitedMs ?? 0) > WAITS_MS) return stoppedWith(read, 'quota_spent');
      const until = notBefore(Math.max(paceMs, askedMs));
      read = { ...read, size: half(size), notBefore: until, ...waited };
      continue;
    }

    const { page, cutCells } = outcome.value;
    const vendorMs = Math.max(page.waitMs ?? 0, askedMs);
    const done = page.cursor === null;
    const noRows = page.ids.length === 0;
    const empty = noRows && (page.deleted?.length ?? 0) === 0;
    const emptyInAll = (read.emptyInAll ?? 0) + (noRows ? 1 : 0);
    const next: ReadState = {
      cursor: page.cursor,
      done,
      mark: page.mark ?? null,
      notBefore: notBefore(Math.max(paceMs, vendorMs)),
      size,
      rows: read.rows + page.ids.length,
      bytes: read.bytes + bytesOf(page.table.rows),
      cutCells: read.cutCells + cutCells,
      emptyPages: empty ? read.emptyPages + 1 : 0,
      ...(emptyInAll > 0 && { emptyInAll }),
      refusals: null,
      ...waitedWith(read, done ? 0 : vendorMs),
    };
    // The page that would go past a limit is not handed on.
    if (next.rows > mostRows) return stoppedWith(read, 'too_many_rows');
    if (next.bytes > mostBytes) return stoppedWith(read, 'too_many_bytes');
    const endless = next.emptyPages > EMPTY_PAGES || emptyInAll > EMPTY_IN_ALL;
    if (!done && endless) return stoppedWith(read, 'bad_answer');
    try {
      await onPage(page, { ...next });
    } catch (error) {
      logFault(key, 'onPage', error);
      // The vendor was asked all the same: the page is read again no sooner than the next one.
      const at = next.notBefore === null ? 0 : Date.parse(next.notBefore);
      return { state: 'again', read, afterSeconds: secondsOf(at - clock.now().getTime()) };
    }
    read = next;
    if (done) return doneWith(read);
    // The page is kept, also when the vendor asks for one wait too many after it.
    if ((read.waitedMs ?? 0) > WAITS_MS) return stoppedWith(read, 'quota_spent');
  }
}
