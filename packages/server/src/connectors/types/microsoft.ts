// The `microsoft_contacts` connector (docs/design/part-40-sources.md section 4; autobuild/SPEC.md
// Q40.256 and Q40.260): the people, folders and groups of one person's Outlook address book, read
// through Microsoft Graph for the import. It reads and does nothing else: every operation is a GET
// to a path written here, on the one host given here. An input goes in only checked; an address
// the vendor sends (`@odata.nextLink`, `@odata.deltaLink`) is never followed: `placeIn` cuts it to
// its token, which goes out again on our own address.
//
// What the shapes rest on: the vendor notes of part 40, the types of the npm package
// `@microsoft/microsoft-graph-types` 2.43.1 (nothing copied) and, where the report of TIMPVMS01 says
// so, memory. Nothing was checked against Microsoft (Q40.255). Rows are handed on as they come:
// what a member means is the source's to say.
//
// Not confirmed, and what happens if it is wrong.
// Sign-in:
// - The client secret goes in the body: else no sign-in and no refresh succeeds.
// - How long a refresh token lives, and whether a personal account can allow an app that is not
//   verified: `signed_out`, sign in again; such an account may not get through the sign-in.
// - Publisher verification and AADSTS90094: Microsoft's page stops the person; no code can help.
// Requests:
// - `%24select` is taken as `$select`: else every request with a query is `refused`.
// - Two preferences in one header, with a comma: else the page size or the ids that stay the same
//   are not honoured; then a person who moves is gone under one id and new under another.
// - `$select` takes every member of `PEOPLE_SELECT`: else the first delta call is `refused`.
//   `primaryEmailAddress` is not asked for: a main address that is not the first is not told apart.
// - The largest page: fewer rows only make more pages; more than 1,000 are the runner's `bad_answer`.
// - The signs and lengths of ids and tokens: an odd id is `invalid_id`, a link with an odd token
//   `bad_answer`; the read stops.
// Answers:
// - The links name `$skiptoken` and `$deltatoken`, and the lists of folders and groups go on by
//   `$skip` or `$skiptoken`: any other form is `bad_answer`, never a silent end.
// - The status of `syncStateNotFound`: it is handed on as it is; the source reads it (`cursor_expired`).
// - `MailboxNotEnabledForRESTAPI` is a 404: another status gives the general code for it. A person who
//   is gone is a 404 as well, so the source believes none by itself.
// Left to the source, since rows pass here as they are:
// - Whether the top list names the default folder and its subfolders; what `parentFolderId` is there,
//   and whether it has the same form as a folder's id; whether the default folder answers under its
//   own id (a 404 there stops the read); that folder ids stay the same (else `cursor_expired`).
// - Whether `import_person` reaches people of every folder, and what it says of one in Deleted Items;
//   that a move is a removal in one folder and a row in the other: a removal is always looked up.
// - Whether every member asked for is there, `null` when empty (else the person is looked up), and
//   how a birthday without a year, an empty date and an address inside Exchange (`/o=`) come.
// - Groups: personal accounts, error answers, the members of a member. Without them, groups are left
//   out with a notice.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import {
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

export const MICROSOFT_GRAPH_HOST = 'graph.microsoft.com';
const LOGIN_HOST = 'login.microsoftonline.com';
const LOGIN = `https://${LOGIN_HOST}/common/oauth2/v2.0`;
const VERSION = '/v1.0';
const API = `https://${MICROSOFT_GRAPH_HOST}${VERSION}`;

const BEARER = 'Bearer {{secret:oauthAccessToken}}';
/** Ids that stay the same when a person is moved to another folder. */
const IMMUTABLE = 'IdType="ImmutableId"';
/** A page of the source may make three calls, which together may take 12 s. */
const POLICY = { timeoutMs: 4_000, maxResponseBytes: 4_194_304 };

/** Every member the source reads of a person; each request for people sends this text. */
export const PEOPLE_SELECT =
  'id,parentFolderId,displayName,fileAs,givenName,middleName,surname,nickName,initials,title,generation,yomiGivenName,yomiSurname,yomiCompanyName,emailAddresses,mobilePhone,businessPhones,homePhones,businessAddress,homeAddress,otherAddress,companyName,department,jobTitle,officeLocation,profession,businessHomePage,manager,assistantName,spouseName,children,imAddresses,categories,birthday,personalNotes,createdDateTime,lastModifiedDateTime';

const MAX_SIZE = 1_000;
/** The rows of a page of folders or groups. */
const LIST_TOP = 100;
const MAX_SKIP = 1_000_000;
const MAX_TOKEN = 8_192;
const MAX_LINK = 16_384;

// ---------- the inputs ----------

const ID = /^[A-Za-z0-9_=-]{1,500}$/;
/** `!` to `~` without `"`, `<`, `>`, `\`, `^`, the backquote, `{` and `}`: no placeholder fits in. */
const TOKEN = /^[!#-;=?-[\]_a-z|~]{1,8192}$/;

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

function textLike(input: JsonObject, name: string, pattern: RegExp, code: string) {
  const value = given(input, name);
  if (value === undefined) return undefined;
  return typeof value === 'string' && pattern.test(value) ? value : refuse(code, name);
}

const tokenOf = (input: JsonObject, name: string) => textLike(input, name, TOKEN, 'invalid_token');

/** An id that must be given, as one part of a path. */
const idOf = (input: JsonObject, name: string): string =>
  encodeURIComponent(textLike(input, name, ID, 'invalid_id') ?? refuse('invalid_id', name));

/** The path of a folder, or `without` when none is given. */
const folderOr = (input: JsonObject, without: string, below: string): string =>
  given(input, 'folder') === undefined
    ? without
    : `/me/contactFolders/${idOf(input, 'folder')}${below}`;

/** Refuses two places at once: one of them would be left out without a word. */
function onePlace(input: JsonObject, one: string, other: string): void {
  if (given(input, one) !== undefined && given(input, other) !== undefined) {
    refuse('two_places', other);
  }
}

// ---------- the answers ----------

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const NEXT = '@odata.nextLink';
const DELTA = '@odata.deltaLink';
const PLACES: readonly string[] = ['$skiptoken', '$deltatoken', '$skip'];

/**
 * Cuts an address of the vendor to the one place it names, which must be one of `allowed`; anything
 * else throws. Only the version is compared of the path, which may be written in more than one way.
 */
function placeIn(link: Json, allowed: readonly string[]): string | number {
  if (typeof link !== 'string' || link.length > MAX_LINK) return odd();
  // The host as written: the parser drops port 443 and an empty user name.
  const host = /^https:\/\/([^/?#]*)/i.exec(link)?.[1]?.toLowerCase();
  // The path as parsed: `/v1.0/../beta/` is not below `/v1.0/`.
  const { hostname, pathname } = new URL(link);
  if (host !== MICROSOFT_GRAPH_HOST || hostname !== host) return odd();
  if (!pathname.startsWith(`${VERSION}/`)) return odd();
  const query = /^[^?#]*\?([^#]*)/.exec(link)?.[1] ?? '';
  // Not `URLSearchParams`, which reads a `+` as a space.
  const places = query.split('&').flatMap((part) => {
    const [written = ''] = part.split('=', 1);
    const name = decodeURIComponent(written).toLowerCase();
    return PLACES.includes(name) ? [{ name, raw: part.slice(written.length + 1) }] : [];
  });
  const [place, ...more] = places;
  if (place === undefined || more.length > 0 || !allowed.includes(place.name)) return odd();
  const value = decodeURIComponent(place.raw);
  if (place.name !== '$skip') return TOKEN.test(value) ? value : odd();
  return /^\d{1,7}$/.test(value) && Number(value) <= MAX_SKIP ? Number(value) : odd();
}

type Pick = (body: JsonObject) => Record<string, Json>;

/** One thing: an empty answer is none. */
const reading =
  (pick: Pick) =>
  (res: EgressResponse): Record<string, Json> =>
    readAnswer(res, (value) => (isObject(value) ? pick(value) : odd()));

/**
 * A list: an empty 204 or 304 is no rows and says so in `empty`, since only the source knows
 * whether the list may end there. A body that says `null` is no such answer.
 */
const readingRows =
  (pick: Pick) =>
  (res: EgressResponse): Record<string, Json> =>
    res.body.length === 0 ? readAnswer(res, () => ({ rows: [], empty: true })) : reading(pick)(res);

function rowsOf(body: JsonObject): JsonObject[] {
  const { value } = body;
  return Array.isArray(value) && value.every(isObject) ? (value as JsonObject[]) : odd();
}

/** A page of changes names the next page or, at the end, the place of the next round. */
function deltaPage(body: JsonObject): Record<string, Json> {
  const rows = rowsOf(body);
  const { [NEXT]: next, [DELTA]: delta } = body;
  if (next !== undefined && delta === undefined) {
    return { rows, next: placeIn(next, ['$skiptoken']) };
  }
  if (delta !== undefined && next === undefined) {
    return { rows, delta: placeIn(delta, ['$deltatoken']) };
  }
  return odd();
}

/** A page of a list, which is at its end without a next link. */
function listPage(body: JsonObject): Record<string, Json> {
  const rows = rowsOf(body);
  const next = body[NEXT];
  return next === undefined ? { rows } : { rows, next: placeIn(next, ['$skip', '$skiptoken']) };
}

const textOrNull = (value: Json | undefined): Json => (typeof value === 'string' ? value : null);

/** Whose address book it is, and nothing else of the person. */
const accountOf: Pick = (body) => ({
  id: textOrNull(body.id),
  displayName: textOrNull(body.displayName),
  mail: textOrNull(body.mail),
  userPrincipalName: textOrNull(body.userPrincipalName),
});

// ---------- the operations ----------

const L = (key: string) => `connectors:microsoft_contacts.${key}`;
const labelOf = (field: string) => L(`operations.fields.${field}`);

const text = (name: string, pattern: RegExp, max: number, required = false): ConnectorField => ({
  name,
  type: 'text',
  labelKey: labelOf(name),
  required,
  max,
  pattern: pattern.source,
});
const id = (name: string, required = true) => text(name, ID, 500, required);
const number = (name: string, max: number, required = false): ConnectorField => ({
  name,
  type: 'number',
  labelKey: labelOf(name),
  required,
  max,
});
const SKIP_TOKEN = text('skip_token', TOKEN, MAX_TOKEN);

interface Target {
  path: string;
  query: Record<string, string | number | undefined>;
  /** The rows of a page, asked for in a header where the query takes no `$top`. */
  size?: number;
}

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
  // The imports are the import's alone, and `current_user` is the test's: it gives the name and the
  // addresses of the person who signed in, which are for no step of a workflow either.
  sources: key.startsWith('import_') ? ['import'] : ['test'],
  build(_conn, values) {
    only(
      values,
      input.map((field) => field.name),
    );
    const { path, query, size } = target(values);
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) params.set(name, String(value));
    }
    return {
      method: 'GET',
      url: `${API}${path}?${params}`,
      headers: {
        authorization: BEARER,
        prefer: size === undefined ? IMMUTABLE : `${IMMUTABLE}, odata.maxpagesize=${size}`,
      },
      policy: { ...POLICY },
    };
  },
  read,
});

/** A list of folders or groups, which goes on by a number or by a token. */
function listTarget(input: JsonObject, path: string, select: string): Target {
  onePlace(input, 'skip', 'skip_token');
  return {
    path,
    query: {
      $select: select,
      $top: LIST_TOP,
      $skip: given(input, 'skip') === undefined ? undefined : whole(input, 'skip', 0, MAX_SKIP),
      $skiptoken: tokenOf(input, 'skip_token'),
    },
  };
}

const account = (key: string) =>
  get(
    key,
    [],
    () => ({ path: '/me', query: { $select: 'id,displayName,mail,userPrincipalName' } }),
    reading(accountOf),
  );

const operations: ConnectorOperation[] = [
  // One person of the default folder: the only way to that folder's id.
  get(
    'import_home',
    [],
    () => ({ path: '/me/contacts', query: { $select: 'id,parentFolderId', $top: 1 } }),
    readingRows((body) => {
      const { rows } = listPage(body);
      return { rows: rows as Json };
    }),
  ),
  // The token holds the `$select` of the first call, so it goes out alone. Nothing says that delta
  // takes `$filter`, `$orderby` or `$top`: none is sent.
  get(
    'import_page',
    [
      id('folder', false),
      number('size', MAX_SIZE, true),
      SKIP_TOKEN,
      text('delta_token', TOKEN, MAX_TOKEN),
    ],
    (input) => {
      onePlace(input, 'skip_token', 'delta_token');
      const skip = tokenOf(input, 'skip_token');
      const delta = tokenOf(input, 'delta_token');
      return {
        path: folderOr(input, '/me/contacts/delta', '/contacts/delta'),
        query: {
          $select: skip === undefined && delta === undefined ? PEOPLE_SELECT : undefined,
          $skiptoken: skip,
          $deltatoken: delta,
        },
        size: whole(input, 'size', 1, MAX_SIZE),
      };
    },
    readingRows(deltaPage),
  ),
  get(
    'import_person',
    [id('person')],
    (input) => ({
      path: `/me/contacts/${idOf(input, 'person')}`,
      query: { $select: PEOPLE_SELECT },
    }),
    reading((person) => ({ person })),
  ),
  get(
    'import_folders',
    [id('folder', false), number('skip', MAX_SKIP), SKIP_TOKEN],
    (input) =>
      listTarget(
        input,
        folderOr(input, '/me/contactFolders', '/childFolders'),
        'id,parentFolderId',
      ),
    readingRows(listPage),
  ),
  get(
    'import_folder',
    [id('folder')],
    (input) => ({
      path: `/me/contactFolders/${idOf(input, 'folder')}`,
      query: { $select: 'id,displayName,parentFolderId' },
    }),
    reading((folder) => ({ folder })),
  ),
  get(
    'import_groups',
    [number('skip', MAX_SKIP), SKIP_TOKEN],
    (input) => listTarget(input, '/me/distributionLists', 'id'),
    readingRows(listPage),
  ),
  get(
    'import_group',
    [id('group')],
    (input) => ({
      path: `/me/distributionLists/${idOf(input, 'group')}`,
      query: { $expand: 'members' },
    }),
    reading((group) => ({ group })),
  ),
  // The same call twice: a source may use `import_*` only, and the test of a connection is not one.
  account('import_account'),
  account('current_user'),
];

export const microsoftContacts = defineConnector({
  key: 'microsoft_contacts',
  feature: 'intake.microsoft_contacts',
  nameKey: L('name'),
  hosts: { fixed: [MICROSOFT_GRAPH_HOST, LOGIN_HOST] },
  settings: [],
  secrets: [],
  operations,
  test: {
    operation: 'current_user',
    input: {},
    // An empty 204 names no account.
    ok: (status) => status === 200,
  },
  oauth: {
    flow: 'code',
    authorizeUrl: `${LOGIN}/authorize`,
    tokenUrl: `${LOGIN}/token`,
    scopes: ['Contacts.Read', 'User.Read', 'offline_access'],
    clientIdEnv: 'OAUTH_MICROSOFT_CLIENT_ID',
    clientSecretEnv: 'OAUTH_MICROSOFT_CLIENT_SECRET',
    // The person picks the account, also when the browser is signed in to another one.
    extraParams: { prompt: 'select_account' },
    clientAuth: 'body',
  },
});
