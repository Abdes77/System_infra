// The connectors `airtable_signin` and `airtable` (docs/design/part-40-sources.md section 4;
// autobuild/SPEC.md Q40.266): bases, their tables and their records read from Airtable for the import,
// by signing in or with a pasted token. They read and do nothing else: every operation is a GET to a
// path made here of constants and checked ids, on the one host given here. Rows are handed on as they
// come; what a cell means is the source's to say.
//
// What the code rests on, each read on 25 December 2026 on Airtable's own pages, none seen in a live
// answer. The table fact by fact is in autobuild/reports/TIMPVAS01.md.
// - Bases come 1,000 at a time with an `offset` such as `itr23sEjsdfEr3282/appSW9R5uCNmRmfl6`; every
//   base has an id, a name and a `permissionLevel`:
//   https://airtable.com/developers/web/api/list-bases.md
// - All tables of a base come in one answer, with their fields:
//   https://airtable.com/developers/web/api/get-base-schema.md
// - Records come at most 100 at a time with an `offset`; without `sort` and `view` their order is
//   arbitrary; an offset no longer taken is 422 `LIST_RECORDS_ITERATOR_NOT_AVAILABLE`; an address is
//   shorter than 16,000 characters: https://airtable.com/developers/web/api/list-records.md
// - Who am I needs no scope: https://airtable.com/developers/web/api/get-user-id-scopes.md
// - 5 requests a second per base, 50 for all tokens of a person; then 429, and 30 seconds of it:
//   https://airtable.com/developers/web/api/rate-limits.md
// - The bodies of errors, `{ error: { type } }` or `{ error: 'NOT_FOUND' }`, among them 422
//   `INVALID_REQUEST_UNKNOWN`; `Retry-After` is named for a 503, for a 429 it is not:
//   https://airtable.com/developers/web/api/errors.md
// - The calls of a month are spent: 429 `PUBLIC_API_BILLING_LIMIT_EXCEEDED`. What is missing or may not
//   be read: 403 `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`: https://support.airtable.com/articles/2111090641
// - Signing in: the two addresses below, PKCE S256, the client as `Basic`; an access token lives 60
//   minutes, a refresh token 60 days, and a refresh ends the previous one of both:
//   https://airtable.com/developers/web/api/oauth-reference.md
// - A pasted token may not be asked for: https://www.airtable.com/company/developer-terms (see `airtable`)
//
// Not confirmed:
// - That no revoke address exists for an integration: the page of the sign-in names none. Removing a
//   connection deletes our tokens; the person ends the grant in the settings of the Airtable account.
// - The characters, the length and the life of an offset. One outside `OFFSET` is `bad_answer`.
// - The number of characters of an id: only its beginning is stated.
// - The form `{ errors: [{ error }] }` of a 429 (from a third party), and the body around
//   `PUBLIC_API_BILLING_LIMIT_EXCEEDED`. Both forms are read.
// - Any header that says what is left of a limit. None is named, so no answer carries `waitMs`.
// - That no answer writes a letter, a digit or one of `-._~+/=` as a `\u` escape. JSON needs none, and
//   one is `bad_answer` (`spelledOut`), since the gate finds a token in its usual forms only.
//
// The runner of the sources takes the code `readError` gives for the reason of a refusal. So the calls
// of a month that are spent end a read at once with `quota_spent`, its place kept; any other 429 is
// waited for. `readError` sees the answer only: that `cursor_expired` is said of a call that carried an
// offset, and of no other, is for the source to look at.
//
// A read by the source needs the feature of the source and that of the connector, so a pasted token is
// not read there with one of the two. A direct call (`createConnection`, `callConnector`) asks for the
// connector's own only: with `intake.airtable_token` alone a token connection can be made and tested, but
// not read, for the `import_*` operations are the import's alone (`sources`).

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import type { SourceErrorCode } from '../../intake/sources/define.ts';
import {
  type ConnectorDef,
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

export const AIRTABLE_HOST = 'api.airtable.com';
/** Where a person signs in and tokens are given; no operation calls it. */
const SIGN_IN_HOST = 'airtable.com';
const API = `https://${AIRTABLE_HOST}/v0`;

/** The most records of a page. */
const PAGE = 100;
const POLICY = { timeoutMs: 6_000, maxResponseBytes: 4_194_304 };

// ---------- the inputs ----------

const BASE = /^app[A-Za-z0-9]{1,60}$/;
const TABLE = /^tbl[A-Za-z0-9]{1,60}$/;
/**
 * The vendor's own text, handed back as it came: printable ASCII without the space and the braces,
 * since the gate fills `{{secret:...}}`. All of it percent-encoded stays under 16,000 characters.
 */
const OFFSET = /^[!-z|~]{1,4096}$/;

const refuse = (code: string, name: string): never => {
  throw new ConnectorInputError(code, name);
};

/** The value of an input; `null` is an input that is not given. */
const given = (input: JsonObject, name: string): Json | undefined =>
  Object.hasOwn(input, name) ? (input[name] ?? undefined) : undefined;

/** Refuses an input that is not one of `names`: ignored, it would look as if it had been used. */
function only(input: JsonObject, names: readonly string[]): void {
  for (const name of Object.keys(input)) {
    if (!names.includes(name) && given(input, name) !== undefined) refuse('unknown_input', name);
  }
}

function idOf(input: JsonObject, name: string, pattern: RegExp): string {
  const value = given(input, name);
  return typeof value === 'string' && pattern.test(value) ? value : refuse('invalid_id', name);
}

function sizeOf(input: JsonObject): number {
  const value = given(input, 'size');
  const good = typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= PAGE;
  return good ? value : refuse('invalid_number', 'size');
}

function offsetOf(input: JsonObject): string | undefined {
  const value = given(input, 'offset');
  if (value === undefined) return undefined;
  return typeof value === 'string' && OFFSET.test(value)
    ? value
    : refuse('invalid_offset', 'offset');
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : odd());

/** How an account id is written: no page says more than its beginning, `usr`. */
const ACCOUNT = /^[!-~]{1,200}$/;

/** Who the token belongs to, and nothing else of the person. */
function accountOf(value: Json): Record<string, Json> {
  const id = isObject(value) ? textOf(value.id) : odd();
  return ACCOUNT.test(id) ? { id } : odd();
}

/** What the sign-in asks for: to read, and nothing else. */
const SCOPES = ['data.records:read', 'schema.bases:read'];

/**
 * As `accountOf`, for the test of a connection: the rights of the token must be the two asked for.
 * Airtable names them for a sign-in only, so a pasted token with more is not noticed.
 */
function testedOf(value: Json): Record<string, Json> {
  const scopes = isObject(value) ? value.scopes : undefined;
  if (scopes !== undefined) {
    const given = new Set(Array.isArray(scopes) ? scopes : []);
    if (given.size !== SCOPES.length || !SCOPES.every((scope) => given.has(scope))) odd();
  }
  return accountOf(value);
}

/** The objects of the list `name`; an answer without it is not one without rows. */
function listOf(body: Json, name: string): JsonObject[] {
  const list = isObject(body) ? body[name] : undefined;
  return Array.isArray(list) && list.every(isObject) ? (list as JsonObject[]) : odd();
}

/** The place where the list goes on; the vendor leaves it out at the end, and only there. */
function nextOf(body: Json): { next?: string } {
  const offset = isObject(body) ? body.offset : odd();
  if (offset === undefined) return {};
  return typeof offset === 'string' && OFFSET.test(offset) ? { next: offset } : odd();
}

/** An id that goes into the path of a later request. */
const pathId = (row: JsonObject, pattern: RegExp): string => {
  const id = textOf(row.id);
  return pattern.test(id) ? id : odd();
};

function basesOf(body: Json): Record<string, Json> {
  const rows = listOf(body, 'bases').map((row) => ({
    id: pathId(row, BASE),
    name: textOf(row.name),
    // As it came, also one that is not known here.
    permissionLevel: textOf(row.permissionLevel),
  }));
  return { rows, ...nextOf(body) };
}

function tablesOf(body: Json): Record<string, Json> {
  const rows = listOf(body, 'tables');
  for (const row of rows) pathId(row, TABLE);
  // No paging is documented; a list that goes on all the same would be cut without a word.
  return nextOf(body).next === undefined ? { rows } : odd();
}

const recordsOf = (body: Json): Record<string, Json> => ({
  rows: listOf(body, 'records'),
  ...nextOf(body),
});

/** By its code, 1 for every sign a bearer token may hold (RFC 6750). */
const TOKEN_SIGNS = Uint8Array.from({ length: 0x100 }, (_, code) =>
  /[A-Za-z0-9._~+/=-]/.test(String.fromCharCode(code)) ? 1 : 0,
);
const [BACKSLASH, LETTER_U, ZERO] = [0x5c, 0x75, 0x30];
const hexDigit = (byte = 0): number => (byte <= 0x39 ? byte - ZERO : (byte | 0x20) - 0x57);

/**
 * Whether a text that is JSON writes a sign of a token as an escape. The gate cleans a token written
 * back as it is, percent-encoded or as JSON writes it; of `\u0070at…` the parser makes the token only
 * after that. A `/` as `\/`, which many servers write, is let through, so a token with one would be too.
 * Every byte is looked at once, and what stands behind a backslash is not taken for the next one.
 */
function spelledOut(json: Uint8Array): boolean {
  for (let at = 0; at < json.length; at += 1) {
    if (json[at] !== BACKSLASH) continue;
    at += 1;
    if (json[at] !== LETTER_U || json[at + 1] !== ZERO || json[at + 2] !== ZERO) continue;
    if (TOKEN_SIGNS[hexDigit(json[at + 3]) * 16 + hexDigit(json[at + 4])] === 1) return true;
  }
  return false;
}

const reading =
  (pick: (value: Json) => Record<string, Json>): ConnectorOperation['read'] =>
  (res) =>
    readAnswer(res, (value) => (spelledOut(res.body) ? odd() : pick(value)));

/**
 * The answer to the test of a connection. The caller looks at the status alone, so an odd answer is
 * thrown: `callConnector` makes `invalid_answer` of it, without a status, and the test fails.
 */
const readingTest: ConnectorOperation['read'] = (res) => {
  const answer = reading(testedOf)(res);
  if (Object.hasOwn(answer, 'error')) refuse('invalid_answer', 'answer');
  return answer;
};

/**
 * As `reading`; a 204 or 304 without a body is no rows, and says so. `readAnswer` gives `null` for it
 * and for the JSON text `null`, which is an odd answer: the body tells them apart.
 */
const readingRows =
  (pick: (value: Json) => Record<string, Json>): ConnectorOperation['read'] =>
  (res) =>
    reading((value) => (res.body.length === 0 ? { rows: [], empty: true } : pick(value)))(res);

// ---------- the refusals ----------

/** The vendor's words for what went wrong, in each form of an error's body. */
function wordsOf(body: Json): (Json | undefined)[] {
  if (!isObject(body)) return [];
  const { error, errors } = body;
  const listed = Array.isArray(errors) ? errors : [];
  return [
    isObject(error) ? error.type : error,
    ...listed.map((item) => (isObject(item) ? item.error : undefined)),
  ];
}

/**
 * Which refusal an answer of status 400 or more is, where the status alone does not say it, or null.
 * `body` is the parsed body, `null` for one that is no JSON.
 */
export function airtableProblem(status: number, body: Json): SourceErrorCode | null {
  const words = wordsOf(body);
  if (status === 429) {
    return words.includes('PUBLIC_API_BILLING_LIMIT_EXCEEDED') ? 'quota_spent' : 'rate_limited';
  }
  if (status === 422 && words.includes('LIST_RECORDS_ITERATOR_NOT_AVAILABLE')) {
    return 'cursor_expired';
  }
  if (status === 403 && words.includes('INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND')) {
    return 'not_allowed';
  }
  return null;
}

/** One of our own codes, never a text of the vendor. */
function readError(res: EgressResponse): JsonObject | null {
  let body: Json = null;
  try {
    body = JSON.parse(new TextDecoder().decode(res.body));
  } catch {
    // A page for a browser, or half a text: the status may still say it.
  }
  const error = airtableProblem(res.status, body);
  return error === null ? null : { error };
}

// ---------- the operations ----------

const L = (key: string) => `connectors:airtable.${key}`;

const text = (field: string, pattern: RegExp, max: number, required: boolean): ConnectorField => ({
  name: field,
  type: 'text',
  labelKey: L(`operations.fields.${field}`),
  required,
  max,
  pattern: pattern.source,
});
const BASE_FIELD = text('base', BASE, 63, true);
const TABLE_FIELD = text('table', TABLE, 63, true);
const OFFSET_FIELD = text('offset', OFFSET, 4096, false);
const SIZE_FIELD: ConnectorField = {
  name: 'size',
  type: 'number',
  labelKey: L('operations.fields.size'),
  required: true,
  max: PAGE,
};

interface Target {
  path: string;
  query?: Record<string, string | undefined>;
}

/** The operations of both entries, with the header that carries the secret, as a placeholder. */
export function airtableOperations(at: {
  header: Readonly<Record<string, string>>;
}): ConnectorOperation[] {
  /** The only place a request is made: a GET, whatever the input. */
  const get = (
    key: string,
    input: ConnectorField[],
    target: (input: JsonObject) => Target,
    read: ConnectorOperation['read'],
  ): ConnectorOperation => ({
    key,
    labelKey: L(`operations.${key}.label`),
    input,
    output: [],
    // The imports are the import's alone; `current_user` tests the connection.
    ...(key.startsWith('import_') && { sources: ['import'] as const }),
    build(_conn, values) {
      only(
        values,
        input.map((field) => field.name),
      );
      const { path, query = {} } = target(values);
      const params = new URLSearchParams();
      for (const [param, value] of Object.entries(query)) {
        if (value !== undefined) params.set(param, value);
      }
      return {
        method: 'GET',
        url: `${API}${path}${params.size > 0 ? `?${params}` : ''}`,
        headers: { ...at.header },
        policy: { ...POLICY },
      };
    },
    read,
    readError,
  });
  const account = (key: string, read: ConnectorOperation['read']) =>
    get(key, [], () => ({ path: '/meta/whoami' }), read);

  return [
    // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
    account('import_account', reading(accountOf)),
    get(
      'import_bases',
      [OFFSET_FIELD],
      (input) => ({ path: '/meta/bases', query: { offset: offsetOf(input) } }),
      readingRows(basesOf),
    ),
    get(
      'import_tables',
      [BASE_FIELD],
      (input) => ({ path: `/meta/bases/${idOf(input, 'base', BASE)}/tables` }),
      readingRows(tablesOf),
    ),
    // No `view`, which would hide records, and no fields, order or formula: a page is whole.
    get(
      'import_page',
      [BASE_FIELD, TABLE_FIELD, SIZE_FIELD, OFFSET_FIELD],
      (input) => ({
        path: `/${idOf(input, 'base', BASE)}/${idOf(input, 'table', TABLE)}`,
        query: {
          pageSize: String(sizeOf(input)),
          returnFieldsByFieldId: 'true',
          offset: offsetOf(input),
        },
      }),
      readingRows(recordsOf),
    ),
    account('current_user', readingTest),
  ];
}

const TEST: ConnectorDef['test'] = {
  operation: 'current_user',
  input: {},
  ok: (status) => status >= 200 && status < 300,
};

export const airtableSignin = defineConnector({
  key: 'airtable_signin',
  feature: 'intake.airtable',
  nameKey: 'connectors:airtable_signin.name',
  // The API host first: it is part of the owner of the connection's secret box.
  hosts: { fixed: [AIRTABLE_HOST, SIGN_IN_HOST] },
  settings: [],
  secrets: [],
  operations: airtableOperations({
    header: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
  }),
  test: TEST,
  oauth: {
    flow: 'code',
    authorizeUrl: `https://${SIGN_IN_HOST}/oauth2/v1/authorize`,
    tokenUrl: `https://${SIGN_IN_HOST}/oauth2/v1/token`,
    clientAuth: 'basic',
    scopes: [...SCOPES],
    clientIdEnv: 'OAUTH_AIRTABLE_CLIENT_ID',
    clientSecretEnv: 'OAUTH_AIRTABLE_CLIENT_SECRET',
  },
});

// Airtable's terms say that an integration may not "Request or make use of a User’s personal access
// token" (https://www.airtable.com/company/developer-terms, read on 25 December 2026). The entry is
// built because the spec asks for it, and stays off without Airtable's permission: it has a feature of
// its own, so that signing in can be granted without it.
export const airtable = defineConnector({
  key: 'airtable',
  feature: 'intake.airtable_token',
  nameKey: L('name'),
  hosts: { fixed: [AIRTABLE_HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: airtableOperations({ header: { authorization: 'Bearer {{secret:token}}' } }),
  test: TEST,
});
