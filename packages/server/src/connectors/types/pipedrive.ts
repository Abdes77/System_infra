// The `pipedrive` connector (docs/design/part-40-sources.md sections 4 and 7; autobuild/SPEC.md
// Q40.206): lists read from Pipedrive with a pasted personal token, for the import. It reads and does
// nothing else: every operation is a GET to a path written here, on the one host given here. The
// token has all rights of its person, writing included, so nothing an input holds may reach the
// host, the path or the name of a parameter; a value goes in only checked and through
// `URLSearchParams`, which also breaks a `{{secret:...}}` an input may hold.
//
// What the shapes rest on, each read on 22 December 2026, none seen in a live answer: the vendor's
// documentation (both OpenAPI files and the pages on limits, custom fields, paging and the move to
// version 2), its npm package `pipedrive` 43.0.2 (types only, nothing copied) and the notes of
// part 40 (docs/design/part-40-vendors/pipedrive.md). The table fact by fact is in the report of
// TIMPV1S01. Rows are handed on as they come: what a member means is the source's to say.
//
// Not confirmed:
// - Where leads and lead fields say that there is more: in `additional_data` itself without
//   `next_start` (the package) or in `additional_data.pagination` with it (the paging page). Both are
//   read; without `next_start` it is the start of the answer plus its rows, and with no rows, or in
//   an answer that says nothing about more, `bad_answer`: never a silent cut.
// - Whether `activityFields` and `noteFields` ever have a second page: no parameter is documented, yet
//   the answer has paging values. One that says there is more is `bad_answer`; so it is for users and
//   lead labels. `noteFields` was read in the package only.
// - `sort` with two names on `/leads/archived` and with a direction on `/files`: a 400 shows it.
// - That the ids of notes and files grow with time; the source checks the row before its place (V9).
// - The unit of `x-ratelimit-reset`. Read as seconds, the usual one; the window is 2 seconds long.
// - That a row list can be `null` instead of empty (no source says it). Taken as no rows, but only
//   where the paging values are whole.
// - The characters and the length of a cursor. One outside `CURSOR` is `bad_answer`.
// - Whether a personal token works at this host for every account: the live check shows it.
// No header shows what is left of the budget of the day, so "stop at half" cannot be built here.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import {
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

export const PIPEDRIVE_HOST = 'api.pipedrive.com';
const V1 = '/api/v1';
const V2 = '/api/v2';

/** The most rows of a page; files give at most 100. */
const PAGE = 500;
const FILES_PAGE = 100;
const MAX_DEAL_IDS = 100;
const MAX_START = 1_000_000_000;
const POLICY = { timeoutMs: 10_000, maxResponseBytes: 4_194_304 };

// ---------- the closed sets ----------

interface List {
  path: string;
  /** Takes `updated_since`. */
  since: boolean;
}

/** Version 2, by cursor. The lists of deals leave out archived ones, which have a list of their own. */
const LISTS: Readonly<Record<string, List>> = {
  organizations: { path: `${V2}/organizations`, since: true },
  persons: { path: `${V2}/persons`, since: true },
  deals: { path: `${V2}/deals`, since: true },
  archived_deals: { path: `${V2}/deals/archived`, since: true },
  activities: { path: `${V2}/activities`, since: true },
  products: { path: `${V2}/products`, since: true },
  // The one list that needs `deal_ids`, and the one that takes them.
  deal_products: { path: `${V2}/deals/products`, since: false },
};

/**
 * Version 1, by `start`. The order is constant and never the time of the last change, so a row that
 * changes between two pages keeps its place.
 */
const LISTS_V1: Readonly<Record<string, List & { sort: string }>> = {
  leads: { path: `${V1}/leads`, since: true, sort: 'add_time ASC, id ASC' },
  archived_leads: { path: `${V1}/leads/archived`, since: false, sort: 'add_time ASC, id ASC' },
  notes: { path: `${V1}/notes`, since: true, sort: 'id ASC' },
};

/**
 * The fields of activities come from version 1, since version 2 asks a sign-in for an admin scope.
 * Leads have no custom fields of their own: they carry those of deals.
 */
const FIELDS: Readonly<Record<string, { path: string; paging: keyof typeof PAGINGS }>> = {
  organizations: { path: `${V2}/organizationFields`, paging: 'cursor' },
  persons: { path: `${V2}/personFields`, paging: 'cursor' },
  deals: { path: `${V2}/dealFields`, paging: 'cursor' },
  products: { path: `${V2}/productFields`, paging: 'cursor' },
  deal_products: { path: `${V2}/dealProductFields`, paging: 'cursor' },
  activities: { path: `${V1}/activityFields`, paging: 'none' },
  notes: { path: `${V1}/noteFields`, paging: 'none' },
  leads: { path: `${V1}/leadFields`, paging: 'start' },
  lead_labels: { path: `${V1}/leadLabels`, paging: 'none' },
};

const PIPELINES: Readonly<Record<string, { path: string }>> = {
  pipelines: { path: `${V2}/pipelines` },
  stages: { path: `${V2}/stages` },
};

// ---------- the inputs ----------

const ID = /^[1-9]\d{0,18}$/;
/** The vendor's own text, handed back as it came: base64 in both alphabets, and a few separators. */
const CURSOR = /^[A-Za-z0-9+/=_.:~|,-]{1,2048}$/;
/** RFC 3339 in UTC, without parts of a second. */
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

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

function oneOf<T>(input: JsonObject, name: string, set: Readonly<Record<string, T>>): T {
  const value = given(input, name);
  const found = typeof value === 'string' && Object.hasOwn(set, value) ? set[value] : undefined;
  return found ?? refuse('invalid_choice', name);
}

function whole(input: JsonObject, name: string, least: number, most: number): number {
  const value = given(input, name);
  if (typeof value !== 'number' || !Number.isInteger(value) || value < least || value > most) {
    return refuse('invalid_number', name);
  }
  return value;
}

function textLike(input: JsonObject, name: string, pattern: RegExp, code: string) {
  const value = given(input, name);
  if (value === undefined) return undefined;
  return typeof value === 'string' && pattern.test(value) ? value : refuse(code, name);
}

const cursorOf = (input: JsonObject) => textLike(input, 'cursor', CURSOR, 'invalid_cursor');

function sinceOf(input: JsonObject): string | undefined {
  const value = textLike(input, 'updated_since', TIME, 'invalid_time');
  if (value === undefined) return undefined;
  const time = Date.parse(value);
  // A day or an hour that does not exist parses as nothing, or as another time.
  const same = !Number.isNaN(time) && new Date(time).toISOString() === value.replace('Z', '.000Z');
  return same ? value : refuse('invalid_time', 'updated_since');
}

function dealIdsOf(input: JsonObject): string {
  const value = given(input, 'deal_ids');
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_DEAL_IDS) {
    return refuse('invalid_ids', 'deal_ids');
  }
  for (const id of value) {
    if (typeof id !== 'string' || !ID.test(id)) refuse('invalid_ids', 'deal_ids');
  }
  return value.join(',');
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** An answer that calls itself no success is none, whatever its status. */
function bodyOf(value: Json): JsonObject {
  if (!isObject(value) || value.success === false) return odd();
  return value;
}

function rowsOf(body: JsonObject): JsonObject[] {
  if (body.data === null) return [];
  if (!Array.isArray(body.data) || !body.data.every(isObject)) return odd();
  return body.data as JsonObject[];
}

/** Where version 1 says whether there is more: one level down, or directly. */
function pagingOf(body: JsonObject): JsonObject | undefined {
  const more = body.additional_data;
  if (!isObject(more)) return undefined;
  if (isObject(more.pagination)) return more.pagination;
  return Object.hasOwn(more, 'more_items_in_collection') ? more : undefined;
}

type Rows = { rows: JsonObject[]; next?: string | number };

function byCursor(value: Json): Rows {
  const body = bodyOf(value);
  const rows = rowsOf(body);
  // `null` is the end. A list that does not say so would be cut without a word.
  const next = isObject(body.additional_data) ? body.additional_data.next_cursor : undefined;
  if (next === null) return { rows };
  return typeof next === 'string' && CURSOR.test(next) ? { rows, next } : odd();
}

function byStart(value: Json): Rows {
  const body = bodyOf(value);
  const rows = rowsOf(body);
  const paging = pagingOf(body);
  if (paging?.more_items_in_collection === false) return { rows };
  if (paging?.more_items_in_collection !== true) return odd();
  const { start } = paging;
  const said = paging.next_start ?? null;
  const next = said ?? (typeof start === 'number' && rows.length > 0 ? start + rows.length : null);
  const good = typeof next === 'number' && Number.isInteger(next) && next > 0 && next <= MAX_START;
  if (!good || (typeof start === 'number' && next <= start)) return odd();
  return { rows, next };
}

/** A list the vendor gives in one answer. */
function inOne(value: Json): Rows {
  const body = bodyOf(value);
  const more = pagingOf(body)?.more_items_in_collection;
  return more === undefined || more === false ? { rows: rowsOf(body) } : odd();
}

/** How the next page is found, by the way a list is read. */
const PAGINGS = { cursor: byCursor, start: byStart, none: inOne } as const;

const plain = (value: Json | undefined): Json =>
  typeof value === 'string' || typeof value === 'number' ? value : null;

/** Which account the token belongs to (V6), and nothing else of the person. */
function accountOf(value: Json): Record<string, Json> {
  const { data } = bodyOf(value);
  if (!isObject(data)) return odd();
  return { company_id: plain(data.company_id), company_name: plain(data.company_name) };
}

/** So few requests left in the window that the next page would take one from the customer's tools. */
const LITTLE_LEFT = 2;
const DAY_MS = 86_400_000;

/**
 * How long the vendor asks to wait (V11): given beside the rows, never in their place. A missing or
 * odd header is no wait; ten digits before the point are a moment, not a length.
 */
function waitOf(headers: Readonly<Record<string, string>>): { waitMs?: number } {
  const left = headers['x-ratelimit-remaining'] ?? '';
  return /^\d{1,9}$/.test(left) && Number(left) <= LITTLE_LEFT ? resetOf(headers) : {};
}

/** The time until the vendor's window begins anew, at most a day. */
function resetOf(headers: Readonly<Record<string, string>>): { waitMs?: number } {
  const reset = headers['x-ratelimit-reset'] ?? '';
  if (!/^\d{1,9}(\.\d{1,9})?$/.test(reset)) return {};
  const waitMs = Math.min(Math.ceil(Number(reset) * 1_000), DAY_MS);
  return waitMs > 0 ? { waitMs } : {};
}

/**
 * The wait of a refusal for overuse: a 429, or the 403 of who keeps on (the source tells that one
 * from a missing right). Whatever is left: the vendor has refused.
 */
function refusalOf({ status, headers }: EgressResponse): JsonObject | null {
  const wait = status === 429 || status === 403 ? resetOf(headers) : {};
  return wait.waitMs === undefined ? null : { waitMs: wait.waitMs };
}

const reading =
  (pick: (value: Json) => Record<string, Json>) =>
  (res: EgressResponse): Record<string, Json> =>
    readAnswer(res, (value) => ({ ...pick(value), ...waitOf(res.headers) }));

/** As `reading`, and an empty 204 or 304 is no rows (V2). */
const readingRows = (pick: (value: Json) => Rows) =>
  reading((value) => (value === null ? { rows: [] } : pick(value)));

// ---------- the operations ----------

const L = (key: string) => `connectors:pipedrive.${key}`;
const labelOf = (field: string) => L(`operations.fields.${field}`);

const choice = (field: string, set: Readonly<Record<string, unknown>>): ConnectorField => ({
  name: field,
  type: 'choice',
  labelKey: labelOf(field),
  required: true,
  options: Object.keys(set),
});
const number = (field: string, max: number, required = true): ConnectorField => ({
  name: field,
  type: 'number',
  labelKey: labelOf(field),
  required,
  max,
});
const text = (field: string, pattern: RegExp, max: number): ConnectorField => ({
  name: field,
  type: 'text',
  labelKey: labelOf(field),
  max,
  pattern: pattern.source,
});
const CURSOR_FIELD = text('cursor', CURSOR, 2048);
const SINCE_FIELD = text('updated_since', TIME, 20);

interface Target {
  path: string;
  query: Record<string, string | number | undefined>;
}

/**
 * The operations for one host and the header that carries the secret, as a placeholder. A second
 * entry (a sign-in) uses the same ones with its own host and header.
 */
export function pipedriveOperations(at: {
  host: string;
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
      const { path, query } = target(values);
      const params = new URLSearchParams();
      for (const [param, value] of Object.entries(query)) {
        if (value !== undefined) params.set(param, String(value));
      }
      const search = params.size > 0 ? `?${params}` : '';
      return {
        method: 'GET',
        url: `https://${at.host}${path}${search}`,
        headers: { ...at.header },
        policy: { ...POLICY },
      };
    },
    read,
    readError: refusalOf,
  });
  const account = (key: string) =>
    get(key, [], () => ({ path: `${V1}/users/me`, query: {} }), reading(accountOf));

  return [
    get(
      'import_page',
      [
        choice('list', LISTS),
        number('limit', PAGE),
        CURSOR_FIELD,
        SINCE_FIELD,
        { name: 'deal_ids', type: 'json', labelKey: labelOf('deal_ids') },
      ],
      (input) => {
        const list = oneOf(input, 'list', LISTS);
        const lines = list === LISTS.deal_products;
        if (!list.since) only(input, ['list', 'limit', 'cursor', 'deal_ids']);
        if (!lines) only(input, ['list', 'limit', 'cursor', 'updated_since']);
        return {
          path: list.path,
          query: {
            deal_ids: lines ? dealIdsOf(input) : undefined,
            limit: whole(input, 'limit', 1, PAGE),
            cursor: cursorOf(input),
            updated_since: sinceOf(input),
          },
        };
      },
      readingRows(byCursor),
    ),
    get(
      'import_page_v1',
      [choice('list', LISTS_V1), number('start', MAX_START), number('limit', PAGE), SINCE_FIELD],
      (input) => {
        const list = oneOf(input, 'list', LISTS_V1);
        if (!list.since) only(input, ['list', 'start', 'limit']);
        return {
          path: list.path,
          query: {
            start: whole(input, 'start', 0, MAX_START),
            limit: whole(input, 'limit', 1, PAGE),
            sort: list.sort,
            updated_since: sinceOf(input),
          },
        };
      },
      readingRows(byStart),
    ),
    get(
      'import_fields',
      [choice('object', FIELDS), CURSOR_FIELD, number('start', MAX_START, false)],
      (input) => {
        const { path, paging } = oneOf(input, 'object', FIELDS);
        if (paging === 'cursor') {
          only(input, ['object', 'cursor']);
          return { path, query: { limit: PAGE, cursor: cursorOf(input) } };
        }
        if (paging === 'start') {
          only(input, ['object', 'start']);
          return { path, query: { start: whole(input, 'start', 0, MAX_START), limit: PAGE } };
        }
        only(input, ['object']);
        return { path, query: {} };
      },
      (res) => {
        const asked = Object.values(FIELDS).find((list) => list.path === res.call.path);
        return readingRows((value) => {
          if (asked === undefined) return odd();
          return PAGINGS[asked.paging](value);
        })(res);
      },
    ),
    get(
      'import_pipelines',
      [choice('list', PIPELINES), CURSOR_FIELD, text('pipeline_id', ID, 19)],
      (input) => {
        const list = oneOf(input, 'list', PIPELINES);
        if (list !== PIPELINES.stages) only(input, ['list', 'cursor']);
        const pipeline = textLike(input, 'pipeline_id', ID, 'invalid_id');
        return {
          path: list.path,
          query: { pipeline_id: pipeline, limit: PAGE, cursor: cursorOf(input) },
        };
      },
      readingRows(byCursor),
    ),
    get('import_users', [], () => ({ path: `${V1}/users`, query: {} }), readingRows(inOne)),
    // Names and sizes; no operation fetches the bytes.
    get(
      'import_files',
      [number('start', MAX_START), number('limit', FILES_PAGE)],
      (input) => ({
        path: `${V1}/files`,
        query: {
          start: whole(input, 'start', 0, MAX_START),
          limit: whole(input, 'limit', 1, FILES_PAGE),
          sort: 'id ASC',
        },
      }),
      readingRows(byStart),
    ),
    // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
    account('import_account'),
    account('current_user'),
  ];
}

export const pipedrive = defineConnector({
  key: 'pipedrive',
  feature: 'intake.pipedrive',
  nameKey: L('name'),
  hosts: { fixed: [PIPEDRIVE_HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: pipedriveOperations({
    host: PIPEDRIVE_HOST,
    header: { 'x-api-token': '{{secret:token}}' },
  }),
  test: {
    operation: 'current_user',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
