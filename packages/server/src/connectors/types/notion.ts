// The `notion` connector (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.276): tables
// read from Notion with a pasted token, for the import, through eight fixed operations that only read.
// The two POSTs go to the constant search and query paths with bodies made here member by member.
//
// THE TERMS. Developer Terms, last updated April 2, 2026, read in a browser on 24 December 2026:
// clause 3.1(l) forbids to "solicit or receive End User tokens, credentials, or Bot tokens from End
// User", which a pasted token is; 3.1(c) and 3.1(h) bar competing use (the words are in
// docs/HUMAN_TODO.md, TIMPVN-1). So `intake.notion` stays off and nothing is run live until the
// owner's line there is ticked. NOTHING HERE WAS TRIED AGAINST NOTION.
//
// Confirmed on 24 December 2026, on pages of https://developers.notion.com (all facts with their
// addresses: autobuild/archive/TIMPVN/, report of TIMPVNS01):
// - page/changelog, reference/status-codes: newest version 2026-12-01; the header is required.
// - reference/query-a-data-source, .../sort-data-source-entries, .../filter-data-source-entries: the
//   path, `filter_properties` once per property, the body, the sorts, the filter on the two times,
//   the end at 10,000 results with `request_status` `incomplete`, `archive_status` `all`.
// - reference/post-search, .../pagination, .../retrieve-database, .../retrieve-a-data-source,
//   .../get-users, .../get-self: paths, bodies and answers; `page_size` 1 to 100.
// - reference/property-object: property ids come URL-encoded and are not to be encoded again.
// - reference/property-item-object: a list, or one `property_item`; what a rollup says there.
// - reference/request-limits, .../status-codes: 429 and 529 with `Retry-After`; the refusals.
// - reference/versioning: new members come without notice, so members nobody asked about are ignored.
//
// Not stated by any page, and what happens here if the guess is wrong:
// - THE CHARACTERS AND LENGTH OF A CURSOR. `CURSOR` GOES AGAINST THE VENDOR'S ADVICE ("do not parse,
//   modify, or validate"; length and format may change at any time). It is a guard: a cursor goes back
//   into a request. If cursors grow or change, reads end `bad_answer`: look at that line first.
// - The characters of a property id (`isPropertyId`): one with others is refused before a request.
// - How many properties, or how long an address, a query takes: 100 and 6,000 characters are ours; a
//   lower limit of the vendor shows as a 400 or 414 (`refused`).
// - How an encoded id is written in a query ("as-is" is said of paths and the SDK): as it arrived; if
//   that is wrong the vendor answers 400.
// - How long a cursor lives: an old one is a 400; the source has to read it as `cursor_expired`.
// - The order of rows with the same time: nothing here relies on it; the source compares.
// - Whether an answer always has `request_status`: missing means complete, so a cut the vendor does
//   not tell would go unseen here.
// - Whether search takes 100 a page as other lists do: if not, a 400.
// - Whose id the items of a rollup carry: theirs are not compared.
//
// Refusals go by the status alone: the vendor's `code` and `message` go nowhere. `Retry-After` and the
// reason of a 429 could be read by an operation's `readError`, but the runner takes one of
// our codes only from it (`codeOfDetail` in intake/sources/run.ts), which the status gives already, so
// there is none here.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import type { SourceErrorCode } from '../../intake/sources/define.ts';
import {
  groupsOf,
  isPropertyId,
  PROPERTY_PARAMETER,
  QUERY_CHARS,
  uuidOf,
} from '../../intake/sources/notion-ids.ts';
import {
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

export const NOTION_HOST = 'api.notion.com';
const VERSION = '2026-12-01';

/** The most rows of a page. */
const PAGE = 100;
/**
 * The most texts, names of members included, that are handed on of one answer. `callConnector`
 * searches each of them for the token by itself (`cleanJson`), about 18 microseconds each on the one
 * thread all tenants share: 4 MiB of short ones held it for 7 s. With more, fewer rows are asked for.
 */
const TEXTS = 100_000;
/** Four calls a page stay within the 12 s the runner gives one. */
const POLICY = { timeoutMs: 3_000, maxResponseBytes: 4_194_304 };

// ---------- the inputs ----------

const KINDS = ['data_source', 'page'];
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Printable ASCII without space, quotes, `\` and `{}[]`, and without `://`: see the head. */
export const CURSOR = /^(?!.*:\/\/)[!#-&(-Z^-z|~]{1,2048}$/;
/** UTC, on the minute: the vendor cuts its times to it. */
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/;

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

function whole(input: JsonObject, name: string, least: number, most: number): number {
  const value = given(input, name);
  if (typeof value !== 'number' || !Number.isInteger(value) || value < least || value > most) {
    return refuse('invalid_number', name);
  }
  return value;
}

type Good = (value: string) => boolean;

function textLike(input: JsonObject, name: string, good: Good, code: string): string {
  const value = given(input, name);
  return typeof value === 'string' && good(value) ? value : refuse(code, name);
}

const idOf = (input: JsonObject, name: string) =>
  textLike(input, name, (value) => ID.test(value), 'invalid_id');

const cursorOf = (input: JsonObject): string | undefined =>
  given(input, 'cursor') === undefined
    ? undefined
    : textLike(input, 'cursor', (value) => CURSOR.test(value), 'invalid_cursor');

/** A day or an hour that does not exist parses as nothing, or as another time. */
const isTime: Good = (value) => {
  const time = TIME.test(value) ? Date.parse(value) : Number.NaN;
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
};

/** The condition of a query that rows have this time or a later one; none when none is given. */
function since(input: JsonObject, name: string, stamp: 'created_time' | 'last_edited_time') {
  if (given(input, name) === undefined) return [];
  const time = textLike(input, name, isTime, 'invalid_time');
  return [{ timestamp: stamp, [stamp]: { on_or_after: time } }];
}

/** The query that names each property once, as it arrived; more than one call takes is refused. */
function propertiesOf(input: JsonObject): string {
  const ids = textLike(
    input,
    'properties',
    (value) => value.split(',').every(isPropertyId),
    'invalid_ids',
  ).split(',');
  if (new Set(ids).size !== ids.length) refuse('invalid_ids', 'properties');
  const { groups, left } = groupsOf(ids);
  if (groups.length !== 1 || left.length > 0) refuse('too_many_properties', 'properties');
  return ids.map((id) => `${PROPERTY_PARAMETER}=${id}`).join('&');
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

type Pick = (body: JsonObject, asked: string) => Record<string, Json>;

/** How many texts and names of members a value holds, counted no further than just past `TEXTS`. */
function textsOf(value: Json, before = 0): number {
  if (typeof value === 'string') return before + 1;
  if (value === null || typeof value !== 'object') return before;
  let count = before + (Array.isArray(value) ? 0 : Object.keys(value).length);
  for (const one of Array.isArray(value) ? value : Object.values(value)) {
    if (count > TEXTS) break;
    count = textsOf(one as Json, count);
  }
  return count;
}

/**
 * Reads an answer. `asked` is the last part of the path, where an operation that asks for one thing
 * has its id. An empty 204 or 304 (`readAnswer` lets no other through) is `none`; any other answer is
 * an object with status 200. One that gives more than `TEXTS` texts is `too_large`.
 */
const reading =
  (pick: Pick, none: () => Record<string, Json> = odd) =>
  (res: EgressResponse): Record<string, Json> =>
    readAnswer(res, (value) => {
      if (res.body.length === 0) return none();
      if (res.status !== 200 || !isObject(value)) return odd();
      const { path } = res.call;
      const picked = pick(value, path.slice(path.lastIndexOf('/') + 1));
      return textsOf(picked) > TEXTS ? { error: 'too_large' satisfies SourceErrorCode } : picked;
    });

const readingRows = (pick: Pick) =>
  reading(pick, () => ({ rows: [], next: null, capped: false, empty: true }));

/** Whether the vendor says that this is not all there is. Missing means complete. */
function cappedOf(body: JsonObject): boolean {
  const status = body.request_status ?? null;
  if (status === null) return false;
  if (!isObject(status)) return odd();
  if (status.type !== 'complete' && status.type !== 'incomplete') return odd();
  return status.type === 'incomplete' || (status.incomplete_reason ?? null) !== null;
}

type Rows<T> = { rows: T[]; next: string | null; capped: boolean };

/** A list, its results as they came. */
function listOf(body: JsonObject): Rows<Json> {
  const { object, results, has_more: more } = body;
  if (object !== 'list' || !Array.isArray(results)) return odd();
  if (typeof more !== 'boolean') return odd();
  // Looked at even where nothing follows: an address there is no answer of this vendor.
  const next = body.next_cursor ?? null;
  if (next !== null && !(typeof next === 'string' && CURSOR.test(next))) return odd();
  if (more && next === null) return odd();
  return { rows: results, next: more ? next : null, capped: cappedOf(body) };
}

/** A list whose every result is an object. */
function rowsOf(body: JsonObject): Rows<JsonObject> {
  const { rows, ...list } = listOf(body);
  return rows.every(isObject) ? { ...list, rows } : odd();
}

const pickOf = (of: JsonObject, names: readonly string[]): JsonObject =>
  Object.fromEntries(Object.entries(of).filter(([name]) => names.includes(name)));

/**
 * Of a result of a search what it is and where it stands. The vendor sends the whole schema of each
 * table with it, which nobody reads here.
 */
const FOUND_MEMBERS = ['object', 'id', 'in_trash', 'parent'];
const foundOf = (row: Json): Json => (isObject(row) ? pickOf(row, FOUND_MEMBERS) : null);

/** The members of a row that are handed on. */
const ROW_MEMBERS = [
  'object',
  'id',
  'created_time',
  'last_edited_time',
  'in_trash',
  'is_archived',
  'url',
  'properties',
];

/** The value of a property without the styles of a text and what a person is called. */
function plain(value: Json): Json {
  if (Array.isArray(value)) return value.map(plain);
  if (!isObject(value)) return value;
  if (value.object === 'user' || value.object === 'group') return pickOf(value, ['object', 'id']);
  const isText = typeof value.plain_text === 'string';
  const kept = isText ? pickOf(value, ['type', 'plain_text', 'mention']) : value;
  return Object.fromEntries(Object.entries(kept).map(([name, one]) => [name, plain(one)]));
}

function rowOf(row: JsonObject): JsonObject {
  const kept = pickOf(row, ROW_MEMBERS);
  if (!isObject(kept.properties)) return kept;
  const properties = Object.entries(kept.properties).map(([name, one]) => [name, plain(one)]);
  return { ...kept, properties: Object.fromEntries(properties) };
}

/**
 * A page of rows, with what a row of a table needs and no more: `callConnector` searches each text
 * of it for the token, one by one, which for 4 MiB of styles holds the one thread for seconds. For
 * the same reason more rows than a page can hold are refused here.
 */
function pageRowsOf(body: JsonObject): Rows<JsonObject> {
  const { results } = body;
  if (Array.isArray(results) && results.length > PAGE) return odd();
  const list = rowsOf(body);
  return { ...list, rows: list.rows.map(rowOf) };
}

/** A list that has no way on when it is cut. */
const uncut = <T extends Json>(list: Rows<T>): Rows<T> => (list.capped ? odd() : list);

/**
 * What a rollup says it is, handed on unread; `null` for any other property. The items alone do not
 * tell: a rollup that is no `array` lists links or raw values.
 */
function rollupOf(property: JsonObject): string | null {
  if (typeof property.type !== 'string') return odd();
  if (property.type !== 'rollup') return null;
  const type = isObject(property.rollup) ? property.rollup.type : undefined;
  return typeof type === 'string' && type !== '' ? type : odd();
}

/** The values of one property of one page: a list in `rows`, or the one there is in `item`. */
function valuesOf(body: JsonObject, asked: string): Record<string, Json> {
  const one = body.object === 'property_item';
  // `next_url` stands beside the id and is never read.
  const property = one ? body : body.property_item;
  if (!isObject(property) || property.id !== asked) return odd();
  const rollup = rollupOf(property);
  if (one) return { rows: [], next: null, capped: false, item: body, rollup };
  const list = rowsOf(body);
  // The items of a rollup are values of another table, and no page says whose id they carry.
  if (rollup === null && list.rows.some((row) => row.id !== asked)) return odd();
  return { ...list, item: null, rollup };
}

/**
 * The object asked for, whole. Only a member `error` is left out: beside the others it would read as
 * the refusal of `readAnswer`.
 */
const objectOf =
  (kind: 'database' | 'data_source'): Pick =>
  (body, asked) => {
    if (body.object !== kind || uuidOf(body.id) !== asked) return odd();
    return Object.fromEntries(Object.entries(body).filter(([name]) => name !== 'error'));
  };

const textOrNull = (value: Json | undefined): string | null => {
  const text = value ?? null;
  return text === null || typeof text === 'string' ? text : odd();
};

/** Which workspace the token belongs to, and nothing else. */
function accountOf(body: JsonObject): Record<string, Json> {
  if (body.object !== 'user') return odd();
  const bot = body.bot ?? {};
  if (!isObject(bot)) return odd();
  return { id: textOrNull(bot.workspace_id), label: textOrNull(bot.workspace_name) };
}

// ---------- the operations ----------

const L = (key: string) => `connectors:notion.${key}`;

const text = (name: string, max: number, more: Partial<ConnectorField> = {}): ConnectorField => ({
  name,
  type: 'text',
  labelKey: L(`operations.fields.${name}`),
  max,
  ...more,
});
const id = (name: string) => text(name, 36, { required: true, pattern: ID.source });
const WHAT: ConnectorField = {
  name: 'what',
  type: 'choice',
  labelKey: L('operations.fields.what'),
  required: true,
  options: KINDS,
};
const SIZE: ConnectorField = {
  name: 'size',
  type: 'number',
  labelKey: L('operations.fields.size'),
  required: true,
  max: PAGE,
};
const CURSOR_FIELD = text('cursor', 2_048, { pattern: CURSOR.source });

/** The members of a body that say which page of a list is wanted. */
function pageOf(input: JsonObject): JsonObject {
  const cursor = cursorOf(input);
  return {
    page_size: whole(input, 'size', 1, PAGE),
    ...(cursor !== undefined && { start_cursor: cursor }),
  };
}

/** The same for an address. */
function pageQuery(input: JsonObject): string {
  const cursor = cursorOf(input);
  const from = cursor === undefined ? '' : `&start_cursor=${encodeURIComponent(cursor)}`;
  return `?page_size=${PAGE}${from}`;
}

/** What follows the host, and the body of a POST. */
interface Target {
  address: string;
  body?: JsonObject;
}

/**
 * The operations for one host and the header that carries the secret, as a placeholder. A second
 * entry (a sign-in) uses the same ones with its own header.
 */
export function notionOperations(at: {
  host: string;
  header: Readonly<Record<string, string>>;
}): ConnectorOperation[] {
  /** The only place a request is made. */
  const ask = (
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
      const { address, body } = target(values);
      const request = {
        url: `https://${at.host}${address}`,
        headers: { ...at.header, 'Notion-Version': VERSION },
        policy: { ...POLICY },
      };
      if (body === undefined) return { method: 'GET', ...request };
      return {
        method: 'POST',
        ...request,
        headers: { ...request.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      };
    },
    read,
  });
  const account = (key: string) =>
    ask(key, [], () => ({ address: '/v1/users/me' }), reading(accountOf));

  return [
    ask(
      'import_search',
      [WHAT, SIZE, CURSOR_FIELD],
      (input) => ({
        address: '/v1/search',
        body: {
          filter: {
            property: 'object',
            value: textLike(input, 'what', (value) => KINDS.includes(value), 'invalid_choice'),
          },
          sort: { timestamp: 'last_edited_time', direction: 'ascending' },
          ...pageOf(input),
        },
      }),
      // One odd result must not end the search: the source leaves it out and counts it.
      readingRows((body) => {
        const found = uncut(listOf(body));
        return { ...found, rows: found.rows.map(foundOf) };
      }),
    ),
    ask(
      'import_database',
      [id('database')],
      (input) => ({ address: `/v1/databases/${idOf(input, 'database')}` }),
      reading(objectOf('database')),
    ),
    ask(
      'import_data_source',
      [id('data_source')],
      (input) => ({ address: `/v1/data_sources/${idOf(input, 'data_source')}` }),
      reading(objectOf('data_source')),
    ),
    ask(
      'import_page',
      [
        id('data_source'),
        text('properties', QUERY_CHARS, { required: true }),
        SIZE,
        CURSOR_FIELD,
        text('created_from', 24, { pattern: TIME.source }),
        text('edited_from', 24, { pattern: TIME.source }),
      ],
      (input) => {
        const and = [
          ...since(input, 'edited_from', 'last_edited_time'),
          ...since(input, 'created_from', 'created_time'),
        ];
        return {
          address: `/v1/data_sources/${idOf(input, 'data_source')}/query?${propertiesOf(input)}`,
          body: {
            sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
            archive_status: 'all',
            result_type: 'page',
            ...pageOf(input),
            ...(and.length > 0 && { filter: { and } }),
          },
        };
      },
      readingRows(pageRowsOf),
    ),
    ask(
      'import_values',
      // An id has at most 200 characters, each written as itself or as three.
      [id('page'), text('property', 600, { required: true }), CURSOR_FIELD],
      (input) => {
        const page = idOf(input, 'page');
        const property = textLike(input, 'property', isPropertyId, 'invalid_id');
        return { address: `/v1/pages/${page}/properties/${property}${pageQuery(input)}` };
      },
      readingRows(valuesOf),
    ),
    ask(
      'import_users',
      [CURSOR_FIELD],
      (input) => ({ address: `/v1/users${pageQuery(input)}` }),
      readingRows((body) => uncut(rowsOf(body))),
    ),
    // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
    account('import_account'),
    account('current_user'),
  ];
}

export const notion = defineConnector({
  key: 'notion',
  feature: 'intake.notion',
  nameKey: L('name'),
  hosts: { fixed: [NOTION_HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  // Given back with a JSON escape in it, the token is whole only after the answer was read.
  cleanSecrets: (values) => [values.token ?? ''],
  operations: notionOperations({
    host: NOTION_HOST,
    header: { Authorization: 'Bearer {{secret:token}}' },
  }),
  test: {
    operation: 'current_user',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
