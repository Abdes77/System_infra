// The contract of the website chat's routes as cases that run against any server: the fake
// (test/contract.test.ts) and the real routes
// (packages/server/test/inbox/widget/client-contract.test.ts). A case reaches its server only
// through the `ContractTarget` it is given. A broken expectation throws a plain Error. No wording
// is checked but the refusal's code. Every session comes from an address of its own, unless its
// case says otherwise, and no case waits or counts on moving the two rate counters.

import type { FileFacts } from '../files.ts';
import {
  EMAIL_MAX,
  FILE_NAME_MAX,
  LIST_LIMIT,
  MAX_FILE_BYTES,
  MESSAGES_PATH,
  MESSAGES_PER_MINUTE,
  NAME_MAX,
  NEW_SESSIONS_PER_HOUR,
  PHONE_MAX,
  PHONE_MIN,
  SESSION_PATH,
  SESSION_PATH_CALLS_PER_MINUTE,
  TEXT_MAX,
  TOKEN_MAX_LENGTH,
  TOKEN_TTL_MS,
  UNFINISHED_FILES_MAX,
  UPLOAD_TTL_MS,
  VISIBLE_AUTHORS,
} from '../wire.ts';
import type { Handle } from './browser-fetch.ts';

export interface ContractTarget {
  handle: Handle;
  /** The origin of the API. */
  base: string;
  key: string;
  /** Two origins the widget is allowed on, and one it is not. */
  site: string;
  otherSite: string;
  strangerSite: string;
  /** Moves the clock of tokens and sessions on; on the real server not that of the 429 counters. */
  advance(ms: number): void;
  /** The visitor's message becomes visible. */
  store(messageId: string): Promise<void>;
  /** A reply in the conversation of this message; a `queued` one is visible after `settle`. */
  reply(
    messageId: string,
    text: string,
    author: 'member' | 'ai',
    state: 'sent' | 'queued',
  ): Promise<{ id: string; settle(): Promise<void> }>;
  /** Counts sent messages without sending them. */
  fillMessages(token: string, count: number): Promise<void>;
  /** Closes the conversation that holds this message. */
  closeConversation(messageId: string): Promise<void>;
  /** How many sessions the server has made so far. */
  sessions(): Promise<number>;
  /** False: the company's chat takes nobody for now. True: it does again. */
  setOpen(open: boolean): Promise<void>;
}

export interface ContractCase {
  id: string;
  title: string;
  run(t: ContractTarget): Promise<void>;
}

export interface Sample {
  value: string;
  ok: boolean;
}

const good = (...values: string[]): Sample[] => values.map((value) => ({ value, ok: true }));
const bad = (...values: string[]): Sample[] => values.map((value) => ({ value, ok: false }));

const longEmail = (length: number) => `${'a'.repeat(length - '@example.com'.length)}@example.com`;

/** Both sides of every bound of a text and of the start form. Lengths are code points. */
export const INPUT_SAMPLES: {
  text: Sample[];
  name: Sample[];
  email: Sample[];
  phone: Sample[];
} = {
  text: [
    ...good(
      'a',
      'a'.repeat(TEXT_MAX),
      ` ${'a'.repeat(TEXT_MAX)}\n`,
      '😀'.repeat(TEXT_MAX),
      `${'😀'.repeat(TEXT_MAX / 2)}a`,
      'e\u0301'.repeat(TEXT_MAX / 2),
      'two\nlines\twith a tab',
      'a\u0007b',
      '  padded  ',
    ),
    ...bad(
      '',
      '   ',
      ' \t\n ',
      'a'.repeat(TEXT_MAX + 1),
      '😀'.repeat(TEXT_MAX + 1),
      `${'e\u0301'.repeat(TEXT_MAX / 2)}a`,
      'a\u0000b',
      'a\ud800',
      '\udc00a',
    ),
  ],
  name: [
    ...good(
      'A',
      'a'.repeat(NAME_MAX),
      ` ${'a'.repeat(NAME_MAX)} `,
      '😀'.repeat(NAME_MAX),
      'Ada\tLovelace',
      'Ada\n  Lovelace',
      "Zoë O'Brien-Łukasz 😀",
    ),
    ...bad(
      '',
      '   ',
      'a'.repeat(NAME_MAX + 1),
      '😀'.repeat(NAME_MAX + 1),
      'a\u0000b',
      'a\ud800',
      'a\u0007b',
      'a\u007fb',
    ),
  ],
  email: [
    ...good(
      'a@b.co',
      'first.last@example.com',
      "o'hara+tag_1@sub.ex-ample.org",
      ' Ada@EXAMPLE.ORG ',
      longEmail(EMAIL_MAX),
    ),
    ...bad(
      '',
      '   ',
      longEmail(EMAIL_MAX + 1),
      '.a@example.com',
      'a.@example.com',
      'a..b@example.com',
      '"a"@example.com',
      'a@example',
      'a@example.c',
      'a@-example.com',
      'a@example..com',
      'a@exam_ple.com',
      'a@@example.com',
      'a b@example.com',
      'a\u0000@example.com',
      'a\ud800@example.com',
    ),
  ],
  phone: [
    ...good('1'.repeat(PHONE_MIN), '1'.repeat(PHONE_MAX), '+32 (0)470.12-34', ' 12345 '),
    ...bad(
      '',
      '     ',
      '1'.repeat(PHONE_MIN - 1),
      '1'.repeat(PHONE_MAX + 1),
      '12345a',
      '++12345',
      '12+345',
      '123\t45',
      '12345\u0000',
      '12345\ud800',
    ),
  ],
};

export interface FileSample extends FileFacts {
  /** What is wrong with it; absent when it is taken. */
  problem?: 'type' | 'size' | 'empty' | 'name';
}

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SLIDES = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const TEXT = 'application/vnd.oasis.opendocument.text';
const TABLE = 'application/vnd.oasis.opendocument.spreadsheet';

const goodFile = (name: string, type: string, size = 10): FileSample => ({ name, type, size });
const badFile = (
  problem: FileSample['problem'] & string,
  name: string,
  type: string,
  size = 10,
): FileSample => ({ name, type, size, problem });

/**
 * Files as a page may offer them, each with a type: every type with each of its extensions, and both
 * sides of every bound.
 */
export const FILE_SAMPLES: readonly FileSample[] = [
  goodFile('a.pdf', 'application/pdf'),
  goodFile('a.png', 'image/png'),
  goodFile('a.jpg', 'image/jpeg'),
  goodFile('a.jpeg', 'image/jpeg'),
  goodFile('a.gif', 'image/gif'),
  goodFile('a.webp', 'image/webp'),
  goodFile('a.txt', 'text/plain'),
  goodFile('a.text', 'text/plain'),
  goodFile('a.log', 'text/plain'),
  goodFile('a.md', 'text/plain'),
  goodFile('a.csv', 'text/csv'),
  goodFile('a.docx', WORD),
  goodFile('a.xlsx', SHEET),
  goodFile('a.pptx', SLIDES),
  goodFile('a.odt', TEXT),
  goodFile('a.ods', TABLE),
  goodFile('a.zip', 'application/zip'),
  // The type and the extension are read without regard to case, the type without its parameters.
  goodFile('A.PDF', 'Application/PDF'),
  goodFile('a.csv', 'text/csv; charset=utf-8'),
  goodFile('a.csv', ' text/csv ;a=b;c=d'),
  // Only the last extension and the last part of a path count, without what the server drops.
  goodFile('a.exe.pdf', 'application/pdf'),
  goodFile('C:\\files\\a b.pdf', 'application/pdf'),
  goodFile('files/a.pdf', 'application/pdf'),
  goodFile('  a.pdf . ', 'application/pdf'),
  goodFile('...a.pdf', 'application/pdf'),
  goodFile('a.p\u202edf', 'application/pdf'),
  goodFile('a.p\u0000\u009fdf', 'application/pdf'),
  goodFile('\u00e9\u{1f600}.pdf', 'application/pdf'),
  goodFile(`${'a'.repeat(300)}.pdf`, 'application/pdf'),
  goodFile(`${'a'.repeat(FILE_NAME_MAX - 4)}.pdf`, 'application/pdf'),
  goodFile(`${'\u{1f600}'.repeat(FILE_NAME_MAX - 4)}.pdf`, 'application/pdf'),
  goodFile('a.pdf', 'application/pdf', 1),
  goodFile('a.pdf', 'application/pdf', MAX_FILE_BYTES),
  badFile('name', '', 'application/pdf'),
  badFile('name', `${'a'.repeat(FILE_NAME_MAX - 3)}.pdf`, 'application/pdf'),
  badFile('name', ' .. ', 'application/pdf'),
  badFile('name', 'a.pdf/', 'application/pdf'),
  badFile('type', 'a.pdf', 'image/png'),
  badFile('type', 'a.png', 'application/pdf'),
  badFile('type', 'a.csv', 'text/plain'),
  badFile('type', 'a.jpg.exe', 'image/jpeg'),
  badFile('type', 'a.exe', 'application/x-msdownload'),
  badFile('type', 'a.svg', 'image/svg+xml'),
  badFile('type', 'a.html', 'text/html'),
  badFile('type', 'a.zip', 'application/x-zip-compressed'),
  badFile('type', 'a.pdf', 'constructor'),
  badFile('type', 'a.pdf', ' '),
  badFile('type', 'a.pdf', ';application/pdf'),
  badFile('type', 'a', 'application/pdf'),
  badFile('type', 'pdf', 'application/pdf'),
  badFile('type', '.pdf', 'application/pdf'),
  badFile('type', 'a.pdf\u0301', 'application/pdf'),
  badFile('type', 'a.', 'application/pdf'),
  badFile('type', 'a.pdf/b', 'application/pdf'),
  badFile('empty', 'a.pdf', 'application/pdf', 0),
  badFile('size', 'a.pdf', 'application/pdf', MAX_FILE_BYTES + 1),
  badFile('size', 'a.pdf', 'application/pdf', -1),
  badFile('size', 'a.pdf', 'application/pdf', 1.5),
];

// ---- expectations ----

function fail(expected: string, seen: unknown): never {
  throw new Error(`expected ${expected}, saw ${JSON.stringify(seen) ?? String(seen)}`);
}

function check(holds: boolean, expected: string, seen: unknown): void {
  if (!holds) fail(expected, seen);
}

function equal(seen: unknown, expected: unknown, what: string): void {
  const a = JSON.stringify(seen);
  const b = JSON.stringify(expected);
  if (a !== b) fail(`${what} to be ${b}`, seen);
}

const keysOf = (value: unknown): string[] =>
  typeof value === 'object' && value !== null ? Object.keys(value).sort() : [];

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isInstant = (value: unknown): value is string => typeof value === 'string' && ISO.test(value);

const commaList = (value: string | null) =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '')
    .sort();

/** The headers of an answer the page of `origin` can read. */
function readable(response: Response, origin: string): void {
  const h = response.headers;
  equal(h.get('access-control-allow-origin'), origin, 'access-control-allow-origin');
  check(commaList(h.get('vary')).includes('origin'), 'vary to name Origin', h.get('vary'));
  equal(h.get('cache-control'), 'no-store', 'cache-control');
  equal(h.get('access-control-allow-credentials'), null, 'access-control-allow-credentials');
  equal(h.get('set-cookie'), null, 'set-cookie');
}

function noCors(response: Response): void {
  const cors = [...response.headers.keys()].filter((name) => name.startsWith('access-control-'));
  equal(cors, [], 'the CORS headers of an answer a page must not read');
}

/** The one refusal; answers its body. */
async function refused(response: Response, what: string): Promise<string> {
  equal(response.status, 401, `the status of ${what}`);
  noCors(response);
  const body = await response.text();
  let code: unknown;
  try {
    code = (JSON.parse(body) as { json?: { code?: unknown } }).json?.code;
  } catch {
    fail(`a JSON body for ${what}`, body);
  }
  equal(code, 'UNAUTHENTICATED', `the code of ${what}`);
  return body;
}

/** A chat that takes nobody for now: readable, so that the page can say so. */
async function shut(response: Response, origin: string, what: string): Promise<void> {
  equal(response.status, 403, `the status of ${what}`);
  readable(response, origin);
  const body = (await response.json()) as { json?: { code?: unknown } };
  equal(body.json?.code, 'FORBIDDEN', `the code of ${what}`);
}

/** The service's own `429`: readable, with a wait in whole seconds from 1 to `max`. */
async function serviceLimit(response: Response, origin: string, max: number): Promise<void> {
  equal(response.status, 429, 'the status over the limit');
  readable(response, origin);
  const exposed = commaList(response.headers.get('access-control-expose-headers'));
  check(exposed.includes('retry-after'), 'retry-after to be exposed', exposed);
  const wait = response.headers.get('retry-after');
  check(
    wait !== null && /^\d+$/.test(wait) && Number(wait) >= 1 && Number(wait) <= max,
    `retry-after from 1 to ${max} seconds`,
    wait,
  );
  await response.text();
}

async function ok(response: Response, origin: string, what: string): Promise<unknown> {
  equal(response.status, 200, `the status of ${what}`);
  readable(response, origin);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return fail(`a JSON body for ${what}`, text.slice(0, 200));
  }
}

// ---- calls ----

const usedAddresses = new Set<string>();

function newAddress(): string {
  for (;;) {
    const address = `10.${[...crypto.getRandomValues(new Uint8Array(3))].join('.')}`;
    if (usedAddresses.has(address)) continue;
    usedAddresses.add(address);
    return address;
  }
}

interface Call {
  method?: 'GET' | 'POST' | 'OPTIONS';
  path?: string;
  /** null sends no `Origin`. */
  origin?: string | null;
  /** null sends no `x-forwarded-for`; absent, it is a new address. */
  address?: string | null;
  contentType?: string;
  token?: string;
  authorization?: string;
  body?: unknown;
  raw?: string;
}

function send(t: ContractTarget, call: Call): Promise<Response> {
  const { method = 'POST', path = SESSION_PATH, origin = t.site } = call;
  const headers: Record<string, string> = {};
  if (call.address !== null) headers['x-forwarded-for'] = call.address ?? newAddress();
  if (origin !== null) headers.origin = origin;
  if (call.token !== undefined) headers.authorization = `Bearer ${call.token}`;
  if (call.authorization !== undefined) headers.authorization = call.authorization;
  if (method === 'OPTIONS') {
    headers['access-control-request-method'] = 'POST';
    headers['access-control-request-headers'] = 'authorization,content-type';
  }
  const body = call.raw ?? (call.body === undefined ? undefined : JSON.stringify(call.body));
  if (body !== undefined) headers['content-type'] = call.contentType ?? 'application/json';
  return t.handle(
    new Request(`${t.base}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    }),
  );
}

interface Session {
  token: string;
  greeting: string;
  expiresAt: string;
  resumed: boolean;
}

async function session(
  t: ContractTarget,
  extra: Record<string, unknown> = {},
  call: Call = {},
): Promise<Session> {
  const origin = call.origin ?? t.site;
  const response = await send(t, { ...call, body: { key: t.key, ...extra } });
  const body = (await ok(response, origin, 'the session call')) as Session;
  equal(keysOf(body), ['expiresAt', 'greeting', 'resumed', 'token'], 'the members of a session');
  check(
    typeof body.token === 'string' &&
      body.token.length <= TOKEN_MAX_LENGTH &&
      /^[A-Za-z0-9._-]+$/.test(body.token),
    'a token the bearer rule reads',
    body.token,
  );
  check(typeof body.greeting === 'string', 'the greeting to be text', body.greeting);
  check(isInstant(body.expiresAt), 'expiresAt to be an ISO instant', body.expiresAt);
  check(typeof body.resumed === 'boolean', 'resumed to be a boolean', body.resumed);
  return body;
}

const sendText = (t: ContractTarget, token: string, text: string) =>
  send(t, { path: MESSAGES_PATH, token, body: { text } });

async function post(t: ContractTarget, token: string, text: string): Promise<string> {
  const body = (await ok(await sendText(t, token, text), t.site, 'a message')) as {
    messageId: string;
  };
  equal(keysOf(body), ['messageId'], 'the members of a sent message');
  check(UUID.test(body.messageId), 'messageId to be a UUID', body.messageId);
  return body.messageId;
}

/** A message the visitor sent and the server stored. */
async function stored(t: ContractTarget, token: string, text: string): Promise<string> {
  const id = await post(t, token, text);
  await t.store(id);
  return id;
}

interface Item {
  id: string;
  author: string;
  body: string;
  at: string;
}

interface Page {
  items: Item[];
  cursor: string;
  ids: string[];
}

const listPath = (query: string) => `${MESSAGES_PATH}${query}`;

async function listQuery(t: ContractTarget, token: string, query: string): Promise<Page> {
  const response = await send(t, { method: 'GET', path: listPath(query), token });
  const body = (await ok(response, t.site, 'the list')) as Page;
  equal(keysOf(body), ['cursor', 'items'], 'the members of the list');
  check(Array.isArray(body.items), 'items to be a list', body.items);
  check(typeof body.cursor === 'string', 'the cursor to be text', body.cursor);
  check(body.items.length <= LIST_LIMIT, `at most ${LIST_LIMIT} items`, body.items.length);
  for (const item of body.items) {
    equal(keysOf(item), ['at', 'author', 'body', 'id'], 'the members of an item');
    check(VISIBLE_AUTHORS.includes(item.author as never), 'a visible author', item.author);
    check(typeof item.body === 'string', 'the body to be text', item.body);
    check(isInstant(item.at), 'at to be an ISO instant', item.at);
    check(typeof item.id === 'string' && item.id !== '', 'an item id', item.id);
  }
  return { items: body.items, cursor: body.cursor, ids: body.items.map((item) => item.id) };
}

const list = (t: ContractTarget, token: string, cursor?: string) =>
  listQuery(t, token, cursor === undefined ? '' : `?${new URLSearchParams({ after: cursor })}`);

async function deadToken(t: ContractTarget, token: string, origin = t.site): Promise<void> {
  await refused(
    await send(t, { method: 'GET', path: MESSAGES_PATH, token, origin }),
    'a list with a dead token',
  );
  await refused(
    await send(t, { path: MESSAGES_PATH, token, origin, body: { text: 'hi' } }),
    'a message with a dead token',
  );
}

// How far the cases moved each target's clock, to know the server's time.
const advanced = new WeakMap<ContractTarget['advance'], number>();

function advance(t: ContractTarget, ms: number): void {
  advanced.set(t.advance, (advanced.get(t.advance) ?? 0) + ms);
  t.advance(ms);
}

/**
 * `expiresAt` is a token's life after the server's now. The server's clock is the real one, either
 * moved by the target alone (then the cases know how far) or moving this process's `Date` too.
 */
function lifeFromNow(t: ContractTarget, expiresAt: string): void {
  const tolerance = 5 * 60_000;
  const issued = Date.parse(expiresAt) - TOKEN_TTL_MS;
  const near = [Date.now(), Date.now() + (advanced.get(t.advance) ?? 0)];
  check(
    near.some((now) => Math.abs(issued - now) <= tolerance),
    'expiresAt 24 hours after now',
    expiresAt,
  );
}

/** Runs a check that a fixed window turning over in the middle could spoil, at most twice. */
async function twice(run: () => Promise<boolean>, expected: string): Promise<void> {
  if (await run()) return;
  if (await run()) return;
  fail(expected, 'it twice in a row did not happen');
}

// ---- the cases ----

async function startCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  equal(s.resumed, false, 'resumed of a new session');
  lifeFromNow(t, s.expiresAt);
  // The body is read as JSON whatever `content-type` says.
  const { token } = await session(t, {}, { contentType: 'text/plain' });
  const message = { path: MESSAGES_PATH, token, body: { text: 'hi' }, contentType: 'text/plain' };
  await ok(await send(t, message), t.site, 'a message sent as text/plain');
}

async function resumeCase(t: ContractTarget): Promise<void> {
  const first = await session(t);
  const id = await stored(t, first.token, 'before the resume');
  advance(t, 60 * 60_000);
  const second = await session(t, {
    token: first.token,
    name: 'Ada',
    email: 'ada@example.org',
    phone: '+32 470 12 34 56',
  });
  equal(second.resumed, true, 'resumed');
  check(second.token !== first.token, 'a new token', 'the same token');
  const moved = Date.parse(second.expiresAt) - Date.parse(first.expiresAt);
  check(moved >= 59 * 60_000 && moved <= 65 * 60_000, 'the end to move on by the hour', moved);
  lifeFromNow(t, second.expiresAt);
  equal((await list(t, second.token)).ids, [id], 'the conversation after the resume');
  equal((await list(t, first.token)).ids, [id], 'the list with the older token');
  // Each token to its own end: five minutes past the first one's, the second still works.
  advance(t, TOKEN_TTL_MS - 55 * 60_000);
  await deadToken(t, first.token);
  equal((await list(t, second.token)).ids, [id], 'the list after the end of the older token');
}

async function expiryCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  await stored(t, s.token, 'on the first day');
  advance(t, TOKEN_TTL_MS - 10 * 60_000);
  await list(t, s.token);
  await post(t, s.token, 'ten minutes before the end');
  advance(t, 11 * 60_000);
  await deadToken(t, s.token);
  const next = await session(t, { token: s.token });
  equal(next.resumed, false, 'resumed after the end');
  equal((await list(t, next.token)).items, [], 'the list of the new session');
}

async function forgedCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  await stored(t, s.token, 'mine');
  const at = s.token.indexOf('.') + 1;
  const tampered = `${s.token.slice(0, at)}${s.token[at] === 'A' ? 'B' : 'A'}${s.token.slice(at + 1)}`;
  for (const token of ['Zm9yZ2Vk.Zm9yZ2Vk', tampered]) {
    await deadToken(t, token);
    const next = await session(t, { token });
    equal(next.resumed, false, 'resumed with a forged token');
    equal((await list(t, next.token)).items, [], 'the list after a forged token');
  }
  // An offered token need not even look like one, only its length counts.
  for (const token of ['not a token', '😀'.repeat(TOKEN_MAX_LENGTH)]) {
    equal((await session(t, { token })).resumed, false, 'resumed with what is no token');
  }
  await deadToken(t, s.token, t.otherSite);
  const elsewhere = await session(t, { token: s.token }, { origin: t.otherSite });
  equal(elsewhere.resumed, false, "resumed with another site's token");
  const response = await send(t, {
    method: 'GET',
    path: MESSAGES_PATH,
    token: elsewhere.token,
    origin: t.otherSite,
  });
  const page = (await ok(response, t.otherSite, 'the list on the other site')) as Page;
  equal(page.items, [], 'the list on the other site');
  equal((await list(t, s.token)).items.length, 1, 'the own session afterwards');
}

async function refusalCase(t: ContractTarget): Promise<void> {
  const expired = await session(t);
  advance(t, TOKEN_TTL_MS + 60_000);
  const s = await session(t);
  const unknownKey = `wpk_${t.key.endsWith('0') ? '1'.repeat(24) : '0'.repeat(24)}`;
  const start = { key: t.key };
  const get = { method: 'GET' as const, path: MESSAGES_PATH, token: s.token };
  const message = { path: MESSAGES_PATH, token: s.token, body: { text: 'hi' } };
  const calls: [string, Call][] = [
    ['an unknown key', { body: { key: unknownKey } }],
    ['a key of the wrong shape', { body: { key: 'wpk_short' } }],
    ['no key', { body: {} }],
    ['another member', { body: { ...start, extra: 1 } }],
    ['a body that is no JSON', { raw: '{' }],
    ['a body that is no object', { body: [start] }],
    ['a start with a name that does not fit', { body: { ...start, name: '' } }],
    ['a start with an empty token', { body: { ...start, token: '' } }],
    [
      'a start with a token that is too long',
      { body: { ...start, token: 'a'.repeat(TOKEN_MAX_LENGTH + 1) } },
    ],
    ['a start with a token that is no text', { body: { ...start, token: 5 } }],
    ['a start from a stranger site', { body: start, origin: t.strangerSite }],
    ['a start without an origin', { body: start, origin: null }],
    ['a start from the origin null', { body: start, origin: 'null' }],
    ['a list without a bearer', { method: 'GET', path: MESSAGES_PATH }],
    ['a list with another scheme', { ...get, authorization: `Basic ${s.token}` }],
    ['a list with a forged token', { ...get, token: 'a.b' }],
    ['a list with an expired token', { ...get, token: expired.token }],
    ['a list with a foreign parameter', { ...get, path: listPath('?other=1') }],
    ['a list from a stranger site', { ...get, origin: t.strangerSite }],
    ['a list from another allowed site', { ...get, origin: t.otherSite }],
    ['a list without an origin', { ...get, origin: null }],
    ['a list from the origin null', { ...get, origin: 'null' }],
    ['a message without a bearer', { path: MESSAGES_PATH, body: { text: 'hi' } }],
    ['a message from a stranger site', { ...message, origin: t.strangerSite }],
    ['a message from another allowed site', { ...message, origin: t.otherSite }],
    ['a message with an expired token', { ...message, token: expired.token }],
    ['a message without an origin', { ...message, origin: null }],
    ['a message from the origin null', { ...message, origin: 'null' }],
    ['an empty text', { ...message, body: { text: '' } }],
    ['a text that is no text', { ...message, body: { text: 5 } }],
    ['a message with another member', { ...message, body: { text: 'hi', extra: 1 } }],
    ['a message body that is no JSON', { path: MESSAGES_PATH, token: s.token, raw: 'hi' }],
  ];
  const bodies = new Set<string>();
  for (const [what, call] of calls) bodies.add(await refused(await send(t, call), what));
  equal(bodies.size, 1, 'the number of different refusal bodies');
  await list(t, s.token);
}

async function textCase(t: ContractTarget): Promise<void> {
  let token = '';
  for (const [index, { value, ok: fits }] of INPUT_SAMPLES.text.entries()) {
    if (index % 25 === 0) token = (await session(t)).token;
    if (fits) await post(t, token, value);
    else await refused(await sendText(t, token, value), `the text sample ${index}`);
  }
}

async function profileCase(t: ContractTarget): Promise<void> {
  for (const field of ['name', 'email', 'phone'] as const) {
    for (const [index, { value, ok: fits }] of INPUT_SAMPLES[field].entries()) {
      if (fits) {
        const s = await session(t, { [field]: value });
        equal(s.resumed, false, 'resumed of a new session');
      } else {
        const response = await send(t, { body: { key: t.key, [field]: value } });
        await refused(response, `the ${field} sample ${index}`);
      }
    }
  }
  // A name is measured as it was sent, before its spaces are joined.
  const spaced = (length: number) => `a${' '.repeat(length - 2)}b`;
  await session(t, { name: spaced(NAME_MAX) });
  const response = await send(t, { body: { key: t.key, name: spaced(NAME_MAX + 1) } });
  await refused(response, 'a name too long by its spaces');
}

async function storedCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const id = await post(t, s.token, 'a question');
  equal((await list(t, s.token)).items, [], 'the list before the message is stored');
  await t.store(id);
  const page = await list(t, s.token);
  equal(
    page.items.map(({ id: itemId, author, body }) => ({ id: itemId, author, body })),
    [{ id, author: 'customer', body: 'a question' }],
    'the list',
  );
  // Only trimmed: the client knows its own words again by comparing them.
  const texts = ['two\r\nlines,  <b>two</b> spaces &amp;\ta tab', '😀'.repeat(TEXT_MAX)];
  for (const text of texts) await stored(t, s.token, `  ${text}\n`);
  const bodies = (await list(t, s.token, page.cursor)).items.map((item) => item.body);
  equal(bodies, texts, 'the texts as listed');
}

async function emptyCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const wide = (length: number) => `?after=${encodeURIComponent('😀'.repeat(length))}`;
  for (const query of [
    '',
    '?after=',
    '?after=not-a-cursor',
    `?after=${'x'.repeat(200)}`,
    wide(200),
  ]) {
    const page = await listQuery(t, s.token, query);
    equal({ items: page.items, cursor: page.cursor }, { items: [], cursor: '' }, 'an empty list');
  }
  // A cursor the server can read comes back, though there is no conversation.
  const other = await session(t);
  await stored(t, other.token, 'elsewhere');
  const { cursor } = await list(t, other.token);
  check(cursor !== '', 'a cursor', cursor);
  const none = await list(t, s.token, cursor);
  equal({ items: none.items, cursor: none.cursor }, { items: [], cursor }, 'the cursor given');
  const id = await stored(t, s.token, 'there');
  for (const query of ['?after=', '?after=not-a-cursor']) {
    equal((await listQuery(t, s.token, query)).ids, [id], `the list from the start (${query})`);
  }
  for (const query of [
    '?after=a&after=b',
    '?other=1',
    '?after=&x=1',
    `?after=${'x'.repeat(201)}`,
    wide(201),
  ]) {
    const response = await send(t, { method: 'GET', path: listPath(query), token: s.token });
    await refused(response, `the parameters ${query.slice(0, 20)}`);
  }
}

async function cursorCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  await stored(t, s.token, 'one');
  const first = await list(t, s.token);
  check(first.cursor !== '', 'a cursor', first.cursor);
  for (let i = 0; i < 2; i++) {
    const again = await list(t, s.token, first.cursor);
    equal(again.items, [], 'the items when nothing is new');
    equal(again.cursor, first.cursor, 'the cursor when nothing is new');
  }
  const next = await stored(t, s.token, 'two');
  equal((await list(t, s.token, first.cursor)).ids, [next], 'what is new');
}

async function replyCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const id = await stored(t, s.token, 'a question');
  const member = await t.reply(id, 'from a person', 'member', 'sent');
  const ai = await t.reply(id, 'from the assistant', 'ai', 'sent');
  const page = await list(t, s.token);
  equal(
    page.items.map(({ id: itemId, author, body }) => ({ id: itemId, author, body })),
    [
      { id, author: 'customer', body: 'a question' },
      { id: member.id, author: 'member', body: 'from a person' },
      { id: ai.id, author: 'ai', body: 'from the assistant' },
    ],
    'the list',
  );
}

async function waitingCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const first = await stored(t, s.token, 'first');
  const queued = await t.reply(first, 'on its way', 'member', 'queued');
  const later = await stored(t, s.token, 'later');
  const page = await list(t, s.token);
  equal(page.ids, [first, later], 'the list while a reply is queued');
  let cursor = page.cursor;
  for (let i = 0; i < 2; i++) {
    const again = await list(t, s.token, cursor);
    check(again.ids.includes(later), 'the later message again', again.ids);
    check(!again.ids.includes(queued.id), 'no queued reply', again.ids);
    cursor = again.cursor;
  }
  await queued.settle();
  const settled = await list(t, s.token, cursor);
  check(settled.ids.includes(queued.id), 'the settled reply', settled.ids);
  equal(new Set(settled.ids).size, settled.ids.length, 'no item twice in one answer');
  equal((await list(t, s.token, settled.cursor)).items, [], 'nothing after all settled');
  // A message of the visitor that is not stored yet holds the cursor in the same way.
  const unstored = await post(t, s.token, 'not stored yet');
  const answer = await t.reply(first, 'meanwhile', 'ai', 'sent');
  const held = await list(t, s.token, settled.cursor);
  equal(held.ids, [answer.id], 'the list while a message waits to be stored');
  check((await list(t, s.token, held.cursor)).ids.includes(answer.id), 'it again', held.cursor);
  await t.store(unstored);
  const after = await list(t, s.token, held.cursor);
  check(after.ids.includes(unstored), 'the message once stored', after.ids);
}

async function pagingCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const first = await stored(t, s.token, 'a question');
  const ids = [first];
  for (let i = 0; i < LIST_LIMIT; i++) {
    ids.push((await t.reply(first, `reply ${i}`, 'member', 'sent')).id);
  }
  const page = await list(t, s.token);
  equal(page.items.length, LIST_LIMIT, 'the items of the first answer');
  const rest = await list(t, s.token, page.cursor);
  equal(rest.items.length, 1, 'the items of the second answer');
  equal([...page.ids, ...rest.ids], ids, 'all items, oldest first');
  equal((await list(t, s.token, rest.cursor)).items, [], 'the end');
}

async function newSessionsCase(t: ContractTarget): Promise<void> {
  await twice(
    async () => {
      const address = newAddress();
      let token = '';
      for (let i = 0; i < NEW_SESSIONS_PER_HOUR - 1; i++) {
        token = (await session(t, {}, { address })).token;
      }
      equal((await session(t, { token }, { address })).resumed, true, 'resumed');
      await session(t, {}, { address });
      const over = await send(t, { address, body: { key: t.key } });
      if (over.status === 200) return false;
      await serviceLimit(over, t.site, 3600);
      equal((await session(t, { token }, { address })).resumed, true, 'a resume over the limit');
      return true;
    },
    `429 for new session ${NEW_SESSIONS_PER_HOUR + 1} of an hour`,
  );
  // Visitors without an address share no count.
  for (let i = 0; i <= NEW_SESSIONS_PER_HOUR; i++) await session(t, {}, { address: null });
}

async function messageRateCase(t: ContractTarget): Promise<void> {
  await twice(
    async () => {
      const s = await session(t);
      await post(t, s.token, 'the first');
      await t.fillMessages(s.token, MESSAGES_PER_MINUTE - 2);
      await post(t, s.token, 'the last that fits');
      const over = await sendText(t, s.token, 'one too many');
      if (over.status === 200) return false;
      await serviceLimit(over, t.site, 60);
      await post(t, (await session(t)).token, 'another session');
      return true;
    },
    `429 for message ${MESSAGES_PER_MINUTE + 1} of a minute`,
  );
}

async function preflightCase(t: ContractTarget): Promise<void> {
  for (const path of [SESSION_PATH, MESSAGES_PATH]) {
    for (const origin of [t.site, t.strangerSite]) {
      const response = await send(t, { method: 'OPTIONS', path, origin });
      equal(response.status, 204, 'the status of a preflight');
      const h = response.headers;
      equal(h.get('access-control-allow-origin'), origin, 'access-control-allow-origin');
      equal(
        commaList(h.get('access-control-allow-methods')),
        ['get', 'options', 'post'],
        'the methods allowed',
      );
      equal(
        commaList(h.get('access-control-allow-headers')),
        ['authorization', 'content-type'],
        'the headers allowed',
      );
      equal(h.get('access-control-max-age'), '600', 'access-control-max-age');
      equal(h.get('access-control-allow-credentials'), null, 'access-control-allow-credentials');
    }
    const none = await send(t, { method: 'OPTIONS', path, origin: 'null' });
    equal(none.headers.get('access-control-allow-origin'), null, 'the origin null');
  }
}

async function tooLargeCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const limit = 2 * 1024 * 1024;
  const over = 'a'.repeat(limit + 1);
  const calls: Call[] = [
    { body: { key: t.key, name: over } },
    { path: MESSAGES_PATH, token: s.token, body: { text: over } },
  ];
  for (const call of calls) {
    const response = await send(t, call);
    equal(response.status, 413, 'the status of a body over 2 MiB');
    noCors(response);
    await response.text();
  }
  const under = { path: MESSAGES_PATH, token: s.token, body: { text: 'a'.repeat(limit - 1024) } };
  await refused(await send(t, under), 'a long text in a body under 2 MiB');
}

async function addressLimitCase(t: ContractTarget): Promise<void> {
  const { token } = await session(t);
  const most = 2 * SESSION_PATH_CALLS_PER_MINUTE;
  await twice(
    async () => {
      const address = newAddress();
      const preflight = () => send(t, { method: 'OPTIONS', address });
      const resume = () => send(t, { address, body: { key: t.key, token } });
      let passed = 0;
      let response = await preflight();
      while (response.status !== 429) {
        equal(response.status, passed % 2 === 0 ? 204 : 200, 'the status under the limit');
        await response.text();
        passed++;
        check(passed <= most, `429 after at most ${most} calls`, passed);
        response = await (passed % 2 === 0 ? preflight() : resume());
      }
      check(
        passed >= SESSION_PATH_CALLS_PER_MINUTE,
        `429 after at least ${SESSION_PATH_CALLS_PER_MINUTE} calls`,
        passed,
      );
      noCors(response);
      await response.text();
      const next = [await preflight(), await resume()];
      if (next.some((r) => r.status !== 429)) return false;
      for (const r of next) noCors(r);
      // More calls than the limit pass only when the minute turned over in between, and that cannot
      // happen in two runs in a row. A higher limit, or a count per method, does it every time.
      if (passed > SESSION_PATH_CALLS_PER_MINUTE) return false;
      equal((await session(t, { token })).resumed, true, 'another address');
      return true;
    },
    `429 for call ${SESSION_PATH_CALLS_PER_MINUTE + 1} of a minute, preflights counted, and for each call after it`,
  );
}

async function closedCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const first = await stored(t, s.token, 'the old conversation');
  const old = await list(t, s.token);
  await t.closeConversation(first);
  equal((await list(t, s.token)).ids, [first], 'the list of a closed conversation');
  const next = await stored(t, s.token, 'a new one');
  equal((await list(t, s.token)).ids, [next], 'the list without a cursor');
  equal((await list(t, s.token, old.cursor)).ids, [next], 'the list with the old cursor');
  const resumed = await session(t, { token: s.token });
  equal(resumed.resumed, true, 'resumed after a closed conversation');
  equal((await list(t, resumed.token)).ids, [next], 'the list after the resume');
}

async function shutCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const first = await stored(t, s.token, 'before it was closed');
  const before = await t.sessions();
  const { token } = s;
  const upload = { name: 'a.txt', size: 1, type: 'text/plain', sha256: 'a'.repeat(64) };
  await t.setOpen(false);
  try {
    const calls: [string, Call][] = [
      ['a start', { body: { key: t.key } }],
      ['a resume', { body: { key: t.key, token } }],
      ['a message', { path: MESSAGES_PATH, token, body: { text: 'is anybody there?' } }],
      ['an upload start', { path: MESSAGES_PATH, token, body: { uploadStart: upload } }],
      ['a list', { method: 'GET', path: listPath(''), token }],
    ];
    for (const [what, call] of calls) await shut(await send(t, call), t.site, what);
    // Who was refused before is refused as before, and is not told that the chat is closed.
    const key = { body: { key: t.key } };
    await refused(await send(t, { ...key, origin: t.strangerSite }), 'a start from elsewhere');
    await refused(await send(t, { body: { key: `wpk_${'x'.repeat(24)}` } }), 'an unknown key');
    const list: Call = { method: 'GET', path: listPath('') };
    await refused(await send(t, { ...list, token: `${token}x` }), 'a list with a forged token');
    await refused(await send(t, { ...list, token, origin: t.otherSite }), 'a list from elsewhere');
    equal(await t.sessions(), before, 'the number of sessions while it was closed');
  } finally {
    await t.setOpen(true);
  }
  const resumed = await session(t, { token });
  equal(resumed.resumed, true, 'resumed once it is open again');
  equal((await list(t, resumed.token)).ids, [first], 'the list once it is open again');
}

async function lookCase(t: ContractTarget): Promise<void> {
  const s = await session(t);
  const first = await stored(t, s.token, 'before the cursor');
  const { cursor } = await list(t, s.token);
  const reply = await t.reply(first, 'after the cursor', 'member', 'sent');
  const before = await t.sessions();
  check(before > 0, 'the sessions to be counted', before);
  for (let i = 0; i < 2; i++) {
    equal((await list(t, s.token, cursor)).ids, [reply.id], 'the list after the cursor');
  }
  equal(await t.sessions(), before, 'the number of sessions after a list');
  advance(t, TOKEN_TTL_MS + 60_000);
  const path = listPath(`?${new URLSearchParams({ after: cursor })}`);
  const late = await send(t, { method: 'GET', path, token: s.token });
  await refused(late, 'a list after the cursor with an ended token');
  equal(await t.sessions(), before, 'the number of sessions after a refused list');
}

interface Started {
  fileId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
  expiresAt: string;
}

const NOTE = new TextEncoder().encode('a note of a visitor\n');

/** The announcement of these bytes as a text file. */
async function announcement(bytes: Uint8Array, name = 'note.txt') {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>),
  );
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return { name, size: bytes.byteLength, type: 'text/plain', sha256 };
}

const sendBody = (t: ContractTarget, token: string, body: unknown) =>
  send(t, { path: MESSAGES_PATH, token, body });

async function startedUpload(t: ContractTarget, token: string): Promise<Started> {
  const uploadStart = await announcement(NOTE);
  const response = await sendBody(t, token, { uploadStart });
  const body = (await ok(response, t.site, 'an upload start')) as Started;
  equal(keysOf(body), ['expiresAt', 'fileId', 'upload'], 'the members of a started upload');
  equal(keysOf(body.upload), ['headers', 'method', 'url'], 'the members of its upload');
  check(UUID.test(body.fileId), 'fileId to be a UUID', body.fileId);
  equal(body.upload.method, 'PUT', 'the method');
  check(typeof body.upload.url === 'string', 'the address to be text', body.upload.url);
  check(isInstant(body.expiresAt), 'expiresAt to be an ISO instant', body.expiresAt);
  return body;
}

/** Puts the bytes to the signed address, as the client does: these headers and nothing else. */
const putTo = (t: ContractTarget, { upload }: Started, bytes: Uint8Array): Promise<Response> =>
  t.handle(
    new Request(new URL(upload.url, t.base), {
      method: 'PUT',
      headers: upload.headers,
      body: bytes as Uint8Array<ArrayBuffer>,
    }),
  );

async function uploadCase(t: ContractTarget): Promise<void> {
  const { token } = await session(t);
  const started = await startedUpload(t, token);
  const left = Date.parse(started.expiresAt) - Date.now();
  const near = [left, left - (advanced.get(t.advance) ?? 0)];
  check(
    near.some((ms) => Math.abs(ms - UPLOAD_TTL_MS) <= 60_000),
    'expiresAt ten minutes after now',
    started.expiresAt,
  );
  const { headers } = started.upload;
  equal(headers['content-type'], 'text/plain', 'the type to be sent');
  check(!Object.keys(headers).includes('authorization'), 'no authorization header', headers);
  const wrong = await putTo(t, started, new TextEncoder().encode('another text of 20'));
  check(wrong.status >= 400, 'other bytes to be refused', wrong.status);
  equal((await putTo(t, started, NOTE)).status, 200, 'the status of the PUT');
  const again = await putTo(t, started, NOTE);
  check([409, 412].includes(again.status), '409 or 412 for a second PUT', again.status);
  const good = await announcement(NOTE);
  const refusals: Record<string, unknown> = {
    'a wrong pair': { uploadStart: { ...good, type: 'image/png' } },
    'an empty type': { uploadStart: { ...good, type: '' } },
    'an empty file': { uploadStart: { ...good, size: 0 } },
    'a file too large': { uploadStart: { ...good, size: MAX_FILE_BYTES + 1 } },
    'no name': { uploadStart: { ...good, name: '' } },
    'a name too long': {
      uploadStart: { ...good, name: `${'a'.repeat(FILE_NAME_MAX - 3)}.txt` },
    },
    'a broken hash': { uploadStart: { ...good, sha256: good.sha256.slice(1) } },
    'another member': { uploadStart: { ...good, extra: 1 } },
    'a text beside it': { uploadStart: good, text: 'hello' },
  };
  for (const [what, body] of Object.entries(refusals)) {
    await refused(await sendBody(t, token, body), `an upload start with ${what}`);
  }
}

async function fourthUploadCase(t: ContractTarget): Promise<void> {
  const { token } = await session(t);
  const first = await startedUpload(t, token);
  for (let i = 1; i < UNFINISHED_FILES_MAX; i++) await startedUpload(t, token);
  const uploadStart = await announcement(NOTE);
  const over = () => sendBody(t, token, { uploadStart });
  await refused(await over(), 'one more unfinished upload');
  // Bytes that arrived free no place, a sent message does.
  equal((await putTo(t, first, NOTE)).status, 200, 'the status of the PUT');
  await refused(await over(), 'one more upload after a PUT');
  await ok(await sendBody(t, token, { fileId: first.fileId }), t.site, 'a message with a file');
  const next = await startedUpload(t, token);
  await refused(await over(), 'one more upload again');
  // A message without its bytes fails the check for ever, and that frees a place too.
  for (let i = 0; i < 2; i++) {
    const response = await sendBody(t, token, { fileId: next.fileId });
    await refused(response, 'a file that never arrived');
  }
  await startedUpload(t, token);
  // Another session has places of its own.
  await startedUpload(t, (await session(t)).token);
}

async function sentFileCase(t: ContractTarget): Promise<void> {
  const { token } = await session(t);
  const alone = await startedUpload(t, token);
  const beside = await startedUpload(t, token);
  await putTo(t, alone, NOTE);
  await putTo(t, beside, NOTE);
  const stranger = await session(t);
  await refused(
    await sendBody(t, stranger.token, { fileId: alone.fileId }),
    'the file of another session',
  );
  const ids: string[] = [];
  for (const body of [{ fileId: alone.fileId }, { fileId: beside.fileId, text: ' see this ' }]) {
    const answer = await ok(await sendBody(t, token, body), t.site, 'a message with a file');
    equal(keysOf(answer), ['messageId'], 'the members of a sent message');
    const { messageId } = answer as { messageId: string };
    await t.store(messageId);
    ids.push(messageId);
    await refused(await sendBody(t, token, body), 'a file that was sent');
  }
  const { items } = await list(t, token);
  // The list has no sign of a file: a message of a file alone is one with an empty body.
  equal(
    items.map(({ id, body }) => [id, body]),
    [
      [ids[0], ''],
      [ids[1], 'see this'],
    ],
    'the listed messages',
  );
}

const contract = (id: string, title: string, run: ContractCase['run']): ContractCase => ({
  id,
  title,
  run,
});

export const CONTRACT_CASES: readonly ContractCase[] = [
  contract('W01', 'start', startCase),
  contract('W02', 'resume', resumeCase),
  contract('W03', 'past 24 hours', expiryCase),
  contract('W04', 'forged and foreign tokens', forgedCase),
  contract('W05', 'one refusal', refusalCase),
  contract('W06', 'text bounds', textCase),
  contract('W07', 'start-form bounds', profileCase),
  contract('W08', 'a stored message', storedCase),
  contract('W09', 'empty list and parameters', emptyCase),
  contract('W10', 'nothing new', cursorCase),
  contract('W11', 'replies', replyCase),
  contract('W12', 'the cursor waits', waitingCase),
  contract('W13', 'a hundred items a page', pagingCase),
  contract('W14', 'new sessions of an address', newSessionsCase),
  contract('W15', 'messages of a minute', messageRateCase),
  contract('W16', 'preflight', preflightCase),
  contract('W17', 'body over 2 MiB', tooLargeCase),
  contract('W18', 'the limiter in memory', addressLimitCase),
  contract('W19', 'a closed conversation', closedCase),
  contract('W20', 'a list after a cursor makes no session', lookCase),
  contract('W21', 'an upload start and its PUT', uploadCase),
  contract('W22', 'a fourth unfinished upload', fourthUploadCase),
  contract('W23', 'a file is sent once', sentFileCase),
  contract('W24', 'a chat that is closed for now', shutCase),
];
