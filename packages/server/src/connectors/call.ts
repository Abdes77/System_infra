// The one call function (docs/design/part-08.md 2.17 and 4.2): every call to an outside system
// made from tenant configuration goes through `callConnector`. It reads the connection in one
// read transaction and closes it, refuses what is missing, off or disabled, opens the secrets
// (only for the host and the way of sending they were sealed for), builds the request, refuses
// the platform's own hosts, calls the gate with no transaction open and writes one call record
// through `commitChange`. The record holds method, host, the path with its placeholders, status,
// error code, duration and sizes: never a body, a query, a header or a secret.
// What is cleaned from what, always with the gate's own placeholder `[secret]`:
// - the gate cleans the values it injected from the answer's headers and body;
// - here the values a connector names in `cleanSecrets` (the password of a `basic` header a server
//   decodes and echoes), the refresh token and the caller's `clean` values are cleaned from the
//   answer's headers and body before the operation reads it, and from the call record (T08ES08);
// - what was then read (the output, the detail of an error, the data of `body.read`) is cleaned once
//   more of all of these and of the secrets the request itself carried, since a secret echoed in
//   JSON escapes shows only after the parsing (a declared output keeps its name: `cleanOutput`).
//   The cleanings made here leave a placeholder already there as it is; the gate's own does not.
// An operation may read a small JSON detail of an error answer (`readError`, returned as `detail`
// of the failed result) and may ask for the answer's bytes (`raw`, returned as `body` and
// `contentType`); both come from the cleaned answer and neither is written to the call record
// (TINB2S03, for the Graph API's error codes and Meta's media downloads).
// An OAuth connector (TOAUS06) needs `connectors.core` and `connectors.oauth` besides its own
// feature (`oauthFlowUsable`, the rule of its sign-in and refresh too); its token is refreshed
// before the call when it runs out within 60 seconds (`oauth/refresh.ts`). A read that the vendor
// answers 401 while another caller refreshes the token is sent once more with the new one
// (`changedToken`); a write never is. Of the
// platform's OAuth names only the access token is handed to the gate; the refresh token and a
// client of the connection (`splitSecrets`) are cleaned from the answer and the record like the
// values a connector names. The platform's values (`platformSecrets`) are handed to the gate and to
// no code of the connector, and are always cleaned, whether or not the request named one: in a pass
// of their own before every other value, for some of the others are typed by the tenant, and one that
// overlaps a platform value would show where it was right (`platformCleaner`, TIMPVHS04c).
// What was then read of an answer (the output, the detail of an error, the data of `body.read`) is
// cleaned once more, in the same two passes, also of the secrets the request itself carried: one
// echoed in JSON escapes shows only after the parsing (a declared output keeps its name:
// `cleanOutput`). The second pass leaves a placeholder that is already there as it is.
// A caller that reads rows (part 9, 2.45) asks for the body (`ConnectorCallInput.body`).
import { randomUUID } from 'node:crypto';
import type { Json, JsonObject } from '@erp/config';
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type EgressCallRecord,
  EgressError,
  type EgressMethod,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
  secretRedactor,
  validatePolicy,
} from '@erp/egress';
import { egress } from '../adapters/egress.ts';
import { isOwnHost } from '../domain.ts';
import { writePastMove } from '../hosting/past-move.ts';
import { assertTenantWritable } from '../hosting/writable.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { clientSecretValues } from './oauth/flow.ts';
import { refreshConnection, refreshSettled } from './oauth/refresh.ts';
import { readOAuthStatus } from './oauth/store.ts';
import {
  accountHosts,
  type ConnectorCallSource,
  type ConnectorDef,
  ConnectorInputError,
  type ConnectorOperation,
  type DeclaredOutput,
  getConnector,
  hostOf,
  hostsForm,
  mayCall,
  namesGateValue,
  OAUTH_GATE_NAME,
  oauthFlowUsable,
  oauthUsable,
  platformCleaner,
  platformValues,
  policyFor,
  splitSecrets,
} from './registry.ts';
import { retryAfterOf } from './retry-after.ts';
import { openSecrets, SecretsUnavailableError } from './secret-box.ts';
import { boxOwner, type ConnectionRow, connectionPin, readConnection } from './store.ts';

export type { ConnectorCallSource };

/** The most bytes of an answer a caller can ask for with `ConnectorCallInput.body`. */
export const CONNECTOR_BODY_MAX_BYTES = 5_242_880;

export interface ConnectorCallInput {
  connectionId: string;
  operation: string;
  input: JsonObject;
  declared?: DeclaredOutput[];
  source: ConnectorCallSource;
  runId?: string;
  stepRunId?: string;
  /** Sent as the `idempotency-key` header; a tenant's own header of that name never wins. */
  idempotencyKey?: string;
  /**
   * The call takes back what the platform just made and could not note: also made while the workspace
   * moves. Every other write is refused then before it is sent (`assertTenantWritable`).
   */
  takesBack?: boolean;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
  /**
   * Values the caller put in the request (in a body, where the gate fills no placeholder) that
   * are cleaned from the answer's headers and body, from what the operation read and from the
   * call record, exactly as the values of `ConnectorDef.cleanSecrets` are. An empty one is ignored.
   */
  clean?: readonly string[];
  /**
   * Asks for the answer's body besides what the operation reads. `maxBytes` (1 to
   * `CONNECTOR_BODY_MAX_BYTES`, else a `TypeError`) replaces the gate's limit of 1 MB. Without
   * `read` the result carries `body`, which may still hold a secret in JSON escapes (`\u0041`):
   * whoever parses it uses `read`, whose value comes back as `data`, cleaned after the parsing. What
   * `read` throws makes the call `response_unreadable`; the call is recorded all the same.
   */
  body?: { maxBytes: number; read?: (body: Uint8Array, contentType: string) => Json };
}

export type ConnectorCallResult =
  | {
      ok: true;
      status: number;
      output: Record<string, Json>;
      ms: number;
      /**
       * With `ConnectorCallInput.body`: the answer's content type, '' when it named none. Of a `raw`
       * operation called without it: the header as sent, or the default.
       */
      contentType?: string;
      /**
       * With `body` and no `read`, and of a `raw` operation called without `body`: the answer's
       * bytes, cleaned like the rest of the answer.
       */
      body?: Uint8Array;
      /** With `body.read`: what it made of the bytes, cleaned again. */
      data?: Json;
    }
  | {
      ok: false;
      code: string;
      status?: number;
      ms: number;
      transient: boolean;
      /** An answer of status 400 or more whose operation has `readError`: its small detail. */
      detail?: JsonObject;
      /** The `Retry-After` of a 429 or 5xx answer in whole seconds, at most a day; not there when none. */
      retryAfterSeconds?: number;
    };

const IDEMPOTENCY_HEADER = 'idempotency-key';
const MAX_PATH = 500;
const TRANSIENT_CODES: ReadonlySet<string> = new Set(['timeout', 'connect_failed', 'dns_failed']);

/** Gate failures that happen after the request was sent: its body counts as sent. */
const SENT_CODES: ReadonlySet<string> = new Set([
  'timeout',
  'response_too_large',
  'too_many_redirects',
]);

const isTransientStatus = (status: number): boolean => status === 429 || status >= 500;

/** The most characters of a detail as JSON; a larger one is left out. */
const MAX_DETAIL_CHARS = 2048;
/** The content type of a `raw` answer that names none. */
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

/** A token that runs out within this many seconds is refreshed before the call. */
export const OAUTH_REFRESH_WITHIN_SECONDS = 60;

/** The text the gate writes in place of a secret (`secretRedactor`), and so does the cleaning here. */
const CLEANED = '[secret]';

/**
 * Cleans a text of the platform's values, then of every form of the other values a call knows; the
 * identity when there are none.
 */
type Clean = (text: string) => string;

/**
 * The forms a named value can come back in: as it is, percent-encoded, escaped as a JSON string
 * (also with `\/`), and each of those as its UTF-8 bytes read one by one (how Node decodes a
 * response header, and how the body is searched).
 */
function cleanFormsOf(value: string): string[] {
  const forms = [value];
  try {
    forms.push(encodeURI(value), encodeURIComponent(value));
  } catch {
    // A lone surrogate has no percent-encoded form; the value itself is still cleaned.
  }
  const json = JSON.stringify(value).slice(1, -1);
  forms.push(json, json.replace(/\//g, '\\/'));
  const wire = forms.map((form) => Buffer.from(form, 'utf8').toString('latin1'));
  return [...new Set([...forms, ...wire])].filter((form) => form !== '');
}

/**
 * The cleaning of the non-empty `values`: those `def.cleanSecrets` names for the opened ones, the
 * platform's OAuth values the gate is not handed, and those the caller names in
 * `ConnectorCallInput.clean`. The second of the two passes: `platformSecrets` go first.
 *
 * A text can have been cleaned before, by the gate, by the first pass or here, and a secret can be made
 * of letters of the placeholder (`e`, `secret`, `]`). The placeholder is therefore looked for too and
 * replaced by itself: it is never taken apart, so a text does not grow by being cleaned again. A secret
 * that reaches into one is replaced together with it (`secretRedactor` merges what overlaps).
 */
function cleanOf(values: readonly string[]): Clean {
  const named = values.filter((v): v is string => typeof v === 'string' && v !== '');
  if (named.length === 0) return (text) => text;
  // The search is built once, when the first text comes, for every text of the call: building it
  // reads every form of every value, cleaning a text takes time by its length only. It holds the
  // secrets of one connection: it lives for one call and is kept nowhere else.
  let search: Clean | undefined;
  return (text) => {
    search ??= secretRedactor([CLEANED, ...named.flatMap(cleanFormsOf)]);
    return search(text);
  };
}

/**
 * An object of cleaned names and values. Two names that became equal (`a <secret>` twice, or `[secret]`
 * beside a secret) lose nothing: a later one gets the first ` (2)`, ` (3)` … that no name has.
 * Two that the cleaning of the bytes already made equal were one before this: the JSON parser of the
 * operation keeps the last.
 */
function objectOfNames(entries: [name: string, value: Json][]): JsonObject {
  // `fromEntries` defines own properties, so a name like `__proto__` stays a plain key.
  const made = Object.fromEntries(entries);
  if (Object.keys(made).length === entries.length) return made;
  const taken = new Set(entries.map(([name]) => name));
  const used = new Map<string, number>();
  return Object.fromEntries(
    entries.map(([name, value]) => {
      let times = (used.get(name) ?? 0) + 1;
      let own = name;
      if (times > 1) {
        while (taken.has(`${name} (${times})`)) times += 1;
        own = `${name} (${times})`;
      }
      used.set(name, times);
      return [own, value];
    }),
  );
}

/**
 * What `read` of an operation or of `body` made of an answer, its texts and names cleaned one by one
 * with the one search of the call; the names of the outermost object with `cleanName`. Joined by a mark
 * the texts could be searched at once, but a secret made of the mark's characters would cut it
 * (TIMPVG-F2), and it would save nothing. Not found: a secret split over two texts, or over a name and
 * its value. A number that holds a value (a secret of digits, echoed in escapes and converted) becomes
 * null.
 */
function cleanData(data: Json, clean: Clean, cleanName: Clean = clean): Json {
  if (typeof data === 'string') return clean(data);
  if (typeof data === 'number') return clean(String(data)) === String(data) ? data : null;
  if (Array.isArray(data)) return data.map((item) => cleanData(item, clean));
  if (data === null || typeof data !== 'object') return data;
  return objectOfNames(
    Object.entries(data).map(([name, item]) => [cleanName(name), cleanData(item, clean)]),
  );
}

/**
 * What an operation read, cleaned with `cleanRead`. The names the operation or the caller declared
 * (and the `status` of an operation with declared outputs) are not the vendor's: they are cleaned with
 * `cleanDeclared`, which knows no token of the call. So a token such as `t` does not rename `status`,
 * and a name somebody declares does not tell what stands in one.
 */
function cleanOutput(
  answer: Record<string, Json>,
  op: ConnectorOperation,
  declared: readonly DeclaredOutput[],
  cleanDeclared: Clean,
  cleanRead: Clean,
): Record<string, Json> {
  const fields = op.output === 'declared' ? [{ name: 'status' }, ...declared] : op.output;
  const names = new Set(fields.map((field) => field.name));
  const cleanName = (name: string) => (names.has(name) ? cleanDeclared(name) : cleanRead(name));
  return cleanData(answer, cleanRead, cleanName) as Record<string, Json>;
}

/** An answer with the named values cleaned from its headers, its body and its record. */
function cleanResponse(res: EgressResponse, clean: Clean): EgressResponse {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(res.headers)) headers[name] = clean(value);
  // The body is searched as its bytes read one by one, so any byte sequence comes back unchanged
  // but for the cleaned stretches.
  const body = Buffer.from(clean(Buffer.from(res.body).toString('latin1')), 'latin1');
  return { ...res, headers, body: new Uint8Array(body), call: cleanCall(res.call, clean) };
}

/** A call record with the named values cleaned from its host and path. */
function cleanCall(call: EgressCallRecord, clean: Clean): EgressCallRecord {
  return { ...call, host: clean(call.host), path: clean(call.path) };
}

/**
 * The detail an operation reads of an error answer, cleaned like the data of `body.read`: the
 * operation parses the answer, so a secret echoed in JSON escapes shows only in what it read. `clean`
 * therefore cleans the secrets the request carried too. Undefined when it reads none, reads one
 * that is not a JSON object or is too large, or fails while reading.
 */
function errorDetail(
  op: ConnectorOperation,
  res: EgressResponse,
  clean: Clean,
): JsonObject | undefined {
  if (op.readError === undefined) return undefined;
  try {
    const read = op.readError(res);
    if (read === null || typeof read !== 'object' || Array.isArray(read)) return undefined;
    const detail = cleanData(read, clean) as JsonObject;
    return JSON.stringify(detail).length > MAX_DETAIL_CHARS ? undefined : detail;
  } catch {
    // An answer the operation cannot read has no detail; the failure itself is still answered.
    return undefined;
  }
}

function refused(code: string, started: number, transient = false): ConnectorCallResult {
  return { ok: false, code, ms: Date.now() - started, transient };
}

function bodyBytes(body: EgressRequest['body']): number {
  if (body === undefined) return 0;
  return typeof body === 'string' ? Buffer.byteLength(body, 'utf8') : body.byteLength;
}

/** The request's headers without any `idempotency-key`, then the caller's key when given. */
function withIdempotencyKey(
  headers: EgressRequest['headers'],
  key: string | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (name.toLowerCase() !== IDEMPOTENCY_HEADER) out[name] = value;
  }
  if (key !== undefined) out[IDEMPOTENCY_HEADER] = key;
  return out;
}

/** The lower-case host and the path (no query, no fragment) of a built URL; '' when it does not parse. */
function urlParts(url: string): { host: string; path: string } {
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname.toLowerCase().replace(/\.$/, ''), path: parsed.pathname };
  } catch {
    return { host: '', path: '' };
  }
}

const PLACEHOLDER = /\{\{secret:([^{}]*)\}\}/g;

/** The values of the secrets a built request carries: those its URL or a header names. */
function sentSecrets(req: EgressRequest, secrets: Readonly<Record<string, string>>): string[] {
  const names = new Set(
    [req.url, ...Object.values(req.headers ?? {})].flatMap((text) =>
      [...text.matchAll(PLACEHOLDER)].map((m) => m[1]),
    ),
  );
  return Object.entries(secrets)
    .filter(([name]) => names.has(name))
    .map(([, value]) => value);
}

/**
 * The path of a built URL with its `{{secret:<name>}}` placeholders as written (the URL parser
 * would percent-encode the braces), no query; '' when it does not parse.
 */
function pathWithPlaceholders(url: string): string {
  const token = `zq${randomUUID().replace(/-/g, '')}`;
  const names: string[] = [];
  const marked = url.replace(PLACEHOLDER, (_m, name: string) => {
    names.push(name);
    return `${token}${names.length - 1}x`;
  });
  return urlParts(marked).path.replace(
    new RegExp(`${token}(\\d+)x`, 'g'),
    (_m, i: string) => `{{secret:${names[Number(i)] ?? ''}}}`,
  );
}

/**
 * A `.` or `..` of a path as the URL parser knows them: with `%2e` for a dot and `\` for a slash, also
 * before the spaces and control characters it drops at the end of a URL. One straight after a
 * placeholder counts too, for the value may end with a `/`.
 */
const DOT_SEGMENT = /(?:[\\/]|\}\})(?:\.|%2e){1,2}(?:[\\/]|[^!-\uffff]*$)/i;

/**
 * Whether a built URL would make the vendor see a part of a value: a `%`, alone or with one hex digit,
 * straight before the placeholder is read as one character with the first of the value, and a `..` in
 * the path takes the last part of a value that holds a `/`. The vendor could name the rest, which no
 * cleaning finds. Tabs and line ends are passed over, for the URL parser drops them.
 */
function cutsPlaceholder(url: string): boolean {
  const text = url.replace(/[\t\r\n]/g, '');
  if (/%[0-9a-f]?\{\{secret:/i.test(text)) return true;
  const [path = ''] = text.split(/[?#]/);
  return path.includes('{{secret:') && DOT_SEGMENT.test(path);
}

/** What a call is remembered as when the gate made no record: the built request, no query. */
function recordOfBuilt(connection: ConnectionRow, req: EgressRequest): EgressCallRecord {
  return { method: req.method, host: connection.host, path: pathWithPlaceholders(req.url) };
}

/** Whether any of the hosts is the platform's own (`isOwnHost`); an empty one is not asked. */
async function anyOwnHost(hosts: readonly string[]): Promise<boolean> {
  for (const host of new Set(hosts.filter((h) => h !== ''))) {
    if (await isOwnHost(host)) return true;
  }
  return false;
}

/**
 * Whether the gate would refuse the policy itself (a `TypeError`, its answer to a programming
 * error). The hosts of a policy come from the connection's row, so here it is a state of the
 * data: a base URL whose host no policy can name (an IPv6 literal, a malformed name). `create`
 * and `update` refuse both, but a row written any other way can hold one.
 */
function unusablePolicy(policy: EgressPolicy): boolean {
  try {
    validatePolicy(policy);
    return false;
  } catch {
    return true;
  }
}

interface CallRow {
  call: EgressCallRecord;
  status: number | null;
  code: string | null;
  ms: number;
  requestBytes: number;
  responseBytes: number;
}

/** Writes the one call record of a call, with its audit row and its event. */
function writeCallRecord(
  db: TenantDb,
  actor: Actor,
  connection: ConnectionRow,
  c: ConnectorCallInput,
  row: CallRow,
  id: string = newId(),
): Promise<string> {
  const method: EgressMethod = row.call.method;
  return commitChange(db, {
    actor,
    action: 'connector.call',
    object: { kind: 'connection', id: connection.id },
    // The caller (a procedure or the workflow engine) has authorized the call itself.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.connector_calls (tenant_id, id, connection_id, source, run_id,
           step_run_id, method, host, path, status, error_code, duration_ms, request_bytes,
           response_bytes)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::uuid, $7, $8, $9, $10::int, $11,
           $12::int, $13::int, $14::int)`,
        [
          tx.tenantId,
          id,
          connection.id,
          c.source,
          c.runId ?? null,
          c.stepRunId ?? null,
          method,
          row.call.host,
          row.call.path.slice(0, MAX_PATH),
          row.status,
          row.code,
          Math.max(0, Math.round(row.ms)),
          row.requestBytes,
          row.responseBytes,
        ],
      );
      return id;
    },
    audit: () => ({ source: c.source, status: row.status, code: row.code }),
    events: (callId) => [
      { topic: 'connector.called', payload: { connectionId: connection.id, callId } },
    ],
  });
}

/**
 * A connection that may be used with the tenant's features that are on, with its connector, or why
 * not: `connection_missing`, `connection_disabled` or `connector_off`.
 */
export function usableConnection(
  connection: ConnectionRow | null,
  features: readonly string[],
): { connection: ConnectionRow; def: ConnectorDef } | { refusal: string } {
  if (connection === null) return { refusal: 'connection_missing' };
  if (connection.status === 'disabled') return { refusal: 'connection_disabled' };
  const def = getConnector(connection.connector);
  // The one feature rule: its own feature; for an OAuth connector also `connectors.oauth` and
  // `connectors.core` (`oauthFlowUsable`; checked here too, so no call of an OAuth connector
  // depends on the order of the refresh's own checks).
  const usable =
    def !== undefined &&
    (def.oauth === undefined ? oauthUsable(def, features) : oauthFlowUsable(def, features));
  return usable ? { connection, def } : { refusal: 'connector_off' };
}

interface Prepared {
  connection: ConnectionRow;
  def: ConnectorDef;
  op: ConnectorOperation;
  /** The connector's `platformSecrets`, by name; empty for a connector without. */
  platform: Record<string, string>;
}

/**
 * The platform's values for this call, or the refusal: `invalid_input` when a text of the settings
 * or the input could name one (`build` puts them into the request, where the gate fills any
 * placeholder), `oauth_not_configured` when one is missing. Other connectors have none and are asked
 * nothing: there a placeholder can only name the tenant's own secret.
 */
function platformOf(
  def: ConnectorDef,
  settings: JsonObject,
  input: JsonObject,
): { platform: Record<string, string> } | { refusal: string } {
  if (def.platformSecrets === undefined) return { platform: {} };
  if (namesGateValue(settings) || namesGateValue(input)) return { refusal: 'invalid_input' };
  const { values, complete } = platformValues(def);
  return complete ? { platform: values } : { refusal: 'oauth_not_configured' };
}

/**
 * Whether the stored row still names the host its settings give, asked of account hosts only: the
 * settings are what the call goes by and the `host` column is what `connections.list` shows, so a
 * row where they differ, or whose settings name no host of the connector, was changed by something
 * other than the store. For `http` a changed column alone means nothing: its base URL decides.
 */
function accountHostFits(connection: ConnectionRow, def: ConnectorDef): boolean {
  if (hostsForm(def).form !== 'account') return true;
  try {
    return accountHosts(def, connection.settings).api === connection.host;
  } catch (error) {
    if (error instanceof ConnectorInputError) return false;
    throw error;
  }
}

/** Step 1: the connection, its connector and the operation, or the refusal (no call record). */
async function prepare(
  db: TenantDb,
  c: ConnectorCallInput,
): Promise<Prepared | { refusal: string }> {
  const found = usableConnection(await readConnection(db, c.connectionId), c.features);
  if ('refusal' in found) return found;
  const { connection, def } = found;
  // Before the token refresh, and also for a connection without a secret box.
  if (!accountHostFits(connection, def)) return { refusal: 'secrets_unavailable' };
  const op = def.operations.find((o) => o.key === c.operation);
  // An operation closed to this caller is answered like one the connector does not have.
  if (op === undefined || !mayCall(op, c.source)) return { refusal: 'invalid_input' };
  // Asked again after a refresh, of the row as it is then.
  const own = platformOf(def, connection.settings, c.input);
  return 'refusal' in own ? own : { connection, def, op, platform: own.platform };
}

/**
 * After a refresh that answered `refreshed`: whether the row read since then lost the token again,
 * to an update that moved the connection or gave it another client. Without this the gate would
 * answer `secret_unknown`, which ends an import; the next try gets a new token. Asked only of the
 * connectors whose updates can do that beside a refresh: account hosts and a client of their own.
 */
function tokenGone(connection: ConnectionRow, def: ConnectorDef): boolean {
  const own = hostsForm(def).form === 'account' || def.oauth?.client === 'connection';
  // Written in one statement with the box, always.
  return own && !connection.secretNames.includes(OAUTH_GATE_NAME);
}

interface Opened {
  secrets: Record<string, string>;
  /** The first pass: the platform's values alone; null for a connector without. */
  ours: Clean | null;
  /** The second pass alone, for what the first has been over. */
  others: Clean;
  /** Both passes. */
  clean: Clean;
  /** `clean` that also cleans the `more` values, in its second pass. */
  cleanWith: (more: readonly string[]) => Clean;
  /**
   * `clean` without the values of `known` a second try adds to it: for the names an operation or the
   * caller declared (`cleanOutput`), which a token of the call must not change.
   */
  cleanDeclared: Clean;
  /**
   * The access token, what was derived and the values only cleaned, none of the platform's: a second
   * try cleans those of the first and its own in its second pass (`changedToken`).
   */
  known: readonly string[];
}

/**
 * Step 2: the opened and derived secrets, or the refusal (no call record). The box opens only for
 * the host this call goes to and the way of sending the settings name (`boxOwner`): a row whose
 * base URL, connector or `auth` was changed by anything but `updateConnection` keeps a box that
 * was sealed for another place, and its secrets go nowhere (`secrets_unavailable`). `before` is the
 * first try when this is the second: the vendor may still name its values.
 */
function secretsOf(
  { connection, def, platform }: Prepared,
  fromCaller: readonly string[],
  before?: Opened,
): Opened | { refusal: string } {
  let values: Record<string, string> = {};
  try {
    if (connection.secretBox !== null) {
      const owner = boxOwner({
        id: connection.id,
        connector: connection.connector,
        host: hostOf(def, connection.settings),
        settings: connection.settings,
      });
      values = openSecrets(connection.tenantId, owner, connection.secretBox);
    }
  } catch (error) {
    if (error instanceof SecretsUnavailableError) return { refusal: 'secrets_unavailable' };
    // A stored base URL that names no host at all: the answer `build` gives for it.
    if (error instanceof ConnectorInputError) return { refusal: 'invalid_input' };
    throw error;
  }
  // The kept values (the refresh token, a client of the connection) stay here: they are never
  // handed to the gate or to the connector's code, only cleaned from what comes back; so is the
  // secret of the platform's client, which is in no box. Of either client also as a form and as the
  // Basic header write it.
  const { seen: own, kept } = splitSecrets(def, values);
  const { clientId = '', clientSecret = '' } = values;
  const ownClient = def.oauth?.client === 'connection';
  kept.push(
    ...clientSecretValues(def, ownClient ? { id: clientId, secret: clientSecret } : undefined),
  );
  if (def.platformSecrets !== undefined) {
    // Such a connector declares no secret but its client, yet a box sealed before it had values of
    // the platform may still hold one that was typed: that must not stand beside them either.
    for (const [name, value] of Object.entries(own)) {
      if (name === OAUTH_GATE_NAME) continue;
      kept.push(value);
      delete own[name];
    }
  }
  try {
    // Derived names are added, but none of the kept ones; an opened value is never replaced, and a
    // value of the platform by neither.
    const derived = splitSecrets(def, def.deriveSecrets?.(own) ?? {}).seen;
    const secrets: Record<string, string> = { ...derived, ...own, ...platform };
    const token = own[OAUTH_GATE_NAME];
    const named = [...(def.cleanSecrets?.(own) ?? []), ...kept];
    const known = [...named, ...Object.values(derived), ...(token === undefined ? [] : [token])];
    const tried = before === undefined ? [] : [...before.known, ...known];
    // Two passes, never one: `kept` and `fromCaller` may hold what a tenant typed.
    const ours = platformCleaner(Object.values(platform));
    const secondPass = (more: readonly string[]) =>
      cleanOf([...named, ...fromCaller, ...tried, ...more]);
    const both =
      (others: Clean): Clean =>
      (text) =>
        others(ours(text));
    const others = secondPass([]);
    const clean = both(others);
    return {
      secrets,
      ours: def.platformSecrets === undefined ? null : ours,
      others,
      clean,
      cleanWith: (more) => both(secondPass(more)),
      cleanDeclared: tried.length === 0 ? clean : both(cleanOf([...named, ...fromCaller])),
      known,
    };
  } catch (error) {
    if (error instanceof ConnectorInputError) return { refusal: 'invalid_input' };
    throw error;
  }
}

/** The methods whose request may be sent a second time: they change nothing (RFC 9110, 9.2.1). */
const REPEATABLE: readonly EgressMethod[] = ['GET', 'HEAD'];

/**
 * After a 401: the secrets to send the same request with once more, or null when it is not sent
 * again. A refresh by another caller can end the token this call was sent with (Airtable does so
 * at once); the connection is sound then, and its new token is in the box or on its way there.
 *
 * Only for a read. A 401 should mean that nothing was carried out, but it is the vendor's word: a
 * proxy or a system behind it can answer it after the write. A write done twice shows nowhere,
 * one that failed is seen and can be done again by whoever asked for it.
 *
 * Everything is asked again as before the first call (`prepare`: the connection is there, active and
 * on for the tenant, its host is the one its settings give, the operation is open to the caller, the
 * platform's values are complete; `secretsOf`: its box opens for its host), and the connection must be
 * the very one the request was built for (`connectionPin`; a token write does not change it) with
 * connector, host and settings as they were (`boxOwner`: something other than `updateConnection` may
 * have changed them, which leaves the pin as it is), still under the same sign-in: a
 * person may have signed it in to another account meanwhile, whose rows are not what this request
 * asked for. A token that did not change is the vendor's refusal and stays one. The vendor's token
 * address is not called here.
 */
async function changedToken(
  db: TenantDb,
  c: ConnectorCallInput,
  sent: Prepared,
  opened: Opened,
): Promise<Opened | null> {
  if (!(await refreshSettled(db, sent.connection.id))) return null;
  const now = await prepare(db, c);
  if ('refusal' in now) return null;
  const [row, was] = [now.connection, sent.connection];
  if (connectionPin(row) !== connectionPin(was) || boxOwner(row) !== boxOwner(was)) return null;
  // A sign-in writes its time and the row's `updated_at` at once, so one the call's own row already
  // held is not later than that row.
  const signedIn = (await readOAuthStatus(db, sent.connection.id))?.connectedAt ?? null;
  if (signedIn === null || signedIn > sent.connection.updatedAt) return null;
  const next = secretsOf(now, c.clean ?? [], opened);
  if ('refusal' in next) return null;
  const token = next.secrets[OAUTH_GATE_NAME];
  return token === undefined || token === opened.secrets[OAUTH_GATE_NAME] ? null : next;
}

/** Calls an operation of a tenant's connection through the gate and records the call. */
export async function callConnector(
  db: TenantDb,
  actor: Actor,
  c: ConnectorCallInput,
): Promise<ConnectorCallResult> {
  const started = Date.now();
  if (c.body !== undefined) {
    const { maxBytes } = c.body;
    if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > CONNECTOR_BODY_MAX_BYTES) {
      throw new TypeError(`callConnector: maxBytes must be 1 to ${CONNECTOR_BODY_MAX_BYTES}`);
    }
  }
  // 1. One read; the transaction is closed when it resolves.
  let prepared = await prepare(db, c);
  if ('refusal' in prepared) return refused(prepared.refusal, started);

  // 1b. An OAuth connector's token, refreshed when it runs out within 60 seconds (no call record
  //     for a refusal, like the refusals above); after a refresh the connection is read again so
  //     the call uses the new box.
  if (prepared.def.oauth !== undefined) {
    const fresh = await refreshConnection(db, actor, prepared.connection.id, {
      within: OAUTH_REFRESH_WITHIN_SECONDS,
      features: c.features,
      // A token another caller stored since the read above is read again, never the old one sent.
      heldSince: prepared.connection.updatedAt,
    });
    if (!fresh.ok) {
      return { ok: false, code: fresh.code, ms: Date.now() - started, transient: fresh.transient };
    }
    if (fresh.refreshed) {
      prepared = await prepare(db, c);
      if ('refusal' in prepared) return refused(prepared.refusal, started);
      if (tokenGone(prepared.connection, prepared.def)) {
        return refused('oauth_refresh_busy', started, true);
      }
    }
  }
  const { connection, def, op } = prepared;

  // 2. The secrets, only for the gate; and the cleaning of the values the connector names.
  const first = secretsOf(prepared, c.clean ?? []);
  if ('refusal' in first) return refused(first.refusal, started);
  let opened = first;
  const record = async (row: CallRow): Promise<void> => {
    const cleaned = { ...row, call: cleanCall(row.call, opened.clean) };
    const id = newId();
    try {
      await writeCallRecord(db, actor, connection, c, cleaned, id);
    } catch (error) {
      // The workspace moves since the call was made. A read is made again by whoever asked; what a
      // write was answered must not be lost, so the caller gets it and the record follows.
      if (REPEATABLE.includes(row.call.method) || !hostingRefusal(error)) throw error;
      writePastMove(db.tenantId, 'the record of a connector call', (served) =>
        writeCallRecord(served, actor, connection, c, cleaned, id),
      );
    }
  };

  // 3. The request, with the caller's idempotency key and no tenant's own.
  const view = { host: connection.host, settings: connection.settings };
  let built: ReturnType<ConnectorOperation['build']>;
  try {
    built = op.build(view, c.input);
  } catch (error) {
    if (error instanceof ConnectorInputError) return refused('invalid_input', started);
    throw error;
  }
  const { policy: extra, ...rest } = built;
  const req: EgressRequest = {
    ...rest,
    headers: withIdempotencyKey(rest.headers, c.idempotencyKey),
  };
  if (def.platformSecrets !== undefined && cutsPlaceholder(req.url)) {
    return refused('invalid_input', started);
  }
  const requestBytes = bodyBytes(req.body);

  // 4. Never the platform's own hosts; then the gate, with no transaction open.
  if (await anyOwnHost([connection.host, urlParts(req.url).host])) {
    const ms = Date.now() - started;
    await record({
      call: recordOfBuilt(connection, req),
      status: null,
      code: 'self_host',
      ms,
      requestBytes: 0,
      responseBytes: 0,
    });
    return { ok: false, code: 'self_host', ms, transient: false };
  }
  // The connector's hosts and ports bound every call; an operation may tighten the rest.
  const bounds = policyFor(def, connection.settings);
  const policy: EgressPolicy = {
    ...extra,
    hosts: bounds.hosts,
    ports: bounds.ports,
    ...(c.body === undefined ? {} : { maxResponseBytes: c.body.maxBytes }),
  };
  // Only what comes from the row is looked at: an operation's own policy stays the gate's to judge.
  if (unusablePolicy({ hosts: bounds.hosts, ports: bounds.ports })) {
    // Refused like any other host the gate does not call, with the code of its URL check
    // (`ip_literal` for an address), and recorded; never an error of the request. The record
    // names the host of the URL, as the gate's own record of a refusal does.
    const checked = egress().check(req.url, policy);
    const code = checked.ok ? 'host_not_allowed' : checked.code;
    const ms = Date.now() - started;
    const built = recordOfBuilt(connection, req);
    await record({
      call: { ...built, host: urlParts(req.url).host || built.host },
      status: null,
      code,
      ms,
      requestBytes: 0,
      responseBytes: 0,
    });
    return { ok: false, code, ms, transient: false };
  }
  // What cannot be taken back is not begun while the workspace moves: nobody could note it.
  if (!REPEATABLE.includes(req.method) && c.takesBack !== true)
    await assertTenantWritable(db, actor);
  const gateStarted = Date.now();
  let received: EgressResponse;
  try {
    received = await egress().request({ ...req, secrets: opened.secrets }, policy);
    // 4b. Once more, never a second time, when the token changed under a read. One call to the
    //     caller and in the record: the last answer (or failure), the time of both.
    if (received.status === 401 && def.oauth !== undefined && REPEATABLE.includes(req.method)) {
      const next = await changedToken(db, c, prepared, opened);
      if (next !== null) {
        opened = next;
        const { ms } = received;
        const again = await egress().request({ ...req, secrets: opened.secrets }, policy);
        received = { ...again, ms: ms + again.ms };
      }
    }
  } catch (error) {
    if (!(error instanceof EgressError)) throw error;
    const ms = Date.now() - gateStarted;
    // 6. A refused or failed call is recorded too, with the gate's record when it made one.
    await record({
      call: error.call ?? recordOfBuilt(connection, req),
      status: null,
      code: error.code,
      ms,
      requestBytes: SENT_CODES.has(error.code) ? requestBytes : 0,
      responseBytes: 0,
    });
    return { ok: false, code: error.code, ms, transient: TRANSIENT_CODES.has(error.code) };
  }

  // 5. The answer, cleaned of the values the connector names, recorded before it is read. The size in
  //    the record is that of the answer as the gate gave it; with values of the platform that of the
  //    answer without them, or the difference to what the caller sees would tell how long one is.
  // `cleanRead` is for what a parser made of the answer: it turns `\u0041` into the letter, so a secret
  // echoed in escapes shows only there, and the secrets the request carried are cleaned too. One search
  // for all that is read.
  const { secrets, ours, others, cleanWith } = opened;
  const cleanRead = cleanWith(sentSecrets(req, secrets));
  const answered = ours === null ? received : cleanResponse(received, ours);
  const res = cleanResponse(answered, others);
  const failed = res.status >= 400;
  const code = failed ? `http_${res.status}` : null;
  await record({
    call: res.call,
    status: res.status,
    code,
    ms: res.ms,
    requestBytes,
    responseBytes: answered.body.byteLength,
  });
  if (code !== null) {
    const detail = errorDetail(op, res, cleanRead);
    const transient = isTransientStatus(res.status);
    const retryAfterSeconds = transient ? retryAfterOf(res.headers['retry-after']) : undefined;
    return {
      ok: false,
      code,
      status: res.status,
      ms: res.ms,
      transient,
      ...(detail === undefined ? {} : { detail }),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    };
  }
  let answer: Record<string, Json>;
  try {
    answer = op.read(res, c.declared);
  } catch (error) {
    // An answer the operation refuses (not the vendor's shape). No `status`: the caller of a
    // connection test takes a 200 for a success.
    if (!(error instanceof ConnectorInputError)) throw error;
    return { ok: false, code: 'invalid_answer', ms: res.ms, transient: false };
  }
  const output = cleanOutput(answer, op, c.declared ?? [], opened.cleanDeclared, cleanRead);
  const done = { ok: true as const, status: res.status, output, ms: res.ms };
  if (c.body === undefined) {
    if (op.raw !== true) return done;
    // The bytes of the cleaned answer: the gate replaced the values it injected, `clean` the
    // values the connector names; its size was bounded by the operation's policy.
    const contentType = res.headers['content-type'] ?? DEFAULT_CONTENT_TYPE;
    return { ...done, body: res.body, contentType };
  }

  // 7. The body the caller asked for; what `read` made of it is cleaned like the output.
  const contentType = res.headers['content-type'] ?? '';
  const { read } = c.body;
  if (read === undefined) return { ...done, contentType, body: res.body };
  try {
    const data = cleanData(read(res.body, contentType), cleanRead);
    return { ...done, contentType, data };
  } catch {
    // Whatever the answer made of the reader (a `RangeError` of deep nesting too).
    const code = 'response_unreadable';
    return { ok: false, code, status: res.status, ms: res.ms, transient: false };
  }
}
