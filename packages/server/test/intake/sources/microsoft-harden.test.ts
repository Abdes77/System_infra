// The Outlook source and its connector read as an attacker would (TIMPVMS07): by someone who chooses
// folder names, texts, ids and whole answers of Microsoft, and who may get nothing but wrong text
// into a table. The rows H1 to H14 are those of the step's report, H15 and H16 those of TIMPVMS10,
// H17 that of TIMPVMS13. Three ways to ask: through the
// real gate against the made-up mailbox of fakes/microsoft.ts, through the runner, and the source by
// itself against answers written here, for what no mailbox would say.
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressRequest, EgressResponse } from '@erp/egress';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../../src/adapters/egress.ts';
import { storeTokens } from '../../../src/connectors/index.ts';
import { ConnectorInputError } from '../../../src/connectors/registry.ts';
import {
  microsoftContacts as connector,
  MICROSOFT_GRAPH_HOST,
} from '../../../src/connectors/types/microsoft.ts';
import {
  askSource,
  type CallOutcome,
  getIntakeSource,
  openSource,
  type ReadPage,
  type ReadState,
  readSlice,
  type SliceOptions,
  type SliceResult,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import {
  addFolders,
  folderName,
  GROUP_FIELDS,
  groupCells,
  isId,
  PEOPLE_FIELDS,
  PEOPLE_MEMBERS,
  type Place,
  personCells,
  readGroupPlace,
  readMark,
  readPlace,
} from '../../../src/intake/sources/microsoft-contacts-parts.ts';
import { formsOf, foundIn, type Needle } from '../../connectors/needles.ts';
import {
  ALDRE_ID,
  ALDRE_NAME,
  DEFAULT_ID,
  GROUP_IDS,
  HAND_IDS,
  HOME_ID,
  KUNDER_ID,
  KUNDER_PERSON_ID,
  LEVERANTOR_PERSON_ID,
  LEVERANTORER_ID,
  type MicrosoftWorld,
  type MicrosoftWorldOptions,
  microsoftFake,
  microsoftWorld,
  NORR_ID,
  NORR_PERSON_ID,
  PRIVAT_ID,
  PRIVAT_PERSON_ID,
  ROOT_ID,
} from './fakes/microsoft.ts';
import {
  badRequest,
  type FakeWorld,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('microsoft_contacts');
if (found === undefined) throw new Error('the source microsoft_contacts is not registered');
const microsoftContacts = found;

const HOST = 'https://graph.microsoft.com';
const API = `${HOST}/v1.0`;
const NEXT = '@odata.nextLink';
const DELTA = '@odata.deltaLink';
const AT = '2026-01-01T00:00:00.000Z';
const HOME_DELTA = `/me/contactFolders/${HOME_ID}/contacts/delta`;
const SECRET = '{{secret:oauthAccessToken}}';
const NONE = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
/** A person with every member, empty but for these. */
const whole = (id: string, more: JsonObject = {}): JsonObject => ({ ...NONE, id, ...more });
const removed = (id: Json): JsonObject => ({ id, '@removed': { reason: 'deleted' } });

const fieldsOf = (object: string): readonly SourceField[] =>
  object === 'contacts' ? PEOPLE_FIELDS : GROUP_FIELDS;

beforeAll(prepareKit, 60_000);
// Many of these ask for hundreds of pages, on a machine that has other work as well.
vi.setConfig({ testTimeout: 120_000 });

// ---------- through the gate ----------

let started: StartedSource | null = null;
let logged: string[] = [];
afterEach(async () => {
  await started?.close();
  started = null;
  logged = [];
  vi.restoreAllMocks();
});

/** Everything the process writes, for a search. */
function listen(): void {
  for (const level of ['error', 'warn', 'info', 'log', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : textOf(arg))).join(' '));
    });
  }
}

/** `near`: the gate without its network (kit.ts), for the cases that ask hundreds of times. */
async function start(options: MicrosoftWorldOptions = {}, near = false) {
  const fake = { ...microsoftFake, world: () => microsoftWorld(options) };
  const s = await startSource(microsoftContacts, fake, { near });
  started = s;
  return { s, open: await s.open() };
}
type Started = Awaited<ReturnType<typeof start>>;

const worldOf = (t: Started) => t.s.world as MicrosoftWorld;

/** Another mailbox behind the same connection, with three people in each folder. */
function small(t: Started, options: MicrosoftWorldOptions = {}): MicrosoftWorld {
  const world = microsoftWorld(options);
  (t.s as { world: FakeWorld }).world = world;
  const folders: [(n: number) => string, number][] = [
    [DEFAULT_ID, 302],
    [KUNDER_PERSON_ID, 45],
    [NORR_PERSON_ID, 11],
    [LEVERANTOR_PERSON_ID, 30],
    [PRIVAT_PERSON_ID, 17],
  ];
  const drop = (id: string) => world.deleteRow('contacts', id);
  for (const [id, n] of folders) for (let i = 4; i <= n; i += 1) drop(id(i));
  for (const id of Object.values(HAND_IDS)) drop(id);
  return world;
}
/** Who is in it, by folder. */
const smallMailbox = (): Map<string, string> =>
  new Map(
    [1, 2, 3].flatMap((n): [string, string][] => [
      [DEFAULT_ID(n), HOME_ID],
      [KUNDER_PERSON_ID(n), KUNDER_ID],
      [NORR_PERSON_ID(n), NORR_ID],
      [LEVERANTOR_PERSON_ID(n), LEVERANTORER_ID],
      [PRIVAT_PERSON_ID(n), PRIVAT_ID],
    ]),
  );

interface Read {
  rows: { id: string; cells: Record<string, string | null> }[];
  deleted: string[];
  notices: SourceNotice[];
  mark: string | null;
  /** `null`: read to the end. */
  code: string | null;
  pages: number;
  cursors: string[];
}
interface Options {
  object?: string;
  size?: number;
  mark?: string | null;
  cursor?: string | null;
  /** The caller's table, kept page by page: the later word wins. */
  table?: Map<string, string | null>;
  after?: (page: number, read: ReadPage) => void | Promise<void>;
}

/** Page by page to the end, or to the first failure. */
async function read(t: Started, options: Options = {}): Promise<Read> {
  const { object = 'contacts', size = 100, table, after } = options;
  const since = typeof options.mark === 'string' ? { at: AT, mark: options.mark } : null;
  const fields = fieldsOf(object);
  const out: Read = {
    rows: [],
    deleted: [],
    notices: [],
    mark: null,
    code: null,
    pages: 0,
    cursors: [],
  };
  let cursor = options.cursor ?? null;
  do {
    const answer = await t.s.page(t.open, { object, fields, cursor, since, size });
    if (!answer.ok) return { ...out, code: answer.code };
    const { page } = answer.value;
    out.pages += 1;
    page.table.rows.forEach((row, i) => {
      const id = page.ids[i] as string;
      const cells = Object.fromEntries(page.table.columns.map((c, n) => [c, row[n] ?? null]));
      out.rows.push({ id, cells });
      table?.set(id, cells.folder ?? null);
    });
    for (const id of page.deleted ?? []) table?.delete(id);
    out.deleted.push(...(page.deleted ?? []));
    out.notices.push(...(page.notices ?? []).filter((n) => n.code !== 'internal_address'));
    out.mark = page.mark ?? null;
    cursor = page.cursor;
    if (cursor !== null) out.cursors.push(cursor);
    await after?.(out.pages, answer.value);
    expect(out.pages).toBeLessThan(2_000);
  } while (cursor !== null);
  return out;
}

const ids = (r: Pick<Read, 'rows'>) => r.rows.map((row) => row.id);
const codes = (r: Pick<Read, 'notices'>) => r.notices.map((n) => n.code);
const sorted = (all: Iterable<string>) => [...all].sort();

const json = (body: Json, status = 200) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const says =
  (body: Json, status = 200): Fault =>
  () =>
    json(body, status);
const list = (rows: Json, more: JsonObject = {}): Fault => says({ value: rows, ...more });
const when =
  (pick: (path: string, url: string) => boolean, fault: Fault): Fault =>
  (req, real) =>
    pick(decodeURIComponent(req.path), req.url) ? fault(req, real) : real();
const only = (path: string, fault: Fault): Fault => when((p) => p === `/v1.0${path}`, fault);
const both = (...all: Fault[]): Fault =>
  all.reduce((first, second) => (req, real) => first(req, async () => second(req, real)));
const deltaLink = (token = 'd'): JsonObject => ({
  [DELTA]: `${API}${HOME_DELTA}?$deltatoken=${token}`,
});

/** Every request handed to the gate is one of ours, on the one host. */
function onlyOurs(t: Started): void {
  for (const request of t.s.handed) {
    expect(request.url.startsWith(`${API}/me`), request.url).toBe(true);
    expect(badRequest(microsoftFake, { ...request })).toBeNull();
  }
  expect(t.s.badRequests()).toEqual([]);
}

// ---------- the source by itself ----------

type Said = Record<string, Json> | number;
/** What the vendor says to each operation; a number is a refusal with that status. */
type Vendor = Record<string, (input: JsonObject) => Said>;

const REFUSALS: Record<number, 'not_found' | 'not_allowed' | 'signed_out'> = {
  401: 'signed_out',
  403: 'not_allowed',
  404: 'not_found',
};
const contextOf = (vendor: Vendor, asked: string[]): SourceContext => ({
  connector: 'microsoft_contacts',
  now: new Date(AT),
  async call(operation, input): Promise<CallOutcome> {
    asked.push(operation);
    const said = vendor[operation]?.(input) ?? 404;
    return typeof said === 'number'
      ? { ok: false, code: REFUSALS[said] ?? 'refused', status: said }
      : { ok: true, value: said };
  },
});

interface Drained {
  ids: string[];
  notices: SourceNotice[];
  deleted: string[];
  code: string | null;
  mark: string | null;
  /** The longest cursor or mark. */
  longest: number;
  asked: string[];
  pages: number;
}

/** Page by page, without the runner; no cursor or mark may be over the runner's limit. */
async function drain(
  vendor: Vendor,
  {
    object = 'contacts',
    mark = null as string | null,
    most = 5_000,
    cursor: from = null as string | null,
  } = {},
): Promise<Drained> {
  const out: Drained = {
    ids: [],
    notices: [],
    deleted: [],
    code: null,
    mark: null,
    longest: 0,
    asked: [],
    pages: 0,
  };
  const ctx = contextOf(vendor, out.asked);
  const since = mark === null ? null : { at: AT, mark };
  let cursor = from;
  do {
    const before = out.asked.length;
    const q = { object, fields: fieldsOf(object), params: {}, size: 100, since, cursor };
    const answer = await microsoftContacts.read(ctx, q);
    expect(out.asked.length - before).toBeLessThanOrEqual(microsoftContacts.pace.maxCalls);
    if (!answer.ok) return { ...out, code: answer.code };
    const page = answer.value;
    out.pages += 1;
    out.ids.push(...page.ids);
    out.deleted.push(...(page.deleted ?? []));
    out.notices.push(...(page.notices ?? []));
    out.mark = page.mark ?? null;
    cursor = page.cursor;
    out.longest = Math.max(out.longest, cursor?.length ?? 0, out.mark?.length ?? 0);
    expect(out.longest).toBeLessThanOrEqual(SOURCE_LIMITS.cursorChars);
  } while (cursor !== null && out.pages < most);
  expect(cursor).toBeNull();
  return out;
}

/** Slices to the end of a read, or to where it stops; every page that was handed on. */
async function slices(
  t: Started,
  { object = 'contacts', mark = null as string | null, state = null as ReadState | null } = {},
  limits?: SliceOptions['limits'],
) {
  const pages: ReadPage['page'][] = [];
  const fields = fieldsOf(object);
  const since = mark === null ? null : { at: AT, mark };
  let at = state;
  for (let i = 0; i < 100; i += 1) {
    const end: SliceResult = await readSlice(
      t.open,
      { object, fields, params: {}, since, state: at },
      {
        clock: t.s.clock,
        onPage: async (page) => {
          pages.push(page);
        },
        ...(limits && { limits }),
      },
    );
    if (end.state !== 'again') return { end, pages };
    at = end.read;
    t.s.clock.advance(end.afterSeconds * 1_000);
  }
  throw new Error('the read does not end');
}

/** The state of a read under way at `cursor`, with this many pages without rows before it. */
const underWay = (cursor: string, emptyPages: number): ReadState => ({
  cursor,
  done: false,
  mark: null,
  notBefore: null,
  size: 100,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages,
  emptyInAll: emptyPages,
  refusals: null,
});
/** The runner's own limit (`EMPTY_PAGES` of run.ts, which exports it not). */
const EMPTY_PAGES = 6_000;

// ---------- H1 ----------

describe('H1 links: no request goes to an address out of an answer', () => {
  const PATH = `/me/contactFolders('x')/contacts/delta`;
  /** `T` stands for the name of the token. */
  const REFUSED: [string, Json][] = [
    ['another host', `https://foreign.example.test/v1.0/me?T=abc`],
    ['a host that ends in ours', `https://evilgraph.microsoft.com/v1.0/me?T=abc`],
    ['a host below ours', `https://a.graph.microsoft.com/v1.0/me?T=abc`],
    ['ours as the user name', `${HOST}@foreign.example.test/v1.0/me?T=abc`],
    ['a port', `${HOST}:444/v1.0/me?T=abc`],
    ['the usual port', `${HOST}:443/v1.0/me?T=abc`],
    ['a user name', `https://me@graph.microsoft.com/v1.0/me?T=abc`],
    ['.. out of the version', `${API}/../beta/me?T=abc`],
    ['.. encoded', `${API}/%2E%2e/beta/me?T=abc`],
    ['a Cyrillic letter', `https://graph.micros\u043Eft.com/v1.0/me?T=abc`],
    ['full-width letters', `https://\uFF47raph.microsoft.com/v1.0/me?T=abc`],
    ['an ideographic full stop', `https://graph\u3002microsoft.com/v1.0/me?T=abc`],
    ['a dotted capital I', `https://graph.m\u0130crosoft.com/v1.0/me?T=abc`],
    ['a soft hyphen', `https://gra\u00ADph.microsoft.com/v1.0/me?T=abc`],
    ['a line break in the host', `https://graph.\nmicrosoft.com/v1.0/me?T=abc`],
    ['a space before it', ` ${API}/me?T=abc`],
    ['two tokens', `${API}${PATH}?T=abc&T=def`],
    ['two tokens, one name encoded', `${API}${PATH}?T=abc&%24%73kiptoken=def&%24%64eltatoken=x`],
    ['%zz for a token', `${API}${PATH}?T=%zz`],
    ['%zz for a name', `${API}${PATH}?%zz=1&T=abc`],
    ['100,000 characters', `${API}${PATH}?T=${'a'.repeat(100_000)}`],
    ['100,000 characters beside it', `${API}${PATH}?T=abc&x=${'a'.repeat(100_000)}`],
    ['a placeholder of the gate', `${API}${PATH}?T=${SECRET}`],
    ['a number', 7],
    ['null', null],
    ['true', true],
    ['a list', [`${API}${PATH}?T=abc`]],
    ['an object', { href: `${API}${PATH}?T=abc` }],
  ];
  const named = (link: Json, name: string): Json =>
    typeof link === 'string' ? link.replaceAll('T=', `${name}=`) : link;

  it.each(REFUSED)('%s: bad_answer at every list, and nobody is asked', async (_what, link) => {
    const t = await start();
    small(t);
    const places: [path: string, object: string, more: JsonObject][] = [
      ['/me/contacts', 'contacts', { [NEXT]: named(link, '$skiptoken') }],
      [HOME_DELTA, 'contacts', { [NEXT]: named(link, '$skiptoken') }],
      [HOME_DELTA, 'contacts', { [DELTA]: named(link, '$deltatoken') }],
      ['/me/contactFolders', 'contacts', { [NEXT]: named(link, '$skiptoken') }],
      ['/me/distributionLists', 'contact_groups', { [NEXT]: named(link, '$skiptoken') }],
    ];
    for (const [path, object, more] of places) {
      t.s.fault = only(path, list([], more));
      const before = t.s.requests.length;
      expect((await read(t, { object })).code, path).toBe('bad_answer');
      const last = t.s.requests.at(-1);
      expect(decodeURIComponent(last?.path ?? ''), path).toBe(`/v1.0${path}`);
      expect(t.s.requests.length - before).toBeLessThanOrEqual(3);
    }
    onlyOurs(t);
  });

  it.each([
    ['encoded slashes', `${API}/..%2F..%2Fbeta/users/x?$skiptoken=abc`],
    ['a path of somebody else', `${API}/users/someone/contactFolders?$skiptoken=abc`],
    ['an encoded name', `${API}/me?%24%73%6b%69%70token=abc`],
    ['more names', `${API}/me?$select=*&url=https://foreign.example.test&$skiptoken=abc`],
  ])('%s: only the token is taken, and goes to our own address', async (_what, link) => {
    const t = await start();
    for (const [path, object] of [
      [HOME_DELTA, 'contacts'],
      ['/me/distributionLists', 'contact_groups'],
    ] as const) {
      t.s.fault = only(path, list([], { [NEXT]: link }));
      // The token that comes back as the next one ends the read.
      expect((await read(t, { object })).code).toBe('bad_answer');
      const query = object === 'contacts' ? '' : '$select=id&$top=100&';
      expect(decodeURIComponent(t.s.handed.at(-1)?.url ?? '')).toBe(
        `${API}${path}?${query}$skiptoken=abc`,
      );
    }
    onlyOurs(t);
  });
});

// ---------- H2 ----------

describe('H2 ids: none leaves its place in a path', () => {
  it.each<[string, Json]>([
    ['a slash', 'a/b'],
    ['a way up', '..'],
    ['a longer way up', '../../users/x'],
    ['an encoded slash', 'a%2Fb'],
    ['a quote', `x')/contacts/delta?a=('`],
    ['a placeholder', SECRET],
    ['501 characters', 'a'.repeat(501)],
    ['nothing', ''],
    ['another letter', '\u0430'],
    ['a line break', 'a\nb'],
    ['the name of a list', 'delta'],
    ['the name of a list in capitals', 'DELTA'],
  ])('%s for a folder, a group or a person is bad_answer and is not asked for', async (_n, id) => {
    const t = await start();
    const faultsAt: [Fault, string][] = [
      [only('/me/contactFolders', list([{ id, parentFolderId: ROOT_ID }])), 'contacts'],
      [only(`/me/contactFolders/${HOME_ID}/childFolders`, list([{ id }])), 'contacts'],
      [only('/me/distributionLists', list([{ id }])), 'contact_groups'],
      [only(HOME_DELTA, list([removed(id)], deltaLink())), 'contacts'],
      [only(HOME_DELTA, list([{ id, displayName: 'x' }], deltaLink())), 'contacts'],
    ];
    for (const [fault, object] of faultsAt) {
      t.s.fault = fault;
      expect((await read(t, { object })).code).toBe('bad_answer');
    }
    onlyOurs(t);
    // Besides the default folder no folder, group or person was asked for.
    const paths = new Set(t.s.requests.map((r) => decodeURIComponent(r.path)));
    expect(sorted(paths)).toEqual(
      sorted([
        '/v1.0/me/contacts',
        `/v1.0${HOME_DELTA}`,
        '/v1.0/me/contactFolders',
        `/v1.0/me/contactFolders/${HOME_ID}/childFolders`,
        '/v1.0/me/distributionLists',
      ]),
    );
  });

  it('ids that differ only in case are two folders, two people and two groups', async () => {
    const vendor: Vendor = {
      import_home: () => ({ rows: [{ id: 'P', parentFolderId: 'Home' }] }),
      import_folders: ({ folder }) => ({
        rows: folder === undefined ? [{ id: 'aa' }, { id: 'aA' }, { id: 'home' }] : [],
      }),
      import_page: ({ folder = '' }) => ({
        rows: [whole(`p-${folder}`), whole(`P-${folder}`)],
        delta: 'd',
      }),
      import_folder: ({ folder = null }) => ({ folder: { displayName: folder } }),
      import_groups: () => ({ rows: [{ id: 'g' }, { id: 'G' }] }),
      import_group: ({ group = null }) => ({ group: { id: group } }),
    };
    const people = await drain(vendor);
    expect(people.code).toBeNull();
    expect(people.ids).toEqual(
      ['Home', 'aa', 'aA', 'home'].flatMap((folder) => [`p-${folder}`, `P-${folder}`]),
    );
    const { folders } = JSON.parse(people.mark as string) as { folders: [string, string][] };
    expect(folders.map(([id]) => id)).toEqual(['aa', 'aA', 'home']);
    expect((await drain(vendor, { object: 'contact_groups' })).ids).toEqual(['g', 'G']);
  });

  it('a parentFolderId that changes from row to row makes no folder the default one', async () => {
    const t = await start({ defaultListed: false });
    const rows = [KUNDER_ID, LEVERANTORER_ID, 'nowhere', 'a/b', 7, null].map((parent, i) =>
      whole(`p${i}`, { parentFolderId: parent as Json }),
    );
    t.s.fault = both(
      only('/me/contacts', list([])),
      only('/me/contacts/delta', list(rows, deltaLink())),
    );
    const r = await read(t);
    expect(r.code).toBeNull();
    // Kunder, named first, is not passed over as if it had been read already.
    expect(ids(r)).toEqual(expect.arrayContaining([KUNDER_PERSON_ID(1), LEVERANTOR_PERSON_ID(1)]));
    expect(codes(r)).toEqual(['default_folder_unknown']);
  });

  it.each([
    ['a later page names another', [['k'], ['l']]],
    ['a later page names the first one again', [['k'], ['l'], ['k']]],
    ['one page names two, a later one only the first', [['k', 'l'], ['k']]],
  ])('the default folder, page by page: %s, and no folder is passed over', async (_what, pages) => {
    const vendor = (listed: string[], home: string[] = []): Vendor => ({
      import_home: () => ({ rows: home.map((id) => ({ id: 'p', parentFolderId: id })) }),
      import_folders: ({ folder }) => ({
        rows: folder === undefined ? listed.map((id) => ({ id })) : [],
      }),
      import_page: ({ folder, skip_token: skip }): Said => {
        if (folder !== undefined) return { rows: [whole(`in-${folder}`)], delta: `d-${folder}` };
        const n = skip === undefined ? 0 : Number(skip);
        const rows = (pages[n] ?? []).map((id, i) => whole(`p${n}-${i}`, { parentFolderId: id }));
        return { rows, ...(n + 1 < pages.length ? { next: `${n + 1}` } : { delta: 'd-me' }) };
      },
      import_folder: () => ({ folder: { displayName: 'x' } }),
    });
    const r = await drain(vendor(['k', 'l']));
    expect(r.code).toBeNull();
    expect(r.ids).toEqual(expect.arrayContaining(['in-k', 'in-l']));
    expect(codes(r)).toEqual(['default_folder_unknown']);
    const mark = JSON.parse(r.mark as string);
    expect(mark).toMatchObject({ home: null, me: true });
    // The same in a read of changes, whose walk comes first.
    const next = await drain(vendor(['k', 'l']), { mark: r.mark });
    expect(next.code).toBeNull();
    expect(next.ids).toEqual(expect.arrayContaining(['in-k', 'in-l']));
    expect(JSON.parse(next.mark as string)).toEqual(mark);
  });

  it('a list of folders whose rows all name other parents ends as any other', async () => {
    const t = await start();
    small(t);
    const rows = Array.from({ length: 50 }, (_, i) => ({
      id: i % 2 === 0 ? KUNDER_ID : LEVERANTORER_ID,
      parentFolderId: `parent${i}`,
    }));
    t.s.fault = both(only('/me/contacts', list([])), only('/me/contactFolders', list(rows)));
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(t.s.requests.filter((q) => q.path.includes('/parent')).length).toBeLessThanOrEqual(5);
    expect(new Set(ids(r)).size).toBe(15);
  });
});

// ---------- H3 ----------

describe('H3 cursors and marks changed by hand', () => {
  /** A cursor of each stage and the mark of one undisturbed read. */
  async function calm(t: Started) {
    const world = small(t);
    const r = await read(t, { size: 2 });
    const stages = new Map<string, JsonObject>();
    for (const cursor of r.cursors) {
      const place = JSON.parse(cursor) as JsonObject;
      const kind = `${place.s}${place.p === undefined ? '' : ' p'}`;
      if (!stages.has(kind)) stages.set(kind, place);
    }
    expect([...stages.keys()]).toEqual(['first p', 'top', 'sub', 'rest', 'rest p']);
    return { world, places: [...stages.values()], mark: JSON.parse(r.mark as string) };
  }
  const own = (name: string, text: string) =>
    text.replace(/^\{/, `{${JSON.stringify(name)}:{"s":"end"},`);

  it('a cursor nobody wrote is cursor_expired without a request', async () => {
    const t = await start();
    const { places, mark } = await calm(t);
    const fields = fieldsOf('contacts');
    const bad = new Set<string>([
      '100',
      '[]',
      'null',
      '"x"',
      '{"v":1,"start":100,"last":"7"}',
      '{"v":1,"ids":["g"],"n":0}',
      JSON.stringify(mark),
      '['.repeat(65_536),
      '1'.repeat(65_536),
    ]);
    for (const place of places) {
      const folders = place.folders as Json[];
      const text = JSON.stringify(place);
      const last = folders.length + 1;
      for (const change of [
        { s: 'end', p: 'x' },
        { s: 'start' },
        { v: 0 },
        { v: '1' },
        { s: 'rest', n: last },
        { s: 'rest', n: 0 },
        { s: 'rest', n: -1 },
        { s: 'rest', n: 0.5 },
        { s: 'rest', n: '1' },
        { s: 'sub', n: last },
        { s: 'sub', n: -1 },
        { s: 'sub', n: 1e308 },
        { s: 'top', n: undefined, p: 1e308, last: 'a' },
        { folders: Array.from({ length: 201 }, (_, i) => [`f${i}`, null]) },
        { folders: [['a/../b', null]] },
        { folders: [['constructor', {}]] },
        { q: 'abc' },
        { q: ['a/b'] },
        { q: Array.from({ length: 1_500 }, (_, i) => `person${i}`) },
        { p: SECRET },
        { p: 'a'.repeat(8_193) },
        { home: '..' },
        { mark },
        { since: { mark } },
        { url: 'https://foreign.example.test' },
      ]) {
        bad.add(JSON.stringify({ ...place, ...change }));
      }
      bad.add(own('__proto__', text));
      bad.add(own('constructor', text));
      bad.add(text.padEnd(65_537, ' '));
      bad.add(text.slice(0, -1));
    }
    const before = t.s.handed.length;
    for (const cursor of bad) {
      const answer = await t.s.page(t.open, { object: 'contacts', fields, cursor });
      expect(answer, cursor.slice(0, 300)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(bad.size).toBeGreaterThan(100);
    expect(t.s.handed).toHaveLength(before);
    // The longest text a cursor may have is read, and is the place it names.
    const cursor = JSON.stringify(places[1]).padEnd(65_536, ' ');
    expect((await t.s.page(t.open, { object: 'contacts', fields, cursor })).ok).toBe(true);
  });

  it('a mark nobody wrote, and a cursor for a mark, are cursor_expired without a request', async () => {
    const t = await start();
    const { places, mark } = await calm(t);
    const fields = fieldsOf('contacts');
    const good = JSON.stringify(mark);
    const bad = [
      ...places.map((place) => JSON.stringify(place)),
      own('__proto__', good),
      good.padEnd(65_537, ' '),
      '2026-01-01T00:00:00.000Z',
      ...[
        { v: 2 },
        { token: null },
        { token: SECRET },
        { home: null },
        { home: 'a/b' },
        { folders: [['a', null]] },
        { folders: [['a', false]] },
        { folders: { a: 'x' } },
        { none: true },
        { s: 'end' },
      ].map((change) => JSON.stringify({ ...mark, ...change })),
    ];
    const before = t.s.handed.length;
    for (const text of bad) {
      const since = { at: AT, mark: text };
      for (const cursor of [null, JSON.stringify(places[1])]) {
        const answer = await t.s.page(t.open, { object: 'contacts', fields, since, cursor });
        expect(answer, text.slice(0, 300)).toEqual({ ok: false, code: 'cursor_expired' });
      }
    }
    expect(t.s.handed).toHaveLength(before);
  });

  it('a cursor of the groups changed by hand is cursor_expired without a request', async () => {
    const t = await start();
    const fields = fieldsOf('contact_groups');
    const { places } = await calm(t);
    const before = t.s.handed.length;
    for (const value of [
      ...places,
      { v: 1 },
      { v: 1, ids: [], n: 0 },
      { v: 1, ids: ['g'] },
      { v: 1, ids: ['g'], n: 1 },
      { v: 1, ids: ['g'], n: -1 },
      { v: 1, ids: ['g/members'], n: 0 },
      { v: 1, ids: ['delta'], n: 0 },
      { v: 1, p: 100 },
      { v: 1, p: 'x', last: 'g' },
      { v: 2, p: 'x' },
    ]) {
      const cursor = JSON.stringify(value);
      expect(
        await t.s.page(t.open, { object: 'contact_groups', fields, cursor }),
        cursor.slice(0, 300),
      ).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(t.s.handed).toHaveLength(before);
  });

  it('a token of another folder is refused by the vendor, and that is cursor_expired', async () => {
    const t = await start();
    const { places, mark } = await calm(t);
    const middle = places.at(-1) as JsonObject;
    const other = middle.n === 1 ? 2 : 1;
    const cursor = JSON.stringify({ ...middle, n: other });
    expect(await read(t, { cursor })).toMatchObject({ code: 'cursor_expired', rows: [] });
    const [[a, ta], [b, tb], ...rest] = mark.folders as [
      [string, string],
      [string, string],
      ...[string, string][],
    ];
    for (const changed of [
      { ...mark, folders: [[a, tb], [b, ta], ...rest] },
      { ...mark, token: ta },
      // A token of the folder's own address does not belong to `/me`.
      { ...mark, me: true },
    ]) {
      const r = await read(t, { mark: JSON.stringify(changed) });
      expect(r).toMatchObject({ code: 'cursor_expired', rows: [], deleted: [] });
    }
    onlyOurs(t);
  });
});

// ---------- H4 ----------

const nested = (levels: number): Json => {
  let value: Json = 'deep';
  for (let i = 0; i < levels; i += 1) value = i % 2 === 0 ? [value] : { address: value };
  return value;
};
const WRONG: [string, Json][] = [
  ['null', null],
  ['a number', 7],
  ['1e308', 1e308],
  ['true', true],
  ['a text', 'x'],
  ['an empty text', ''],
  ['an empty list', []],
  ['an empty object', {}],
  ['a list of odd things', [null, 7, [], {}, [['x']], { address: 7 }, { address: {} }]],
  ['an object', { street: { a: 1 }, address: ['x'], name: 7, 0: 'x', length: 2 }],
  ['a deep one', nested(50)],
];

describe('H4 answers of the wrong kind', () => {
  const plain = (cell: string | null | undefined) =>
    cell === null || (typeof cell === 'string' && cell !== '' && !cell.includes('[object'));

  it('at every member of a person: a cell is text or empty, and the others stay', async () => {
    const t = await start();
    const members = PEOPLE_MEMBERS.filter((name) => name !== 'id');
    const cases = members.flatMap((name) => WRONG.map(([, wrong]) => ({ name, wrong })));
    const rows = cases.map(({ name, wrong }, i) => ({
      ...whole(`p${i}`, { displayName: 'Same', surname: 'Same' }),
      [name]: wrong,
    }));
    expect(rows.length).toBeGreaterThan(390);
    t.s.fault = only(HOME_DELTA, list(rows, deltaLink()));
    const r = await read(t);
    expect(r.code).toBeNull();
    cases.forEach(({ name }, i) => {
      const { id, cells } = r.rows[i] as Read['rows'][number];
      expect(id).toBe(`p${i}`);
      for (const [column, cell] of Object.entries(cells)) expect(plain(cell), column).toBe(true);
      const stays = name === 'surname' ? 'displayName' : 'surname';
      expect(cells[stays]).toBe('Same');
    });
  });

  it('at every member of a group', async () => {
    const t = await start();
    const members = GROUP_FIELDS.map((field) => field.key).filter((name) => name !== 'id');
    for (const name of members) {
      for (const [what, wrong] of WRONG) {
        const body = { id: GROUP_IDS.vip, displayName: 'Same', notes: 'Same', [name]: wrong };
        t.s.fault = both(
          only('/me/distributionLists', list([{ id: GROUP_IDS.vip }])),
          only(`/me/distributionLists/${GROUP_IDS.vip}`, says(body)),
        );
        const r = await read(t, { object: 'contact_groups' });
        expect(r.code, `${name}: ${what}`).toBeNull();
        const cells = r.rows[0]?.cells ?? {};
        for (const [column, cell] of Object.entries(cells)) expect(plain(cell), column).toBe(true);
        expect(cells[name === 'notes' ? 'displayName' : 'notes']).toBe('Same');
      }
    }
  });

  it('an id that is no text, or missing, is bad_answer wherever one is read', async () => {
    const t = await start();
    small(t);
    const group = `/me/distributionLists/${GROUP_IDS.vip}`;
    for (const [what, id] of WRONG.filter(([, wrong]) => typeof wrong !== 'string')) {
      const bad: [Fault, string][] = [
        [only(HOME_DELTA, list([whole('x', { id })], deltaLink())), 'contacts'],
        [only(HOME_DELTA, list([removed(id)], deltaLink())), 'contacts'],
        [only('/me/contactFolders', list([{ id }])), 'contacts'],
        [only('/me/distributionLists', list([{ id }])), 'contact_groups'],
        [
          both(
            only('/me/distributionLists', list([{ id: GROUP_IDS.vip }])),
            only(group, says({ id })),
          ),
          'contact_groups',
        ],
      ];
      for (const [fault, object] of bad) {
        t.s.fault = fault;
        expect((await read(t, { object })).code, what).toBe('bad_answer');
      }
    }
    for (const [path, object] of [
      [HOME_DELTA, 'contacts'],
      ['/me/contactFolders', 'contacts'],
      ['/me/distributionLists', 'contact_groups'],
    ] as const) {
      t.s.fault = only(path, list([{ '@removed': {} }], path === HOME_DELTA ? deltaLink() : {}));
      expect((await read(t, { object })).code).toBe('bad_answer');
    }
  });

  it('`value` that is no list of objects, and a body that is no object', async () => {
    const t = await start();
    small(t);
    const bodies: Json[] = [
      ...WRONG.filter(([, v]) => JSON.stringify(v) !== '[]').map(([, value]) => ({
        value,
        ...deltaLink(),
      })),
      { ...deltaLink() },
      [],
      null,
      7,
      'x',
    ];
    for (const body of bodies) {
      for (const [path, object] of [
        ['/me/contacts', 'contacts'],
        [HOME_DELTA, 'contacts'],
        ['/me/contactFolders', 'contacts'],
        ['/me/distributionLists', 'contact_groups'],
      ] as const) {
        t.s.fault = only(path, says(body));
        const r = await read(t, { object });
        expect(r.code, `${path} ${JSON.stringify(body).slice(0, 80)}`).toBe('bad_answer');
      }
    }
  });

  it('one thing that is no object, or nested too deep, is bad_answer', async () => {
    const t = await start();
    small(t);
    const group = `/me/distributionLists/${GROUP_IDS.styrelsen}`;
    for (const body of [[], null, 7, 'x', { displayName: nested(100), id: 'x' }] as Json[]) {
      t.s.fault = only(`/me/contactFolders/${KUNDER_ID}`, says(body));
      expect((await read(t)).code).toBe('bad_answer');
      t.s.fault = only(group, says(body));
      expect((await read(t, { object: 'contact_groups' })).code).toBe('bad_answer');
      t.s.fault = both(
        only(HOME_DELTA, list([removed('p1')], deltaLink())),
        only('/me/contacts/p1', says(body)),
      );
      expect((await read(t)).code).toBe('bad_answer');
      t.s.fault = only('/me', says(body));
      expect(await askSource(t.open, 'account', {})).toEqual({ ok: false, code: 'bad_answer' });
    }
  });

  it('members named as those of every object change nothing', async () => {
    const t = await start();
    const odd = JSON.stringify(whole('p1', { displayName: 'Ada' })).replace(
      '{',
      '{"__proto__":{"surname":"x"},"constructor":1,"toString":2,"hasOwnProperty":3,',
    );
    t.s.fault = only(HOME_DELTA, () => ({
      ...json({}),
      body: `{"value":[${odd}],"__proto__":{"value":[]},"${DELTA}":"${API}/x?$deltatoken=d"}`,
    }));
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.rows[0]?.cells).toMatchObject({ id: 'p1', displayName: 'Ada', surname: null });
  });
});

// ---------- H5 ----------

describe('H5 trees and reads without end', () => {
  it('folders that name each other are asked once each', async () => {
    const t = await start();
    small(t).loopFolders();
    const r = await read(t);
    expect([r.code, r.notices]).toEqual([null, []]);
    expect(sorted(ids(r))).toEqual(sorted(smallMailbox().keys()));
    const asked = t.s.requests.filter((q) => q.path.endsWith('/childFolders')).map((q) => q.path);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('a new child for every folder: the walk ends at 200 and says so', async () => {
    const t = await start({}, true);
    const world = small(t);
    world.longTokens(40);
    world.endlessFolders();
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(codes(r)).toContain('too_many_folders');
    expect(t.s.requests.filter((q) => q.path.endsWith('/childFolders')).length).toBeLessThan(202);
  });

  it('5,000 folders: 200 are read, and the rest is said', async () => {
    const t = await start({}, true);
    const world = small(t);
    world.longTokens(40);
    world.addFolders(5_000);
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.notices.filter((n) => n.code === 'too_many_folders')).toHaveLength(1);
    expect(t.s.requests.length).toBeLessThan(450);
    expect((JSON.parse(r.mark as string) as { folders: Json[] }).folders).toHaveLength(200);
  });

  it.each(['skip', 'token'] as const)(
    'a list of folders that grows between its pages (%s) ends the same way',
    async (lists) => {
      const t = await start({ lists }, true);
      small(t, { lists });
      worldOf(t).longTokens(40);
      worldOf(t).addFolders(100);
      const grow = () => {
        if (t.s.requests.at(-1)?.path === '/v1.0/me/contactFolders') worldOf(t).addFolders(100);
      };
      const r = await read(t, { after: grow });
      expect(r.code).toBeNull();
      expect(codes(r)).toEqual(['too_many_folders']);
      const top = t.s.requests.filter((q) => q.path === '/v1.0/me/contactFolders');
      expect(top.length).toBeLessThanOrEqual(3);
    },
  );

  /** Tokens A and B in turn, whatever was asked. */
  const inTurn = (path: string, rows: () => Json[]): Fault => {
    let n = 0;
    return only(path, (_req, _real) => {
      n += 1;
      return json({ value: rows(), [NEXT]: `${API}${path}?$skiptoken=${n % 2 ? 'A' : 'B'}` });
    });
  };

  it('two tokens that take turns, with rows: the limit of rows stops it', async () => {
    const t = await start();
    const rows = Array.from({ length: 100 }, (_, i) => whole(`p${i}`));
    t.s.fault = inTurn(HOME_DELTA, () => rows);
    const { end, pages } = await slices(t, {}, { rows: 1_000, bytes: 1e9 });
    expect(end).toMatchObject({ state: 'stopped', code: 'too_many_rows' });
    expect(pages).toHaveLength(10);
  });

  it.each([
    ['people', HOME_DELTA, 'contacts'],
    ['folders', '/me/contactFolders', 'contacts'],
    ['groups', '/me/distributionLists', 'contact_groups'],
  ])('two tokens that take turns, without rows (%s): the empty pages stop it', async (...at) => {
    const [, path, object] = at;
    const t = await start();
    t.s.fault = inTurn(path, () => []);
    const fields = fieldsOf(object);
    let cursor: string | null = null;
    while (decodeURIComponent(t.s.requests.at(-1)?.path ?? '') !== `/v1.0${path}`) {
      const page: ReadPage = await t.s.goodPage(t.open, { object, fields, cursor });
      cursor = page.page.cursor;
    }
    if (cursor === null) throw new Error('the list is at its end');
    const { end, pages } = await slices(t, { object, state: underWay(cursor, EMPTY_PAGES - 5) });
    expect(end).toMatchObject({ state: 'stopped', code: 'bad_answer' });
    expect(pages).toHaveLength(5);
  });

  // TIMPVM-F1, repaired by TIMPV1: a page with `deleted` is not an empty one. Before, this read
  // ended in `bad_answer` at the 6,000th page of deletions in a row, although the vendor answered well.
  it('a read of changes with more than 6,000 pages of deletions in a row is read to its end (TIMPVM-F1)', async () => {
    const t = await start();
    const mark = (await read(t)).mark as string;
    const gone = Array.from({ length: 12 }, (_, i) => DEFAULT_ID(i + 1));
    for (const id of gone) worldOf(t).deleteRow('contacts', id);
    // The read goes on where the first people were named as deleted.
    const states: ReadState[] = [];
    const calm = await t.s.drive('contacts', {
      since: { at: AT, mark },
      afterPage: (d) => {
        if (d.deleted.length > 0 && d.state !== null) states.push(d.state);
      },
    });
    expect(calm.end.state).toBe('done');
    expect(sorted(calm.deleted)).toEqual(sorted(gone));
    const [first] = states;
    if (first === undefined) throw new Error('no page named a deleted person');
    const state = { ...first, emptyPages: EMPTY_PAGES - 2, emptyInAll: EMPTY_PAGES - 2 };
    t.s.outcomes.length = 0;
    const { end, pages } = await slices(t, { mark, state });
    // The vendor answered well: a 404 is how it says that a person is gone.
    for (const said of t.s.outcomes) {
      expect(said.ok || said.status === 404).toBe(true);
    }
    // The pages around the old limit handed on whom they found gone, and no row.
    expect(pages.slice(0, 2).map((page) => [page.ids.length, page.deleted?.length])).toEqual([
      [0, 1],
      [0, 1],
    ]);
    expect(end).toMatchObject({ state: 'done' });
  });
});

// ---------- H6 ----------

describe('H6 sizes', () => {
  const tooMuch = (idChars: number): Vendor => {
    const id = (kind: string, n: number) => `${kind}${n}-`.padEnd(idChars, 'x');
    const token = (kind: string, chars: number) => `${kind}-`.padEnd(chars, 'y');
    return {
      import_home: () => ({ rows: [{ id: 'p', parentFolderId: 'h'.repeat(500) }] }),
      import_folders: ({ folder, skip_token: skip }) => {
        if (folder !== undefined) return { rows: [] };
        const from = skip === undefined ? 0 : 100;
        const rows = Array.from({ length: 100 }, (_, i) => ({ id: id('f', from + i) }));
        return { rows, ...(from === 0 && { next: token('list', 8_192) }) };
      },
      import_page: ({ folder = '', skip_token: skip }): Said => {
        if (skip !== undefined) return { rows: [], delta: token('d', 2_000) };
        // Every twentieth folder fills the queue: 19 ids of 500 characters.
        const full = /^(f\d*0-|h)/.test(String(folder));
        const rows = Array.from({ length: full ? 19 : 0 }, (_, i) =>
          removed(`${String(folder).slice(0, 8)}q${i}-`.padEnd(500, 'z')),
        );
        return { rows, next: token('page', 8_192) };
      },
      import_person: () => 404,
      import_folder: () => ({ folder: { displayName: 'x' } }),
    };
  };

  it.each([
    ['200 folders with ids of 180 characters', 180, ['changes_not_kept']],
    ['folders with ids of 500 characters', 500, ['too_many_folders', 'changes_not_kept']],
  ])(
    '%s, tokens of 2,000 and 8,192 and a full queue: all fits, and it is said once',
    async (_what, chars, said) => {
      const r = await drain(tooMuch(chars));
      expect(r.code).toBeNull();
      // `drain` holds each cursor and the mark against 65,536.
      expect(r.longest).toBeGreaterThan(50_000);
      expect(codes(r)).toEqual(said);
      expect(r.deleted.length).toBeGreaterThan(19 * 8);
      expect(JSON.parse(r.mark as string)).toEqual({ v: 1, none: true });
      const next = await drain(tooMuch(chars), { mark: r.mark });
      expect(next).toMatchObject({ code: 'cursor_expired', asked: [], pages: 0 });
    },
  );

  it('through the gate: 200 folders with tokens of 2,000 characters', async () => {
    const t = await start();
    const world = small(t);
    world.longTokens(2_000);
    world.addFolders(195);
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(sorted(ids(r))).toEqual(sorted(smallMailbox().keys()));
    expect(codes(r)).toEqual(['changes_not_kept']);
    expect(Math.max(...r.cursors.map((c) => c.length))).toBeLessThanOrEqual(65_536);
    const before = t.s.handed.length;
    expect((await read(t, { mark: r.mark })).code).toBe('cursor_expired');
    expect(t.s.handed).toHaveLength(before);
  });

  it('tokens of 8,192 characters go out and come back; one more is bad_answer', async () => {
    const t = await start();
    small(t).longTokens(8_192);
    const r = await read(t, { size: 2 });
    expect([r.code, r.rows.length]).toEqual([null, 15]);
    small(t).longTokens(8_193);
    expect((await read(t, { size: 2 })).code).toBe('bad_answer');
  });

  it('one person with 5,000 addresses, in a page of nearly 4 MB', async () => {
    const t = await start();
    const emailAddresses = Array.from({ length: 5_000 }, (_, i) => ({
      name: `Name ${i}`,
      address: `a${i}@example.com`,
    }));
    const rows = [whole('p1', { emailAddresses }), whole('p2', { displayName: 'Ada' })];
    const body = JSON.stringify({ value: rows, ...deltaLink() });
    const padded = (length: number) => body.replace('"value"', `"x":"","value"`).padEnd(length);
    const upTo = (length: number): Fault =>
      only(HOME_DELTA, () => ({ ...json({}), body: padded(length) }));
    t.s.fault = upTo(SOURCE_LIMITS.answerBytes);
    const fields = fieldsOf('contacts');
    const { end, pages } = await slices(t);
    expect(end.state).toBe('done');
    const [first] = pages;
    expect(first?.ids).toEqual(['p1', 'p2']);
    const column = (key: string) => fields.findIndex((field) => field.key === key);
    const cells = first?.table.rows[0] ?? [];
    expect(cells[column('email')]).toBe('a0@example.com');
    // The runner cuts the cell and counts it.
    expect(cells[column('emailAddresses')]).toHaveLength(SOURCE_LIMITS.cellChars);
    expect(end.read.cutCells).toBe(1);
    // One byte more, whatever the size: the read stops and says so.
    t.s.fault = upTo(SOURCE_LIMITS.answerBytes + 1);
    expect((await slices(t)).end).toMatchObject({ state: 'stopped', code: 'too_large' });
  });
});

// ---------- H7 ----------

/** The best of a few runs, in ms: what else the machine does only makes one slower. */
function quickest(run: () => void, enough: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 6 && best > enough; i += 1) {
    const from = performance.now();
    run();
    best = Math.min(best, performance.now() - from);
  }
  return best;
}

describe('H7 slow patterns', () => {
  const src = new URL('../../../src/', import.meta.url);
  const FILES = [
    'connectors/types/microsoft.ts',
    'intake/sources/microsoft-contacts-parts.ts',
    'intake/sources/microsoft_contacts.ts',
    'intake/sources/cells.ts',
  ];
  /** A literal: after a sign or a space, and with its classes whole. */
  const LITERAL =
    /(?<=[\s=(,:!])\/(?![\s*/])((?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+)\/([dgimsuvy]*)/g;
  const patterns = FILES.flatMap((file) => {
    const text = readFileSync(new URL(file, src), 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');
    return [...text.matchAll(LITERAL)].map(([, body = '', flags]): [string, RegExp] => [
      file,
      new RegExp(body, flags),
    ]);
  });
  const long = (part: string, end = '') =>
    `${part.repeat(Math.ceil(100_000 / part.length)).slice(0, 100_000)}${end}`;
  const TEXTS = [
    ...['a', '0', ' ', '=', '-', '/', '?', '%', '\\', '\\u', '\\u0000', '/o=', '=?', '#', '\n'],
    ...['https://', '$skiptoken=a&', '2026-01-01', '\uD83D', '\u{1F600}', 'delta', '{', '"'],
  ].flatMap((part) => [long(part), long(part, '\n'), long(part, '"')]);
  for (const start of ['https://', '2026-01-01T00:00:00.', '2026-01-01 ', '/o=', 'delta']) {
    TEXTS.push(`${start}${long('0')}`, `${start}${long('0', '!')}`);
  }

  it('every regular expression on 100,000 characters takes under 50 ms', () => {
    expect(patterns.length).toBeGreaterThan(12);
    for (const [file, pattern] of patterns) {
      TEXTS.forEach((text, i) => {
        const ms = quickest(() => void text.replace(pattern, ''), 50);
        expect(ms, `${file} ${pattern.source} on text ${i}`).toBeLessThan(50);
      });
    }
  });

  it('everything that reads a text of the vendor takes it as quickly', () => {
    const operation = connector.operations.find((o) => o.key === 'import_page');
    const link = (text: string) => {
      const body = Buffer.from(JSON.stringify({ value: [], [NEXT]: text }));
      return operation?.read({ status: 200, headers: {}, body } as unknown as EgressResponse);
    };
    for (const [i, text] of TEXTS.entries()) {
      const readers: [string, () => unknown][] = [
        ['id', () => isId(text)],
        ['place', () => readPlace(text)],
        ['group place', () => readGroupPlace(text)],
        ['mark', () => readMark(text)],
        ['folder name', () => folderName(text)],
        ['link', () => link(text)],
        ['link after our host', () => link(`${API}/${text}?$skiptoken=${text}`)],
      ];
      for (const [name, run] of readers) {
        expect(quickest(run, 50), `${name}, text ${i}`).toBeLessThan(50);
      }
      const row = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, text]));
      expect(
        quickest(() => personCells(row, text), 250),
        `person ${i}`,
      ).toBeLessThan(250);
      const group = Object.fromEntries(GROUP_FIELDS.map((field) => [field.key, text]));
      expect(
        quickest(() => groupCells(group), 100),
        `group ${i}`,
      ).toBeLessThan(100);
    }
  });

  it('a name as long as an answer is read once, not once for each of 1,000 rows', async () => {
    const name = 'n\u0000'.repeat(50_000);
    const rows = Array.from({ length: 1_000 }, (_, i) => whole(`p${i}`));
    const vendor: Vendor = {
      import_page: () => ({ rows, delta: 'd' }),
      import_folder: () => ({ folder: { displayName: name } }),
    };
    const place: Place = {
      v: 1,
      s: 'rest',
      n: 1,
      home: 'h',
      token: 'd',
      folders: [['f', null]],
    };
    const q = { object: 'contacts', fields: PEOPLE_FIELDS, params: {}, size: 100, since: null };
    const once = quickest(() => folderName(name), 0);
    const limit = 50 * once + 250;
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 6 && best > limit; i += 1) {
      const from = performance.now();
      const cursor = JSON.stringify(place);
      const answer = await microsoftContacts.read(contextOf(vendor, []), { ...q, cursor });
      best = Math.min(best, performance.now() - from);
      expect(answer.ok && answer.value.table.rows[999]?.[2]).toBe('n'.repeat(255));
    }
    // Once for each row it would be 1,000 times `once`.
    expect(best).toBeLessThan(limit);
  });

  it('1,000 rows that are all to be left out, and 200 folders named over and over', () => {
    let at: Place = { v: 1, s: 'top', home: null, token: null, folders: [] };
    const rows = Array.from({ length: 1_000 }, (_, i) => ({
      id: `${i % 300}`.padStart(150, 'f'),
      parentFolderId: `up${i}`,
    }));
    const ms = quickest(() => {
      const added = addFolders(at, rows);
      if (added !== null) at = added.place;
    }, 50);
    expect(ms).toBeLessThan(50);
    expect([at.folders.length, at.up?.length]).toEqual([200, 5]);
  });
});

// ---------- H8 ----------

/** What happens to the mailbox, a step at a time, each `every` pages after the one before. */
interface Change {
  name: string;
  options?: MicrosoftWorldOptions;
  before?: (world: MicrosoftWorld, mailbox: Map<string, string>) => void;
  steps: ((world: MicrosoftWorld, mailbox: Map<string, string>) => void)[];
}

const without = (mailbox: Map<string, string>, ...folders: string[]) => {
  for (const [id, folder] of [...mailbox]) if (folders.includes(folder)) mailbox.delete(id);
};
const person =
  (id: string, to: string): Change['steps'][number] =>
  (world, mailbox) => {
    world.movePerson(id, to);
    mailbox.set(id, to);
  };
/** The folder the step before made. */
const newest = (mailbox: Map<string, string>) => mailbox.get(DEFAULT_ID(3)) ?? '';
const intoNew: Change['steps'][number] = (world, mailbox) => {
  const [folder = ''] = world.addFolders(1, KUNDER_ID);
  world.movePerson(DEFAULT_ID(3), folder);
  mailbox.set(DEFAULT_ID(3), folder);
};
const emptied = (defaultListed: boolean): Change => ({
  name: `the default folder is empty at first and filled later (listed: ${defaultListed})`,
  options: { defaultListed },
  before: (world, mailbox) => {
    world.emptyDefault();
    without(mailbox, HOME_ID);
  },
  steps: [person(KUNDER_PERSON_ID(1), HOME_ID), person(PRIVAT_PERSON_ID(1), HOME_ID)],
});

const CHANGES: Change[] = [
  { name: 'a folder put below another', steps: [(w) => w.moveFolder(LEVERANTORER_ID, KUNDER_ID)] },
  {
    name: 'a folder with folders put below the default one, and a person into it',
    steps: [(w) => w.moveFolder(NORR_ID, HOME_ID), person(DEFAULT_ID(1), NORR_ID)],
  },
  {
    name: 'a folder renamed, and a person into it',
    steps: [(w) => w.renameFolder(NORR_ID, 'Söder'), person(LEVERANTOR_PERSON_ID(1), NORR_ID)],
  },
  {
    name: 'a folder removed with the folders below it',
    steps: [
      (world, mailbox) => {
        world.removeFolder(KUNDER_ID);
        without(mailbox, KUNDER_ID, NORR_ID);
      },
    ],
  },
  {
    name: 'a person into a new folder, which is then removed',
    steps: [
      intoNew,
      (world, mailbox) => {
        world.removeFolder(newest(mailbox));
        mailbox.delete(DEFAULT_ID(3));
      },
    ],
  },
  {
    name: 'a person into a new folder, and on into one read before or after',
    steps: [intoNew, person(DEFAULT_ID(3), KUNDER_ID), person(DEFAULT_ID(3), LEVERANTORER_ID)],
  },
  emptied(true),
  emptied(false),
];

describe('H8 nothing is lost without a word', () => {
  it.each(CHANGES)(
    '$name: at every stage of a whole read and of one of changes, right after the next',
    async ({ options, before, steps }) => {
      const t = await start(options, true);
      /** One read; one that says that it has lost its place is made anew, from nothing. */
      const settled = async (
        mark: string | null,
        table: Map<string, string | null>,
        after?: Options['after'],
      ): Promise<Read> => {
        const r = await read(t, { size: 2, mark, table, ...(after && { after }) });
        if (r.code === null) return r;
        expect(r.code).toBe('cursor_expired');
        table.clear();
        const anew = await read(t, { size: 2, table });
        expect(anew.code).toBeNull();
        return anew;
      };
      for (const during of ['whole', 'changes'] as const) {
        let pages = 1;
        for (let stage = 0; stage <= pages; stage += 1) {
          const world = small(t, options);
          const mailbox = smallMailbox();
          before?.(world, mailbox);
          const table = new Map<string, string | null>();
          const left = [...steps];
          const step = (page: number) => {
            // Two pages lie between two steps, so that each can fall into a lookup.
            if (page >= stage && (page - stage) % 2 === 0) left.shift()?.(world, mailbox);
          };
          let mark: string | null = null;
          if (during === 'changes') mark = (await read(t, { size: 2, table })).mark;
          step(0);
          const first = await settled(mark, table, step);
          pages = Math.max(pages, first.pages);
          for (const late of left.splice(0)) late(world, mailbox);
          const next = await settled(first.mark, table);
          expect({ during, stage, ids: sorted(table.keys()) }).toEqual({
            during,
            stage,
            ids: sorted(mailbox.keys()),
          });
          if (stage % 5 > 0) continue;
          // And nothing is left to say.
          const quiet = await read(t, { mark: next.mark });
          expect([quiet.code, ids(quiet), quiet.deleted]).toEqual([null, [], []]);
        }
        expect(pages).toBeGreaterThan(8);
      }
    },
    600_000,
  );

  it('a folder of the mark that answers 404, wherever it is asked: never folder_gone', async () => {
    const t = await start();
    const world = small(t);
    const mark = (await read(t)).mark as string;
    world.movePerson(DEFAULT_ID(1), NORR_ID);
    world.movePerson(DEFAULT_ID(2), KUNDER_ID);
    for (const folder of [HOME_ID, KUNDER_ID, NORR_ID, ALDRE_ID, LEVERANTORER_ID, PRIVAT_ID]) {
      const at = `/me/contactFolders/${folder}`;
      const named = [NORR_ID, KUNDER_ID].includes(folder) ? [at] : [];
      for (const path of [`${at}/childFolders`, `${at}/contacts/delta`, ...named]) {
        t.s.fault = only(path, faults.status(404));
        const r = await read(t, { mark });
        expect([path, r.code, codes(r)]).toEqual([path, 'cursor_expired', []]);
      }
    }
  });

  it('a name that is gone after a page of its people was handed on: read anew, not passed over', async () => {
    const t = await start();
    small(t);
    let asked = 0;
    t.s.fault = only(`/me/contactFolders/${KUNDER_ID}`, (req, real) => {
      asked += 1;
      return asked === 1 ? real() : faults.status(404)(req, real);
    });
    const r = await read(t, { size: 2 });
    // The first two would stay in the table for good, since no token of the folder is kept.
    expect(ids(r)).toContain(KUNDER_PERSON_ID(1));
    expect([r.code, codes(r)]).toEqual(['cursor_expired', []]);
  });

  it('a new folder that goes after a lookup handed on a person of it: read anew', async () => {
    const t = await start();
    const world = small(t);
    const table = new Map<string, string | null>();
    const mark = (await read(t, { table })).mark;
    const [folder = ''] = world.addFolders(1);
    world.movePerson(DEFAULT_ID(1), folder);
    const r = await read(t, {
      mark,
      table,
      after: (_n, { page }) => {
        if (page.ids.includes(DEFAULT_ID(1))) world.removeFolder(folder);
      },
    });
    expect([r.code, codes(r)]).toEqual(['cursor_expired', []]);
    // Without a person handed on, a new folder that goes is passed over and said.
    const [other = ''] = world.addFolders(1);
    t.s.fault = only(`/me/contactFolders/${other}/contacts/delta`, faults.status(404));
    const calm = await read(t);
    expect([calm.code, codes(calm)]).toEqual([null, ['folder_gone']]);
  });

  it('`delta` for an id: bad_answer, never a row or a name, and nobody is asked for it', async () => {
    const t = await start();
    small(t);
    for (const id of ['delta', 'Delta']) {
      const cases: [Fault, string][] = [
        [only(HOME_DELTA, list([whole(id, { displayName: 'x' })], deltaLink())), 'contacts'],
        [only(HOME_DELTA, list([removed(id)], deltaLink())), 'contacts'],
        [only('/me/contactFolders', list([{ id }])), 'contacts'],
        [only('/me/distributionLists', list([{ id }])), 'contact_groups'],
      ];
      for (const [fault, object] of cases) {
        t.s.fault = fault;
        const r = await read(t, { object });
        expect([r.code, ids(r).includes(id)]).toEqual(['bad_answer', false]);
      }
    }
    const asked = t.s.requests.map((q) => decodeURIComponent(q.path));
    expect(asked.filter((path) => /(contacts|Folders|Lists)\/delta$/i.test(path))).toEqual(
      asked.filter((path) => path === `/v1.0${HOME_DELTA}`),
    );
    // A list in place of the one thing that was asked for is no person and no group either.
    for (const id of ['delta', 'Delta']) {
      t.s.fault = only(`/me/distributionLists/${GROUP_IDS.styrelsen}`, says({ id }));
      const r = await read(t, { object: 'contact_groups' });
      expect([r.code, ids(r).includes(id)]).toEqual(['bad_answer', false]);
    }
    const people = [whole('p1')];
    t.s.fault = both(
      only(HOME_DELTA, list([removed('p1')], deltaLink())),
      only('/me/contacts/p1', list(people)),
      only(`/me/distributionLists/${GROUP_IDS.styrelsen}`, list([{ id: 'g' }])),
    );
    expect(await read(t)).toMatchObject({ code: 'bad_answer', rows: [], deleted: [] });
    expect(await read(t, { object: 'contact_groups' })).toMatchObject({
      code: 'bad_answer',
      rows: [],
    });
  });

  it('a person in the answers of two folders is there once, as the later one says', async () => {
    const t = await start();
    const world = small(t);
    const table = new Map<string, string | null>();
    const twice = whole(KUNDER_PERSON_ID(1), { parentFolderId: HOME_ID });
    t.s.fault = only(HOME_DELTA, list([twice], deltaLink()));
    const r = await read(t, { table });
    expect(r.code).toBeNull();
    expect(ids(r).filter((id) => id === KUNDER_PERSON_ID(1))).toHaveLength(2);
    expect(table.get(KUNDER_PERSON_ID(1))).toBe('Kunder');
    expect(world).toBe(worldOf(t));
  });

  it.each([204, 304])(
    'an empty %i at every place of every list',
    async (status) => {
      const empty = faults.empty(status);
      const t = await start();
      const calm = await read(t);
      // The question for the default folder is no list of the read: its people name it as well.
      t.s.fault = only('/me/contacts', empty);
      const unnamed = await read(t);
      expect([unnamed.code, codes(unnamed), ids(unnamed).length]).toEqual([
        null,
        [],
        ids(calm).length,
      ]);
      // An empty body is no list, at the first request of one either: what it holds would be lost.
      for (const path of [
        HOME_DELTA,
        '/me/contactFolders',
        `/me/contactFolders/${KUNDER_ID}/childFolders`,
        `/me/contactFolders/${KUNDER_ID}/contacts/delta`,
      ]) {
        t.s.fault = only(path, empty);
        for (const mark of [null, calm.mark]) {
          const r = await read(t, { mark });
          expect([path, r.code, r.mark, r.deleted]).toEqual([path, 'bad_answer', null, []]);
        }
      }
      t.s.fault = only('/me/distributionLists', empty);
      expect((await read(t, { object: 'contact_groups' })).code).toBe('bad_answer');

      // With a token or a number of a list: its rest would be lost.
      for (const lists of ['skip', 'token'] as const) {
        await t.s.close();
        const u = await start({ lists });
        worldOf(u).longTokens(40);
        worldOf(u).addFolders(101, KUNDER_ID);
        worldOf(u).addGroups(100);
        const going = (path: string) =>
          when((p, url) => p === `/v1.0${path}` && /skip(token)?=/.test(url), empty);
        for (const [path, object] of [
          [HOME_DELTA, 'contacts'],
          [`/me/contactFolders/${KUNDER_ID}/childFolders`, 'contacts'],
          ['/me/distributionLists', 'contact_groups'],
        ] as const) {
          u.s.fault = going(path);
          expect([path, (await read(u, { object })).code]).toEqual([path, 'bad_answer']);
        }
      }
    },
    240_000,
  );
});

// ---------- H9 ----------

describe('H9 rows that are not whole', () => {
  const answering = (rows: Json, person: (id: string) => Json): Fault =>
    both(
      only(HOME_DELTA, list(rows, deltaLink())),
      when(
        (path) => /^\/v1\.0\/me\/contacts\/p\d+$/.test(path),
        (req) => json(person(req.path.split('/').at(-1) as string)),
      ),
    );

  it('a changed row without any one of its members is looked up; null for it is a row', async () => {
    const t = await start();
    small(t);
    const mark = (await read(t)).mark;
    const members = PEOPLE_MEMBERS.filter((name) => name !== 'id');
    const less = members.map((name, i) => {
      const { [name]: _, ...rest } = whole(`p${i}`, { displayName: 'From the page' });
      return rest;
    });
    t.s.fault = answering([...less, whole('p99', { displayName: null })], (id) =>
      whole(id, { displayName: 'Looked up', parentFolderId: HOME_ID }),
    );
    const r = await read(t, { mark });
    expect(r.code).toBeNull();
    const names = new Map(r.rows.map(({ id, cells }) => [id, cells.displayName]));
    expect(names.size).toBe(members.length + 1);
    expect(r.rows).toHaveLength(members.length + 1);
    members.forEach((_, i) => {
      expect(names.get(`p${i}`)).toBe('Looked up');
    });
    expect(names.get('p99')).toBeNull();
  });

  it('a deleted row that carries members is no row', async () => {
    const t = await start();
    const row = whole(DEFAULT_ID(1), { displayName: 'Still here', '@removed': null });
    const gone = whole('gone', { displayName: 'Still here', '@removed': { reason: 'deleted' } });
    t.s.fault = only(HOME_DELTA, list([row, gone], deltaLink()));
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.deleted).toEqual(['gone']);
    const names = r.rows.map(({ cells }) => cells.displayName);
    expect(names).not.toContain('Still here');
    expect(ids(r)).toContain(DEFAULT_ID(1));
  });

  it.each<[string, Json]>([
    ['another id', whole('p2', { parentFolderId: HOME_ID })],
    ['the id in capitals', whole('P1', { parentFolderId: HOME_ID })],
    ['no id', { ...NONE, parentFolderId: HOME_ID }],
    ['no members', { id: 'p1', parentFolderId: HOME_ID }],
    ['a folder that is null', whole('p1')],
    ['a folder that is a number', whole('p1', { parentFolderId: 7 })],
    ['a folder that is empty', whole('p1', { parentFolderId: '' })],
    ['a folder that is no id', whole('p1', { parentFolderId: 'a/../b' })],
  ])('a lookup that answers with %s is bad_answer, and nobody is deleted', async (_n, body) => {
    const t = await start();
    t.s.fault = answering([removed('p1')], () => body);
    expect(await read(t)).toMatchObject({ code: 'bad_answer', rows: [], deleted: [] });
  });

  it('a lookup that answers with a folder nobody knows: deleted, until it is known', async () => {
    const t = await start();
    const world = small(t);
    const mark = (await read(t)).mark;
    const [folder = ''] = world.addFolders(1);
    world.movePerson(DEFAULT_ID(1), folder);
    // The walk does not name the new folder yet.
    t.s.fault = only('/me/contactFolders', async (_req, real) => {
      const reply = await real();
      if ('hang' in reply) return reply;
      const body = JSON.parse(String(reply.body)) as { value: JsonObject[] };
      return {
        ...reply,
        body: JSON.stringify({ value: body.value.filter((f) => f.id !== folder) }),
      };
    });
    const table = new Map<string, string | null>();
    const r = await read(t, { mark, table });
    expect([r.code, r.deleted]).toEqual([null, [DEFAULT_ID(1)]]);
    t.s.fault = null;
    const next = await read(t, { mark: r.mark, table });
    expect(next.code).toBeNull();
    expect(table.get(DEFAULT_ID(1))).toBe('Mapp 1');
  });
});

// ---------- H10 ----------

const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const SCOPES = ['Contacts.Read', 'User.Read', 'offline_access'];
const VENDOR_TEXT = 'AADSTS50076: a second factor is needed';

interface Posts {
  forms: URLSearchParams[];
  answers: JsonObject[];
  /** Changes the answer of the token address. */
  change: (res: EgressResponse) => EgressResponse;
}

/** The fake answers at `/token` only, so the vendor's own address is held here first. */
function signInAt(): Posts {
  const posts: Posts = { forms: [], answers: [], change: (res) => res };
  const gate = egress();
  setEgressForTests({
    check: (url, policy) => gate.check(url, policy),
    async request(req: EgressRequest, policy) {
      if (req.method === 'GET') return gate.request(req, policy);
      expect(req.url).toBe(TOKEN_URL);
      const url = 'https://login.microsoftonline.com/token';
      const res = posts.change(await gate.request({ ...req, url }, policy));
      posts.forms.push(new URLSearchParams(String(req.body)));
      posts.answers.push(JSON.parse(Buffer.from(res.body).toString('utf8')) as JsonObject);
      return res;
    },
  });
  return posts;
}

/** The token the vendor takes now runs out in 30 s. */
async function runsOut(t: Started, posts: Posts): Promise<void> {
  const last = posts.answers.at(-1) as
    | { access_token?: string; refresh_token?: string }
    | undefined;
  await storeTokens(t.s.db, t.s.actor, {
    connectionId: t.s.connectionId,
    flow: 'code',
    tokens: {
      accessToken: last?.access_token ?? t.s.planted.oauthAccessToken ?? '',
      refreshToken: last?.refresh_token ?? t.s.planted.oauthRefreshToken ?? '',
      expiresAt: new Date(Date.now() + 30_000),
      scopes: SCOPES,
    },
    kind: 'connect',
  });
}

const refusing =
  (body: JsonObject, status = 400) =>
  (res: EgressResponse) => ({
    ...res,
    status,
    body: Buffer.from(JSON.stringify(body)),
  });

describe('H10 sign-in', () => {
  it('a token that ends in the middle of a read is renewed, each time with the newest refresh token', async () => {
    const t = await start();
    small(t);
    const posts = signInAt();
    const r = await read(t, {
      size: 2,
      after: async (page) => {
        if (page % 5 === 0 && page <= 15) await runsOut(t, posts);
      },
    });
    expect(r.code).toBeNull();
    expect(sorted(ids(r))).toEqual(sorted(smallMailbox().keys()));
    expect(posts.forms).toHaveLength(3);
    const used = posts.forms.map((form) => form.get('refresh_token'));
    const given = posts.answers.map((answer) => answer.refresh_token);
    expect(used).toEqual([t.s.planted.oauthRefreshToken, ...given.slice(0, 2)]);
    expect(new Set(used).size).toBe(3);
  });

  it.each([
    ['invalid_grant', refusing({ error: 'invalid_grant', error_description: VENDOR_TEXT })],
    [
      'interaction_required',
      refusing({ error: 'interaction_required', suberror: 'basic_action', claims: '{"a":1}' }),
    ],
  ])(
    '%s in the middle of a read is signed_out, and the read can go on after a new sign-in',
    async (_name, change) => {
      const t = await start();
      small(t);
      const posts = signInAt();
      posts.change = change;
      const r = await read(t, {
        size: 2,
        after: async (page) => {
          if (page === 4) await runsOut(t, posts);
        },
      });
      expect([r.code, r.pages]).toEqual(['signed_out', 4]);
      // The runner stops with the same code and keeps the place.
      const cursor = r.cursors.at(-1) as string;
      const { end, pages } = await slices(t, { state: underWay(cursor, 0) });
      expect(end).toMatchObject({ state: 'stopped', code: 'signed_out', read: { cursor } });
      expect([pages, posts.forms.length]).toEqual([[], 1]);
      await storeTokens(t.s.db, t.s.actor, {
        connectionId: t.s.connectionId,
        flow: 'code',
        tokens: {
          accessToken: t.s.planted.oauthAccessToken ?? '',
          refreshToken: t.s.planted.oauthRefreshToken ?? '',
          expiresAt: new Date(Date.now() + 7_200_000),
          scopes: SCOPES,
        },
        kind: 'connect',
      });
      const rest = await read(t, { cursor, size: 2 });
      expect(rest.code).toBeNull();
      expect(sorted([...ids(r), ...ids(rest)])).toEqual(sorted(smallMailbox().keys()));
    },
  );

  it('a refresh token over the limit is taken by nobody: a code, and no part of it', async () => {
    const t = await start();
    small(t);
    listen();
    const posts = signInAt();
    const long = `rt-${'x'.repeat(16_384)}`;
    posts.change = refusing({ access_token: 'at', refresh_token: long, expires_in: 3_600 }, 200);
    await runsOut(t, posts);
    const r = await read(t);
    expect(r).toMatchObject({ code: 'signed_out', pages: 0 });
    const seen = `${textOf(r)}${textOf(await recordsOf(t.s))}${logged.join('\n')}`;
    expect(seen).not.toContain('x'.repeat(100));
  });

  it.each([
    [401, 'signed_out', { error: { code: 'InvalidAuthenticationToken', message: VENDOR_TEXT } }],
    [401, 'signed_out', { error: { code: 'insufficient_claims', message: VENDOR_TEXT } }],
    [403, 'not_allowed', { error: { code: 'ErrorAccessDenied', message: VENDOR_TEXT } }],
    [403, 'not_allowed', { error: { code: 'NoLicense', message: VENDOR_TEXT } }],
  ])(
    'a %i at any stage is %s (%j)',
    async (status, code, body) => {
      const t = await start();
      const world = small(t);
      const calm = await read(t, { size: 2 });
      world.movePerson(DEFAULT_ID(1), NORR_ID);
      for (const mark of [null, calm.mark]) {
        const before = t.s.requests.length;
        expect((await read(t, { size: 2, mark })).code).toBeNull();
        const requests = t.s.requests.length - before;
        expect(requests).toBeGreaterThan(15);
        for (let stage = 0; stage < requests; stage += 1) {
          let n = 0;
          t.s.fault = (_req, real) => {
            n += 1;
            return n > stage ? json(body, status) : real();
          };
          const r = await read(t, { size: 2, mark });
          expect([stage, r.code, codes(r)]).toEqual([stage, code, []]);
          expect(r.deleted).not.toContain(DEFAULT_ID(1));
        }
        t.s.fault = null;
      }
    },
    240_000,
  );

  it('a mailbox that is not in the cloud: not_found at the first call, and no row', async () => {
    const t = await start();
    const body = { error: { code: 'MailboxNotEnabledForRESTAPI', message: VENDOR_TEXT } };
    t.s.fault = says(body, 404);
    expect(await read(t)).toMatchObject({ code: 'not_found', pages: 0 });
    expect(t.s.requests).toHaveLength(1);
    expect((await read(t, { object: 'contact_groups' })).code).toBe('not_found');
    expect((await slices(t)).end).toMatchObject({ state: 'stopped', code: 'not_found' });
  });
});

// ---------- H11 ----------

/** A text in the escapes of JSON: the same to a parser, another one to a search of the bytes. */
const escaped = (text: string) =>
  [...Array(text.length).keys()]
    .map((i) => `\\u${text.charCodeAt(i).toString(16).padStart(4, '0')}`)
    .join('');

describe('H11 secrets', () => {
  /**
   * The planted values in every text of an answer, the address of the account and a name of each
   * group in their list among them, in every form the gate cleans. Both tokens also stand there in
   * escapes, which only the cleaning of the parsed answer finds.
   */
  function echoing(t: Started): Fault {
    const { oauthAccessToken = '', oauthRefreshToken = '' } = t.s.planted;
    const freeText = [...microsoftFake.freeText, 'mail', 'userPrincipalName'];
    const mark = '@@escaped@@';
    const echo = faults.echo({ ...microsoftFake, freeText }, [
      oauthAccessToken,
      oauthRefreshToken,
      mark,
    ]);
    return async (req, real) => {
      const reply = await echo(req, async () => {
        const answer = await real();
        if ('hang' in answer || req.path !== '/v1.0/me/distributionLists') return answer;
        const { value, ...body } = JSON.parse(String(answer.body)) as { value: JsonObject[] };
        return json({ ...body, value: value.map((row) => ({ ...row, displayName: 'x' })) });
      });
      if ('hang' in reply) return reply;
      const both = `${escaped(oauthRefreshToken)} ${escaped(oauthAccessToken)}`;
      return { ...reply, body: String(reply.body).replaceAll(mark, both) };
    };
  }
  const marksIn = (value: unknown) => textOf(value).split('[secret]').length - 1;

  it('at each question the echo comes to the source as data, and it comes there cleaned', async () => {
    const t = await start();
    small(t);
    t.s.fault = echoing(t);
    /** What the source was told and what it answered. */
    const asked = async (ask: () => Promise<unknown>) => {
      const from = t.s.outcomes.length;
      const answer = await ask();
      const told = t.s.outcomes.slice(from);
      expect(told.every((outcome) => outcome.ok)).toBe(true);
      for (const [name, value] of Object.entries(t.s.planted)) {
        expect(foundIn(textOf([told, answer]), formsOf(name, value))).toEqual([]);
      }
      return { told, answer };
    };
    // Four forms of each of the two values, and each in escapes.
    const all = 10;
    const account = await asked(() => askSource(t.open, 'account', {}));
    expect(marksIn(account.told)).toBeGreaterThanOrEqual(all);
    expect(marksIn(account.answer)).toBeGreaterThanOrEqual(all);
    // The answers to these two hold constant names only: of `objects` what the source was told
    // counts, and for `fields` nobody is asked.
    const objects = await asked(() => askSource(t.open, 'objects', { cursor: null, params: {} }));
    expect(marksIn(objects.told)).toBeGreaterThanOrEqual(all);
    expect(marksIn(objects.answer)).toBe(0);
    for (const object of ['contacts', 'contact_groups']) {
      const requests = t.s.handed.length;
      const q = { object, cursor: null, params: {} };
      const fields = await asked(() => askSource(t.open, 'fields', q));
      expect([fields.told, t.s.handed.length]).toEqual([[], requests]);
      const pages: ReadPage[] = [];
      const page = await asked(() =>
        read(t, { object, after: (_n, one) => void pages.push(one) }).then((r) => {
          expect(r.code).toBeNull();
          return pages;
        }),
      );
      expect(marksIn(page.told)).toBeGreaterThanOrEqual(all);
      const withRows = pages.filter(({ page: { ids: found } }) => found.length > 0);
      expect(withRows.length).toBeGreaterThan(2);
      for (const one of withRows) expect(marksIn(one)).toBeGreaterThanOrEqual(all);
    }
  });

  it('no token of the sign-in is in a page, notice, cursor, mark, code, record or log line', async () => {
    const t = await start();
    listen();
    const planted = Object.entries(t.s.planted);
    expect(planted.map(([name]) => name)).toEqual(['oauthAccessToken', 'oauthRefreshToken']);
    const values = planted.map(([, value]) => value);
    const seen: unknown[] = [];
    const all = async (fault: Fault | null, mark: string | null) => {
      t.s.fault = fault;
      for (const object of ['contacts', 'contact_groups']) {
        const r = await read(t, {
          object,
          size: 2,
          mark: object === 'contacts' ? mark : null,
          after: (_n, page) => void seen.push(page),
        });
        seen.push(r);
      }
      seen.push(await askSource(t.open, 'account', {}));
      seen.push(await askSource(t.open, 'objects', { cursor: null, params: {} }));
    };
    small(t);
    const mark = (await read(t)).mark;
    worldOf(t).movePerson(DEFAULT_ID(1), NORR_ID);
    for (const from of [null, mark]) await all(echoing(t), from);
    expect(textOf(seen)).toContain('[secret]');
    for (const value of values) {
      const token = encodeURIComponent(value);
      const places: Fault[] = [
        only(HOME_DELTA, list([], { [NEXT]: `${API}/x?$skiptoken=${token}` })),
        only(HOME_DELTA, list([removed(value)], { [DELTA]: `${API}/x?$deltatoken=${token}` })),
        only(HOME_DELTA, list([], { [DELTA]: `${API}/x?$deltatoken=${token}` })),
        only('/me/contactFolders', list([{ id: value, parentFolderId: value }])),
        only('/me/distributionLists', list([{ id: value }], { [NEXT]: `${API}/x?$skip=${token}` })),
        only(`/me/contactFolders/${KUNDER_ID}`, says({ displayName: value })),
        says({ error: { code: value, message: value } }, 400),
        says({ error: { code: value, message: value } }, 401),
        says(value),
      ];
      for (const fault of places) for (const from of [null, mark]) await all(fault, from);
    }
    const records = await recordsOf(t.s);
    expect(records.calls?.length).toBeGreaterThan(100);
    const texts = { seen: textOf(seen), records: textOf(records), logged: logged.join('\n') };
    for (const [name, value] of planted) {
      for (const [where, text] of Object.entries(texts)) {
        expect([where, foundIn(text, formsOf(name, value))]).toEqual([where, []]);
      }
    }
    onlyOurs(t);
  });

  it('three scopes are asked for, and all of them only read', () => {
    expect(connector.oauth?.scopes).toEqual(SCOPES);
    expect(connector.oauth?.scopes.join()).not.toMatch(/write|\.all|send|full|\.default|shared/i);
    expect(connector.secrets).toEqual([]);
    expect(connector.settings).toEqual([]);
  });
});

// ---------- H12 ----------

describe('H12 every request is a GET built from constants', () => {
  const HOSTILE: Json[] = [
    ...['', 'x', 'delta', '..', '../../users/x', '/users/x', '//foreign.example.test', '@x.test'],
    ...['https://foreign.example.test/', 'a%2F..%2Fb', "x')/$value", 'a?b=c&d#e', 'a\r\nx-a: b'],
    ...['\u0000', 'a\u0000b', 'å', '\uD800', '__proto__', SECRET, 'a+b/c=', '[secret]', '$count'],
    ...['a'.repeat(500), 'a'.repeat(501), 'a'.repeat(8_192), 'a'.repeat(100_000)],
    ...[0, -0, 1, 25, 1_000, 1_001, 1_000_000, 1_000_001, -1, 0.5, 1e308],
    ...[true, null, [], ['x'], {}, { toString: 'x' }],
  ];
  const view = { host: MICROSOFT_GRAPH_HOST, settings: {} };

  it('whatever the input: a GET to a known path of ours, or refused', () => {
    const names = ['folder', 'person', 'group', 'size', 'skip', 'skip_token', 'delta_token'];
    const others = ['method', 'url', 'path', 'host', 'headers', 'body', '__proto__', '$select'];
    let built = 0;
    let refused = 0;
    for (const { key, build } of connector.operations) {
      const bases = [{}, { size: 100 }, ...(microsoftFake.inputs[key] ?? [])];
      const inputs = bases.flatMap((base) =>
        [...names, ...others].flatMap((name) =>
          HOSTILE.map((value) => Object.fromEntries([...Object.entries(base), [name, value]])),
        ),
      );
      for (const input of inputs as JsonObject[]) {
        let request: ReturnType<typeof build>;
        try {
          request = build(view, input);
        } catch (error) {
          expect(error).toBeInstanceOf(ConnectorInputError);
          refused += 1;
          continue;
        }
        built += 1;
        const what = `${key} ${JSON.stringify(input).slice(0, 200)}`;
        expect(Object.keys(request).sort(), what).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method, what).toBe('GET');
        const sent = { method: 'GET', url: request.url, body: '', headers: { ...request.headers } };
        expect(badRequest(microsoftFake, sent), what).toBeNull();
        const url = new URL(request.url);
        expect([url.origin, url.pathname.split('/')[1]], what).toEqual([HOST, 'v1.0']);
        for (const name of url.searchParams.keys()) {
          expect(['$select', '$top', '$skip', '$skiptoken', '$deltatoken', '$expand']).toContain(
            name,
          );
        }
        expect(request.url, what).not.toMatch(/secret:|[{}]/);
        const size = key === 'import_page' ? `, odata.maxpagesize=${input.size}` : '';
        expect(request.headers, what).toEqual({
          authorization: `Bearer ${SECRET}`,
          prefer: `IdType="ImmutableId"${size}`,
        });
      }
    }
    expect(built).toBeGreaterThan(200);
    expect(refused).toBeGreaterThan(5_000);
  });

  it('a whole read and one of changes: only GET, both preferences, never two at once', async () => {
    const t = await start();
    const world = small(t);
    const gate = egress();
    let now = 0;
    let most = 0;
    setEgressForTests({
      check: (url, policy) => gate.check(url, policy),
      async request(req, policy) {
        now += 1;
        most = Math.max(most, now);
        try {
          return await gate.request(req, policy);
        } finally {
          now -= 1;
        }
      },
    });
    const mark = (await read(t, { size: 2 })).mark;
    world.movePerson(DEFAULT_ID(1), NORR_ID);
    world.movePerson(DEFAULT_ID(2), KUNDER_ID);
    world.deleteRow('contacts', PRIVAT_PERSON_ID(1));
    expect((await read(t, { mark })).code).toBeNull();
    expect((await read(t, { object: 'contact_groups' })).code).toBeNull();
    expect(t.s.requests.length).toBeGreaterThan(50);
    expect(most).toBe(1);
    onlyOurs(t);
    for (const request of t.s.requests) {
      expect([request.method, request.body]).toEqual(['GET', '']);
      const sized = request.path.endsWith('/contacts/delta');
      expect(request.headers.prefer).toMatch(
        sized ? /^IdType="ImmutableId", odata\.maxpagesize=\d+$/ : /^IdType="ImmutableId"$/,
      );
    }
  });
});

// ---------- H13 ----------

describe('H13 tenant and feature', () => {
  it('with the feature off nothing is called', async () => {
    const t = await start();
    const { db, actor, connectionId, features } = t.s;
    for (const off of ['intake.microsoft_contacts', 'connectors.core', 'connectors.oauth']) {
      const less = features.filter((key) => key !== off);
      expect(less).toHaveLength(features.length - 1);
      const opened = await openSource(db, actor, {
        connectionId,
        source: microsoftContacts,
        features: less,
      });
      const code = opened.ok
        ? await askSource(opened.value, 'account', {}).then((a) => (a.ok ? 'ok' : a.code))
        : opened.code;
      expect([off, code]).toEqual([off, 'connection_off']);
    }
    expect([t.s.handed, t.s.requests]).toEqual([[], []]);
  });

  it('two mailboxes read page by page in turn: neither has anything of the other', async () => {
    const mailbox = (name: string): Vendor => ({
      import_home: () => ({ rows: [{ id: `${name}-1`, parentFolderId: `${name}-home` }] }),
      import_folders: ({ folder }) => ({
        rows: folder === undefined ? [{ id: `${name}-f1` }, { id: `${name}-f2` }] : [],
      }),
      import_page: ({ folder = null, skip_token: skip }): Said => {
        expect(String(folder).startsWith(name)).toBe(true);
        const rows = [whole(`${folder}-${skip ?? 'first'}`)];
        return skip === undefined
          ? { rows, next: `${name}-next` }
          : { rows, delta: `${name}-${folder}` };
      },
      import_folder: ({ folder = null }) => ({ folder: { displayName: `Name ${folder}` } }),
    });
    const fields = PEOPLE_FIELDS;
    const q = { object: 'contacts', fields, params: {}, size: 100, since: null };
    const reads = ['mailbox7', 'mailbox8'].map((name) => ({
      name,
      ctx: contextOf(mailbox(name), []),
      cursor: null as string | null,
      text: '',
      ids: [] as string[],
      done: false,
    }));
    while (reads.some((r) => !r.done)) {
      for (const r of reads.filter((one) => !one.done)) {
        const answer = await microsoftContacts.read(r.ctx, { ...q, cursor: r.cursor });
        if (!answer.ok) throw new Error(answer.code);
        r.text += JSON.stringify(answer.value.table.rows) + JSON.stringify(answer.value);
        r.ids.push(...answer.value.ids);
        r.cursor = answer.value.cursor;
        r.done = r.cursor === null;
      }
    }
    for (const [i, r] of reads.entries()) {
      expect(r.ids).toHaveLength(6);
      expect(r.text).not.toContain(reads[1 - i]?.name);
    }
  });

  it('a second connection starts with nothing of the first', async () => {
    const first = await start();
    const mark = (await read(first)).mark;
    await first.s.close();
    const t = await start({ defaultListed: false });
    small(t).emptyDefault();
    const r = await read(t);
    expect(codes(r)).toEqual(['default_folder_unknown']);
    expect(JSON.parse(r.mark as string)).toMatchObject({ home: null, me: true });
    // The mark of the first mailbox opens nothing here.
    expect(await read(t, { mark })).toMatchObject({ code: 'cursor_expired', rows: [] });
  });

  it.each([400, 403, 404, 405, 410, 501])(
    'groups that are refused with %i never stop the people',
    async (status) => {
      const t = await start({ groups: status });
      small(t, { groups: status });
      const objects = await askSource(t.open, 'objects', { cursor: null, params: {} });
      if (status < 500) {
        expect(objects.ok && objects.value.items.map((o) => o.key)).toEqual(['contacts']);
        expect(objects.ok && objects.value.notices?.map((n) => n.code)).toEqual([
          'groups_not_given',
        ]);
      }
      const r = await read(t);
      expect([r.code, r.rows.length]).toEqual([null, 15]);
      expect((await read(t, { mark: r.mark })).code).toBeNull();
    },
  );
});

// ---------- H14 ----------

describe('H14 text of the customer', () => {
  const LEAST = 7;
  /** Each text in every form; short pieces are found by chance in any token. */
  const needlesOf = (texts: Iterable<string>): Needle[] => {
    const out = new Map<string, Needle>();
    for (const text of new Set(texts)) {
      const forms = [
        ...formsOf(text, text),
        { label: `${text} (escaped)`, value: escaped(text) },
        { label: `${text} (as JSON)`, value: JSON.stringify(text).slice(1, -1) },
      ];
      for (const form of forms) if (form.value.length >= LEAST) out.set(form.value, form);
    }
    return [...out.values()];
  };
  const NOT_TEXT = ['id', 'parentFolderId', 'createdDateTime', 'lastModifiedDateTime', 'type'];
  /** Every text of a person or a group, as the vendor sent it. */
  const textsIn = (value: Json, name = ''): string[] => {
    if (typeof value === 'string') return NOT_TEXT.includes(name) ? [] : [value.slice(0, 60)];
    if (Array.isArray(value)) return value.flatMap((item) => textsIn(item, name));
    if (value === null || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, item]) =>
      key.startsWith('@') || key === 'memberId' ? [] : textsIn(item as Json, key),
    );
  };

  it('no name, address, number, note or folder name is in a cursor or a mark', async () => {
    const t = await start();
    const texts = ['Contacts', 'Kunder', 'Leverantörer', 'Privat', ALDRE_NAME, 'Gamla kunder'];
    t.s.fault = async (_req, real) => {
      const reply = await real();
      if (!('hang' in reply) && reply.status === 200) {
        texts.push(...textsIn(JSON.parse(String(reply.body)) as Json));
      }
      return reply;
    };
    const kept: string[] = [];
    const keep = (r: Read) => {
      expect(r.code).toBeNull();
      expect(r.cursors).toHaveLength(r.pages - 1);
      kept.push(...r.cursors, ...(r.mark === null ? [] : [r.mark]));
    };
    const first = await read(t);
    keep(first);
    const world = worldOf(t);
    world.partRows();
    world.change('contacts');
    world.renameFolder(KUNDER_ID, 'Gamla kunder');
    for (const n of [1, 2, 3, 4, 5]) world.movePerson(HAND_IDS[n] as string, KUNDER_ID);
    for (const n of [6, 7, 8]) world.deleteRow('contacts', HAND_IDS[n] as string);
    keep(await read(t, { mark: first.mark }));
    keep(await read(t, { object: 'contact_groups' }));
    const needles = needlesOf(texts);
    expect(needles.length).toBeGreaterThan(3_000);
    for (const text of ['Vera Lindqvist', 'vera.lindqvist@example.com', '+46 70 174 06 11']) {
      expect(needles.some((needle) => needle.value === text)).toBe(true);
    }
    expect(kept.length).toBeGreaterThan(40);
    expect(foundIn(kept.join('\n'), needles)).toEqual([]);
    // The search finds what is there, in each form.
    const name = 'Vera Lindqvist';
    for (const form of [
      name.toUpperCase(),
      escaped(name),
      encodeURIComponent(name),
      ...['', 'a', 'ab'].flatMap((before) => [
        Buffer.from(`${before}${name}!`).toString('base64'),
        Buffer.from(`${before}${name}!`).toString('base64url'),
      ]),
    ]) {
      expect(foundIn(`${kept[0]}${form}`, needles).length, form).toBeGreaterThan(0);
    }
  });
});

// ---------- H15 ----------

describe('H15 a mailbox that answers 404 for a while', () => {
  const NOT_THERE = { error: { code: 'MailboxNotEnabledForRESTAPI', message: VENDOR_TEXT } };
  const dead = says(NOT_THERE, 404);
  /** The requests from number `from` (0) on get no answer but 404, `length` of them. */
  const outage = (from: number, length: number): Fault => {
    let n = -1;
    return (req, real) => {
      n += 1;
      return n >= from && n < from + length ? dead(req, real) : real();
    };
  };
  const personPath = (id: string) => `/me/contacts/${id}`;

  /** People who left, moved, came, and one in a new folder; who is in the mailbox then. */
  function changed(world: MicrosoftWorld, mailbox: Map<string, string>): Set<string> {
    const gone = [KUNDER_PERSON_ID(1), NORR_PERSON_ID(1), PRIVAT_PERSON_ID(3)];
    for (const id of gone.slice(0, 2)) world.deleteRow('contacts', id);
    world.binPerson(gone[2] as string);
    for (const id of gone) mailbox.delete(id);
    const [folder = '', below = ''] = world.addFolders(2, KUNDER_ID, { chain: true });
    for (const [id, to] of [
      [KUNDER_PERSON_ID(2), LEVERANTORER_ID],
      [LEVERANTOR_PERSON_ID(1), folder],
      [NORR_PERSON_ID(2), below],
      [PRIVAT_PERSON_ID(1), HOME_ID],
      [PRIVAT_PERSON_ID(2), HOME_ID],
    ] as const) {
      world.movePerson(id, to);
      mailbox.set(id, to);
    }
    return new Set(gone);
  }

  it.each<[string, MicrosoftWorldOptions, boolean, number[]]>([
    ['the default folder known', {}, false, [1, 2, 7]],
    ['the default folder empty at first and not listed', { defaultListed: false }, true, [1, 4]],
  ])(
    '%s: from every request on, for one request or more, nobody who lives is named or missing',
    async (_name, options, empty, lengths) => {
      const t = await start(options, true);
      const world = small(t, options);
      const before = smallMailbox();
      if (empty) {
        world.emptyDefault();
        without(before, HOME_ID);
      }
      const mark = (await read(t)).mark as string;
      const { folders } = JSON.parse(mark) as { folders: [string, string][] };
      const marked = folders.map(([id]) => id);
      const now = new Map(before);
      const gone = changed(world, now);
      for (const during of ['whole', 'changes'] as const) {
        const from = during === 'whole' ? null : mark;
        const first = t.s.requests.length;
        t.s.fault = null;
        expect((await slices(t, { mark: from })).end.state).toBe('done');
        const paths = t.s.requests.slice(first).map((q) => decodeURIComponent(q.path));
        expect(paths.length).toBeGreaterThan(during === 'whole' ? 20 : 30);
        let done = 0;
        for (const [n, path] of paths.entries()) {
          for (const length of lengths) {
            t.s.fault = outage(n, length);
            const { end, pages } = await slices(t, { mark: from });
            const where = { during, n, path, length };
            const named = pages.flatMap((page) => page.deleted ?? []);
            expect({ ...where, named: named.filter((id) => !gone.has(id)) }).toEqual({
              ...where,
              named: [],
            });
            if (end.state === 'stopped') {
              expect(['not_found', 'cursor_expired']).toContain(end.code);
              // A person is asked for again, and so is a folder whose people no mark holds, until
              // a lookup handed on one of them: the read goes on.
              const [, folder, below] =
                /\/contactFolders\/([^/]+)(\/childFolders)?/.exec(path) ?? [];
              const known = [HOME_ID, ...(from === null ? [] : marked)];
              const isNew = folder !== undefined && !known.includes(folder);
              const goesOn =
                /\/me\/contacts\/(?!delta)/.test(path) ||
                (isNew && (from === null || below !== undefined));
              expect({ ...where, goesOn }).toEqual({ ...where, goesOn: false });
              continue;
            }
            done += 1;
            const table = new Set(during === 'whole' ? [] : before.keys());
            for (const page of pages) {
              for (const id of page.ids) table.add(id);
              for (const id of page.deleted ?? []) table.delete(id);
            }
            const said = pages.flatMap((page) => page.notices ?? []).map(({ code }) => code);
            expect({ ...where, said, table: sorted(table) }).toEqual({
              ...where,
              said: said.filter((code) => code === 'default_folder_unknown'),
              table: sorted(now.keys()),
            });
          }
        }
        expect(done).toBeGreaterThan(20);
      }
    },
    600_000,
  );

  it('the folders above the listed ones are asked for again too, so nobody below is missing', async () => {
    const t = await start({ defaultListed: false });
    small(t, { defaultListed: false }).emptyDefault();
    const calm = await slices(t);
    const everyone = sorted(calm.pages.flatMap((page) => page.ids));
    expect(everyone).toContain(PRIVAT_PERSON_ID(1));
    const above = `/v1.0/me/contactFolders/${ROOT_ID}/childFolders`;
    const asked = t.s.requests.findIndex((q) => decodeURIComponent(q.path) === above);
    expect(asked).toBeGreaterThan(0);
    for (const length of [1, 2, 7]) {
      t.s.fault = outage(asked, length);
      const { end, pages } = await slices(t);
      expect([end.state, sorted(pages.flatMap((page) => page.ids))]).toEqual(['done', everyone]);
    }
  });

  it('a folder that answers again is read on as if nothing had been, page by page of two people', async () => {
    const t = await start({}, true);
    const world = small(t);
    const everyone = sorted(smallMailbox().keys());
    const mark = (await read(t)).mark as string;
    const [folder = ''] = world.addFolders(1);
    for (const n of [1, 2, 3]) world.movePerson(KUNDER_PERSON_ID(n), folder);
    for (const from of [null, mark]) {
      t.s.fault = null;
      const first = t.s.requests.length;
      expect((await read(t, { size: 2, mark: from })).code).toBeNull();
      const asked = t.s.requests.slice(first);
      const paths = asked.map((q) => decodeURIComponent(q.path));
      // Requests about a folder no mark holds and of whom nobody was handed on: none with a token or
      // right after one, and in the read of changes those for its children and, in a lookup, its name.
      const spots = asked.flatMap((q, n) => {
        const path = paths[n] ?? '';
        if (!path.includes('/contactFolders/') || q.url.includes('token=')) return [];
        if (from === null) {
          return path.includes(HOME_ID) || asked[n - 1]?.url.includes('skiptoken=') ? [] : [n];
        }
        const ours = path.endsWith(`${folder}/childFolders`) || path.endsWith(folder);
        return ours && !/\/contacts\/delta$/.test(paths[n - 1] ?? '') ? [n] : [];
      });
      expect(spots.length).toBeGreaterThan(3);
      for (const n of spots) {
        t.s.fault = outage(n, 1);
        const table = new Map<string, string | null>();
        if (from !== null) for (const id of everyone) table.set(id, null);
        const r = await read(t, { size: 2, mark: from, table });
        const where = { from, n, path: paths[n] };
        expect({ ...where, code: r.code, said: codes(r), table: sorted(table.keys()) }).toEqual({
          ...where,
          code: null,
          said: [],
          table: everyone,
        });
      }
    }
  });

  it('a 404 for one folder is no first 404 for another, to which the person was moved meanwhile', async () => {
    const asked: Record<string, number> = {};
    const nth = (what: string) => {
      asked[what] = (asked[what] ?? 0) + 1;
      return asked[what];
    };
    const r = await drain(
      {
        import_home: () => ({ rows: [] }),
        import_folders: ({ folder }) => ({ rows: folder ? [] : [{ id: 'f' }, { id: 'g' }] }),
        import_page: ({ folder }) => ({ rows: folder === 'h' ? [removed('p')] : [], delta: 'd' }),
        import_person: () => ({
          person: whole('p', { parentFolderId: nth('person') === 1 ? 'f' : 'g' }),
        }),
        // The folder the person was in is gone; the other one is silent once, and then it lives.
        import_folder: ({ folder }) =>
          folder === 'g' && nth('g') > 1 ? { folder: { displayName: 'G' } } : 404,
      },
      { mark: JSON.stringify({ v: 1, home: 'h', token: 't', folders: [] }) },
    );
    expect(r).toMatchObject({ code: null, ids: ['p'], deleted: [], notices: [] });
  });

  it('no group is missing after it either', async () => {
    const t = await start();
    for (let n = 1; n <= 3; n += 1) {
      for (const length of [1, 2, 7]) {
        t.s.fault = outage(n, length);
        const { end, pages } = await slices(t, { object: 'contact_groups' });
        expect(end.state).toBe('done');
        expect(pages.flatMap((page) => page.ids)).toEqual(Object.values(GROUP_IDS));
        expect(pages.flatMap((page) => page.notices ?? [])).toEqual([]);
      }
    }
  });

  it('while nobody in it answers: nobody is deleted, no read ends as whole, the place stays', async () => {
    const t = await start();
    const world = small(t);
    const mark = (await read(t)).mark as string;
    world.deleteRow('contacts', DEFAULT_ID(1));
    // `/me` and the pages of people still answer: only the person and the mailbox do not.
    t.s.fault = when(
      (path) => path === `/v1.0${personPath(DEFAULT_ID(1))}` || path === '/v1.0/me/contacts',
      dead,
    );
    const r = await read(t, { mark });
    expect(r).toMatchObject({ code: 'unavailable', deleted: [], mark: null });
    const cursor = r.cursors.at(-1) as string;
    expect(JSON.parse(cursor)).toMatchObject({ q: [DEFAULT_ID(1)] });
    // The runner asks for the same page for a day, and then stops.
    const { end, pages } = await slices(t, { mark, state: underWay(cursor, 0) });
    expect(end).toMatchObject({
      state: 'stopped',
      code: 'unavailable',
      read: { cursor, done: false, mark: null },
    });
    expect(pages).toEqual([]);
    // Alive again, it goes on from there.
    t.s.fault = null;
    const rest = await read(t, { mark, cursor });
    expect(rest).toMatchObject({ code: null, deleted: [DEFAULT_ID(1)] });
  });

  it.each<[string, Fault, string]>([
    ['is a 403', faults.status(403), 'not_allowed'],
    ['is a 429', faults.status(429), 'rate_limited'],
    ['is a 503', faults.status(503), 'unavailable'],
    ['is an empty 204', faults.empty(204), 'bad_answer'],
    ['has no list', says({}), 'bad_answer'],
    ['names another default folder', list([{ id: 'x', parentFolderId: 'y' }]), 'cursor_expired'],
  ])('when the answer of the mailbox %s, nobody is deleted', async (_what, proof, code) => {
    const t = await start();
    const world = small(t);
    const mark = (await read(t)).mark as string;
    world.deleteRow('contacts', DEFAULT_ID(1));
    t.s.fault = only('/me/contacts', proof);
    expect(await read(t, { mark })).toMatchObject({ code, deleted: [], mark: null });
  });

  it('an address book that is empty by now, its default folder never known: all are deleted', async () => {
    const t = await start();
    const world = small(t, { defaultListed: false });
    world.emptyDefault();
    const table = new Map<string, string | null>();
    const mark = (await read(t, { table })).mark as string;
    expect(JSON.parse(mark)).toMatchObject({ home: null });
    for (const id of table.keys()) world.deleteRow('contacts', id);
    const gone = table.size;
    const r = await read(t, { mark, table });
    expect([r.code, r.deleted.length, table.size]).toEqual([null, gone, 0]);
  });

  it('a deletion takes three requests: the person, the mailbox, the person', async () => {
    const t = await start();
    const mark = (await read(t)).mark as string;
    const gone = Array.from({ length: 40 }, (_, i) => DEFAULT_ID(i + 1));
    const count = async () => {
      const from = t.s.requests.length;
      expect((await read(t, { mark })).code).toBeNull();
      return t.s.requests.length - from;
    };
    const calm = await count();
    for (const id of gone) worldOf(t).deleteRow('contacts', id);
    // 40 removed rows are two pages of the folder in place of one.
    expect((await count()) - calm).toBe(3 * gone.length + 1);
  });

  it('a cursor that calls a folder gone where none can be is cursor_expired', async () => {
    const t = await start();
    const place = { v: 1, home: HOME_ID, token: 'd', folders: [[KUNDER_ID, null]] };
    for (const more of [
      { s: 'top', gone: KUNDER_ID },
      { s: 'end', gone: KUNDER_ID },
      { s: 'rest', n: 1, p: 'x', gone: KUNDER_ID },
      { s: 'rest', n: 1, gone: 'a/b' },
      { s: 'end', q: [], gone: KUNDER_ID },
    ]) {
      const r = await read(t, { cursor: JSON.stringify({ ...place, ...more }) });
      expect(r).toMatchObject({ code: 'cursor_expired', pages: 0 });
    }
    expect(t.s.handed).toEqual([]);
  });
});

// ---------- H16 ----------

describe('H16 answers without content', () => {
  const body = (text: string, status = 200): Fault => {
    return () => ({ status, headers: { 'content-type': 'application/json' }, body: text });
  };
  const EMPTY_LIST = 'a list without rows and without a link';
  const NOTHING: [string, Fault][] = [
    ['an empty object', body('{}')],
    [EMPTY_LIST, body('{"value":[]}')],
    ['no list', body('{"@odata.context":"x"}')],
    ['no list but a link', body(JSON.stringify(deltaLink()))],
    ['an empty body', body('')],
    ['an empty 204', faults.empty(204)],
    ['an empty 304', faults.empty(304)],
  ];

  it.each(NOTHING)(
    '%s, at every request of every read: never the end of a read',
    async (what, nothing) => {
      const t = await start();
      const world = small(t);
      const mark = (await read(t)).mark as string;
      world.deleteRow('contacts', KUNDER_PERSON_ID(1));
      world.movePerson(KUNDER_PERSON_ID(2), LEVERANTORER_ID);
      world.movePerson(NORR_PERSON_ID(1), HOME_ID);
      for (const [object, from] of [
        ['contacts', null],
        ['contacts', mark],
        ['contact_groups', null],
      ] as const) {
        t.s.fault = null;
        const first = t.s.requests.length;
        expect((await read(t, { object, mark: from })).code).toBeNull();
        const paths = t.s.requests.slice(first).map((q) => decodeURIComponent(q.path));
        for (const [n, path] of paths.entries()) {
          let at = -1;
          t.s.fault = (req, real) => {
            at += 1;
            return at === n ? nothing(req, real) : real();
          };
          const r = await read(t, { object, mark: from });
          const where = { object, changes: from !== null, n, path };
          expect({
            ...where,
            deleted: r.deleted.filter((id) => id !== KUNDER_PERSON_ID(1)),
          }).toEqual({ ...where, deleted: [] });
          // A list of folders or groups may have no rows, and its last page has no link; an address
          // book may have nobody in it.
          const mayBeEmpty = /\/(contactFolders|childFolders|distributionLists|contacts)$/.test(
            path,
          );
          // The question for the default folder of a whole read: not answered, its people tell it.
          const asks = path === '/v1.0/me/contacts' && from === null;
          if ((what === EMPTY_LIST && mayBeEmpty) || (asks && /an empty [23]/.test(what))) {
            // A folder of the mark that is not named is missed.
            expect([null, 'cursor_expired'], JSON.stringify(where)).toContain(r.code);
            if (from === null) expect({ ...where, code: r.code }).toEqual({ ...where, code: null });
            continue;
          }
          // Whoever answers when asked again was there: the page is asked for once more, later.
          const again = /\/me\/contacts\/|Lists\//.test(path) && path === paths[n - 2];
          expect({ ...where, code: r.code, mark: r.mark }).toEqual({
            ...where,
            code: again && !/an empty [b23]/.test(what) ? 'unavailable' : 'bad_answer',
            mark: null,
          });
        }
      }
    },
    240_000,
  );

  it.each([204, 304])(
    'a mailbox that says something after two empty %i answers is not an empty one: read anew',
    async (status) => {
      const t = await start();
      const empty = faults.empty(status);
      // The question for the default folder and its people are empty, the list of folders is not:
      // with folders, and as the empty list of a mailbox that has the default folder only.
      for (const folders of [null, says({ value: [] })]) {
        let n = 0;
        t.s.fault = (req, real) => {
          n += 1;
          if (n <= 2) return empty(req, real);
          return folders !== null && req.path === '/v1.0/me/contactFolders'
            ? folders(req, real)
            : real();
        };
        const { end, pages } = await slices(t);
        expect(end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
        expect(pages.flatMap((page) => [...page.ids, ...(page.deleted ?? [])])).toEqual([]);
      }
    },
  );
});

// ---------- H17 ----------

describe('H17 folders left out of the list', () => {
  /** A mailbox that says of anybody who left a folder only that: gone, moved or in the bin. */
  interface Box {
    folders: string[];
    /** Where each person is; whoever is not here answers 404. */
    people: Map<string, string>;
    /** Whom each folder names as removed: a list for each page. */
    left: Record<string, string[][]>;
  }
  const HOME = 'home';
  const vendorOf = (box: Box): Vendor => ({
    import_home: () => ({ rows: [{ id: 'h1', parentFolderId: HOME }] }),
    import_folders: ({ folder, skip_token: skip }): Said => {
      if (folder !== undefined) return { rows: [] };
      const from = Number(String(skip ?? 'l0').slice(1));
      const rows = box.folders.slice(from, from + 100).map((id) => ({ id }));
      return from + 100 < box.folders.length ? { rows, next: `l${from + 100}` } : { rows };
    },
    import_page: ({ folder, skip_token: skip }): Said => {
      const at = Number(String(skip ?? 's0').slice(1));
      const pages = box.left[String(folder)] ?? [];
      const rows = (pages[at] ?? []).map(removed);
      return at + 1 < pages.length ? { rows, next: `s${at + 1}` } : { rows, delta: 'd' };
    },
    import_person: ({ person }) => {
      const parentFolderId = box.people.get(String(person));
      return parentFolderId === undefined
        ? 404
        : { person: whole(String(person), { parentFolderId }) };
    },
    import_folder: () => ({ folder: { displayName: 'x' } }),
  });
  const named = (n: number, chars: number) =>
    Array.from({ length: n }, (_, i) => `f${i}-`.padEnd(chars, 'x'));
  /** Of `kind`, one person in each place somebody can be after leaving a folder. */
  const leavers = (kind: string, folders: string[]): [string, string | undefined][] => [
    [`${kind}-last`, folders.at(-1)],
    [`${kind}-dead`, undefined],
    [`${kind}-last2`, folders.at(-1)],
    [`${kind}-bin`, 'deleteditems'],
    [`${kind}-first`, folders[0]],
    [`${kind}-last3`, folders.at(-1)],
  ];
  /** Before the walk of a whole read nobody knows the folders: that has a test of its own. */
  const boxOf = (folders: string[], home: boolean): Box => {
    const box: Box = { folders, people: new Map(), left: {} };
    // The default folder names them on two pages, the first folder and the last but one too.
    for (const [folder, kinds] of [
      [HOME, home ? ['h', 'i'] : []],
      [folders[0] as string, ['j']],
      [folders.at(-2) as string, ['k']],
    ] as const) {
      box.left[folder] = kinds.map((kind) =>
        leavers(kind, folders).map(([id, at]) => {
          if (at !== undefined) box.people.set(id, at);
          return id;
        }),
      );
    }
    return box;
  };
  const of = (box: Box, ...ends: string[]) => {
    const all = Object.values(box.left).flat(2);
    return sorted(all.filter((id) => ends.includes(id.split('-')[1] as string)));
  };
  const BOUNDS: [string, number, number][] = [
    ['200 folders', 200, 10],
    ['40,000 characters', 78, 500],
  ];

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'at the bound of %s (%i of %i characters), a read %s: nothing is left out, the bin is deleted',
    async (_what, fit, chars, during) => {
      const folders = named(fit, chars);
      const empty = { folders, people: new Map(), left: {} };
      const mark = during === 'whole' ? null : (await drain(vendorOf(empty))).mark;
      const box = boxOf(folders, during === 'changes');
      const r = await drain(vendorOf(box), { mark });
      expect([r.code, codes(r)]).toEqual([null, []]);
      expect(sorted(r.deleted)).toEqual(of(box, 'bin', 'dead'));
      expect(sorted(r.ids)).toEqual(of(box, 'first', 'last', 'last2', 'last3'));
    },
  );

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'one folder over the bound of %s (%i of %i characters), a read %s: only a 404 is deleted',
    async (_what, fit, chars, during) => {
      const folders = named(fit + 1, chars);
      const before = { folders: folders.slice(0, fit), people: new Map(), left: {} };
      const mark = during === 'whole' ? null : (await drain(vendorOf(before))).mark;
      const box = boxOf(folders, during === 'changes');
      const vendor = vendorOf(box);
      const r = await drain(vendor, { mark });
      expect([r.code, codes(r)]).toEqual([null, ['too_many_folders']]);
      expect(sorted(r.deleted)).toEqual(of(box, 'dead'));
      expect(sorted(r.ids)).toEqual(of(box, 'first'));
      // The next read of changes walks anew and meets the same bound.
      const again = await drain(vendor, { mark: r.mark });
      expect([again.code, codes(again)]).toEqual([null, ['too_many_folders']]);
      expect(sorted(again.deleted)).toEqual(of(box, 'dead'));
      // One folder less, and the one that was left out is read; its people come as rows.
      const fits = boxOf(folders, true);
      fits.folders = folders.slice(1);
      fits.left = { [folders.at(-2) as string]: [['k-last', 'k-bin']] };
      const {
        home,
        token,
        folders: marked,
      } = JSON.parse(again.mark as string) as JsonObject & {
        folders: Json[];
      };
      const less = JSON.stringify({ v: 1, home, token, folders: marked.slice(1) });
      const then = await drain(vendorOf(fits), { mark: less });
      expect([then.code, codes(then), then.ids, then.deleted]).toEqual([
        null,
        [],
        ['k-last'],
        ['k-bin'],
      ]);
    },
  );

  it('through the gate: who moved into the folder left out stays, on every page and in the next reads', async () => {
    const t = await start();
    const world = small(t);
    world.longTokens(40);
    const table = new Map<string, string | null>();
    const mark = (await read(t, { table })).mark;
    // Below the folder that is walked last, so that no folder of the mark is left out for them.
    const known = JSON.parse(mark as string) as { folders: [string, string][] };
    const folders = world.addFolders(201, known.folders.at(-1)?.[0]);
    const last = folders.at(-1) as string;
    for (const id of [DEFAULT_ID(1), KUNDER_PERSON_ID(1), PRIVAT_PERSON_ID(1)]) {
      world.movePerson(id, last);
    }
    world.binPerson(LEVERANTOR_PERSON_ID(1));
    world.deleteRow('contacts', DEFAULT_ID(3));
    world.deleteRow('contacts', KUNDER_PERSON_ID(2));
    world.movePerson(KUNDER_PERSON_ID(3), NORR_ID);
    const r = await read(t, { mark, table });
    expect([r.code, codes(r)]).toEqual([null, ['too_many_folders']]);
    expect(sorted(r.deleted)).toEqual(sorted([DEFAULT_ID(3), KUNDER_PERSON_ID(2)]));
    expect(new Set(ids(r))).toEqual(new Set([KUNDER_PERSON_ID(3)]));
    // The one in Deleted Items cannot be told from the others, and stays with them.
    const stay = [DEFAULT_ID(1), LEVERANTOR_PERSON_ID(1), KUNDER_PERSON_ID(1), PRIVAT_PERSON_ID(1)];
    for (const id of stay) expect(table.has(id)).toBe(true);

    world.movePerson(NORR_PERSON_ID(1), last);
    world.deleteRow('contacts', NORR_PERSON_ID(2));
    const next = await read(t, { mark: r.mark, table });
    expect([next.code, codes(next), next.deleted]).toEqual([
      null,
      ['too_many_folders'],
      [NORR_PERSON_ID(2)],
    ]);
    const all = await read(t);
    expect([all.code, codes(all), all.deleted]).toEqual([null, ['too_many_folders'], []]);
    onlyOurs(t);
  });

  it('a cursor written before the place knew of it is read on, as it was then', async () => {
    const box = boxOf(named(201, 10), true);
    const place = {
      v: 1,
      s: 'end',
      home: HOME,
      token: 'd',
      folders: box.folders.slice(0, 200).map((id) => [id, 'd']),
      q: ['h-last', 'h-first'],
    };
    const ask = (cursor: object) =>
      microsoftContacts.read(contextOf(vendorOf(box), []), {
        object: 'contacts',
        fields: fieldsOf('contacts'),
        params: {},
        size: 100,
        since: null,
        cursor: JSON.stringify(cursor),
      });
    expect(await ask(place)).toMatchObject({ ok: true, value: { deleted: ['h-last'] } });
    const now = await ask({ ...place, cut: true });
    expect(now).toMatchObject({ ok: true, value: { ids: [] } });
    expect(now.ok && now.value.deleted).toBeUndefined();
  });

  it.each([
    ['somebody was named for want of room', true, 'cursor_expired'],
    ['nobody was', undefined, null],
  ])(
    'a saved cursor whose default folder was taken back before the walk, and %s',
    async (_what, out, code) => {
      const box: Box = { folders: ['f'], people: new Map([['held', 'true-home']]), left: {} };
      const place = { v: 1, s: 'top', home: null, me: true, token: 'd', folders: [], out };
      const r = await drain(vendorOf(box), {
        cursor: JSON.stringify({ ...place, held: ['held'] }),
      });
      expect([r.code, r.deleted]).toEqual([code, []]);
    },
  );

  /** Of the people the default folder names before the walk, each at `at`; `more`: later pages of it. */
  const early = (
    folders: string[],
    who: [string, string | undefined][],
    more: string[][] = [[]],
  ) => ({
    folders,
    people: new Map(who.filter((one): one is [string, string] => one[1] !== undefined)),
    left: { [HOME]: [who.map(([id]) => id), ...more] },
  });

  it.each(BOUNDS)(
    'somebody named before the walk of a whole read, one folder over the bound of %s: spared, and the read ends',
    async (_what, fit, chars) => {
      const folders = named(fit + 1, chars);
      const who: [string, string | undefined][] = [
        ['last', folders.at(-1)],
        ['first', folders[0]],
        ['bin', 'deleteditems'],
        ['home', HOME],
        ['dead', undefined],
      ];
      // Who is named so in every read must not keep the account from ever being read.
      const vendor = vendorOf(early(folders, who));
      for (let i = 0; i < 2; i += 1) {
        const r = await drain(vendor);
        expect([r.code, r.deleted, r.ids, codes(r)]).toEqual([
          null,
          ['dead'],
          ['home'],
          ['too_many_folders'],
        ]);
        expect(r.mark).not.toBeNull();
      }
      // With every folder listed only those outside the list are deleted, and once each.
      const fits = await drain(vendorOf(early(folders.slice(0, fit), who)));
      expect([fits.code, codes(fits), sorted(fits.deleted)]).toEqual([
        null,
        [],
        ['bin', 'dead', 'last'],
      ]);
      expect(fits.ids).toEqual(['home', 'first']);
    },
  );

  it('of somebody who is held, the later word wins', async () => {
    const folders = named(3, 10);
    const box = early(
      folders,
      [
        ['back', 'bin'],
        ['dead', 'bin'],
        ['gone', 'bin'],
      ],
      [['dead'], []],
    );
    const vendor = vendorOf(box);
    const reads = vendor.import_page as NonNullable<Vendor['import_page']>;
    vendor.import_page = (input) => {
      const said = reads(input);
      // On the second page one is back in the default folder, and one is no longer anywhere.
      if (input.folder !== HOME || input.skip_token !== 's1') return said;
      box.people.set('back', HOME);
      box.people.delete('dead');
      return {
        ...(said as object),
        rows: [whole('back', { parentFolderId: HOME }), removed('dead')],
      } as Said;
    };
    const r = await drain(vendor);
    expect([r.code, r.ids, r.deleted]).toEqual([null, ['back'], ['dead', 'gone']]);
  });

  it('an address book without other folders: who is held is named on the last page', async () => {
    const r = await drain(vendorOf(early([], [['bin', 'deleteditems']])));
    expect([r.code, r.deleted, r.mark === null]).toEqual([null, ['bin'], false]);
  });

  it.each([
    ['held', 60, null],
    ['more than are held', 80, 'cursor_expired'],
  ])(
    '%s before the walk (%i): nobody alive is named in a read that ends done',
    async (_what, count, code) => {
      const pages = [0, 1].map((page) =>
        Array.from({ length: count / 2 }, (_, i) => `${page}-${i}-`.padEnd(150, 'x')),
      );
      const away = (at: string) => (page: string[]) => page.map((id): [string, string] => [id, at]);
      const box = (folders: string[]): Box => ({
        folders,
        people: new Map(pages.flatMap(away(folders.at(-1) as string))),
        left: { [HOME]: [...pages, []] },
      });
      const over = await drain(vendorOf(box(named(201, 10))));
      expect(over.code).toBe(code);
      if (over.code === null) expect(over.deleted).toEqual([]);
      const fits = await drain(vendorOf(box(named(200, 10))));
      expect(fits.code).toBeNull();
      // Whoever found no room was named at once, and is a row when that folder is read.
      expect(fits.deleted).toHaveLength(code === null ? 0 : 15);
      expect(sorted([...fits.ids, ...fits.deleted])).toEqual(sorted(pages.flat()));
    },
  );

  it.each([
    ['the default folder', HOME],
    ['a folder of the list', 'f1-xxxxxxx'],
  ])(
    'who is held and moves into %s before the walk ends is a row, never deleted',
    async (_what, to) => {
      const box = early(named(3, 10), [
        ['back', 'f0-xxxxxxx'],
        ['bin', 'deleteditems'],
      ]);
      const vendor = vendorOf(box);
      const lists = vendor.import_folders as NonNullable<Vendor['import_folders']>;
      vendor.import_folders = (input) => {
        // The default folder has been read by now, and says it to the next read of changes only.
        box.people.set('back', to);
        return lists(input);
      };
      const r = await drain(vendor);
      expect([r.code, r.ids, r.deleted]).toEqual([null, ['back'], ['bin']]);
    },
  );

  it.each([
    ['somebody named by it', 'true-home', 'cursor_expired', []],
    ['nobody named by it', undefined, null, ['who']],
  ])(
    'a read of changes whose default folder is taken back, with %s: nobody alive is named',
    async (_what, at, code, deleted) => {
      const calm = vendorOf({ folders: [], people: new Map(), left: {} });
      calm.import_home = () => ({ rows: [] });
      const { mark } = await drain(calm);
      expect(JSON.parse(mark as string)).toMatchObject({ home: null, me: true });
      const people = new Map(at === undefined ? [] : [['who', at]]);
      const vendor = vendorOf({ folders: ['elsewhere'], people, left: {} });
      const pages = vendor.import_page as NonNullable<Vendor['import_page']>;
      vendor.import_home = () => ({ rows: [] });
      vendor.import_page = (input) => {
        if (input.folder !== undefined) return pages(input);
        return input.skip_token === undefined
          ? { rows: [whole('odd', { parentFolderId: 'elsewhere' }), removed('who')], next: 's1' }
          : { rows: [whole('late', { parentFolderId: 'true-home' })], delta: 'd' };
      };
      const r = await drain(vendor, { mark });
      expect(r.code).toBe(code);
      if (code === null) expect(r.deleted).toEqual(deleted);
    },
  );

  it('a folder of the list that answers 404 in the walk: who is held is named all the same, once', async () => {
    const vendor = vendorOf(early(named(3, 10), [['bin', 'deleteditems']]));
    const lists = vendor.import_folders as NonNullable<Vendor['import_folders']>;
    vendor.import_folders = (input) => (input.folder === 'f1-xxxxxxx' ? 404 : lists(input));
    const r = await drain(vendor);
    expect([r.code, r.deleted, codes(r)]).toEqual([null, ['bin'], ['folder_gone']]);
  });

  /** `box`, with `rows` for the first page of a folder and `then` just before it is asked for. */
  const withRows = (
    box: Box,
    rows: Record<string, () => JsonObject[]>,
    then: Record<string, () => void> = {},
    delta = 'd',
  ): { vendor: Vendor; persons: string[] } => {
    const say = vendorOf(box);
    const persons: string[] = [];
    const vendor: Vendor = {
      ...say,
      import_page: (input) => {
        const folder = String(input.folder);
        if (input.skip_token === undefined) then[folder]?.();
        const said = say.import_page?.(input) as { rows: Json[]; delta?: string };
        const more = input.skip_token === undefined ? (rows[folder]?.() ?? []) : [];
        return {
          ...said,
          rows: [...more, ...said.rows],
          ...(said.delta !== undefined && { delta }),
        };
      },
      import_person: (input) => {
        persons.push(String(input.person));
        return say.import_person?.(input) as Said;
      },
    };
    return { vendor, persons };
  };
  const inFolder = (box: Box, folder: string) => () =>
    [...box.people]
      .filter(([, at]) => at === folder)
      .map(([id, parentFolderId]) => whole(id, { parentFolderId }));

  it('folders left out: a row, then held, then deleted before the folder is read: named', async () => {
    const folders = named(201, 10);
    const [first, second] = folders as [string, string];
    const who: [string, string][] = [
      ['gone', first],
      ['lives', second],
      ['out', folders.at(-1) as string],
      ['bin', 'deleteditems'],
    ];
    const box = early(folders, []);
    // The first page of the default folder gives them as rows, the second says that they left.
    box.left[HOME] = [[], who.map(([id]) => id), []];
    for (const [id, at] of who) box.people.set(id, at);
    const { vendor, persons } = withRows(
      box,
      {
        [HOME]: () => who.map(([id]) => whole(id, { parentFolderId: HOME })),
        [second]: inFolder(box, second),
      },
      { [first]: () => box.people.delete('gone') },
    );
    const r = await drain(vendor);
    expect([r.code, r.deleted, codes(r)]).toEqual([null, ['gone'], ['too_many_folders']]);
    expect(r.ids).toEqual(['gone', 'lives', 'out', 'bin', 'lives']);
    // Whom a page gave in between is not asked for again.
    expect(persons.filter((id) => id === 'lives')).toHaveLength(1);
  });

  it('the last look believes no 404 alone: who answers again is not named, and the read is not done', async () => {
    const folders = named(201, 10);
    const { vendor, persons } = withRows(early(folders, [['held', folders[0]]]), {});
    const person = vendor.import_person as NonNullable<Vendor['import_person']>;
    vendor.import_person = (input) => {
      const said = person(input);
      return persons.length === 2 ? 404 : said;
    };
    const r = await drain(vendor);
    expect([r.code, r.deleted, persons.length]).toEqual(['unavailable', [], 3]);
  });

  it.each([
    ['whole', 0, 'd'],
    ['whole, all tokens dropped', 0, 'd'.repeat(8_000)],
    ['of changes, the folder new', 3, 'd'],
  ])(
    'a read %s: a row of a folder still to be read, deleted before that: named, and nobody alive',
    async (_what, before, delta) => {
      const folders = named(10, 10);
      const [first, later] = [folders[0], folders[8]] as [string, string];
      const calm = { folders: folders.slice(0, before), people: new Map(), left: {} };
      const mark = before === 0 ? null : (await drain(vendorOf(calm))).mark;
      const left = ['gone', 'moved', 'lives', 'bin'];
      const box: Box = {
        folders,
        people: new Map(left.map((id) => [id, later])),
        left: { [first]: [left] },
      };
      const { vendor, persons } = withRows(
        box,
        { [later]: inFolder(box, later) },
        {
          [later]: () => {
            box.people.delete('gone');
            // Into a folder made after the walk; from here it looks like the one in Deleted Items.
            box.people.set('moved', 'made-later');
            box.people.set('bin', 'deleteditems');
          },
        },
        delta,
      );
      const r = await drain(vendor, { mark });
      expect([r.code, r.deleted, r.ids]).toEqual([null, ['gone'], [...left, 'lives']]);
      expect(codes(r)).toEqual(delta === 'd' ? [] : ['changes_not_kept']);
      expect(persons.filter((id) => id === 'lives')).toHaveLength(1);
    },
  );

  it.each([
    ['held', 1, null],
    ['more than are held', 80, 'cursor_expired'],
  ])(
    'the id of the default folder is taken back, with %s (%i): nobody alive is named',
    async (_what, count, code) => {
      const who = Array.from({ length: count }, (_, i) => `${i}-`.padEnd(150, 'x'));
      const people = new Map([...who, 'late'].map((id) => [id, 'true-home']));
      const vendor = vendorOf({ folders: named(2, 10), people, left: {} });
      vendor.import_home = () => ({ rows: [] });
      const pages = vendor.import_page as NonNullable<Vendor['import_page']>;
      vendor.import_page = (input) => {
        if (input.folder !== undefined) return pages(input);
        // The first page names another folder than the last.
        const half = Math.ceil(count / 2);
        if (input.skip_token === undefined) {
          const odd = whole('odd', { parentFolderId: 'elsewhere' });
          return { rows: [odd, ...who.slice(0, half).map(removed)], next: 's1' };
        }
        return input.skip_token === 's1'
          ? { rows: who.slice(half).map(removed), next: 's2' }
          : { rows: [whole('late', { parentFolderId: 'true-home' })], delta: 'd' };
      };
      const r = await drain(vendor);
      expect(r.code).toBe(code);
      if (code !== null) return;
      expect([r.deleted, r.ids]).toEqual([[], ['odd', 'late']]);
      expect(codes(r)).toEqual(['default_folder_unknown']);
    },
  );

  /**
   * A mailbox that keeps a log: a folder's token is a place in it, and a read from there names who is
   * in the folder now and who left it. `haunted`: also its first read names everybody who ever left.
   */
  function logged(folders: string[], start: [string, string][], haunted: boolean) {
    const people = new Map(start);
    const log: [folder: string, id: string][] = [];
    let asked = 0;
    let when = -1;
    let then = (): void => {};
    const move = (id: string, to: string | undefined): void => {
      const from = people.get(id);
      if (from !== undefined) log.push([from, id]);
      if (to === undefined) people.delete(id);
      else {
        people.set(id, to);
        log.push([to, id]);
      }
    };
    const say: Vendor = {
      ...vendorOf({ folders, people, left: {} }),
      import_page: ({ folder, skip_token: skip, delta_token: delta }): Said => {
        const at = String(folder);
        const [from, seen, end] = String(skip ?? `${delta ?? 'd-1'}.0.${log.length}`)
          .slice(1)
          .split('.')
          .map(Number) as [number, number, number];
        const logs = log.slice(Math.max(from, 0), end).filter(([where]) => where === at);
        const past = from < 0 && !haunted ? [] : logs.map(([, id]) => id);
        const here = from < 0 ? [...people].filter(([, where]) => where === at) : [];
        const all = [...new Set([...past, ...here.map(([id]) => id)])].sort();
        const rows = all
          .slice(seen, seen + 2)
          .map((id) => (people.get(id) === at ? whole(id, { parentFolderId: at }) : removed(id)));
        return seen + 2 < all.length
          ? { rows, next: `s${from}.${seen + 2}.${end}` }
          : { rows, delta: `d${end}` };
      },
    };
    const vendor: Vendor = Object.fromEntries(
      Object.entries(say).map(([name, answer]) => [
        name,
        (input: JsonObject) => {
          if (asked === when) then();
          asked += 1;
          return answer(input);
        },
      ]),
    );
    /** `what` happens just before request `n`, counted from now. */
    const before = (n: number, what: () => void): void => {
      asked = 0;
      when = n;
      then = what;
    };
    /** Now, when the read ended before that request. */
    const since = (): void => {
      if (asked <= when) then();
      when = -1;
    };
    return { vendor, people, move, before, since };
  }

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'one folder over the bound of %s (%i of %i characters), a read %s: a move at any request deletes nobody alive',
    async (_what, fit, chars, during) => {
      const folders = named(fit + 1, chars);
      const [first, last, out] = [folders[0], folders.at(-2), folders.at(-1)] as string[];
      const places = [HOME, first, last] as string[];
      const start = (): [string, string][] =>
        places.flatMap((at, i) =>
          ['a', 'b', 'c', 'd'].map((x) => [`${x}${i}`, at] as [string, string]),
        );
      for (const haunted of [false, true]) {
        const calm = logged(folders, start(), haunted);
        const requests = (await drain(calm.vendor)).asked.length + 8;
        // Every request around the first page of folders and the first folders, and some of the rest.
        const points = Array.from({ length: requests }, (_, n) => n).filter(
          (n) => n < 14 || n > requests - 14 || n % 23 === 0,
        );
        for (const n of points) {
          const box = logged(folders, start(), haunted);
          // Somebody left the default folder before any read, and somebody is dead.
          box.move('d0', out);
          box.move('c0', undefined);
          const mark = during === 'whole' ? null : (await drain(box.vendor)).mark;
          box.before(n, () => {
            box.move('a0', out);
            box.move('a1', out);
            box.move('a2', out);
            box.move('b0', last);
            box.move('b2', HOME);
            box.move('b1', undefined);
          });
          const r = await drain(box.vendor, { mark });
          expect([n, r.code, codes(r)]).toEqual([n, null, ['too_many_folders']]);
          expect([n, r.deleted.filter((id) => box.people.has(id))]).toEqual([n, []]);
          box.since();
          // Who really died in a folder that is read is named by then, or by the next read.
          const more = await drain(box.vendor, { mark: r.mark });
          expect([n, more.code, more.deleted.filter((id) => box.people.has(id))]).toEqual([
            n,
            null,
            [],
          ]);
          const given = during === 'changes' || r.ids.includes('b1');
          if (given) expect([n, [...r.deleted, ...more.deleted].includes('b1')]).toEqual([n, true]);
        }
      }
    },
  );
});
