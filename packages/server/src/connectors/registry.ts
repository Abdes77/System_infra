// The connector registry (docs/design/part-08.md 2.12 and 4.2): the approved kinds of outside
// system, as code. A connector names its feature key, the hosts it may call, its settings, the
// names of its secrets and its operations; an operation builds an `EgressRequest` that holds
// secrets only as `{{secret:<name>}}` placeholders, which the gate fills in. This module holds
// the types and the functions; `types/index.ts` registers the built-in connectors.
import { FEATURE_KEYS, type FeatureKey, type Json, type JsonObject } from '@erp/config';
import type { EgressPolicy, EgressRequest, EgressResponse } from '@erp/egress';
import {
  type AccountHostPair,
  type AccountHosts,
  accountFormIssue,
  accountHostsOf,
  accountHostsShown,
  isExactHost,
  namesOauthHost,
} from './account.ts';
import { oauthDialect } from './oauth/dialects.ts';

export interface ConnectorField {
  name: string;
  type: 'text' | 'url' | 'number' | 'boolean' | 'choice' | 'json';
  /** Catalog key (namespace `connectors`); the server never translates it. */
  labelKey: string;
  required?: boolean;
  /** Required only when another field of the same form holds this value. */
  requiredWhen?: { field: string; equals: string };
  options?: string[];
  /** Text and url: the most characters; number: the largest value. */
  max?: number;
  /** Text: an anchored regular expression source the value must match (data, not code). */
  pattern?: string;
}

export interface ConnectorOutputField {
  name: string;
  type: 'text' | 'number' | 'boolean' | 'date';
  labelKey: string;
}

/** An output a workflow step declares for a `declared` operation: a JSON pointer and a type. */
export interface DeclaredOutput {
  name: string;
  pointer: string;
  type: string;
}

export interface ConnectionView {
  host: string;
  settings: JsonObject;
}

/** Who caused a call; `connector_calls_source_check` holds these and later tracks' values. */
export type ConnectorCallSource =
  | 'test'
  | 'workflow'
  | 'schedule'
  | 'datasource'
  | 'import'
  | 'script'
  | 'inbox';

/** Every `ConnectorCallSource` once: the compiler refuses a word too few or too many. */
const CALL_SOURCES: Record<ConnectorCallSource, true> = {
  test: true,
  workflow: true,
  schedule: true,
  datasource: true,
  import: true,
  script: true,
  inbox: true,
};

export interface ConnectorOperation {
  key: string;
  labelKey: string;
  /** What a workflow step fills. */
  input: ConnectorField[];
  /** 'declared': the step declares JSON pointers (http). */
  output: ConnectorOutputField[] | 'declared';
  /**
   * Throws `ConnectorInputError` for an input it refuses. Secrets only as placeholders: the gate
   * fills none in a body. A value the server made and an operation must put in a body (a webhook
   * signing key) comes as input and is named in `ConnectorCallInput.clean`, so `callConnector`
   * cleans it from the answer and the call record.
   */
  build(
    conn: ConnectionView,
    input: JsonObject,
  ): EgressRequest & { policy?: Partial<EgressPolicy> };
  /** Throws `ConnectorInputError` for an answer it refuses: `callConnector` says `invalid_answer`. */
  read(res: EgressResponse, declared?: DeclaredOutput[]): Record<string, Json>;
  /**
   * Whether the operation with this input may be called to read rows (a data source, a scheduled
   * import). Absent means no: a page view or a nightly job must never send a message or cancel a
   * meeting. Not shown by `connections.types`.
   */
  rows?: (input: JsonObject) => boolean;
  /**
   * For an answer of status 400 or more: a small JSON detail of the outside system's error (for
   * the Graph API its `code`, `error_subcode` and `type`), or null. `callConnector` cleans it like
   * an output and returns it as `detail` of the failed result; the call record never holds it.
   * Of an `import_*` operation the sources read two members: `waitMs`, the wait the vendor asks
   * for (a `Retry-After` is read without it), and `error`, one of their own codes as the reason.
   * Pure; it reads only the answer it is given.
   */
  readError?(res: EgressResponse): JsonObject | null;
  /**
   * The success result carries the answer's bytes and content type (`body`, `contentType`)
   * besides `output`; `build`'s `policy.maxResponseBytes` bounds them (a larger answer is the
   * gate's `response_too_large`).
   */
  raw?: true;
  /**
   * The callers that may use the operation (`mayCall`); absent means every one. `callConnector`
   * refuses another, and `connections.types` leaves the operation out unless it lists `workflow`.
   */
  sources?: readonly ConnectorCallSource[];
}

/** Whether this caller may use the operation (`ConnectorOperation.sources`). */
export function mayCall(op: ConnectorOperation, source: ConnectorCallSource): boolean {
  return op.sources === undefined || op.sources.includes(source);
}

/** Why `ConnectorOperation.sources` is refused, or null. */
function sourcesIssue(given: unknown): string | null {
  if (given === undefined) return null;
  if (!Array.isArray(given) || given.length === 0) return 'is no list of callers';
  const words: unknown[] = given;
  const known = (word: unknown) => typeof word === 'string' && Object.hasOwn(CALL_SOURCES, word);
  if (!words.every(known)) return 'names an unknown caller';
  return new Set(words).size === words.length ? null : 'names a caller twice';
}

/**
 * An OAuth 2 connector (Q37.60, design part 37 M2): how the platform signs a connection in at the
 * vendor. Every URL is `https` on one of the connector's fixed hosts; with account hosts it is
 * written `https://{oauth}/path`, which `oauth/flow.ts` fills with the sign-in host of the
 * connection's settings (`{api}` only where the form names no sign-in host: the two are one). The
 * tokens go to the connection's secret box under the names of `OAUTH_SECRET_NAMES`.
 */
interface OAuthEndpoints {
  /** 'code': authorization code with PKCE (S256); 'client_credentials': no user, no browser. */
  flow: 'code' | 'client_credentials';
  /** Only for 'code', where the browser goes. */
  authorizeUrl?: string;
  tokenUrl: string;
  /** Each a scope token of RFC 6749 3.3; sent joined by one space. */
  scopes: string[];
  /** More parameters of the authorize URL (never one the flow sets itself). */
  extraParams?: Record<string, string>;
  /** RFC 7009 revocation, when the vendor has it. */
  revokeUrl?: string;
  /** How the client proves itself at the token and revoke URLs; default 'basic' (RFC 6749 2.3.1). */
  clientAuth?: 'basic' | 'body';
  /**
   * The body of the token, refresh and revoke requests; default 'form'. 'json' sends the same
   * members as the form, as one JSON object of texts. Refused for a connector whose dialect makes
   * its own token request (`oauth/dialects.ts`).
   */
  tokenBody?: 'form' | 'json';
  /**
   * The lifetime, in seconds (300 to 31,536,000), of an access token whose answer names none or
   * one that is no lifetime. With it no token is stored without an end, so it is not for a vendor
   * whose tokens never end: a code-flow token without a refresh token then ends, and the
   * connection asks for a new sign-in.
   */
  defaultLifetimeSeconds?: number;
}

/** Signs in with the platform's client, read from the environment variables named here. */
export interface ConnectorOAuth extends OAuthEndpoints {
  client?: 'platform';
  /** The environment variable of the client id, `OAUTH_…`. */
  clientIdEnv: string;
  /** The environment variable of the client secret, `OAUTH_…`. */
  clientSecretEnv: string;
}

/**
 * Signs in with a client of the connection: its id and secret are the connection's own secrets
 * `clientId` and `clientSecret`, which the connector declares. They are used for the token and
 * revoke requests alone (`clientOf` of `oauth/store.ts`); `splitSecrets` keeps them back from
 * everything else, and `updateConnection` ends the token when either is given or cleared.
 */
export interface ConnectionOAuth extends OAuthEndpoints {
  client: 'connection';
  /** No person signs in: a code flow with a client per customer is not built. */
  flow: 'client_credentials';
  clientIdEnv?: undefined;
  clientSecretEnv?: undefined;
}

/** Secret names that belong to the platform's OAuth code; no connector declares them. */
export const OAUTH_SECRET_NAMES: readonly string[] = [
  'oauthAccessToken',
  'oauthRefreshToken',
  'oauthClientBasic',
  'oauthClientSecret',
];

/** The one OAuth name handed to the gate and seen by the connector's code. */
export const OAUTH_GATE_NAME = 'oauthAccessToken';
/** The secrets of a connection that are its own client (`ConnectionOAuth`). */
const CLIENT_SECRET_NAMES: readonly string[] = ['clientId', 'clientSecret'];

/** The names of a connection's own client; none for a connector with the platform's client. */
export function clientSecretNames(def: ConnectorDef): readonly string[] {
  return def.oauth?.client === 'connection' ? CLIENT_SECRET_NAMES : [];
}

/**
 * The one split of a connection's opened values: `seen` is what the connector's code
 * (`deriveSecrets`, `cleanSecrets`) and the gate get, `kept` the values of the platform's OAuth code
 * and of the connection's own client, which are only cleaned from what comes back.
 */
export function splitSecrets(
  def: ConnectorDef,
  values: Readonly<Record<string, string>>,
): { seen: Record<string, string>; kept: string[] } {
  const back = [
    ...OAUTH_SECRET_NAMES.filter((name) => name !== OAUTH_GATE_NAME),
    ...clientSecretNames(def),
  ];
  const entries = Object.entries(values);
  return {
    seen: Object.fromEntries(entries.filter(([name]) => !back.includes(name))),
    kept: entries.filter(([name]) => back.includes(name)).map(([, value]) => value),
  };
}

/** The `.` and `..` of a path, which a URL takes out together with what stands before them. */
const DOT_SEGMENT = /(?:^|\/)\.{1,2}(?:\/|$)/;
/** A JSON escape of a printable ASCII character without its backslash. */
const BARE_ESCAPE = /u00[2-7][0-9a-f]/i;

/**
 * Whether `platformCleaner` can look for a value: 8 to 200 printable ASCII characters without a space
 * or one of `\ # ? % &`, without a dot segment, whose first 4 do not stand a second time in it, in
 * either case. A shorter one stands in texts by chance, and a beginning that comes again lets a hostile
 * answer keep the search busy at every place for as long as it repeats. So does a `%` or a `&`: with
 * one a value can hold its own first character once more, encoded (`A%41%41`), and so it can with
 * `u00` and two hex digits, which a backslash in the answer makes an escape. In a URL a `#` or a `?`
 * ends the path in the middle of the value, a `&` the member of a query, and a dot segment shortens it:
 * what is left of the value there is found by nobody. Every other sign stays, or is percent-encoded.
 */
function cleanable(value: string): boolean {
  if (!/^[\x21\x22\x24\x27-\x3E\x40-\x5B\x5D-\x7E]{8,200}$/.test(value)) return false;
  if (DOT_SEGMENT.test(value) || BARE_ESCAPE.test(value)) return false;
  const small = value.toLowerCase();
  return !small.includes(small.slice(0, 4), 1);
}

/**
 * Whether one of the values holds a shorter one, in either case. The gate, which cleans first and
 * knows fewer forms than `platformCleaner`, would take the shorter out of an echo of the longer
 * (`Planted/App\u002BKey`) and leave the rest standing.
 */
function oneHoldsAnother(values: readonly string[]): boolean {
  const small = values.map((value) => value.toLowerCase());
  return small.some((a) => small.some((b) => a.length > b.length && a.includes(b)));
}

/**
 * The values of `ConnectorDef.platformSecrets` from the environment, by name. `complete` is false
 * when one is missing or blank, has a form that cannot be cleaned (`cleanable`) or holds another
 * (`oneHoldsAnother`). A blank one is not among the values, any other is: a token answer is cleaned
 * of it, though no call is made with it. White space around a value is no part of it: a header loses
 * it on its way, and an echo would not be the value that is cleaned.
 */
export function platformValues(def: ConnectorDef): {
  values: Record<string, string>;
  complete: boolean;
} {
  const all = Object.entries(def.platformSecrets ?? {}).map(
    ([name, variable]) => [name, (process.env[variable] ?? '').trim()] as const,
  );
  return {
    values: Object.fromEntries(all.filter(([, value]) => value !== '')),
    complete:
      all.every(([, value]) => cleanable(value)) && !oneHoldsAnother(all.map(([, value]) => value)),
  };
}

/** The names XML has for its five characters. */
const XML_NAMES: ReadonlyMap<string, string> = new Map([
  ['&', 'amp'],
  ['<', 'lt'],
  ['>', 'gt'],
  ['"', 'quot'],
  ["'", 'apos'],
]);

/**
 * One character of a platform value as a part of a regular expression without regard to case: itself,
 * percent-encoded (up to four times over), as the JSON escape `\u00xx`, or as an entity of HTML. A JSON
 * writer inside another doubles the backslashes, up to four here. One that escapes punctuation does
 * so inside the percent and entity forms too (`\u0026#43;`), and reading its JSON gives those forms
 * back: found only then, a text the tenant typed could have cut them before. The character itself comes
 * last, for it begins some of its own forms (`%25`, `&amp;`, `\u0075`): taken first at the end of a
 * value, it would leave the rest of the form standing. Every repetition has an upper bound; that the
 * search is quick on a hostile answer too holds only for values `cleanable` lets through.
 *
 * The `first` character of a value is not looked for at every backslash of a run, nor behind one: what
 * could begin there begins at the first backslash of the run too, or at the fourth from its end in a
 * longer one. The same texts are found, and a body of escapes (`\\u`), the slowest there is, takes about half
 * the time in the engine's slow mode.
 */
function characterForms(character: string, first: boolean): string {
  const hexOf = (code: number) => code.toString(16);
  const codes = [...new Set([character.toLowerCase(), character.toUpperCase()])].map((c) =>
    c.charCodeAt(0),
  );
  const own = `\\x${hexOf(character.charCodeAt(0))}`;
  const hex = codes.map(hexOf).join('|');
  const name = XML_NAMES.get(character);
  const isPlus = character === '+';
  // After the `%`. A query read as a form gives a space for a `+`, which the answer may encode again.
  const percent = `(?:25){0,3}(?:${hex}${isPlus ? '|20' : ''})`;
  // After the `&`.
  const numbered = `(?:#|\\\\{1,4}u0023)(?:0{0,6}(?:${codes.join('|')})|x0{0,6}(?:${hex}))`;
  const entity = `(?:${numbered}${name === undefined ? '' : `|${name}`})(?:;|\\\\{1,4}u003b)`;
  const afterBackslashes = `u00(?:25${percent}|26${entity}|${hex})|${own}`;
  const run = first ? '(?:\\\\{4}|(?<!\\\\)\\\\{1,3})(?!\\\\)' : '\\\\{1,4}';
  const plain = first ? `(?<!\\\\)${own}` : own;
  return `(?:${run}(?:${afterBackslashes})|%${percent}|&${entity}|${plain}${isPlus ? '| ' : ''})`;
}

/**
 * Replaces the platform's values (`platformValues`, complete) in a text by the gate's `[secret]`, each
 * looked for character by character (`characterForms`), so that forms mixed in one echo are found too.
 * All are in one expression, the longest first: a value that begins or holds another is found whole. Of
 * two that overlap end to start (`abcdXYZ1` and `XYZ12345` in `abcdXYZ12345`) only the first one is.
 * Nothing a tenant typed may be looked for in the same pass, or in one before it: a typed text that
 * overlaps a value would cut it, or widen what is replaced, and so tell which guess was right.
 */
export function platformCleaner(values: readonly string[]): (text: string) => string {
  if (values.length === 0) return (text) => text;
  const longestFirst = [...values].sort((a, b) => b.length - a.length);
  const sought = new RegExp(
    longestFirst
      .map((value) => [...value].map((character, i) => characterForms(character, i === 0)).join(''))
      .join('|'),
    'gi',
  );
  return (text) => text.replace(sought, '[secret]');
}

/**
 * Whether a text of a JSON value, or the name of a member, could make a request name a value of the
 * gate: it holds `{{` or `{secret:`. Cut in two at any place, `{{secret:<name>}}` has one of them in
 * one of its parts. `}}` alone names nothing and ends every nested JSON text, such as a cursor.
 * Tabs and line ends are passed over, because the URL parser drops them (`{`, a tab, `{secret:`).
 * Each text is looked at by itself, and by a list of its own, not by recursion: no depth ends it.
 */
export function namesGateValue(value: Json): boolean {
  const left: Json[] = [value];
  while (left.length > 0) {
    const next = left.pop();
    if (typeof next === 'string') {
      const text = next.replace(/[\t\r\n]/g, '');
      if (text.includes('{{') || text.includes('{secret:')) return true;
    } else if (Array.isArray(next)) {
      for (const item of next) left.push(item);
    } else if (typeof next === 'object' && next !== null) {
      for (const [name, item] of Object.entries(next)) left.push(name, item);
    }
  }
  return false;
}

/** The feature key every OAuth connector needs besides its own. */
export const OAUTH_FEATURE = 'connectors.oauth' satisfies FeatureKey;
/** The feature key of connections as such (the settings page and its procedures). */
export const CONNECTORS_CORE_FEATURE = 'connectors.core' satisfies FeatureKey;

export interface ConnectorDef {
  key: string;
  feature: FeatureKey;
  nameKey: string;
  /**
   * `fixed`: the vendor's own hosts, the first one the connection's. `fromSetting`: the host of a
   * URL the tenant gives. `account`: a host per customer of the vendor, one of a closed list or one
   * name before a fixed ending (`accountHosts`).
   */
  hosts: { fixed: string[] } | { fromSetting: 'baseUrl' } | { account: AccountHosts };
  settings: ConnectorField[];
  secrets: { name: string; labelKey: string }[];
  operations: ConnectorOperation[];
  /** The call `connections.test` makes, and the statuses that count as success. */
  test?: { operation: string; input: JsonObject; ok?: (status: number) => boolean };
  /**
   * Extra secrets handed to the gate, derived from the opened values (never put in a request
   * by `build`). Pure; throws `ConnectorInputError` for a secret value it refuses.
   */
  deriveSecrets?(values: Readonly<Record<string, string>>): Record<string, string>;
  /**
   * Opened values `callConnector` cleans from an answer besides the ones the gate injected (the
   * gate cleans only those): a value an outside system can give back in another form, such as
   * the password of a `basic` header it decodes. Pure; an empty value is ignored.
   */
  cleanSecrets?(values: Readonly<Record<string, string>>): string[];
  /**
   * Values of the platform (an app key the vendor gave us), name to environment variable
   * (`OAUTH_...`), the same for every tenant. The gate fills them in as `{{secret:<name>}}`, and
   * they are cleaned from every answer and record; `build`, `deriveSecrets` and `cleanSecrets`
   * never get them, and no list, log or error names one. Only with fixed hosts, each a full name
   * without a wildcard, or account hosts by `choices`: a host a tenant typed gets none. With one
   * missing, in a form that cannot be cleaned or holding another (`platformValues`), a call is
   * `oauth_not_configured`.
   *
   * No secret a person types stands beside them, except a client of the connection
   * (`clientSecretNames`), which the gate never gets in an API call. The gate looks for all values of
   * its one map in one pass: a typed `/P` would cut a value that begins with P where a redirect names
   * it, or widen the stretch that is replaced in an answer, and either tells the right guess. No
   * cleaning afterwards mends that. So the map holds platform values, the vendor's access token and
   * what `deriveSecrets` makes of it. A vendor that needs both a typed token and a value of ours needs
   * a pass of its own in the gate first. The access token is taken to be the vendor's own text: a
   * vendor that lets its customer choose the text of one is the same case as a typed token, and gets
   * no `platformSecrets` until the gate has that pass.
   *
   * Known limits. Not found in an answer: base64, named entities other than the five of XML, an entity
   * without its `;` or written twice, JSON three deep, JSON escapes for the digits of a percent form or
   * an entity or for a backslash (`\u005cu002B`), a UTF-16 body, the rest of the second of two values
   * written over each other, end to start. In the scopes and the error of a token
   * answer a value is found plain and percent-encoded, in its own case. The time of a call is not equal
   * for every body.
   *
   * No tenant may name one, so a text of a setting or an input that holds `{{` or `{secret:` is
   * refused (`namesGateValue`). For that to be enough, `build` of such a connector never joins two
   * texts of settings or input without a fixed character between them, never puts one directly
   * after a brace of its own, never puts one straight before or after the placeholder of a platform
   * value (a typed `%` before a value that begins with two hex digits makes the vendor read one
   * character of the three, and the rest of the value comes back alone; `callConnector` refuses such
   * a URL, and one with a `.` or `..` in a path that holds a placeholder), and never decodes one
   * (base64, percent, JSON escapes) into a URL or a header; nor takes characters out of the middle of
   * one or normalizes it there (`{ {sec ret:` without its spaces, full-width braces). A vendor's text
   * is held to the same rule, for it comes back as an input: a cursor that does hold `{{` or
   * `{secret:` ends a read as `refused`.
   */
  platformSecrets?: Readonly<Record<string, string>>;
  /** OAuth 2 sign-in of the connection; usable only with `connectors.oauth` (`oauthUsable`). */
  oauth?: ConnectorOAuth | ConnectionOAuth;
}

/** An input (or a secret value) a connector refuses; T08AS07 reports it as `invalid_input`. */
export class ConnectorInputError extends Error {
  readonly code: string;
  readonly path: string;

  constructor(code: string, path: string, message?: string) {
    super(message ?? `connector input refused: ${code} at ${path}`);
    this.name = 'ConnectorInputError';
    this.code = code;
    this.path = path;
  }
}

/** Every built-in connector reaches its host on port 443 only (design 2.7). */
export const CONNECTOR_PORTS: readonly number[] = [443];

const registry = new Map<string, ConnectorDef>();

/**
 * Why `ConnectorDef.hosts` is refused, or null: it has exactly one member, one of the three forms. A
 * misspelled one (`acount`), behind a cast, would else be read as a host the tenant gives.
 */
function hostsFormIssue(hosts: unknown): string | null {
  if (typeof hosts !== 'object' || hosts === null) return 'names no hosts';
  const names = Object.keys(hosts);
  if (names.length > 1) return 'names its hosts in two forms';
  const [name] = names;
  if (name === undefined) return 'names no hosts';
  const value = (hosts as Record<string, unknown>)[name];
  const known =
    (name === 'fixed' && Array.isArray(value)) ||
    (name === 'fromSetting' && value === 'baseUrl') ||
    (name === 'account' && typeof value === 'object' && value !== null);
  return known ? null : `names its hosts in no known form: ${name}`;
}

/** Registers a connector at module load; a duplicate key, unknown feature or missing build throws. */
export function defineConnector(def: ConnectorDef): ConnectorDef {
  if (typeof def.key !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(def.key)) {
    throw new TypeError(`defineConnector: invalid key ${String(def.key)}`);
  }
  if (registry.has(def.key)) throw new TypeError(`defineConnector: duplicate key ${def.key}`);
  if (!(FEATURE_KEYS as readonly string[]).includes(def.feature)) {
    throw new TypeError(`defineConnector: ${def.key} names an unknown feature key ${def.feature}`);
  }
  const hostsIssue = hostsFormIssue(def.hosts);
  if (hostsIssue !== null) throw new TypeError(`defineConnector: ${def.key} ${hostsIssue}`);
  if ('fixed' in def.hosts && def.hosts.fixed.length === 0) {
    throw new TypeError(`defineConnector: ${def.key} lists no fixed host`);
  }
  if ('fromSetting' in def.hosts && !def.settings.some((s) => s.name === 'baseUrl')) {
    throw new TypeError(`defineConnector: ${def.key} takes its host from a missing setting`);
  }
  if ('account' in def.hosts) {
    const issue = accountFormIssue(def.hosts.account, def.settings);
    if (issue !== null) {
      throw new TypeError(`defineConnector: ${def.key} account hosts ${issue}`);
    }
  }
  const ops = new Set<string>();
  for (const op of def.operations) {
    if (typeof op.build !== 'function') {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has no build`);
    }
    if (typeof op.read !== 'function') {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has no read`);
    }
    if (op.readError !== undefined && typeof op.readError !== 'function') {
      throw new TypeError(
        `defineConnector: ${def.key}.${op.key} has a readError that is no function`,
      );
    }
    if (op.raw !== undefined && op.raw !== true) {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} has a raw that is not true`);
    }
    const issue = sourcesIssue(op.sources);
    if (issue !== null) {
      throw new TypeError(`defineConnector: ${def.key}.${op.key} sources ${issue}`);
    }
    if (ops.has(op.key)) throw new TypeError(`defineConnector: ${def.key}.${op.key} is repeated`);
    ops.add(op.key);
  }
  if (def.test) {
    const tested = def.operations.find((op) => op.key === def.test?.operation);
    if (tested === undefined) {
      throw new TypeError(`defineConnector: ${def.key} tests a missing operation`);
    }
    if (!mayCall(tested, 'test')) {
      throw new TypeError(`defineConnector: ${def.key} tests an operation closed to test`);
    }
  }
  for (const secret of def.secrets) {
    if (OAUTH_SECRET_NAMES.includes(secret.name)) {
      throw new TypeError(
        `defineConnector: ${def.key} declares the platform secret ${secret.name}`,
      );
    }
  }
  if (def.oauth !== undefined) checkOAuth(def);
  const platformIssue = platformSecretsIssue(def);
  if (platformIssue !== null) {
    throw new TypeError(`defineConnector: ${def.key} platformSecrets ${platformIssue}`);
  }
  registry.set(def.key, def);
  return def;
}

const OAUTH_ENV = /^OAUTH_[A-Z0-9_]{1,60}$/;
/** The name of a platform value: one the gate's placeholder can hold. */
const PLATFORM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** Why `ConnectorDef.platformSecrets` is refused, or null. */
function platformSecretsIssue(def: ConnectorDef): string | null {
  const given: unknown = def.platformSecrets;
  if (given === undefined) return null;
  if (typeof given !== 'object' || given === null || Array.isArray(given)) return 'is not a map';
  const entries: [string, unknown][] = Object.entries(given);
  if (entries.length === 0) return 'names no value';
  // The value is every tenant's: it goes only to hosts written in the connector.
  const hosts = hostsForm(def);
  if (hosts.form === 'fromSetting') return 'goes to a host the tenant gives: baseUrl';
  if (hosts.form === 'account' && hosts.account.choices === undefined) {
    return 'goes to a host the tenant names: label';
  }
  // `choices` are full names already (`accountFormIssue`); a wildcard would let data choose the rest.
  const open = hosts.form === 'fixed' ? hosts.fixed.filter((host) => !isExactHost(host)) : [];
  if (open.length > 0) return `goes to a fixed host that is no full name: ${open.join(', ')}`;
  for (const [name, variable] of entries) {
    if (!PLATFORM_NAME.test(name)) return `has the invalid name ${name}`;
    if (OAUTH_SECRET_NAMES.includes(name)) return `takes the platform secret ${name}`;
    if (def.secrets.some((s) => s.name === name)) return `takes the declared secret ${name}`;
    if (typeof variable !== 'string' || !OAUTH_ENV.test(variable)) return `${name} is not OAUTH_*`;
    if (variable === def.oauth?.clientIdEnv || variable === def.oauth?.clientSecretEnv) {
      return `${name} is a variable of the platform's client`;
    }
  }
  // The gate would look for it in one pass with the value.
  const typed = def.secrets.find((s) => !clientSecretNames(def).includes(s.name));
  return typed === undefined
    ? null
    : `stands beside the secret ${typed.name}, which a person types`;
}

/** A scope token of RFC 6749 3.3: printable ASCII without space, `"` and `\\`. */
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;
/** The bounds of `ConnectorOAuth.defaultLifetimeSeconds`: 5 minutes to 365 days. */
const MIN_DEFAULT_LIFETIME_SECONDS = 300;
const MAX_DEFAULT_LIFETIME_SECONDS = 31_536_000;
/** The authorize URL's parameters the flow sets itself. */
const RESERVED_PARAMS: readonly string[] = [
  'response_type',
  'client_id',
  'redirect_uri',
  'scope',
  'state',
  'code_challenge',
  'code_challenge_method',
];

/** The host of an OAuth URL that the settings fill in; the whole host or nothing. */
const HOST_PLACEHOLDER = /\{(?:api|oauth)\}/;

/**
 * Why an OAuth URL is refused, or null: not `https`, user info, a fragment, a port (even 443), a
 * host that is not one of the connector's fixed hosts, or a placeholder. With account hosts the
 * placeholder is the whole host, stands nowhere else, and no other host may be written.
 */
function oauthUrlIssue(value: unknown, hosts: OAuthHostsForm): string | null {
  if (typeof value !== 'string') return 'is not a URL';
  // The authority as written: a port or user info the URL parser would drop or hide.
  const authority = /^https:\/\/([^/?#]*)/i.exec(value)?.[1];
  if (authority === undefined) return 'is not https';
  if (authority.includes('@')) return 'holds user info';
  if (authority.includes(':')) return 'names a port';
  if (value.includes('#')) return 'holds a fragment';
  if (hosts.form === 'account') return accountUrlIssue(value, authority, hosts.account);
  if (HOST_PLACEHOLDER.test(value)) return 'holds a placeholder, which fixed hosts do not fill';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'is not a URL';
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    return 'is not https';
  }
  if (url.port !== '' || url.hash !== '') return 'names a port';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hosts.fixed.map((h) => h.toLowerCase()).includes(host)) return 'is not on a fixed host';
  return null;
}

/** The rest of `oauthUrlIssue` for account hosts: exactly `https://{oauth}/path`, or `{api}`. */
function accountUrlIssue(value: string, authority: string, form: AccountHosts): string | null {
  if (authority !== '{oauth}' && authority !== '{api}') return 'is not on the host {oauth}';
  if (authority === '{api}' && namesOauthHost(form)) {
    return 'is on {api}, but the account hosts name an oauth host';
  }
  const before = `https://${authority}`;
  if (!value.startsWith(`${before}/`)) return 'has no path after its host';
  return /[{}]/.test(value.slice(before.length)) ? 'holds a placeholder in its path' : null;
}

/**
 * Why the platform's client may not sign in at account hosts, or null. Its secret goes only to a
 * host written in the connector, never to one whose name a tenant typed. And a token it gets with
 * no person signing in would be that of whatever account the setting names, another customer's too.
 */
function platformClientIssue(form: AccountHosts, o: ConnectorOAuth): string | null {
  if (form.label !== undefined && form.label.oauth === undefined) {
    return "sends the platform's client to a host the tenant names: label needs an oauth host";
  }
  return o.flow === 'client_credentials'
    ? "client_credentials flow uses the platform's client on account hosts"
    : null;
}

/** Why a client of the connection is refused, or null: it is never mixed with the platform's. */
function connectionClientIssue(def: ConnectorDef, o: ConnectionOAuth): string | null {
  if (o.flow !== 'client_credentials') return 'code flow has a client of the connection';
  if (o.clientIdEnv !== undefined || o.clientSecretEnv !== undefined) {
    return "names a variable of the platform's client beside a client of the connection";
  }
  const missing = CLIENT_SECRET_NAMES.find((name) => !def.secrets.some((s) => s.name === name));
  return missing === undefined ? null : `client of the connection needs the secret ${missing}`;
}

/** The checks of `ConnectorDef.oauth`; a TypeError names the connector and the rule. */
function checkOAuth(def: ConnectorDef): void {
  const o = def.oauth as ConnectorOAuth | ConnectionOAuth;
  // Typed by name, so that the compiler knows nothing follows a refusal.
  const refuse: (why: string) => never = (why) => {
    throw new TypeError(`defineConnector: ${def.key} oauth ${why}`);
  };
  const hosts = hostsForm(def);
  if (hosts.form === 'fromSetting') refuse('needs fixed hosts');
  if (o.flow !== 'code' && o.flow !== 'client_credentials') refuse('has an unknown flow');
  if (o.clientAuth !== undefined && o.clientAuth !== 'basic' && o.clientAuth !== 'body') {
    refuse('has an unknown clientAuth');
  }
  if (o.tokenBody !== undefined) {
    if (o.tokenBody !== 'form' && o.tokenBody !== 'json') refuse('has an unknown tokenBody');
    if (oauthDialect(def.key)?.token === 'tiktok') {
      refuse('has a tokenBody, but its dialect makes the token request');
    }
  }
  const lifetime = o.defaultLifetimeSeconds;
  if (
    lifetime !== undefined &&
    (!Number.isInteger(lifetime) ||
      lifetime < MIN_DEFAULT_LIFETIME_SECONDS ||
      lifetime > MAX_DEFAULT_LIFETIME_SECONDS)
  ) {
    refuse('has a defaultLifetimeSeconds that is not a whole number from 300 to 31536000');
  }
  const urls: [string, unknown][] = [['tokenUrl', o.tokenUrl]];
  if (o.flow === 'code') {
    if (o.authorizeUrl === undefined) refuse('code flow has no authorizeUrl');
    urls.push(['authorizeUrl', o.authorizeUrl]);
  } else if (o.authorizeUrl !== undefined) {
    refuse('client_credentials flow has an authorizeUrl');
  }
  if (o.revokeUrl !== undefined) urls.push(['revokeUrl', o.revokeUrl]);
  for (const [name, value] of urls) {
    const issue = oauthUrlIssue(value, hosts);
    if (issue !== null) refuse(`${name} ${issue}`);
  }
  if (o.client === 'connection') {
    const issue = connectionClientIssue(def, o);
    if (issue !== null) refuse(issue);
  } else {
    if (o.client !== undefined && o.client !== 'platform') refuse('has an unknown client');
    const issue = hosts.form === 'account' ? platformClientIssue(hosts.account, o) : null;
    if (issue !== null) refuse(issue);
    for (const [name, value] of [
      ['clientIdEnv', o.clientIdEnv],
      ['clientSecretEnv', o.clientSecretEnv],
    ] as const) {
      if (typeof value !== 'string' || !OAUTH_ENV.test(value)) refuse(`${name} is not OAUTH_*`);
    }
  }
  if (!Array.isArray(o.scopes)) refuse('scopes is not a list');
  for (const scope of o.scopes) {
    if (typeof scope !== 'string' || !SCOPE_TOKEN.test(scope)) refuse('has an invalid scope');
  }
  for (const [name, value] of Object.entries(o.extraParams ?? {})) {
    if (name === '' || RESERVED_PARAMS.includes(name)) refuse(`extraParams sets ${name}`);
    if (typeof value !== 'string') refuse(`extraParams ${name} is not text`);
  }
}

/**
 * Whether a connector may be used with the tenant's features that are on: its own feature, and
 * for an OAuth connector also `connectors.oauth`. (`connectors.core` stays the procedures' own
 * feature check; the OAuth sign-in and token refresh add it through `oauthFlowUsable`.)
 */
export function oauthUsable(def: ConnectorDef, features: readonly string[]): boolean {
  if (!features.includes(def.feature)) return false;
  return def.oauth === undefined || features.includes(OAUTH_FEATURE);
}

/** `connectors.core` and `connectors.oauth` are both on: the features of any OAuth work. */
export function oauthFeaturesOn(features: readonly string[]): boolean {
  return features.includes(CONNECTORS_CORE_FEATURE) && features.includes(OAUTH_FEATURE);
}

/**
 * The one feature rule of a connection's OAuth tokens, wherever they are got or renewed: the
 * start and the finish of the sign-in, the refresh before a call and the refresh schedule.
 * `connectors.core`, `connectors.oauth` and the connector's own feature must all be on.
 */
export function oauthFlowUsable(def: ConnectorDef, features: readonly string[]): boolean {
  return oauthFeaturesOn(features) && oauthUsable(def, features);
}

/** The registered connectors, in registration order. */
export function connectorTypes(): readonly ConnectorDef[] {
  return [...registry.values()];
}

export function getConnector(key: string): ConnectorDef | undefined {
  return registry.get(key);
}

function baseUrlOf(settings: JsonObject): URL {
  const raw = settings.baseUrl;
  if (typeof raw !== 'string') throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  try {
    return new URL(raw);
  } catch {
    throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  }
}

/** `ConnectorDef.hosts` with its form as one word, for a `switch` without a default branch. */
type HostsForm =
  | { form: 'fixed'; fixed: readonly string[] }
  | { form: 'fromSetting'; setting: 'baseUrl' }
  | { form: 'account'; account: AccountHosts };
/** The forms an OAuth connector may have. */
type OAuthHostsForm = Exclude<HostsForm, { form: 'fromSetting' }>;

/**
 * The one place that tells the forms apart: a form added to `ConnectorDef` does not compile here, and
 * an object of none is an error, never a host the tenant gives.
 */
export function hostsForm(def: ConnectorDef): HostsForm {
  const { hosts } = def;
  if ('fixed' in hosts) return { form: 'fixed', fixed: hosts.fixed };
  if ('account' in hosts) return { form: 'account', account: hosts.account };
  if ('fromSetting' in hosts) return { form: 'fromSetting', setting: hosts.fromSetting };
  throw new TypeError(`${def.key} names its hosts in no known form`);
}

/**
 * The exact hosts of a connection of a connector with account hosts: `api` for its operations and
 * `oauth` for its sign-in. The only way from a setting to such a host; throws `ConnectorInputError`
 * at `settings.<setting>` for a value that names none of the connector's.
 */
export function accountHosts(def: ConnectorDef, settings: JsonObject): AccountHostPair {
  const hosts = hostsForm(def);
  if (hosts.form !== 'account') throw new TypeError(`${def.key} has no account hosts`);
  const pair = accountHostsOf(hosts.account, settings);
  if (pair === null) {
    throw new ConnectorInputError('invalid_setting', `settings.${hosts.account.setting}`);
  }
  return pair;
}

/** The host a connection calls: the fixed one, the lower-case one of `baseUrl` or the account's. */
export function hostOf(def: ConnectorDef, settings: JsonObject): string {
  const hosts = hostsForm(def);
  switch (hosts.form) {
    case 'fixed':
      return hosts.fixed[0] ?? '';
    case 'fromSetting':
      return baseUrlOf(settings).hostname.toLowerCase().replace(/\.$/, '');
    case 'account':
      return accountHosts(def, settings).api;
  }
}

/**
 * The one policy of create, update and `callConnector`: the connector's hosts, port 443 only. For
 * account hosts that is the `api` host alone, so neither a call nor its redirect carries a token to
 * the sign-in host; the calls of the sign-in have a policy of their own.
 */
export function policyFor(def: ConnectorDef, settings: JsonObject): EgressPolicy {
  const own = hostsForm(def);
  const hosts = own.form === 'fixed' ? [...own.fixed] : [hostOf(def, settings)];
  return { hosts, ports: [...CONNECTOR_PORTS] };
}

/**
 * What `connections.types` and the staff list say of a connector's hosts. Account hosts are shown
 * as `fixed`, the closed list or `*` and the ending: a text to read, never a policy.
 */
export function shownHosts(def: ConnectorDef): { fixed: string[] } | { fromSetting: 'baseUrl' } {
  const hosts = hostsForm(def);
  switch (hosts.form) {
    case 'fixed':
      return { fixed: [...hosts.fixed] };
    case 'fromSetting':
      return { fromSetting: hosts.setting };
    case 'account':
      return { fixed: accountHostsShown(hosts.account) };
  }
}

const isBlank = (v: unknown): boolean => v === undefined || v === null || v === '';

/** Problems of an `https` URL that bounds every call: parse, scheme, user info, query, fragment. */
function urlIssue(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return true;
  }
  return (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== '' ||
    value.includes('#') ||
    value.includes('?')
  );
}

function fieldIssue(field: ConnectorField, value: Json): boolean {
  switch (field.type) {
    case 'text':
      if (typeof value !== 'string') return true;
      if (field.max !== undefined && value.length > field.max) return true;
      return field.pattern !== undefined && !new RegExp(`^(?:${field.pattern})$`).test(value);
    case 'url':
      if (typeof value !== 'string') return true;
      if (field.max !== undefined && value.length > field.max) return true;
      return urlIssue(value);
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return true;
      return field.max !== undefined && value > field.max;
    case 'boolean':
      return typeof value !== 'boolean';
    case 'choice':
      return typeof value !== 'string' || !(field.options ?? []).includes(value);
    case 'json':
      return false;
  }
}

/**
 * The settings a connector refuses: unknown names, required fields, types, options, `max`, a value
 * that names no account host, and with `platformSecrets` a value that could name one of those.
 */
export function settingIssues(
  def: ConnectorDef,
  settings: JsonObject,
): { path: string; code: 'invalid_setting' }[] {
  const issues: { path: string; code: 'invalid_setting' }[] = [];
  const known = new Set(def.settings.map((f) => f.name));
  for (const name of Object.keys(settings)) {
    if (!known.has(name)) issues.push({ path: `settings.${name}`, code: 'invalid_setting' });
  }
  for (const field of def.settings) {
    const value = Object.hasOwn(settings, field.name) ? settings[field.name] : undefined;
    const when = field.requiredWhen;
    const required =
      field.required === true ||
      (when !== undefined &&
        Object.hasOwn(settings, when.field) &&
        settings[when.field] === when.equals);
    if (isBlank(value)) {
      if (required) issues.push({ path: `settings.${field.name}`, code: 'invalid_setting' });
      continue;
    }
    if (fieldIssue(field, value as Json)) {
      issues.push({ path: `settings.${field.name}`, code: 'invalid_setting' });
    }
  }
  const addOnce = (name: string) => {
    const path = `settings.${name}`;
    if (!issues.some((issue) => issue.path === path)) {
      issues.push({ path, code: 'invalid_setting' });
    }
  };
  const hosts = hostsForm(def);
  if (hosts.form === 'account' && accountHostsOf(hosts.account, settings) === null) {
    addOnce(hosts.account.setting);
  }
  if (def.platformSecrets !== undefined) {
    for (const [name, value] of Object.entries(settings)) if (namesGateValue(value)) addOnce(name);
  }
  return issues;
}
