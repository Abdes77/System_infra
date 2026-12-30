// The `jobber` connector (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.236 and
// Q40.240): lists read from Jobber's GraphQL API for the import, signed in with OAuth 2 by the
// platform (`oauth`). It reads and does nothing else: every operation is a POST to the one address
// written here, whose query is one of the constant texts of `JOBBER_DOCUMENTS`. An input chooses
// among them through closed sets or goes into a variable, checked; none becomes part of a text.
// Operations that send something to Jobber come to this file with track TINT2.
//
// NOTHING HERE WAS CHECKED AGAINST JOBBER: no page of Jobber's was read and no request was made.
// Names, paths and numbers come from the reports of TIMPVJS01 ("Jobber facts", F1 to F34, each with
// its origin) and TIMPVJS02 ("Documents"): Jobber's app template of January 2023, third parties'
// code and, where they say so, memory. Not confirmed, and what happens when it is wrong:
// - Any name of a field, a type or an argument: Jobber refuses the whole document (`refused`).
// - The form and length of ids and cursors (F29): a cursor outside `CURSOR` is `bad_answer`.
// - The words for what the app may not read (F24) and the code of a fault of the server (F26, from
//   memory): another one is `refused`.
// - Whether 429 says how long to wait (F22), what an unknown version is answered (F2), and that no
//   address to revoke a grant exists (F7): removing a connection leaves the grant at Jobber.
// Rows are handed on as they come: what a member means is the source's to say.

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

export const JOBBER_HOST = 'api.getjobber.com';
const BASE = `https://${JOBBER_HOST}/api`;
/** Sent with every request; one that has run out is served by an older one without a word (F2). */
const VERSION = '2026-09-25';
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'x-jobber-graphql-version': VERSION,
  'content-type': 'application/json',
};
const POLICY = { timeoutMs: 10_000, maxResponseBytes: 4_194_304 };

/** Jobber gives at most 100 rows and cuts a larger number without a word (F9). */
const MAX_FIRST = 100;
/** Definitions of custom fields on a page. */
const FIELDS_FIRST = 50;

// ---------- the documents ----------

const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
const PAGED = '$first: Int!, $after: String';
const PAGE_ARGS = 'first: $first, after: $after';
const COUNT_OF_NOTES = 'notes(first: 1) { totalCount }';
const COUNT_OF_LINES = 'lineItems(first: 1) { totalCount }';
const ADDRESS = '{ street1 street2 city province postalCode country }';
// The kinds share no member, so `label` stands in every fragment; the value of a link is not asked
// for, since its name is told in two ways (F30).
const CUSTOM =
  'customFields { __typename ... on CustomFieldText { label valueText } ' +
  '... on CustomFieldNumeric { label valueNumeric unit } ' +
  '... on CustomFieldDropdown { label valueDropdown } ' +
  '... on CustomFieldTrueFalse { label valueTrueFalse } ' +
  '... on CustomFieldArea { label valueArea { length width } } ' +
  '... on CustomFieldLink { label } }';

const ROW = {
  clients:
    'id isCompany isLead isArchived companyName title firstName lastName name secondaryName ' +
    'emails { address description primary } phones { number description primary smsAllowed } ' +
    `tags(first: 20) { nodes { label } pageInfo { hasNextPage } } billingAddress ${ADDRESS} ` +
    `balance createdAt updatedAt jobberWebUri ${CUSTOM}`,
  properties: `id client { id } name address ${ADDRESS} isBillingAddress ${CUSTOM}`,
  requests:
    'id title requestStatus source client { id } property { id } contactName companyName email ' +
    `phone createdAt updatedAt ${COUNT_OF_NOTES}`,
  quotes:
    'id quoteNumber title message quoteStatus client { id } property { id } request { id } ' +
    'amounts { subtotal discountAmount taxAmount depositAmount total } discount { rate type } ' +
    `sentAt createdAt updatedAt ${COUNT_OF_NOTES} ${CUSTOM}`,
  jobs:
    'id jobNumber title instructions jobStatus jobType billingType client { id } property { id } ' +
    'quote { id } request { id } startAt endAt completedAt total createdAt updatedAt ' +
    `${COUNT_OF_NOTES} ${COUNT_OF_LINES} ${CUSTOM}`,
  visits:
    'id title instructions startAt endAt allDay isComplete completedAt visitStatus job { id } ' +
    'client { id } property { id } invoice { id } ' +
    'assignedUsers(first: 10) { nodes { id } pageInfo { hasNextPage } } createdAt ' +
    `${COUNT_OF_NOTES} ${COUNT_OF_LINES}`,
  invoices:
    'id invoiceNumber subject message invoiceStatus issuedDate dueDate receivedDate client { id } ' +
    'jobs(first: 10) { nodes { id } pageInfo { hasNextPage } } ' +
    'amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal ' +
    `invoiceBalance total } createdAt updatedAt ${COUNT_OF_NOTES} ${COUNT_OF_LINES} ${CUSTOM}`,
  users:
    'id name { first last full } email { raw } phone { raw } status isAccountOwner isAccountAdmin',
  line:
    'id name description quantity unitPrice totalPrice category taxable optional recommended ' +
    'textOnly',
  note: 'id message createdAt',
  definition: 'id name unit dropdownOptions',
};

/** A list with its rows, its sum and its place. */
const listOf = (field: string, args: string, row: string): string =>
  `${field}(${args}) { nodes { ${row} } totalCount ${PAGE_INFO} }`;

/** The document of a page; `root` is the name of the list, or `<name in the answer>: <list>`. */
const pageOf = (root: string, row: string, args = '', variables = ''): string =>
  `query (${PAGED}${variables}) { ${listOf(root, `${PAGE_ARGS}${args}`, row)} }`;

const sinceOfList = (root: string, row: string): string =>
  pageOf(root, row, ', filter: { updatedAt: { after: $since } }', ', $since: ISO8601DateTime!');

const usersOf = (status: string): string =>
  pageOf('users', ROW.users, `, filter: { status: ${status} }`);

/** The documents of a list; the members beside `all` are there where the list takes their input. */
interface Pages {
  all: string;
  updated_since?: string;
  newest_first?: string;
  ids_only?: string;
}

/**
 * The names under which parents with their lines or notes, and bare parents, stand in the answer.
 * `read` is not told what was asked, and without a name of its own a page whose lines are missing
 * would look like a page of bare parents, or of plain quotes.
 */
const PAGES: Readonly<Record<string, Pages>> = {
  clients: {
    all: pageOf('clients', ROW.clients),
    updated_since: sinceOfList('clients', ROW.clients),
  },
  properties: { all: pageOf('properties', ROW.properties) },
  requests: {
    all: pageOf('requests', ROW.requests),
    updated_since: sinceOfList('requests', ROW.requests),
  },
  quotes: { all: pageOf('quotes', ROW.quotes), updated_since: sinceOfList('quotes', ROW.quotes) },
  jobs: {
    all: pageOf('jobs', ROW.jobs),
    newest_first: pageOf('jobs', ROW.jobs, ', sort: [{ key: UPDATED_AT, direction: DESCENDING }]'),
  },
  visits: { all: pageOf('visits', ROW.visits) },
  invoices: {
    all: pageOf('invoices', ROW.invoices),
    updated_since: sinceOfList('invoices', ROW.invoices),
  },
  // A filter on users has to name their state (F13).
  users_activated: { all: usersOf('ACTIVATED') },
  users_deactivated: { all: usersOf('DEACTIVATED') },
  quote_lines: {
    all: pageOf('quote_lines: quotes', `id ${listOf('lineItems', 'first: 20', ROW.line)}`),
    ids_only: pageOf('quote_ids: quotes', 'id'),
  },
  client_notes: {
    all: pageOf('client_notes: clients', `id ${listOf('notes', 'first: 10', ROW.note)}`),
    ids_only: pageOf('client_ids: clients', 'id'),
  },
};

/** The name of the rows in an answer of `import_page`, and the list in each row that is followed. */
const NESTED_IN_PAGE: Readonly<Record<string, string | null>> = {
  clients: null,
  properties: null,
  requests: null,
  quotes: null,
  jobs: null,
  visits: null,
  invoices: null,
  users: null,
  quote_lines: 'lineItems',
  quote_ids: null,
  client_notes: 'notes',
  client_ids: null,
};

const restOf = (parent: string, field: string, row: string): string =>
  `query ($id: EncodedId!, ${PAGED}) { ${parent}(id: $id) { id ${listOf(field, PAGE_ARGS, row)} } }`;

const REST: Readonly<Record<string, string>> = {
  quote_lines: restOf('quote', 'lineItems', ROW.line),
  client_notes: restOf('client', 'notes', ROW.note),
};
/** The parent in an answer of `import_rest`, and its list. */
const NESTED_IN_REST: Readonly<Record<string, string>> = { quote: 'lineItems', client: 'notes' };

const APPLIES_TO: Readonly<Record<string, string>> = {
  clients: 'ALL_CLIENTS',
  properties: 'ALL_PROPERTIES',
  quotes: 'ALL_QUOTES',
  jobs: 'ALL_JOBS',
  invoices: 'ALL_INVOICES',
  team: 'TEAM',
};
const KINDS = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'];

/** By object, then by kind. */
const DEFINITIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.fromEntries(
  Object.entries(APPLIES_TO).map(([object, appliesTo]) => [
    object,
    Object.fromEntries(
      KINDS.map((kind) => [
        kind,
        pageOf(
          'customFieldConfigurations',
          ROW.definition,
          `, filter: { appliesTo: ${appliesTo}, valueType: ${kind} }`,
        ),
      ]),
    ),
  ]),
);

const ACCOUNT = 'query { account { id name } }';

/** Every text this connector can send as `query`. */
export const JOBBER_DOCUMENTS: ReadonlySet<string> = new Set([
  ...Object.values(PAGES).flatMap((pages) => Object.values(pages) as string[]),
  ...Object.values(REST),
  ...Object.values(DEFINITIONS).flatMap((kinds) => Object.values(kinds)),
  ACCOUNT,
]);

// ---------- the inputs ----------

/** Printable ASCII without space and braces: Jobber's own text, handed back as it came (F29). */
const CURSOR = /^[!-z|~]{1,2048}$/;
const ID = /^[!-z|~]{1,500}$/;
/** RFC 3339 in UTC. */
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?(Z|\+00:00)$/;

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

function firstOf(input: JsonObject): number {
  const value = given(input, 'first');
  const good = typeof value === 'number' && Number.isInteger(value);
  return good && value >= 1 && value <= MAX_FIRST ? value : refuse('invalid_number', 'first');
}

function flagOf(input: JsonObject, name: string): boolean {
  const value = given(input, name) ?? false;
  return typeof value === 'boolean' ? value : refuse('invalid_flag', name);
}

/** `$after`, left out on the first page. */
function afterOf(input: JsonObject): { after?: string } {
  const value = given(input, 'cursor');
  if (value === undefined) return {};
  return typeof value === 'string' && CURSOR.test(value)
    ? { after: value }
    : refuse('invalid_cursor', 'cursor');
}

function idOf(input: JsonObject): string {
  const value = given(input, 'id');
  return typeof value === 'string' && ID.test(value) ? value : refuse('invalid_id', 'id');
}

function sinceOf(input: JsonObject): string | undefined {
  const value = given(input, 'updated_since');
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !TIME.test(value)) {
    return refuse('invalid_time', 'updated_since');
  }
  const time = Date.parse(value);
  // A day or an hour that does not exist parses as nothing, or as another time.
  const same =
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19);
  return same ? value : refuse('invalid_time', 'updated_since');
}

interface Asked {
  query: string;
  variables: JsonObject;
}

function askPage(input: JsonObject): Asked {
  const pages = oneOf(input, 'list', PAGES);
  only(input, ['list', 'first', 'cursor', ...Object.keys(pages)]);
  const variables = { first: firstOf(input), ...afterOf(input) };
  // No list has two of these.
  const since = sinceOf(input);
  if (pages.updated_since !== undefined && since !== undefined) {
    return { query: pages.updated_since, variables: { ...variables, since } };
  }
  if (pages.newest_first !== undefined && flagOf(input, 'newest_first')) {
    return { query: pages.newest_first, variables };
  }
  if (pages.ids_only !== undefined && flagOf(input, 'ids_only')) {
    return { query: pages.ids_only, variables };
  }
  return { query: pages.all, variables };
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** What stands at the end of a path of names, or nothing. */
function at(value: Json, ...path: string[]): Json | undefined {
  let here: Json | undefined = value;
  for (const name of path) {
    here = isObject(here) && Object.hasOwn(here, name) ? here[name] : undefined;
  }
  return here;
}

/** A number of the cost (F19); a missing, negative or odd one is none. */
function costAt(body: Json, ...path: string[]): number | undefined {
  const value = at(body, 'extensions', 'cost', ...path);
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** The words of Jobber's two messages about what the app may not read (F24). */
const HIDDEN = 'hidden due to permissions';

/**
 * The code of an answer that holds errors, else nothing. Such an answer is never rows, whatever
 * stands beside the errors. Their text is looked at here and goes nowhere.
 */
function errorOf(body: JsonObject): SourceErrorCode | undefined {
  const errors = body.errors ?? [];
  if (!Array.isArray(errors)) return 'bad_answer';
  if (errors.length === 0) return undefined;
  const codes = errors.map((error) => at(error, 'extensions', 'code'));
  const has = (code: string) =>
    codes.some((value) => typeof value === 'string' && value.toUpperCase() === code);
  if (has('THROTTLED')) {
    const requested = costAt(body, 'requestedQueryCost');
    const maximum = costAt(body, 'throttleStatus', 'maximumAvailable');
    // Dearer than the whole pool: waiting would never help (F21).
    const never = requested !== undefined && maximum !== undefined && requested > maximum;
    return never ? 'too_large' : 'rate_limited';
  }
  if (has('UNAUTHENTICATED')) return 'signed_out';
  if (has('INTERNAL_SERVER_ERROR')) return 'unavailable';
  const hidden = errors.some((error) => {
    const message = at(error, 'message');
    return typeof message === 'string' && message.toLowerCase().includes(HIDDEN);
  });
  return hidden ? 'not_allowed' : 'refused';
}

const DAY_MS = 86_400_000;

/**
 * How long until the pool holds what this answer had to ask for, which the next page needs too: the
 * requested cost must fit, not the actual one (F19). Given beside the rows, never in their place.
 */
function waitOf(body: Json): { waitMs?: number } {
  const requested = costAt(body, 'requestedQueryCost');
  const left = costAt(body, 'throttleStatus', 'currentlyAvailable');
  const rate = costAt(body, 'throttleStatus', 'restoreRate');
  if (requested === undefined || left === undefined || !rate || left >= requested) return {};
  return { waitMs: Math.min(Math.ceil(((requested - left) * 1_000) / rate), DAY_MS) };
}

/** Another version answered than the one asked for, or this one is about to end (F2). */
function oldOf(body: Json): { old?: true } {
  const version = at(body, 'extensions', 'versioning', 'version') ?? VERSION;
  const warning = at(body, 'extensions', 'versioning', 'warning') ?? '';
  return version !== VERSION || warning !== '' ? { old: true } : {};
}

interface Rows {
  rows: JsonObject[];
  next?: string;
}

/**
 * The rows of a list and its next place; the end is only where Jobber says so. More rows than any
 * request may ask for are no answer to one.
 */
function rowsOf(list: Json | undefined): Rows {
  if (!isObject(list) || !isObject(list.pageInfo)) return odd();
  const { nodes, pageInfo } = list;
  if (!Array.isArray(nodes) || nodes.length > MAX_FIRST || !nodes.every(isObject)) return odd();
  const rows = nodes as JsonObject[];
  if (pageInfo.hasNextPage === false) return { rows };
  const next = pageInfo.endCursor;
  return pageInfo.hasNextPage === true && typeof next === 'string' && CURSOR.test(next)
    ? { rows, next }
    : odd();
}

/** As `rowsOf`, with the sum of the list, without which a lost row could not be noticed. */
function countedOf(list: Json | undefined): Rows & { total: number } {
  const total = at(list ?? null, 'totalCount');
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) return odd();
  return { ...rowsOf(list), total };
}

/** The one member of `data`, by its name in `names`. */
function rootOf<T>(data: JsonObject, names: Readonly<Record<string, T>>): [Json, T] {
  const [entry, ...more] = Object.entries(data);
  if (entry === undefined || more.length > 0 || !Object.hasOwn(names, entry[0])) return odd();
  return [entry[1], names[entry[0]] as T];
}

function pageIn(data: JsonObject): Record<string, Json> {
  const [list, nested] = rootOf(data, NESTED_IN_PAGE);
  const page = countedOf(list);
  if (nested !== null) for (const parent of page.rows) countedOf(parent[nested]);
  return { ...page };
}

/** A parent that is gone is `null` without an error (F28). */
function restIn(data: JsonObject): Record<string, Json> {
  const [parent, nested] = rootOf(data, NESTED_IN_REST);
  if (parent === null) return { rows: [], gone: true };
  return { ...countedOf(at(parent, nested)) };
}

/** With their sum, without which a definition that went or joined between two pages is not seen. */
const fieldsIn = (data: JsonObject): Record<string, Json> => ({
  ...countedOf(data.customFieldConfigurations),
});

/** The longest name of an account. */
const LABEL_CHARS = 500;

/** Which account the sign-in belongs to (V6). */
function accountIn(data: JsonObject): Record<string, Json> {
  const id = at(data, 'account', 'id');
  const label = at(data, 'account', 'name') ?? null;
  if (typeof id !== 'string' || !ID.test(id)) return odd();
  if (label !== null && (typeof label !== 'string' || label.length > LABEL_CHARS)) return odd();
  return { id, label };
}

/**
 * `pick` of the `data` of an answer without errors; `also` of the whole of it. Jobber answers with
 * 200, so any other status is no answer to a question, whatever its body says.
 */
const reading =
  (
    pick: (data: JsonObject) => Record<string, Json>,
    also: (body: JsonObject) => Record<string, Json> = () => ({}),
  ) =>
  (res: EgressResponse): Record<string, Json> =>
    readAnswer(res, (body) => {
      if (res.status !== 200 || !isObject(body)) return odd();
      const error = errorOf(body);
      if (error !== undefined) return { error };
      return isObject(body.data) ? { ...pick(body.data), ...also(body) } : odd();
    });

/** As `reading`; an empty 204 or 304 says so, for the source to tell it from a last page (V2). */
const readingRows =
  (pick: (data: JsonObject) => Record<string, Json>) =>
  (res: EgressResponse): Record<string, Json> =>
    res.body.length === 0 && (res.status === 204 || res.status === 304)
      ? { rows: [], empty: true }
      : reading(pick, (body) => ({ ...oldOf(body), ...waitOf(body) }))(res);

const readAccount = reading(accountIn);

/** The test of a connection looks at the status only, and Jobber answers errors with 200. */
function readAccountOrThrow(res: EgressResponse): Record<string, Json> {
  const answer = readAccount(res);
  if (Object.hasOwn(answer, 'error')) throw new ConnectorInputError('invalid_answer', 'answer');
  return answer;
}

// ---------- the operations ----------

const L = (key: string) => `connectors:jobber.${key}`;

const field = (
  name: string,
  type: ConnectorField['type'],
  more: Partial<ConnectorField> = {},
): ConnectorField => ({ name, type, labelKey: L(`operations.fields.${name}`), ...more });

const LIST = (set: Readonly<Record<string, unknown>>) =>
  field('list', 'choice', { required: true, options: Object.keys(set) });
const FIRST = field('first', 'number', { required: true, max: MAX_FIRST });
const CURSOR_FIELD = field('cursor', 'text', { max: 2048, pattern: CURSOR.source });

/** The only place a request is made: a POST to the one address, whatever the input. */
const operation = (
  key: string,
  input: ConnectorField[],
  ask: (input: JsonObject) => Asked,
  read: ConnectorOperation['read'],
): ConnectorOperation => ({
  key,
  labelKey: L(`operations.${key}.label`),
  input,
  output: [],
  // The imports are the import's alone; `current_account` tests the connection.
  ...(key.startsWith('import_') && { sources: ['import'] as const }),
  build(_conn, values) {
    only(
      values,
      input.map(({ name }) => name),
    );
    const { query, variables } = ask(values);
    return {
      method: 'POST',
      url: `${BASE}/graphql`,
      headers: { ...HEADERS },
      body: JSON.stringify({ query, variables }),
      policy: { ...POLICY },
    };
  },
  read,
});

const askAccount = (): Asked => ({ query: ACCOUNT, variables: {} });

export const jobber = defineConnector({
  key: 'jobber',
  feature: 'intake.jobber',
  nameKey: L('name'),
  hosts: { fixed: [JOBBER_HOST] },
  settings: [],
  // Jobber's own sign-in is the only way in: nobody can paste a token (board order 507).
  secrets: [],
  oauth: {
    flow: 'code',
    authorizeUrl: `${BASE}/oauth/authorize`,
    tokenUrl: `${BASE}/oauth/token`,
    // They are ticked on the app at Jobber, reading only, and not sent (F4).
    scopes: [],
    clientIdEnv: 'OAUTH_JOBBER_CLIENT_ID',
    clientSecretEnv: 'OAUTH_JOBBER_CLIENT_SECRET',
    clientAuth: 'body',
  },
  operations: [
    operation(
      'import_page',
      [
        LIST(PAGES),
        FIRST,
        CURSOR_FIELD,
        field('updated_since', 'text', { max: 35, pattern: TIME.source }),
        field('newest_first', 'boolean'),
        field('ids_only', 'boolean'),
      ],
      askPage,
      readingRows(pageIn),
    ),
    // The lines of one quote, or the notes of one client, a page at a time.
    operation(
      'import_rest',
      [
        LIST(REST),
        field('id', 'text', { required: true, max: 500, pattern: ID.source }),
        FIRST,
        CURSOR_FIELD,
      ],
      (input) => ({
        query: oneOf(input, 'list', REST),
        variables: { id: idOf(input), first: firstOf(input), ...afterOf(input) },
      }),
      readingRows(restIn),
    ),
    operation(
      'import_fields',
      [
        field('object', 'choice', { required: true, options: Object.keys(APPLIES_TO) }),
        field('kind', 'choice', { required: true, options: KINDS }),
        CURSOR_FIELD,
      ],
      (input) => ({
        query: oneOf(input, 'kind', oneOf(input, 'object', DEFINITIONS)),
        variables: { first: FIELDS_FIRST, ...afterOf(input) },
      }),
      readingRows(fieldsIn),
    ),
    // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
    operation('import_account', [], askAccount, readAccount),
    operation('current_account', [], askAccount, readAccountOrThrow),
  ],
  test: {
    operation: 'current_account',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
