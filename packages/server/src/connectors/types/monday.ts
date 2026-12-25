// The `monday` connector (docs/design/part-40-sources.md section 4; autobuild/archive/TIMPVD/SPEC.md Q40.286 and
// Q40.290): boards read from monday.com with a pasted personal token, for the import. That token can
// write and cannot be made read-only, so the promise not to write is held here: every request is a
// POST to one path on the one host given here, and its query is one of the constants of `DOCUMENTS`,
// none of which changes anything. A value from an input goes into `variables`, never into a text.
//
// Confirmed, which means documented and never seen in a live answer (autobuild/archive/TIMPVD/VENDOR_FACTS.md has
// each fact with its page; D is https://developer.monday.com/api-reference):
// - address, bare token, the version header on every request: D/docs/getting-started,
//   D/docs/authentication, D/docs/api-versioning
// - errors in `errors[].extensions.code` inside a 200, beside partial data; 429 for the limits of
//   minute, concurrency, budget and address: D/docs/error-handling
// - at most 500 items a page and 100 ids, `cursor: null` at the end, active items only:
//   D/reference/items-page, D/reference/next-items-page, D/reference/items
// - `subitems: null` beside `FIELD_LIMIT_EXCEEDED`: D/docs/migrating-to-version-2025-04
// - users that left are given only when asked for, at most 1,000 a page: D/reference/users
// - `RateLimit` and `RateLimit-Policy`; the limit of a day: D/docs/rate-limits
//
// Not confirmed (Q40.285); the live check shows it:
// - One address for accounts of every region, and the largest page of boards (100 is asked).
// - The code of an expired cursor. `CursorExpiredError` comes from reports of users; under another
//   name the answer is `bad_answer`, never a silent end.
// - That `boards(ids:)` answers for a board of subitems. If the vendor refuses it, the other form is
//   `subitems { board { id state columns { id type archived } } }`, which is not built.
// - The largest answer, the default order of items, and that nested `subitems` are never cut.
//
// The end of the version: 2026-10 leaves "current" on 15 January 2027 and is served after that as
// "maintenance"; no page dates its end. From 2027-04 the API takes OAuth 2.1 tokens only, and no page
// says whether a pasted token still works.
//
// Known limits:
// - The code is read only inside a good answer. With HTTP 429 `read` is not called and the runner sees
//   the status alone: a spent day is `rate_limited` there, and `quota_spent` after an hour of waiting
//   (wait.ts); a query dearer than the budget is waited for too. `readError` names our code, which
//   nothing looks at yet (TIMPVH).
// - `COMPLEXITY_BUDGET_EXHAUSTED` is `too_large` only while the header of the refusal itself shows the
//   budget nearly full. The vendor's page says the rest drops to 0 once a limit is exceeded; then the
//   answer is `rate_limited`, and a query dearer than a full budget is waited for. The guard is the
//   limit the source keeps from the cost of the first page.
// - An error in the value of one column refuses the page, so one such cell can stop a board.
// - The test of a connection judges by the status, so a refusal inside a 200 passes it.
// - No header shows what is left of the day, so "stop at half" cannot be built here.
// Two more must be gone before the feature is granted to anyone:
// - A token the vendor sends back in JSON escapes (`\u0065`) comes out in clear: the gate cleans the
//   text of an answer, not what it parses to (limit A5 of harden.test.ts; TIMPVG repairs call.ts).
// - A workflow step may call the `import_*` operations and keep what they read, as with every source,
//   until an operation can say who may call it (`ConnectorOperation.sources`, TIMPVH).

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import type { SourceErrorCode } from '../../intake/sources/define.ts';
import {
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

export const MONDAY_HOST = 'api.monday.com';
const PATH = '/v2';
/** Never a release candidate, and never 2027-04 or later (see above). */
export const MONDAY_VERSION = '2026-10';

const POLICY = { timeoutMs: 10_000, maxResponseBytes: 4_194_304 };
const MAX_BOARDS = 100;
const MAX_ITEMS = 500;
const MAX_PARENTS = 100;
const MAX_IDS = 100;
const MAX_USERS = 1_000;
const MAX_PAGE = 1_000_000;
const MAX_COLUMNS = 500;
const MAX_NAME = 200;
const MAX_CURSOR = 16_384;

// ---------- the documents ----------

// The same texts as in the test's fakes/monday.ts, whose test parses and validates each one: a text that
// has to change is changed in both.
const LISTED = 'state: active, order_by: created_at, hierarchy_types: [classic, multi_level]';
const PEOPLE = 'status: [ACTIVE, INACTIVE, PENDING]';
const COLUMNS = 'columns { id type archived }';
const LEVEL_COLUMNS = 'columns { id type archived capabilities { calculated { function } } }';
const SUBTASKS = 'subtasks: columns(types: [subtasks]) { id settings }';
const CHILD = `child: boards(ids: [$child]) { id state ${COLUMNS} }`;
const GUARD = 'id state type hierarchy_type items_count groups { id }';
const FIELDS =
  'boards(ids: [$board]) { id name state type hierarchy_type items_count groups { id title } columns { id title type archived settings capabilities { calculated { function } } } }';
const VALUE = `fragment Value on ColumnValue { id type text
  ... on StatusValue { index label } ... on DropdownValue { values { id label } } ... on TagsValue { tags { id name } }
  ... on PeopleValue { persons_and_teams { id kind } } ... on BoardRelationValue { linked_item_ids } ... on DependencyValue { dependency_ids: linked_item_ids }
  ... on DateValue { date time value } ... on TimelineValue { from to } ... on WeekValue { start_date end_date } ... on HourValue { hour minute }
  ... on NumbersValue { symbol } ... on RatingValue { rating } ... on VoteValue { vote_count } ... on TimeTrackingValue { duration } ... on CheckboxValue { checked }
  ... on EmailValue { email label } ... on PhoneValue { phone country_short_name } ... on LinkValue { url url_text }
  ... on LocationValue { address } ... on CountryValue { country_value: country { code name } } }`;
const ITEM = 'id name created_at updated_at board { id } group { id title } parent_item { id }';
const ROW = `fragment Row on Item { ${ITEM} column_values(ids: $columns) { ...Value } }`;
const LEVEL = `fragment Level on Item { ${ITEM} column_values(ids: $columns, capabilities: [CALCULATED]) { ...Value is_leaf ... on BatteryValue { battery_value { key count } } } }`;
const PARENT =
  'fragment Parent on Item { id created_at updated_at board { id } links: column_values(types: [subtasks]) { id ... on SubtasksValue { subitems_ids } } subitems { ...Row } }';
const items = (row: string, more = '') =>
  `items_page(limit: $limit, cursor: $cursor${more}) { cursor items { ...${row} } }`;
const inGroup = (page: string) => `one: groups(ids: [$group]) { id ${page} }`;
const page = (vars: string, body: string, ...parts: string[]) =>
  [
    `query ($board: ID!, ${vars}$limit: Int!, $cursor: String, $columns: [String!]) { me { id } complexity { query } ${body} }`,
    ...parts,
    VALUE,
  ].join('\n');
const boards = (vars: string, more: string) =>
  `query ($limit: Int!, $page: Int!${vars}) { me { id } boards(limit: $limit, page: $page, ${LISTED}) { id name type hierarchy_type items_count columns(types: [subtasks]) { id title settings } }${more} }`;
const users = (vars: string, more: string) =>
  `query ($limit: Int!, $page: Int!${vars}) { me { id } users(limit: $limit, page: $page, ${PEOPLE}) { id name email kind status }${more} }`;
/** The closed set of query texts: `query` of every request is one of these, as it stands. */
export const DOCUMENTS = {
  objects: boards('', ''),
  objects_next: boards(
    ', $before: Int!',
    ` before: boards(limit: $limit, page: $before, ${LISTED}) { id }`,
  ),
  fields: `query ($board: ID!) { me { id } ${FIELDS} }`,
  fields_child: `query ($board: ID!, $parent: ID!) { me { id } ${FIELDS} parent: boards(ids: [$parent]) { id state ${SUBTASKS} } }`,
  page: page('', `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${items('Row')} }`, ROW),
  page_levels: page(
    '',
    `boards(ids: [$board]) { ${GUARD} ${LEVEL_COLUMNS} ${items('Level', ', hierarchy_scope_config: "allItems"')} }`,
    LEVEL,
  ),
  page_group: page(
    '$group: String!, ',
    `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${inGroup(items('Row'))} }`,
    ROW,
  ),
  children: page(
    '$child: ID!, ',
    `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${items('Parent')} } ${CHILD}`,
    PARENT,
    ROW,
  ),
  children_group: page(
    '$child: ID!, $group: String!, ',
    `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${inGroup(items('Parent'))} } ${CHILD}`,
    PARENT,
    ROW,
  ),
  items: [
    `query ($ids: [ID!]!, $child: ID!, $columns: [String!]) { me { id } items(ids: $ids, limit: 100, exclude_nonactive: true) { ...Row } ${CHILD} }`,
    ROW,
    VALUE,
  ].join('\n'),
  users: users('', ''),
  users_next: users(
    ', $before: Int!',
    ` before: users(limit: $limit, page: $before, ${PEOPLE}) { id }`,
  ),
  account: 'query { me { id name account { id name slug tier } } }',
} as const;

type DocumentName = keyof typeof DOCUMENTS;

// ---------- the inputs ----------

const ID = /^[1-9]\d{0,18}$/;
/**
 * Text the vendor made and gets back in a variable, where any character is safe. Only the mark of a
 * placeholder is refused, so that no input can look like a secret asked of the gate.
 */
const textUpTo = (max: number): RegExp => new RegExp(`^(?![^]*\\{\\{)[^]{1,${max}}$`);
const CURSOR = textUpTo(MAX_CURSOR);
const NAME = textUpTo(MAX_NAME);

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

function whole(input: JsonObject, name: string, most: number): number {
  const value = given(input, name);
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > most) {
    return refuse('invalid_number', name);
  }
  return value;
}

function textLike(input: JsonObject, name: string, pattern: RegExp, code: string) {
  const value = given(input, name);
  if (value === undefined) return undefined;
  return typeof value === 'string' && pattern.test(value) ? value : refuse(code, name);
}

const idOf = (input: JsonObject, name: string): string =>
  textLike(input, name, ID, 'invalid_id') ?? refuse('invalid_id', name);
const groupOf = (input: JsonObject) => textLike(input, 'group', NAME, 'invalid_id');

function idsOf(input: JsonObject, name: string, pattern: RegExp, least: number, most: number) {
  const value = given(input, name);
  if (!Array.isArray(value) || value.length < least || value.length > most) {
    return refuse('invalid_ids', name);
  }
  return Array.from(value, (id) =>
    typeof id === 'string' && pattern.test(id) ? id : refuse('invalid_ids', name),
  );
}
/** They must be given: without them the vendor sends every column. */
const columnsOf = (input: JsonObject) => idsOf(input, 'columns', NAME, 0, MAX_COLUMNS);

function flagOf(input: JsonObject, name: string): boolean {
  const value = given(input, name) ?? false;
  return typeof value === 'boolean' ? value : refuse('invalid_choice', name);
}

/** What the vendor's own cursor adds to the variables; the first page has none. */
function cursorOf(input: JsonObject): { cursor?: string } {
  const cursor = textLike(input, 'cursor', CURSOR, 'invalid_cursor');
  return cursor === undefined ? {} : { cursor };
}

// ---------- the limits in the headers ----------

type Headers = Readonly<Record<string, string>>;
/** The numbers of a limit by name (`r`, `t`, `q`, `w`); `null` stands for one that cannot be read. */
type Limit = Readonly<Record<string, number | null>>;

/** One limit of a header such as `"minuteRate";r=2499, "complexityMinute";r=9990000;t=60`. */
function limitIn(header: string | undefined, name: string, keys: readonly string[]): Limit {
  const found = (header ?? '')
    .split(',')
    // No pattern with blanks here: on a long run of them it would hold the thread.
    .map((part) => part.split(';').map((one) => one.trim()))
    .filter(([first]) => first === `"${name}"`);
  // One named twice says nothing.
  const [parts] = found.length === 1 ? found : [];
  const numbers: Record<string, number | null> = {};
  for (const part of parts?.slice(1) ?? []) {
    const [key, value] = [part.slice(0, 1), part.slice(2)];
    if (part[1] !== '=' || !keys.includes(key)) continue;
    numbers[key] = /^\d{1,12}$/.test(value) ? Number(value) : null;
  }
  return numbers;
}

/** What the headers say of a minute: its calls, and its points of complexity. */
interface Limits {
  calls: Limit;
  points: Limit;
}
/** Read once for an answer, whatever it holds. */
function limitsOf(headers: Headers): Limits {
  const { ratelimit, 'ratelimit-policy': policy } = headers;
  const both = (name: string): Limit => ({
    ...limitIn(ratelimit, name, ['r', 't']),
    ...limitIn(policy, name, ['q', 'w']),
  });
  return { calls: both('minuteRate'), points: both('complexityMinute') };
}

/** So few calls left in the minute that the next ones would be taken from the customer's tools. */
const FEW_CALLS = 3;
const LONGEST_WAIT_S = 60;
/** Ten digits are a moment, not a length. */
const MOMENT_S = 1_000_000_000;

/** The budget of the minute is still nearly whole, so the refused query alone is dearer than it. */
const nearlyFull = ({ r, q }: Limit): boolean =>
  typeof r === 'number' && typeof q === 'number' && q > 0 && r >= q * 0.9;

/** How long until a limit turns, at most a minute; `undefined` where the headers do not say. */
function resetMsOf({ t, w }: Limit): number | undefined {
  // The vendor gives `t` for the calls only once the limit is exceeded: then the window is the wait.
  const seconds = t === undefined ? w : t;
  if (typeof seconds !== 'number' || seconds >= MOMENT_S) return undefined;
  return Math.min(seconds, LONGEST_WAIT_S) * 1_000;
}

/** The wait for a limit of which less than a tenth, or less than `needed`, is left. */
function waitFor(limit: Limit, needed: number): number {
  const { r, q } = limit;
  if (typeof r !== 'number' || r >= Math.max(needed, (q ?? 0) / 10, 1)) return 0;
  return resetMsOf(limit) ?? 0;
}

/** How long to wait before the next call, given beside the rows and never in their place (V11). */
function waitOf({ calls, points }: Limits, cost = 0): { waitMs?: number } {
  // A page like this one would be refused when less than its own cost is left.
  const waitMs = Math.max(waitFor(calls, FEW_CALLS), waitFor(points, cost));
  return waitMs > 0 ? { waitMs } : {};
}

// ---------- the refusals ----------

type Output = Record<string, Json>;

/** The codes a refusal can have; of several errors the first of this order counts. */
const ORDER = [
  'signed_out',
  'not_allowed',
  'quota_spent',
  'rate_limited',
  'too_large',
  'cursor_expired',
  'not_found',
  'refused',
  'bad_answer',
] as const satisfies readonly SourceErrorCode[];
type Refusal = (typeof ORDER)[number] | 'field_limit';

/** Letters and digits only: the vendor writes `UserUnauthorizedException` and `USER_ACCESS_DENIED`. */
const plainName = (text: string): string =>
  text.length > 100 ? '' : text.toLowerCase().replace(/[^a-z0-9]/g, '');

const BUDGET = 'COMPLEXITY_BUDGET_EXHAUSTED';
const BUDGET_NAME = plainName(BUDGET);
/** The vendor's codes, and the words its pages give where they give no code. */
const CODES: ReadonlyMap<string, Refusal> = new Map(
  (
    [
      ['Unauthorized', 'signed_out'],
      ['Not Authenticated', 'signed_out'],
      ['UserUnauthorizedException', 'not_allowed'],
      ['USER_ACCESS_DENIED', 'not_allowed'],
      ['missingRequiredPermissions', 'not_allowed'],
      ['Your ip is restricted', 'not_allowed'],
      ['DAILY_LIMIT_EXCEEDED', 'quota_spent'],
      ['Rate Limit Exceeded', 'rate_limited'],
      ['Minute limit rate exceeded', 'rate_limited'],
      ['maxConcurrencyExceeded', 'rate_limited'],
      ['Concurrency limit exceeded', 'rate_limited'],
      ['IP_RATE_LIMIT_EXCEEDED', 'rate_limited'],
      ['API_TEMPORARILY_BLOCKED', 'rate_limited'],
      [BUDGET, 'rate_limited'],
      ['REQUEST_MAX_COMPLEXITY_EXCEEDED', 'too_large'],
      ['maxComplexityExceeded', 'too_large'],
      ['CursorExpiredError', 'cursor_expired'],
      ['ResourceNotFoundException', 'not_found'],
      ['InvalidArgumentException', 'refused'],
      ['CursorException', 'refused'],
      ['API_VERSION_REQUIRED', 'refused'],
      ['Bad request', 'refused'],
      ['FIELD_LIMIT_EXCEEDED', 'field_limit'],
    ] as const
  ).map(([said, code]) => [plainName(said), code]),
);

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** What an error calls itself: its code, or its words where it has none. */
function nameOf(error: Json): Json | undefined {
  if (!isObject(error)) return error;
  const { extensions, message } = error;
  return (isObject(extensions) ? extensions.code : undefined) ?? message;
}

/** What an answer in the older form calls its error; `undefined` where it says none. */
function olderNameOf(body: JsonObject): Json | undefined {
  const says = ['error_code', 'error_message', 'error'].filter((name) => Object.hasOwn(body, name));
  if (says.length === 0 && !(Number(body.status_code) >= 400)) return undefined;
  return body.error_code ?? body.error_message ?? body.error ?? null;
}

/**
 * The output for an answer that holds an error, whatever stands beside it, or `null` for one that
 * holds none. Our own codes only: no word of the vendor's leaves this function.
 */
function refusalIn(body: Json, { points }: Limits): Output | null {
  if (!isObject(body)) return null;
  // Each name once: an answer may hold a hundred thousand errors.
  const names = new Set<string>();
  const add = (said: Json | undefined) =>
    names.add(typeof said === 'string' ? plainName(said) : '');
  const listed = Object.hasOwn(body, 'errors');
  if (listed) {
    const { errors } = body;
    // Not a list, or an empty one: an error all the same, of a kind nobody knows.
    const some = Array.isArray(errors) && errors.length > 0 ? errors : [null];
    for (const error of some) add(nameOf(error));
  }
  const older = olderNameOf(body);
  // Beside a list only a code of its own counts; the rest says the same again.
  if (older !== undefined && (!listed || Object.hasOwn(body, 'error_code'))) add(older);
  if (names.size === 0) return null;
  const tooDear = names.has(BUDGET_NAME) && nearlyFull(points);
  const codes = new Set(
    [...names].map(
      (name): Refusal =>
        tooDear && name === BUDGET_NAME ? 'too_large' : (CODES.get(name) ?? 'bad_answer'),
    ),
  );
  // Another error beside the limit of a field would come again with fewer rows, so that one counts.
  const code = ORDER.find((one) => codes.has(one));
  return code === undefined ? { field_limit: true } : { error: code };
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

/** A list of objects. A null in it is something the vendor could not give, never nothing. */
function listOf(value: Json | undefined): JsonObject[] {
  if (!Array.isArray(value) || !value.every(isObject)) return odd();
  return value as JsonObject[];
}
const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : odd());
const textOrNull = (value: Json | undefined): string | null =>
  typeof value === 'string' ? value : null;

/** The one board that was asked for, with the lists it must have; `null` when it is not there. */
function boardIn(value: Json | undefined, lists: readonly string[]): JsonObject | null {
  const [board, ...more] = listOf(value);
  if (board === undefined) return null;
  if (more.length > 0) return odd();
  for (const name of lists) listOf(board[name]);
  return board;
}
const NOT_FOUND: Output = Object.freeze({ error: 'not_found' satisfies SourceErrorCode });

interface Page {
  items: JsonObject[];
  next: string | null;
  /** Which group the page is of, for the source to compare; not there for a whole board. */
  of: { group?: string };
}

/** The page of a board, or of the one group asked for; `null` when that group is gone. */
function pageIn(board: JsonObject): Page | null {
  let holder = board;
  let of: Page['of'] = {};
  if (Object.hasOwn(board, 'one')) {
    const [group, ...more] = listOf(board.one);
    if (group === undefined) return null;
    if (more.length > 0) return odd();
    holder = group;
    of = { group: textOf(group.id) };
  }
  const { items_page: page } = holder;
  if (!isObject(page)) return odd();
  const items = listOf(page.items);
  // Only `null` is the end. A page that does not say so would be cut without a word.
  if (page.cursor === null) return { items, next: null, of };
  const next = textOf(page.cursor);
  return CURSOR.test(next) ? { items, next, of } : odd();
}

/** The board without its page, which is handed on beside it. */
function aboutBoard({ items_page: _page, one: _one, ...board }: JsonObject): JsonObject {
  return board;
}

/**
 * What a page cost, the budget of a minute, what is left of it and when it turns, for a source whose
 * next page is dearer; and the wait where not even one like this fits.
 */
function costOf(data: JsonObject, limits: Limits): Output {
  const cost = isObject(data.complexity) ? data.complexity.query : undefined;
  const { q, r } = limits.points;
  const resetMs = resetMsOf(limits.points);
  const known = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0;
  return {
    ...(known && { cost }),
    ...(typeof q === 'number' && { budget: q }),
    ...(typeof r === 'number' && { left: r }),
    ...(resetMs !== undefined && { resetMs }),
    ...waitOf(limits, known ? cost : 0),
  };
}

type Pick = (data: JsonObject, limits: Limits) => Output;

/** A list by page number; `before` holds the ids of the page before, when they were asked for. */
const numbered =
  (name: 'boards' | 'users'): Pick =>
  (data) => ({
    rows: listOf(data[name]),
    ...(Object.hasOwn(data, 'before') && {
      before: listOf(data.before).map((row) => textOf(row.id)),
    }),
  });

const fieldsIn: Pick = (data) => {
  const board = boardIn(data.boards, ['groups', 'columns']);
  if (board === null) return NOT_FOUND;
  if (!Object.hasOwn(data, 'parent')) return { board };
  const parent = boardIn(data.parent, ['subtasks']);
  return parent === null ? NOT_FOUND : { board, parent };
};

const rowsIn: Pick = (data, limits) => {
  const board = boardIn(data.boards, ['groups', 'columns']);
  if (board === null) return NOT_FOUND;
  const page = pageIn(board);
  const about = aboutBoard(board);
  if (page === null) return { board: about, group_gone: true, ...waitOf(limits) };
  return { board: about, ...page.of, rows: page.items, next: page.next, ...costOf(data, limits) };
};

/**
 * The ids of all subitems of a parent, of which the vendor may give fewer rows. `null`: the board has a
 * column of subitems and the parent gives no value for it, so nobody knows which there are. No page
 * says when that happens; it is never "none".
 */
function childIdsOf(item: JsonObject, hasSubtasks: boolean): string[] | null {
  const links = listOf(item.links);
  if (links.length === 0 && hasSubtasks) return null;
  return links.flatMap(({ subitems_ids: ids }) => (Array.isArray(ids) ? ids.map(textOf) : odd()));
}

const parentOf = (item: JsonObject, hasSubtasks: boolean): JsonObject => ({
  id: textOf(item.id),
  board: isObject(item.board) ? textOrNull(item.board.id) : null,
  createdAt: textOrNull(item.created_at),
  updatedAt: textOrNull(item.updated_at),
  ids: childIdsOf(item, hasSubtasks),
  // `null` without an error is not "none".
  rows: listOf(item.subitems),
});

const childrenIn: Pick = (data, limits) => {
  const board = boardIn(data.boards, ['groups', 'subtasks']);
  const child = boardIn(data.child, ['columns']);
  if (board === null || child === null) return NOT_FOUND;
  const page = pageIn(board);
  const about = aboutBoard(board);
  if (page === null) return { board: about, group_gone: true, ...waitOf(limits) };
  const hasSubtasks = listOf(board.subtasks).length > 0;
  const parents = page.items.map((item) => parentOf(item, hasSubtasks));
  return { board: about, child, ...page.of, parents, next: page.next, ...costOf(data, limits) };
};

const itemsIn: Pick = (data, limits) => {
  const child = boardIn(data.child, ['columns']);
  if (child === null) return NOT_FOUND;
  return { child, rows: listOf(data.items), ...costOf(data, limits) };
};

/** Which account the token belongs to (V6), and whose it is. */
const accountIn: Pick = ({ me }) => {
  const { id, name, account } = me as JsonObject;
  if (!isObject(account)) return odd();
  const { id: accountId, name: label, slug, tier } = account;
  return {
    id: textOf(id),
    name: textOrNull(name),
    account: {
      id: textOf(accountId),
      name: textOrNull(label),
      slug: textOrNull(slug),
      tier: textOrNull(tier),
    },
  };
};

/**
 * Reads an answer by itself: what was asked is not known here, and nothing is kept between `build`
 * and `read`, since two reads may overlap. What needs the question the source judges.
 */
const reading =
  (pick: Pick): ConnectorOperation['read'] =>
  (res: EgressResponse) =>
    readAnswer(res, (body) => {
      if (res.body.length === 0) return { empty: true };
      const limits = limitsOf(res.headers);
      const refusal = refusalIn(body, limits);
      if (refusal !== null) return refusal;
      if (!isObject(body) || !isObject(body.data)) return odd();
      const { data } = body;
      // A board is believed gone only where the account is shown alive beside it.
      if (data.me === null) return { error: 'signed_out' satisfies SourceErrorCode };
      if (!isObject(data.me)) return odd();
      textOf(data.me.id);
      return pick(data, limits);
    });

/** Of an answer with status 400 or more: our own code for it, or nothing. */
const readError: ConnectorOperation['readError'] = (res) => {
  const read = readAnswer(res, (body) => refusalIn(body, limitsOf(res.headers)) ?? {});
  return read.error === 'bad_answer' || Object.keys(read).length === 0 ? null : read;
};

// ---------- the operations ----------

const L = (key: string) => `connectors:monday.${key}`;
const labelOf = (field: string) => L(`operations.fields.${field}`);

const number = (field: string, max: number): ConnectorField => ({
  name: field,
  type: 'number',
  labelKey: labelOf(field),
  required: true,
  max,
});
const text = (field: string, pattern: RegExp, max: number, required = true): ConnectorField => ({
  name: field,
  type: 'text',
  labelKey: labelOf(field),
  required,
  max,
  pattern: pattern.source,
});
const id = (field: string, required = true) => text(field, ID, 19, required);
const list = (field: string): ConnectorField => ({
  name: field,
  type: 'json',
  labelKey: labelOf(field),
  required: true,
});
const COLUMNS_FIELD = list('columns');
const GROUP_FIELD = text('group', NAME, MAX_NAME, false);
const CURSOR_FIELD = text('cursor', CURSOR, MAX_CURSOR, false);

interface Question {
  document: DocumentName;
  variables: JsonObject;
}

/** Page `n`; from the second on the ids of the page before are asked for beside it. */
function byNumber(
  input: JsonObject,
  most: number,
  first: DocumentName,
  later: DocumentName,
): Question {
  const limit = whole(input, 'limit', most);
  const page = whole(input, 'page', MAX_PAGE);
  return page === 1
    ? { document: first, variables: { limit, page } }
    : { document: later, variables: { limit, page, before: page - 1 } };
}

/**
 * The operations for one host and the header that carries the secret, as a placeholder. A second
 * entry (a sign-in) uses the same ones with its own header.
 */
export function mondayOperations(at: {
  host: string;
  header: Readonly<Record<string, string>>;
}): ConnectorOperation[] {
  /** The only place a request is made: a text of the closed set, and the values beside it. */
  const ask = (
    key: string,
    input: ConnectorField[],
    question: (input: JsonObject) => Question,
    pick: Pick,
  ): ConnectorOperation => ({
    key,
    labelKey: L(`operations.${key}.label`),
    input,
    output: [],
    build(_conn, values) {
      only(
        values,
        input.map((field) => field.name),
      );
      const { document, variables } = question(values);
      return {
        method: 'POST',
        url: `https://${at.host}${PATH}`,
        headers: {
          'content-type': 'application/json',
          'api-version': MONDAY_VERSION,
          ...at.header,
        },
        body: JSON.stringify({ query: DOCUMENTS[document], variables }),
        policy: { ...POLICY },
      };
    },
    read: reading(pick),
    readError,
  });
  const account = (key: string) =>
    ask(key, [], () => ({ document: 'account', variables: {} }), accountIn);

  return [
    ask(
      'import_objects',
      [number('limit', MAX_BOARDS), number('page', MAX_PAGE)],
      (input) => byNumber(input, MAX_BOARDS, 'objects', 'objects_next'),
      numbered('boards'),
    ),
    ask(
      'import_fields',
      [id('board'), id('parent', false)],
      (input): Question => {
        const board = idOf(input, 'board');
        if (given(input, 'parent') === undefined)
          return { document: 'fields', variables: { board } };
        return { document: 'fields_child', variables: { board, parent: idOf(input, 'parent') } };
      },
      fieldsIn,
    ),
    ask(
      'import_page',
      [
        id('board'),
        number('limit', MAX_ITEMS),
        COLUMNS_FIELD,
        { name: 'all_levels', type: 'boolean', labelKey: labelOf('all_levels') },
        GROUP_FIELD,
        CURSOR_FIELD,
      ],
      (input) => {
        const variables = {
          board: idOf(input, 'board'),
          limit: whole(input, 'limit', MAX_ITEMS),
          columns: columnsOf(input),
          ...cursorOf(input),
        };
        if (flagOf(input, 'all_levels')) {
          // One or the other: no text asks for every level of one group.
          only(input, ['board', 'limit', 'columns', 'all_levels', 'cursor']);
          return { document: 'page_levels', variables };
        }
        const group = groupOf(input);
        return group === undefined
          ? { document: 'page', variables }
          : { document: 'page_group', variables: { ...variables, group } };
      },
      rowsIn,
    ),
    ask(
      'import_children',
      [
        id('board'),
        id('child'),
        number('limit', MAX_PARENTS),
        COLUMNS_FIELD,
        GROUP_FIELD,
        CURSOR_FIELD,
      ],
      (input) => {
        const variables = {
          board: idOf(input, 'board'),
          child: idOf(input, 'child'),
          limit: whole(input, 'limit', MAX_PARENTS),
          columns: columnsOf(input),
          ...cursorOf(input),
        };
        const group = groupOf(input);
        return group === undefined
          ? { document: 'children', variables }
          : { document: 'children_group', variables: { ...variables, group } };
      },
      childrenIn,
    ),
    ask(
      'import_items',
      [list('ids'), id('child'), COLUMNS_FIELD],
      (input) => ({
        document: 'items',
        variables: {
          ids: idsOf(input, 'ids', ID, 1, MAX_IDS),
          child: idOf(input, 'child'),
          columns: columnsOf(input),
        },
      }),
      itemsIn,
    ),
    ask(
      'import_users',
      [number('limit', MAX_USERS), number('page', MAX_PAGE)],
      (input) => byNumber(input, MAX_USERS, 'users', 'users_next'),
      numbered('users'),
    ),
    // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
    account('import_account'),
    account('current_user'),
  ];
}

export const monday = defineConnector({
  key: 'monday',
  feature: 'intake.monday',
  nameKey: L('name'),
  hosts: { fixed: [MONDAY_HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: mondayOperations({
    host: MONDAY_HOST,
    // Bare: with `Bearer` in front the vendor takes it for a token of another kind.
    header: { authorization: '{{secret:token}}' },
  }),
  test: {
    operation: 'current_user',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
