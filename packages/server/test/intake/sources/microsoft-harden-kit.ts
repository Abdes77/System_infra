import type { Json, JsonObject } from '@erp/config';
import { afterEach, beforeAll, expect, vi } from 'vitest';
import {
  type CallOutcome,
  getIntakeSource,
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
  GROUP_FIELDS,
  PEOPLE_FIELDS,
  PEOPLE_MEMBERS,
} from '../../../src/intake/sources/microsoft-contacts-parts.ts';
import {
  DEFAULT_ID,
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
} from './fakes/microsoft.ts';
import {
  badRequest,
  type FakeWorld,
  type Fault,
  prepareKit,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

const found = getIntakeSource('microsoft_contacts');
if (found === undefined) throw new Error('the source microsoft_contacts is not registered');
export const microsoftContacts = found;

export const HOST = 'https://graph.microsoft.com';
export const API = `${HOST}/v1.0`;
export const NEXT = '@odata.nextLink';
export const DELTA = '@odata.deltaLink';
export const AT = '2026-01-01T00:00:00.000Z';
export const HOME_DELTA = `/me/contactFolders/${HOME_ID}/contacts/delta`;
export const SECRET = '{{secret:oauthAccessToken}}';
export const NONE = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
/** A person with every member, empty but for these. */
export const whole = (id: string, more: JsonObject = {}): JsonObject => ({ ...NONE, id, ...more });
export const removed = (id: Json): JsonObject => ({ id, '@removed': { reason: 'deleted' } });

export const fieldsOf = (object: string): readonly SourceField[] =>
  object === 'contacts' ? PEOPLE_FIELDS : GROUP_FIELDS;

// ---------- through the gate ----------

export let started: StartedSource | null = null;
export let logged: string[] = [];
/** To be called once in each file, before its cases. */
export function prepare(): void {
  beforeAll(prepareKit, 60_000);
  // Many of these ask for hundreds of pages, on a machine that has other work as well.
  vi.setConfig({ testTimeout: 120_000 });
  afterEach(async () => {
    await started?.close();
    started = null;
    logged = [];
    vi.restoreAllMocks();
  });
}

/** Everything the process writes, for a search. */
export function listen(): void {
  for (const level of ['error', 'warn', 'info', 'log', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : textOf(arg))).join(' '));
    });
  }
}

/** `near`: the gate without its network (kit.ts), for the cases that ask hundreds of times. */
export async function start(options: MicrosoftWorldOptions = {}, near = false) {
  const fake = { ...microsoftFake, world: () => microsoftWorld(options) };
  const s = await startSource(microsoftContacts, fake, { near });
  started = s;
  return { s, open: await s.open() };
}
export type Started = Awaited<ReturnType<typeof start>>;

export const worldOf = (t: Started) => t.s.world as MicrosoftWorld;

/** Another mailbox behind the same connection, with three people in each folder. */
export function small(t: Started, options: MicrosoftWorldOptions = {}): MicrosoftWorld {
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
export const smallMailbox = (): Map<string, string> =>
  new Map(
    [1, 2, 3].flatMap((n): [string, string][] => [
      [DEFAULT_ID(n), HOME_ID],
      [KUNDER_PERSON_ID(n), KUNDER_ID],
      [NORR_PERSON_ID(n), NORR_ID],
      [LEVERANTOR_PERSON_ID(n), LEVERANTORER_ID],
      [PRIVAT_PERSON_ID(n), PRIVAT_ID],
    ]),
  );

export interface Read {
  rows: { id: string; cells: Record<string, string | null> }[];
  deleted: string[];
  notices: SourceNotice[];
  mark: string | null;
  /** `null`: read to the end. */
  code: string | null;
  pages: number;
  cursors: string[];
}
export interface Options {
  object?: string;
  size?: number;
  mark?: string | null;
  cursor?: string | null;
  /** The caller's table, kept page by page: the later word wins. */
  table?: Map<string, string | null>;
  after?: (page: number, read: ReadPage) => void | Promise<void>;
}

/** Page by page to the end, or to the first failure. */
export async function read(t: Started, options: Options = {}): Promise<Read> {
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

export const ids = (r: Pick<Read, 'rows'>) => r.rows.map((row) => row.id);
export const codes = (r: Pick<Read, 'notices'>) => r.notices.map((n) => n.code);
export const sorted = (all: Iterable<string>) => [...all].sort();

export const json = (body: Json, status = 200) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
export const says =
  (body: Json, status = 200): Fault =>
  () =>
    json(body, status);
export const list = (rows: Json, more: JsonObject = {}): Fault => says({ value: rows, ...more });
export const when =
  (pick: (path: string, url: string) => boolean, fault: Fault): Fault =>
  (req, real) =>
    pick(decodeURIComponent(req.path), req.url) ? fault(req, real) : real();
export const only = (path: string, fault: Fault): Fault => when((p) => p === `/v1.0${path}`, fault);
export const both = (...all: Fault[]): Fault =>
  all.reduce((first, second) => (req, real) => first(req, async () => second(req, real)));
export const deltaLink = (token = 'd'): JsonObject => ({
  [DELTA]: `${API}${HOME_DELTA}?$deltatoken=${token}`,
});

/** Every request handed to the gate is one of ours, on the one host. */
export function onlyOurs(t: Started): void {
  for (const request of t.s.handed) {
    expect(request.url.startsWith(`${API}/me`), request.url).toBe(true);
    expect(badRequest(microsoftFake, { ...request })).toBeNull();
  }
  expect(t.s.badRequests()).toEqual([]);
}

// ---------- the source by itself ----------

export type Said = Record<string, Json> | number;
/** What the vendor says to each operation; a number is a refusal with that status. */
export type Vendor = Record<string, (input: JsonObject) => Said>;

export const REFUSALS: Record<number, 'not_found' | 'not_allowed' | 'signed_out'> = {
  401: 'signed_out',
  403: 'not_allowed',
  404: 'not_found',
};
export const contextOf = (vendor: Vendor, asked: string[]): SourceContext => ({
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

export interface Drained {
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
export async function drain(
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
export async function slices(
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
export const underWay = (cursor: string, emptyPages: number): ReadState => ({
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
export const EMPTY_PAGES = 6_000;

/** Takes everyone in these folders out of the mailbox. */
export const without = (mailbox: Map<string, string>, ...folders: string[]) => {
  for (const [id, folder] of [...mailbox]) if (folders.includes(folder)) mailbox.delete(id);
};
