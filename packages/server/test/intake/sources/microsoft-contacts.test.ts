// The source `microsoft_contacts` against the made-up Outlook address book of fakes/microsoft.ts:
// the cases of the kit, then the folders, pages, groups and answers the kit does not know, and the
// read of changes.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PEOPLE_SELECT } from '../../../src/connectors/types/microsoft.ts';
import {
  getIntakeSource,
  type ReadPage,
  type SourceContext,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { PEOPLE_MEMBERS } from '../../../src/intake/sources/microsoft-contacts-parts.ts';
import { askSource, type OpenSource } from '../../../src/intake/sources/run.ts';
import {
  ALDRE_ID,
  CHANGE_DELETED,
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
  NEW_IDS,
  NORR_ID,
  NORR_PERSON_ID,
  PRIVAT_ID,
  PRIVAT_PERSON_ID,
  ROOT_ID,
} from './fakes/microsoft.ts';
import {
  type FakeWorld,
  type Fault,
  faults,
  prepareKit,
  type StartedSource,
  sourceCases,
  startSource,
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

beforeAll(prepareKit, 60_000);

sourceCases(microsoftContacts, microsoftFake);

describe('members', () => {
  it('asked for are the members the cells read', () => {
    expect(PEOPLE_SELECT.split(',')).toEqual(PEOPLE_MEMBERS);
  });
});

// ---------- small ways to ask ----------

let started: StartedSource | null = null;
afterEach(async () => {
  await started?.close();
  started = null;
});

/** `near`: the gate without its network (kit.ts), for the cases that ask hundreds of times. */
async function start(options: MicrosoftWorldOptions = {}, near = false) {
  const fake = { ...microsoftFake, world: () => microsoftWorld(options) };
  const s = await startSource(microsoftContacts, fake, { near });
  started = s;
  return { s, world: s.world as MicrosoftWorld, open: await s.open() };
}
type Started = Awaited<ReturnType<typeof start>>;

interface Read {
  /** Every row handed on, a row twice twice. */
  rows: { id: string; cells: Record<string, string | null> }[];
  /** Every id named as gone. */
  deleted: string[];
  notices: SourceNotice[];
  mark: string | null;
  /** `null`: read to the end. */
  code: string | null;
  pages: number;
}

interface Options {
  object?: string;
  size?: number | ((page: number) => number);
  /** Reads the changes from this mark. */
  mark?: string | null;
  /** The caller's table, id to folder cell, kept page by page: the later word wins. */
  table?: Map<string, string>;
  /** Runs after each page, with its number from 1. */
  after?: (page: number, read: ReadPage) => void;
}

/** Page by page to the end, or to the first failure. */
async function read({ s, open }: Started, options: Options = {}): Promise<Read> {
  const { object = 'contacts', size = 100, after, table } = options;
  const since =
    typeof options.mark === 'string'
      ? { at: '2026-01-01T00:00:00.000Z', mark: options.mark }
      : null;
  const fields: SourceField[] = await s.fields(object);
  const out: Read = { rows: [], deleted: [], notices: [], mark: null, code: null, pages: 0 };
  let cursor: string | null = null;
  do {
    const asked: number = s.handed.length;
    const rows = typeof size === 'number' ? size : size(out.pages);
    const q = { object, fields, cursor, since, size: rows };
    const answer = await s.page(open, q);
    expect(s.handed.length - asked).toBeLessThanOrEqual(microsoftContacts.pace.maxCalls);
    if (!answer.ok) return { ...out, code: answer.code };
    const { page } = answer.value;
    out.pages += 1;
    page.table.rows.forEach((row, i) => {
      const cells = Object.fromEntries(page.table.columns.map((c, at) => [c, row[at] ?? null]));
      out.rows.push({ id: page.ids[i] as string, cells });
      table?.set(page.ids[i] as string, cells.folder ?? '');
    });
    for (const id of page.deleted ?? []) table?.delete(id);
    out.deleted.push(...(page.deleted ?? []));
    out.notices.push(...(page.notices ?? []).filter((n) => n.code !== 'internal_address'));
    out.mark = page.mark ?? null;
    cursor = page.cursor;
    after?.(out.pages, answer.value);
    expect(out.pages).toBeLessThan(1_000);
  } while (cursor !== null);
  return out;
}

const ids = (r: Read) => r.rows.map((row) => row.id);
const distinct = (r: Read) => new Set(ids(r)).size;
const codes = (r: Read) => r.notices.map((n) => [n.code, n.count]);
const folderCells = (r: Read) => {
  const count: Record<string, number> = {};
  for (const { cells } of r.rows) {
    const folder = cells.folder ?? '';
    count[folder] = (count[folder] ?? 0) + 1;
  }
  return count;
};

const json = (body: JsonObject, status = 200) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
/** The answer to the requests `when` picks is changed; the others stay. */
const at =
  (when: (path: string, url: string) => boolean, fault: Fault): Fault =>
  (req, real) =>
    when(decodeURIComponent(req.path), req.url) ? fault(req, real) : real();
const only = (path: string, fault: Fault): Fault => at((p) => p === `/v1.0${path}`, fault);
const value =
  (rows: Json[], more: JsonObject = {}): Fault =>
  () =>
    json({ value: rows, ...more });
const tokenNext = (path: string, token: string): JsonObject => ({
  '@odata.nextLink': `https://graph.microsoft.com/v1.0${path}?$skiptoken=${token}`,
});

const ALL = 302 + 18 + 45 + 12 + 30 + 18;

// ---------- objects and account ----------

describe('objects', () => {
  const objects = async (open: OpenSource) =>
    askSource(open, 'objects', { cursor: null, params: {} });

  it('are the contacts and the groups, from one call', async () => {
    const { s, open } = await start();
    const answer = await objects(open);
    expect(answer.ok && answer.value.items).toEqual([
      { key: 'contacts', label: 'Contacts', idField: 'id', count: null, changes: 'mark' },
      {
        key: 'contact_groups',
        label: 'Distribution lists',
        idField: 'id',
        count: null,
        changes: 'full',
      },
    ]);
    expect(s.handed).toHaveLength(1);
  });

  it.each([400, 403, 404])('leaves out the groups the account refuses with %i', async (status) => {
    const { open } = await start({ groups: status });
    const answer = await objects(open);
    expect(answer.ok && answer.value.items.map((o) => o.key)).toEqual(['contacts']);
    expect(answer.ok && answer.value.notices).toEqual([
      { code: 'groups_not_given', object: 'contact_groups', count: 1 },
    ]);
  });

  it('passes every other failure on', async () => {
    const { open } = await start({ groups: 503 });
    expect(await objects(open)).toEqual({ ok: false, code: 'unavailable' });
  });

  it('refuses a cursor and an unknown object without a request', async () => {
    const { s, open } = await start();
    const fields = (object: string, cursor: string | null) =>
      askSource(open, 'fields', { object, cursor, params: {} });
    expect(await askSource(open, 'objects', { cursor: '1', params: {} })).toEqual({
      ok: false,
      code: 'cursor_expired',
    });
    expect(await fields('contacts', '1')).toEqual({ ok: false, code: 'cursor_expired' });
    expect(await fields('people', null)).toEqual({ ok: false, code: 'not_found' });
    expect(s.handed).toHaveLength(0);
  });

  it('account: who it is, a refusal as it is, and never without an id', async () => {
    const { s, open } = await start();
    const account = () => askSource(open, 'account', {});
    expect(await account()).toEqual({ ok: true, value: microsoftFake.account });
    s.fault = faults.status(403);
    expect(await account()).toEqual({ ok: false, code: 'not_allowed' });
    const unnamed: JsonObject[] = [{ mail: 'a@example.com' }, { id: '' }, { id: 7 }];
    for (const body of unnamed) {
      s.fault = () => json(body);
      expect(await account()).toEqual({ ok: false, code: 'bad_answer' });
    }
    s.fault = () => json({ id: 'a1', userPrincipalName: 'u@example.com', displayName: 'N' });
    expect(await account()).toEqual({ ok: true, value: { id: 'a1', label: 'u@example.com' } });
    s.fault = () => json({ id: 'a1', displayName: 'N' });
    expect(await account()).toEqual({ ok: true, value: { id: 'a1', label: 'N' } });
  });
});

// ---------- the folders ----------

describe('folder tree', () => {
  const WHOLE = { '': 320, Kunder: 45, Norr: 12, Leverantörer: 30, Privat: 18 };

  it.each([true, false])('the default folder listed (%s): every person once', async (listed) => {
    const t = await start({ defaultListed: listed });
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.rows).toHaveLength(ALL);
    expect(distinct(r)).toBe(ALL);
    expect(folderCells(r)).toEqual(WHOLE);
    expect(r.notices).toEqual([]);
    const mark = JSON.parse(r.mark as string);
    expect(mark.home).toBe(HOME_ID);
    // Three levels below the top: Kunder, Norr and the one below, and Privat below the default.
    expect(mark.folders.map(([id]: [string]) => id).sort()).toEqual(
      [KUNDER_ID, LEVERANTORER_ID, PRIVAT_ID, NORR_ID, ALDRE_ID].sort(),
    );
  });

  it.each<[string, MicrosoftWorldOptions, number]>([
    ['listed', { defaultListed: true }, 105],
    ['not listed', { defaultListed: false }, 105],
    ['not listed, and the root cannot be asked', { defaultListed: false, root: 'gone' }, 87],
  ])('an empty default folder, %s', async (_name, options, rows) => {
    const t = await start(options);
    t.world.emptyDefault();
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.rows).toHaveLength(rows);
    expect(distinct(r)).toBe(rows);
    expect(codes(r)).toEqual([['default_folder_unknown', 1]]);
    expect(folderCells(r)).toEqual({
      Kunder: 45,
      Norr: 12,
      Leverantörer: 30,
      ...(rows === 105 && { Privat: 18 }),
    });
    expect(JSON.parse(r.mark as string)).toMatchObject({ home: null, me: true });
  });

  it.each([400, 403])('passes over a root that answers %i, as it is a guess', async (status) => {
    const t = await start({ defaultListed: false });
    t.world.emptyDefault();
    t.s.fault = only(`/me/contactFolders/${ROOT_ID}/childFolders`, faults.status(status));
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(r.rows).toHaveLength(87);
    expect(codes(r)).toEqual([['default_folder_unknown', 1]]);
  });

  it('learns the default folder from its rows when the first question gives none', async () => {
    const t = await start();
    t.s.fault = only('/me/contacts', value([]));
    const r = await read(t);
    expect(r.rows).toHaveLength(ALL);
    expect(distinct(r)).toBe(ALL);
    expect(JSON.parse(r.mark as string)).toMatchObject({ home: HOME_ID, me: true });
    const delta = t.s.requests.filter((q) => q.path === '/v1.0/me/contacts/delta');
    expect(delta).toHaveLength(4);
  });

  it('asks no folder twice when the folders form a loop', async () => {
    const t = await start();
    t.world.loopFolders();
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(distinct(r)).toBe(ALL);
    expect(r.rows).toHaveLength(ALL);
  });

  it('leaves out the folders over the limit and counts them', async () => {
    const t = await start();
    // With Kunder and Leverantörer: 201 folders in the list, beside the default one.
    t.world.addFolders(199);
    const r = await read(t);
    expect(r.code).toBeNull();
    // The tokens of 200 folders are too long to keep as well.
    expect(codes(r)).toEqual([
      ['too_many_folders', 1],
      ['changes_not_kept', 1],
    ]);
    // The walk ends at the limit: the folders below are not found.
    expect(folderCells(r)).toEqual({ '': 320, Kunder: 45, Leverantörer: 30 });
  }, 60_000);

  it('passes over a folder that goes between two pages', async () => {
    const t = await start();
    const r = await read(t, {
      after: (_n, { page }) => {
        // After the default folder and the top list, before Leverantörer is read.
        if (page.table.rows.length > 0 && page.ids[0] === KUNDER_PERSON_ID(1)) {
          t.world.removeFolder(LEVERANTORER_ID, { listed: true });
        }
      },
    });
    expect(r.code).toBeNull();
    expect(codes(r)).toEqual([['folder_gone', 1]]);
    expect(distinct(r)).toBe(ALL - 30);
    expect(JSON.parse(r.mark as string).folders.map(([id]: [string]) => id)).not.toContain(
      LEVERANTORER_ID,
    );
  });

  it('passes over a folder whose name is gone, and stops at a page of one that is', async () => {
    const t = await start();
    t.s.fault = only(`/me/contactFolders/${KUNDER_ID}`, faults.status(404));
    const named = await read(t);
    expect(named.code).toBeNull();
    expect(codes(named)).toEqual([['folder_gone', 1]]);
    expect(distinct(named)).toBe(ALL - 45);
    t.s.fault = null;
    const paged = await read(t, {
      size: 40,
      after: (_n, { page }) => {
        if (page.ids[0] === KUNDER_PERSON_ID(1)) t.world.removeFolder(KUNDER_ID);
      },
    });
    expect(paged.code).toBe('cursor_expired');
  });

  it('a 404 of the default folder, its children or the top list is not_found', async () => {
    const t = await start();
    for (const path of [
      '/me/contacts',
      `/me/contactFolders/${HOME_ID}/contacts/delta`,
      `/me/contactFolders/${HOME_ID}/childFolders`,
      '/me/contactFolders',
    ]) {
      t.s.fault = only(path, faults.status(404));
      expect((await read(t)).code).toBe('not_found');
    }
  });

  it('gives each row the name its folder has then', async () => {
    const t = await start();
    const r = await read(t, {
      size: 20,
      after: (_n, { page }) => {
        if (page.ids[0] === KUNDER_PERSON_ID(1)) t.world.renameFolder(KUNDER_ID, 'Gamla kunder');
      },
    });
    expect(folderCells(r)).toMatchObject({ Kunder: 20, 'Gamla kunder': 25 });
  });

  it('tells two folders of one name apart by their id', async () => {
    const t = await start();
    t.world.renameFolder(LEVERANTORER_ID, 'Kunder');
    const r = await read(t);
    expect(folderCells(r)).toMatchObject({ Kunder: 75 });
    const parents = r.rows.filter((row) => row.cells.folder === 'Kunder');
    expect(new Set(parents.map((row) => row.cells.parentFolderId))).toEqual(
      new Set([KUNDER_ID, LEVERANTORER_ID]),
    );
  });
});

/** A few people in each folder, so that a read has many stages and stays short. */
function trim(world: FakeWorld): void {
  const drop = (id: string) => world.deleteRow('contacts', id);
  const folders: [(n: number) => string, number][] = [
    [DEFAULT_ID, 302],
    [KUNDER_PERSON_ID, 45],
    [NORR_PERSON_ID, 11],
    [LEVERANTOR_PERSON_ID, 30],
    [PRIVAT_PERSON_ID, 17],
  ];
  for (const [id, n] of folders) for (let i = 4; i <= n; i += 1) drop(id(i));
  for (const id of Object.values(HAND_IDS)) drop(id);
}

/** What `trim` leaves: the folder cell of each person. */
const trimmed = (): Map<string, string> => {
  const out = new Map<string, string>();
  for (const n of [1, 2, 3]) {
    out.set(DEFAULT_ID(n), '');
    out.set(KUNDER_PERSON_ID(n), 'Kunder');
    out.set(NORR_PERSON_ID(n), 'Norr');
    out.set(LEVERANTOR_PERSON_ID(n), 'Leverantörer');
    out.set(PRIVAT_PERSON_ID(n), 'Privat');
  }
  return out;
};

/** A change of the mailbox, and what it does to the caller's table. */
type Move = [name: string, (world: MicrosoftWorld, mailbox: Map<string, string>) => void];

const move =
  (id: string, to: string, name: string) =>
  (world: MicrosoftWorld, mailbox: Map<string, string>) => {
    world.movePerson(id, to);
    mailbox.set(id, name);
  };

const MOVES: Move[] = [
  ['from the default folder into another', move(DEFAULT_ID(1), KUNDER_ID, 'Kunder')],
  ['from a folder into the default one', move(KUNDER_PERSON_ID(1), HOME_ID, '')],
  ['between two others', move(NORR_PERSON_ID(1), LEVERANTORER_ID, 'Leverantörer')],
  ['between two others, the other way', move(LEVERANTOR_PERSON_ID(1), NORR_ID, 'Norr')],
  [
    'into a new folder',
    (world, mailbox) => {
      const [folder = ''] = world.addFolders(1);
      world.movePerson(DEFAULT_ID(2), folder);
      mailbox.set(DEFAULT_ID(2), 'Mapp 1');
    },
  ],
  [
    'into Deleted Items',
    (world, mailbox) => {
      world.binPerson(KUNDER_PERSON_ID(2));
      mailbox.delete(KUNDER_PERSON_ID(2));
    },
  ],
];

describe('moved', () => {
  it.each(MOVES)(
    '%s, at every stage of a whole read and of a read of changes',
    async (_name, change) => {
      const t = await start({}, true);
      for (const during of ['whole', 'changes'] as const) {
        // `stage` 0: before the read, which for the changes is between two reads.
        let pages = 1;
        for (let stage = 0; stage <= pages; stage += 1) {
          const world = microsoftWorld();
          (t.s as { world: FakeWorld }).world = world;
          trim(world);
          const table = new Map<string, string>();
          const mailbox = trimmed();
          const moveAt = (n: number) => {
            if (n === stage) change(world, mailbox);
          };
          const options = { size: 2, table };
          if (during === 'whole') {
            moveAt(0);
            const whole = await read(t, { ...options, after: moveAt });
            pages = whole.pages;
            const next = await read(t, { ...options, mark: whole.mark });
            expect([whole.code, next.code]).toEqual([null, null]);
          } else {
            const whole = await read(t, options);
            moveAt(0);
            const first = await read(t, { ...options, mark: whole.mark, after: moveAt });
            pages = first.pages;
            const next = await read(t, { ...options, mark: first.mark });
            expect([whole.code, first.code, next.code]).toEqual([null, null, null]);
          }
          expect({ during, stage, table: [...table].sort() }).toEqual({
            during,
            stage,
            table: [...mailbox].sort(),
          });
        }
        expect(pages).toBeGreaterThan(10);
      }
    },
    600_000,
  );

  const person = async (from: string, to: string, when: string) => {
    const t = await start();
    const r = await read(t, {
      after: (_n, { page }) => {
        if (page.ids[0] === when) t.world.movePerson(from, to);
      },
    });
    expect(r.code).toBeNull();
    return r.rows.filter((row) => row.id === from);
  };

  it('from a folder read into one to come: a row twice, the later one right', async () => {
    const rows = await person(DEFAULT_ID(1), LEVERANTORER_ID, KUNDER_PERSON_ID(1));
    expect(rows.map((row) => row.cells.folder)).toEqual([null, 'Leverantörer']);
  });

  it('from a folder to come into one read: missing until the changes are read', async () => {
    const rows = await person(NORR_PERSON_ID(1), HOME_ID, KUNDER_PERSON_ID(1));
    expect(rows).toEqual([]);
  });
});

describe('sizes', () => {
  it.each([100, 7, 1])(
    'of %i give every person once',
    async (size) => {
      const t = await start({}, true);
      const r = await read(t, { size });
      expect(r.code).toBeNull();
      expect(r.rows).toHaveLength(ALL);
      expect(distinct(r)).toBe(ALL);
    },
    120_000,
  );

  it('may change from page to page', async () => {
    const t = await start();
    const r = await read(t, { size: (page) => [100, 3, 57][page % 3] as number });
    expect(r.rows).toHaveLength(ALL);
    expect(distinct(r)).toBe(ALL);
  });

  it('tokens too long to keep: all rows, and no start for changes', async () => {
    const t = await start();
    t.world.longTokens(8_000);
    t.world.addFolders(8);
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(distinct(r)).toBe(ALL);
    expect(codes(r)).toEqual([['changes_not_kept', 1]]);
    expect(JSON.parse(r.mark as string)).toEqual({ v: 1, none: true });
  });

  it('a skip token that comes back is bad_answer', async () => {
    const t = await start();
    const path = `/me/contactFolders/${HOME_ID}/contacts/delta`;
    t.s.fault = only(path, value([], tokenNext(path, 'same')));
    const r = await read(t);
    expect(r.code).toBe('bad_answer');
    expect(r.pages).toBe(1);
  });

  it('a row twice on one page keeps the last', async () => {
    const t = await start();
    t.world.repeatRow(DEFAULT_ID(1));
    const r = await read(t);
    expect(r.rows).toHaveLength(ALL);
    const path = `/me/contactFolders/${HOME_ID}/contacts/delta`;
    const none = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
    const named = (displayName: string) => ({ ...none, id: 'p1', displayName });
    t.s.fault = only(
      path,
      value([named('Before'), named('After')], {
        '@odata.deltaLink': `https://graph.microsoft.com/v1.0${path}?$deltatoken=d`,
      }),
    );
    const twice = (await read(t)).rows.filter((row) => row.id === 'p1');
    expect(twice.map((row) => row.cells.displayName)).toEqual(['After']);
  });

  it.each([
    [400, 'cursor_expired'],
    [404, 'cursor_expired'],
    [410, 'cursor_expired'],
    [403, 'not_allowed'],
    [408, 'refused'],
    [429, 'rate_limited'],
  ])('a %i to a request with a token is %s', async (status, code) => {
    const t = await start();
    t.s.fault = at((_path, url) => url.includes('skiptoken'), faults.status(status));
    expect(await read(t)).toMatchObject({ code, pages: 1 });
  });

  it('a read since a time without a mark reads all; with a mark it asks nothing', async () => {
    const t = await start();
    const fields = await t.s.fields('contacts');
    const page = (since: { at: string; mark?: string }) =>
      t.s.page(t.open, { object: 'contacts', fields, since });
    expect(await page({ at: '2026-01-01T00:00:00.000Z', mark: '{}' })).toEqual({
      ok: false,
      code: 'cursor_expired',
    });
    expect(t.s.handed).toHaveLength(0);
    expect((await page({ at: '2026-01-01T00:00:00.000Z' })).ok).toBe(true);
  });

  it('cells of more than 64,000,000 characters are too_large', async () => {
    const long = 'x'.repeat(700_000);
    const row = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
    const rows = Array.from({ length: 100 }, (_, i) => ({
      ...row,
      id: `p${i}`,
      personalNotes: long,
    }));
    // More than an answer of the gate can hold, so the source is asked itself.
    const ctx: SourceContext = {
      connector: 'microsoft_contacts',
      now: new Date(),
      call: async (operation) => {
        const value: Record<string, Json> =
          operation === 'import_home' ? { rows: [] } : { rows: rows as Json, delta: 'd' };
        return { ok: true, value };
      },
    };
    const fields = (await microsoftContacts.fields(ctx, {
      object: 'contacts',
      cursor: null,
      params: {},
    })) as { ok: true; value: { items: SourceField[] } };
    const q = { object: 'contacts', fields: fields.value.items, cursor: null, params: {} };
    expect(await microsoftContacts.read(ctx, { ...q, size: 100, since: null })).toEqual({
      ok: false,
      code: 'too_large',
    });
  });
});

// ---------- the lists ----------

describe('lists of folders', () => {
  it.each(['skip', 'token'] as const)(
    '150 folders, going on by %s',
    async (lists) => {
      const t = await start({ lists }, true);
      // Short, so that the tokens of all folders fit and the mark lists them.
      t.world.longTokens(40);
      const added = t.world.addFolders(150);
      const r = await read(t);
      expect(r.code).toBeNull();
      expect(distinct(r)).toBe(ALL);
      expect(JSON.parse(r.mark as string).folders).toHaveLength(155);
      expect(added).toHaveLength(150);
      const top = t.s.requests.filter((q) => q.path === '/v1.0/me/contactFolders');
      expect(top).toHaveLength(2);
      if (lists === 'skip') expect(top[1]?.url).toContain('%24skip=99');
    },
    60_000,
  );

  it('one removed between two pages by number is cursor_expired', async () => {
    const t = await start();
    const added = t.world.addFolders(150);
    const r = await read(t, {
      after: () => {
        const top = t.s.requests.filter((q) => q.path === '/v1.0/me/contactFolders');
        if (top.length === 1) t.world.removeFolder(added[0] as string);
      },
    });
    expect(r.code).toBe('cursor_expired');
  }, 60_000);

  it('a number that does not grow is bad_answer', async () => {
    const t = await start();
    const link = 'https://graph.microsoft.com/v1.0/me/contactFolders?$skip=0';
    t.s.fault = only(
      '/me/contactFolders',
      value([{ id: KUNDER_ID, parentFolderId: ROOT_ID }], { '@odata.nextLink': link }),
    );
    expect((await read(t)).code).toBe('bad_answer');
  });
});

describe('empty answers', () => {
  const HOME_DELTA = `/me/contactFolders/${HOME_ID}/contacts/delta`;

  it.each([204, 304])(
    'a %i at the first request of a list is no list: bad_answer',
    async (status) => {
      const t = await start();
      for (const path of [
        HOME_DELTA,
        '/me/contactFolders',
        `/me/contactFolders/${HOME_ID}/childFolders`,
        `/me/contactFolders/${KUNDER_ID}/childFolders`,
        `/me/contactFolders/${KUNDER_ID}/contacts/delta`,
      ]) {
        t.s.fault = only(path, faults.empty(status));
        expect([path, (await read(t)).code]).toEqual([path, 'bad_answer']);
      }
      t.s.fault = only('/me/distributionLists', faults.empty(status));
      const groups = await read(t, { object: 'contact_groups' });
      expect(groups).toMatchObject({ code: 'bad_answer', rows: [], pages: 0 });
    },
  );

  it.each([204, 304])('a mailbox that answers nothing but %i is an empty one', async (status) => {
    const t = await start();
    t.s.fault = faults.empty(status);
    const r = await read(t);
    expect(r).toMatchObject({ code: null, rows: [], deleted: [] });
    // It is said that nothing is known of it, and no read of changes can start from here.
    expect(codes(r)).toEqual([
      ['default_folder_unknown', 1],
      ['changes_not_kept', 1],
    ]);
    // One person in the first answer, and the empty ones after it are no longer believed.
    t.s.fault = at((path) => path !== '/v1.0/me/contacts', faults.empty(status));
    expect((await read(t)).code).toBe('bad_answer');
  });

  it('a list of folders or groups without rows and without a link is an empty list', async () => {
    const t = await start();
    t.s.fault = only('/me/contactFolders', value([]));
    const folders = await read(t);
    expect(folders.code).toBeNull();
    expect(folderCells(folders)).toEqual({ '': 320, Privat: 18 });
    t.s.fault = only('/me/distributionLists', value([]));
    const groups = await read(t, { object: 'contact_groups' });
    expect(groups).toMatchObject({ code: null, rows: [], pages: 1 });
  });

  it.each([204, 304])(
    'a %i with a token or a number is bad_answer',
    async (status) => {
      const t = await start();
      t.s.fault = at((_path, url) => url.includes('skiptoken'), faults.empty(status));
      expect((await read(t)).code).toBe('bad_answer');
      for (const lists of ['skip', 'token'] as const) {
        await started?.close();
        const u = await start({ lists });
        u.world.addFolders(100);
        u.world.addGroups(100);
        u.world.emptyAfter('folders');
        u.world.emptyAfter('groups');
        expect((await read(u)).code).toBe('bad_answer');
        expect((await read(u, { object: 'contact_groups' })).code).toBe('bad_answer');
      }
    },
    60_000,
  );
});

// ---------- the read of changes ----------

const rowsOfRead = (r: Read) =>
  Object.fromEntries(r.rows.map(({ id, cells }) => [id, cells.folder]));
const sorted = (all: Iterable<string>) => [...all].sort();
const markOfRead = (r: Read) => JSON.parse(r.mark as string);
const pageSizes = (requests: StartedSource['requests']) =>
  requests.flatMap((q) => {
    const size = /maxpagesize=(\d+)/.exec(String(q.headers.prefer))?.[1];
    return size === undefined ? [] : [Number(size)];
  });

describe('changes', () => {
  it('of every kind: changed, new, in a new folder, deleted; then nothing', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.change('contacts');
    const before = t.s.requests.length;
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(rowsOfRead(r)).toEqual({
      [HAND_IDS[3] as string]: null,
      [NEW_IDS.home]: null,
      [NEW_IDS.norr]: 'Norr',
      [NEW_IDS.nytt1]: 'Nytt',
      [NEW_IDS.nytt2]: 'Nytt',
    });
    expect(r.rows).toHaveLength(5);
    expect(sorted(r.deleted)).toEqual(sorted(CHANGE_DELETED));
    expect(r.notices).toEqual([]);
    expect(Math.max(...pageSizes(t.s.requests.slice(before)))).toBe(25);
    const none = await read(t, { mark: r.mark });
    expect(none).toMatchObject({ code: null, rows: [], deleted: [], notices: [] });
    expect(markOfRead(none).folders).toHaveLength(6);
  });

  it('a new folder, and a renamed one with its new name for those who changed', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.renameFolder(KUNDER_ID, 'Gamla kunder');
    const [added = ''] = t.world.addFolders(1);
    t.world.movePerson(DEFAULT_ID(1), added);
    t.world.movePerson(DEFAULT_ID(2), KUNDER_ID);
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(rowsOfRead(r)).toEqual({ [DEFAULT_ID(1)]: 'Mapp 1', [DEFAULT_ID(2)]: 'Gamla kunder' });
    expect(r.deleted).toEqual([]);
    expect(markOfRead(r).folders.map(([id]: [string]) => id)).toContain(added);
  });

  it('an empty round, and a delta link that is the token just sent', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.sameDeltaLink();
    const r = await read(t, { mark: whole.mark });
    expect(r).toMatchObject({ code: null, rows: [], deleted: [], notices: [] });
    expect(markOfRead(r)).toEqual(markOfRead(whole));
  });

  it('an empty answer to a token is bad_answer, not "nothing changed"', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.change('contacts');
    t.world.emptyChanges(HOME_ID);
    const first = await read(t, { mark: whole.mark });
    expect(first).toMatchObject({ code: 'bad_answer', rows: [], deleted: [], mark: null });
    for (const status of [204, 304]) {
      t.s.fault = at((_path, url) => url.includes('deltatoken'), faults.empty(status));
      const none = await read(t, { mark: whole.mark });
      expect(none).toMatchObject({ code: 'bad_answer', rows: [], deleted: [], mark: null });
    }
    // Nothing is lost: the old mark still gives every change.
    t.s.fault = null;
    const second = await read(t, { mark: whole.mark });
    expect(second.rows).toHaveLength(5);
    expect(sorted(second.deleted)).toEqual(sorted(CHANGE_DELETED));
  });

  it('rows that are not whole are looked up and come whole', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.partRows();
    t.world.change('contacts');
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    const changed = r.rows.filter((row) => row.id === HAND_IDS[3]);
    expect(changed.map((row) => row.cells)).toEqual([
      expect.objectContaining({ displayName: 'Linus Forsby', mobilePhone: '+46 70 174 06 33' }),
    ]);
    expect(
      t.s.requests.some((q) => q.path.endsWith(encodeURIComponent(HAND_IDS[3] as string))),
    ).toBe(true);
  });

  it.each([true, false])(
    'a default folder empty at first and filled later (listed: %s)',
    async (defaultListed) => {
      const t = await start({ defaultListed });
      t.world.emptyDefault();
      const table = new Map<string, string>();
      const whole = await read(t, { table });
      expect(markOfRead(whole)).toMatchObject({ home: null, me: true });
      const still = await read(t, { table, mark: whole.mark });
      expect(codes(still)).toEqual([['default_folder_unknown', 1]]);
      t.world.movePerson(KUNDER_PERSON_ID(1), HOME_ID);
      t.world.change('contacts');
      const r = await read(t, { table, mark: still.mark });
      expect(r.code).toBeNull();
      expect(r.notices).toEqual([]);
      expect(table.get(KUNDER_PERSON_ID(1))).toBe('');
      expect(table.get(NEW_IDS.home)).toBe('');
      expect(markOfRead(r)).toMatchObject({ home: HOME_ID, me: true });
      // The token taken at `/me` goes back there, also now that the folder's id is known.
      t.world.movePerson(KUNDER_PERSON_ID(2), HOME_ID);
      const before = t.s.requests.length;
      const next = await read(t, { table, mark: r.mark });
      expect(rowsOfRead(next)).toEqual({ [KUNDER_PERSON_ID(2)]: null });
      const later = t.s.requests.slice(before);
      expect(later.filter((q) => q.path === '/v1.0/me/contacts/delta')).toHaveLength(1);
      expect(later.filter((q) => q.path === '/v1.0/me/contacts')).toHaveLength(0);
    },
  );

  it('a default folder filled later is asked for before the walk, which then finds its folders', async () => {
    const t = await start({ defaultListed: false, root: 'gone' });
    t.world.emptyDefault();
    const table = new Map<string, string>();
    const whole = await read(t, { table });
    expect(table.has(PRIVAT_PERSON_ID(1))).toBe(false);
    t.world.movePerson(KUNDER_PERSON_ID(1), HOME_ID);
    const r = await read(t, { table, mark: whole.mark });
    expect(r).toMatchObject({ code: null, notices: [] });
    expect(table.get(PRIVAT_PERSON_ID(1))).toBe('Privat');
    expect(markOfRead(r).folders.map(([id]: [string]) => id)).toContain(PRIVAT_ID);
  });

  it('says too_many_folders', async () => {
    const t = await start();
    t.world.longTokens(40);
    const whole = await read(t);
    // Below the folder walked last, so that every folder of the mark is found first.
    t.world.addFolders(201, ALDRE_ID);
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(codes(r).map(([code]) => code)).toContain('too_many_folders');
  }, 120_000);
});

// ---------- looking people up ----------

describe('lookups', () => {
  const HOME_DELTA = `/me/contactFolders/${HOME_ID}/contacts/delta`;
  const personPath = (id: string) => `/me/contacts/${id}`;
  const removed = (id: string): JsonObject => ({ id, '@removed': { reason: 'deleted' } });
  const link = {
    '@odata.deltaLink': `https://graph.microsoft.com/v1.0${HOME_DELTA}?$deltatoken=d`,
  };
  /** The default folder says of these that they were removed. */
  const reports = (...all: string[]) => only(HOME_DELTA, value(all.map(removed), link));
  const both = (...all: Fault[]): Fault =>
    all.reduce((first, second) => (req, real) => first(req, async () => second(req, real)));

  it('404 is deleted, and a person still there is a row', async () => {
    const t = await start();
    t.s.fault = reports('unknown', DEFAULT_ID(1), KUNDER_PERSON_ID(1), DEFAULT_ID(2), 'gone');
    const table = new Map<string, string>();
    const r = await read(t, { table });
    expect(r.code).toBeNull();
    // Kunder is not found yet: its person waits for the end of the walk, and is never named as gone.
    expect(sorted(r.deleted)).toEqual(['gone', 'unknown']);
    expect(rowsOfRead(r)).toMatchObject({ [DEFAULT_ID(1)]: null, [DEFAULT_ID(2)]: null });
    expect(table.get(KUNDER_PERSON_ID(1))).toBe('Kunder');
  });

  it('a person in a folder of the list is a row with the name of that folder', async () => {
    const t = await start();
    const whole = await read(t);
    t.s.fault = reports(KUNDER_PERSON_ID(1), NORR_PERSON_ID(1));
    const calls: number[] = [];
    let asked = t.s.handed.length;
    const r = await read(t, {
      mark: whole.mark,
      after: (_n, { page }) => {
        const made = t.s.handed.length - asked;
        asked = t.s.handed.length;
        if (page.ids.length > 0) calls.push(made);
      },
    });
    expect(r.code).toBeNull();
    expect(r.deleted).toEqual([]);
    expect(rowsOfRead(r)).toEqual({ [KUNDER_PERSON_ID(1)]: 'Kunder', [NORR_PERSON_ID(1)]: 'Norr' });
    expect(calls).toEqual([2, 2]);
  });

  it('a second person who needs the name of a folder waits for the next page', async () => {
    const t = await start();
    const whole = await read(t);
    // Kunder itself says nothing of its person, so a lookup that is lost is a person that is lost.
    t.s.fault = reports('gone', KUNDER_PERSON_ID(1), DEFAULT_ID(1), NORR_PERSON_ID(1));
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(r.deleted).toEqual(['gone']);
    expect(rowsOfRead(r)).toEqual({
      [KUNDER_PERSON_ID(1)]: 'Kunder',
      [DEFAULT_ID(1)]: null,
      [NORR_PERSON_ID(1)]: 'Norr',
    });
  });

  it('a name that is gone, of a folder of the mark, is cursor_expired and deletes nobody', async () => {
    const t = await start();
    const whole = await read(t);
    t.s.fault = both(
      reports(KUNDER_PERSON_ID(1)),
      only(`/me/contactFolders/${KUNDER_ID}`, faults.status(404)),
    );
    const r = await read(t, { mark: whole.mark });
    expect(r).toMatchObject({ code: 'cursor_expired', rows: [], deleted: [], notices: [] });
  });

  it('an answer that is not whole, or has another id, is bad_answer', async () => {
    const t = await start();
    const row = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
    const bodies: JsonObject[] = [{ id: 'p1' }, { ...row, id: 'p2' }, { ...row, id: 7 }, {}];
    for (const body of bodies) {
      t.s.fault = both(
        reports('p1'),
        only(personPath('p1'), () => json(body)),
      );
      expect((await read(t)).code).toBe('bad_answer');
    }
    t.s.fault = both(reports('p1'), only(personPath('p1'), faults.status(403)));
    expect((await read(t)).code).toBe('not_allowed');
  });

  it('a person outside the folders is deleted, unless the default folder is unknown', async () => {
    const row = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
    const elsewhere = only(personPath('p1'), () =>
      json({ ...row, id: 'p1', parentFolderId: 'elsewhere' }),
    );
    const t = await start();
    t.s.fault = both(reports('p1'), elsewhere);
    expect((await read(t)).deleted).toEqual(['p1']);
    await started?.close();
    const u = await start({ defaultListed: false, root: 'gone' });
    u.world.emptyDefault();
    u.s.fault = both(only('/me/contacts/delta', value([removed('p1')], link)), elsewhere);
    const r = await read(u);
    expect(r.deleted).toEqual([]);
    expect(rowsOfRead(r)).toMatchObject({ p1: null });
  });

  it('a name that is gone: folder_gone for a new folder, and the person is deleted', async () => {
    const t = await start();
    const whole = await read(t);
    const [added = ''] = t.world.addFolders(1);
    t.world.movePerson(DEFAULT_ID(1), added);
    t.s.fault = only(`/me/contactFolders/${added}`, faults.status(404));
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(r.deleted).toEqual([DEFAULT_ID(1)]);
    expect(codes(r).map(([code]) => code)).toContain('folder_gone');
  });

  it('a row and a removal of one id on one page, and a row twice: looked up once', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.rowAndRemoved(HAND_IDS[3] as string);
    t.world.repeatRow(HAND_IDS[3] as string);
    t.world.repeatRow(NEW_IDS.home);
    t.world.change('contacts');
    const before = t.s.requests.length;
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBeNull();
    expect(r.rows.filter((row) => row.id === HAND_IDS[3])).toHaveLength(1);
    expect(r.rows.filter((row) => row.id === NEW_IDS.home)).toHaveLength(1);
    const asked = t.s.requests
      .slice(before)
      .filter((q) => q.path.endsWith(encodeURIComponent(HAND_IDS[3] as string)));
    expect(asked).toHaveLength(1);
  });

  it('60 removed at once, some of them moved: one deletion a page, then the mark', async () => {
    const t = await start();
    const whole = await read(t);
    const gone = Array.from({ length: 40 }, (_, i) => DEFAULT_ID(i + 1));
    const movedTo = Array.from({ length: 20 }, (_, i) => DEFAULT_ID(i + 41));
    for (const id of gone) t.world.deleteRow('contacts', id);
    for (const id of movedTo) t.world.movePerson(id, KUNDER_ID);
    const perPage: number[] = [];
    let marks = 0;
    const r = await read(t, {
      mark: whole.mark,
      after: (_n, { page }) => {
        perPage.push(page.deleted?.length ?? 0);
        if (page.mark !== undefined) marks += 1;
      },
    });
    expect(r.code).toBeNull();
    expect(sorted(r.deleted)).toEqual(sorted(gone));
    expect(new Set(ids(r))).toEqual(new Set(movedTo));
    expect(marks).toBe(1);
    expect(r.mark).not.toBeNull();
    expect(Math.max(...perPage)).toBe(1);
  });

  it('a queue over its limit is too_large, and smaller pages read on', async () => {
    const t = await start();
    const long = (i: number) => `q${i}`.padEnd(152, 'a');
    let asked: number[] = [];
    t.s.fault = only(HOME_DELTA, (req) => {
      const size = Number(/maxpagesize=(\d+)/.exec(String(req.headers.prefer))?.[1]);
      asked.push(size);
      return value(
        Array.from({ length: size }, (_, i) => removed(long(i))),
        link,
      )(req, async () => ({ status: 500, body: '' }));
    });
    const fields = await t.s.fields('contacts');
    expect(await t.s.page(t.open, { object: 'contacts', fields })).toEqual({
      ok: false,
      code: 'too_large',
    });
    asked = [];
    const d = await t.s.drive('contacts', { fields });
    expect(d.end.state).toBe('done');
    expect(asked).toEqual([100, 50]);
    expect(d.deleted).toEqual(Array.from({ length: 50 }, (_, i) => long(i)));
  }, 120_000);

  it('a 429 in the middle of the lookups loses nobody', async () => {
    const t = await start();
    const mark = (await read(t)).mark as string;
    const gone = [1, 2, 3, 4, 5].map(DEFAULT_ID);
    for (const id of gone) t.world.deleteRow('contacts', id);
    let refused = 0;
    t.s.fault = at(
      (path) => path === `/v1.0${personPath(gone[3] as string)}`,
      (_req, real) => {
        refused += 1;
        return refused === 1 ? faults.status(429)(_req, real) : real();
      },
    );
    const d = await t.s.drive('contacts', { since: { at: '2026-01-01T00:00:00.000Z', mark } });
    expect(d.end.state).toBe('done');
    expect(d.refusals.map((r) => r.code)).toEqual(['rate_limited']);
    expect(sorted(d.deleted)).toEqual(sorted(gone));
  });
});

// ---------- a state that is lost ----------

describe('lost state', () => {
  const nothingHanded = (r: Read) => {
    expect(r.code).toBe('cursor_expired');
    expect([r.rows, r.deleted]).toEqual([[], []]);
  };

  it('410 and 400 syncStateNotFound to a token are cursor_expired', async () => {
    const t = await start();
    const whole = await read(t);
    for (const status of [400, 404, 410]) {
      t.s.fault = at((_path, url) => url.includes('deltatoken'), faults.status(status));
      nothingHanded(await read(t, { mark: whole.mark }));
    }
    t.s.fault = null;
    t.world.expireMarks();
    nothingHanded(await read(t, { mark: whole.mark }));
  });

  it.each([true, false])('a folder gone before the walk (still listed: %s)', async (listed) => {
    const t = await start();
    const whole = await read(t);
    t.world.removeFolder(LEVERANTORER_ID, { listed });
    nothingHanded(await read(t, { mark: whole.mark }));
  });

  it.each([true, false])(
    'a folder gone at any stage after that (still listed: %s)',
    async (listed) => {
      const t = await start({}, true);
      const world = async () => {
        const made = microsoftWorld();
        (t.s as { world: FakeWorld }).world = made;
        trim(made);
        const whole = await read(t, { size: 2 });
        // Someone to look up in one folder, and people whose folder's name is asked for in three.
        made.movePerson(DEFAULT_ID(1), KUNDER_ID);
        made.movePerson(DEFAULT_ID(2), NORR_ID);
        made.movePerson(DEFAULT_ID(3), LEVERANTORER_ID);
        return { made, mark: whole.mark };
      };
      const calm = await read(t, { size: 2, mark: (await world()).mark });
      expect(calm.code).toBeNull();
      for (const folder of [KUNDER_ID, NORR_ID, LEVERANTORER_ID]) {
        const during: (string | null)[] = [];
        // After the last page nothing is left to go wrong in this read.
        for (let stage = 1; stage < calm.pages; stage += 1) {
          const { made, mark } = await world();
          const r = await read(t, {
            size: 2,
            mark,
            after: (n) => {
              if (n === stage) made.removeFolder(folder, { listed });
            },
          });
          during.push(r.code);
          expect(codes(r).map(([code]) => code)).not.toContain('folder_gone');
          // Gone after its people were read: the next read of changes says so.
          const code = r.code ?? (await read(t, { mark: r.mark })).code;
          expect({ folder, stage, code }).toEqual({ folder, stage, code: 'cursor_expired' });
        }
        // The folder was lost at more than one stage of the read itself.
        expect(during.filter((code) => code !== null).length).toBeGreaterThan(3);
      }
    },
    600_000,
  );

  it('a 404 for the name, the children or the people of a folder of the mark', async () => {
    const t = await start();
    const whole = await read(t);
    t.world.movePerson(DEFAULT_ID(1), KUNDER_ID);
    for (const path of [
      `/me/contactFolders/${KUNDER_ID}`,
      `/me/contactFolders/${KUNDER_ID}/childFolders`,
      `/me/contactFolders/${KUNDER_ID}/contacts/delta`,
    ]) {
      t.s.fault = only(path, faults.status(404));
      expect((await read(t, { mark: whole.mark })).code).toBe('cursor_expired');
    }
  });

  it('a 404 for the default folder of the mark: its children or its people', async () => {
    const t = await start();
    const whole = await read(t);
    for (const path of ['childFolders', 'contacts/delta']) {
      t.s.fault = only(`/me/contactFolders/${HOME_ID}/${path}`, faults.status(404));
      nothingHanded(await read(t, { mark: whole.mark }));
    }
  });

  it('a 404 for the name when a page of its people has rows', async () => {
    const t = await start();
    const whole = await read(t);
    // Someone new in Norr is a row there and nobody to look up.
    t.world.change('contacts');
    t.s.fault = only(`/me/contactFolders/${NORR_ID}`, faults.status(404));
    const r = await read(t, { mark: whole.mark });
    expect(r.code).toBe('cursor_expired');
    expect(codes(r)).toEqual([]);
  });

  it('a mark of another version, no start for changes, or no mark at all', async () => {
    const t = await start();
    const whole = await read(t);
    const fields = await t.s.fields('contacts');
    const before = t.s.handed.length;
    const other = JSON.stringify({ ...markOfRead(whole), v: 2 });
    for (const mark of [other, '{"v":1,"none":true}', 'x', '{}']) {
      const since = { at: '2026-01-01T00:00:00.000Z', mark };
      expect(await t.s.page(t.open, { object: 'contacts', fields, since })).toEqual({
        ok: false,
        code: 'cursor_expired',
      });
    }
    expect(t.s.handed).toHaveLength(before);
  });
});

// ---------- the groups ----------

describe('groups', () => {
  const groups = (t: Started, options: Options = {}) =>
    read(t, { object: 'contact_groups', ...options });

  it('are read one to a page', async () => {
    const t = await start();
    const r = await groups(t);
    expect(ids(r)).toEqual([GROUP_IDS.styrelsen, GROUP_IDS.vip, GROUP_IDS.tom]);
    expect(r.pages).toBe(4);
    expect(r.rows[2]?.cells.members).toBeNull();
    expect(r.mark).toBeNull();
  });

  it('passes over one gone meanwhile and counts it', async () => {
    const t = await start();
    const r = await groups(t, {
      after: (n) => {
        if (n === 1) t.world.removeGroup(GROUP_IDS.vip);
      },
    });
    expect(ids(r)).toEqual([GROUP_IDS.styrelsen, GROUP_IDS.tom]);
    expect(codes(r)).toEqual([['group_gone', 1]]);
  });

  it('counts a group whose members are cut', async () => {
    const t = await start();
    t.world.cutMembers(GROUP_IDS.vip);
    const r = await groups(t);
    expect(r.rows).toHaveLength(3);
    expect(codes(r)).toEqual([['members_cut', 1]]);
  });

  it('a group without members at all has an empty cell', async () => {
    const t = await start();
    t.s.fault = only(`/me/distributionLists/${GROUP_IDS.tom}`, () => json({ id: GROUP_IDS.tom }));
    const r = await groups(t);
    expect(r.rows[2]?.cells).toMatchObject({ id: GROUP_IDS.tom, members: null });
  });

  it.each(['skip', 'token'] as const)(
    'over 100, going on by %s',
    async (lists) => {
      const t = await start({ lists }, true);
      const added = t.world.addGroups(150);
      const r = await groups(t);
      expect(r.code).toBeNull();
      expect(r.rows).toHaveLength(153);
      expect(distinct(r)).toBe(153);
      expect(ids(r)).toEqual(expect.arrayContaining(added));
    },
    60_000,
  );

  it('a token of the list that comes back is bad_answer, not a read without end', async () => {
    const t = await start();
    const path = '/me/distributionLists';
    t.s.fault = only(path, value([{ id: GROUP_IDS.vip }], tokenNext(path, 'same')));
    // The list, its group, and the list again.
    expect(await groups(t)).toMatchObject({ code: 'bad_answer', pages: 2 });
  });

  it('one removed before the next page of the list is cursor_expired', async () => {
    const t = await start();
    t.world.addGroups(150);
    const r = await groups(t, {
      after: (n) => {
        if (n === 2) t.world.removeGroup(GROUP_IDS.styrelsen);
      },
    });
    expect(r.code).toBe('cursor_expired');
  }, 60_000);
});

// ---------- answers made to mislead ----------

describe('hostile answers', () => {
  const HOME_DELTA = `/me/contactFolders/${HOME_ID}/contacts/delta`;
  const foreign = { '@odata.nextLink': 'https://foreign.example.test/v1.0/me?$skiptoken=x' };

  it.each([HOME_DELTA, '/me/contactFolders', '/me/distributionLists'])(
    'a link to another host at %s is bad_answer and is not called',
    async (path) => {
      const t = await start();
      t.s.fault = only(path, value([], foreign));
      const object = path.endsWith('Lists') ? 'contact_groups' : 'contacts';
      expect((await read(t, { object })).code).toBe('bad_answer');
      expect(t.s.handed.every((q) => new URL(q.url).hostname === 'graph.microsoft.com')).toBe(true);
    },
  );

  it.each<[string, Json]>([
    ['a slash', 'a/../../b'],
    ['nothing', ''],
    ['a number', 7],
    ['an object', { id: 'x' }],
  ])('%s for an id of a folder or a group is bad_answer', async (_name, id) => {
    const t = await start();
    for (const [path, object] of [
      ['/me/contactFolders', 'contacts'],
      ['/me/distributionLists', 'contact_groups'],
    ] as const) {
      t.s.fault = only(path, value([{ id }]));
      expect((await read(t, { object })).code).toBe('bad_answer');
    }
  });

  it('more than 1,000 rows in one answer are bad_answer, whatever they are', async () => {
    const t = await start();
    const rows = Array.from({ length: 1_001 }, () => ({ id: KUNDER_ID }));
    for (const [path, object] of [
      [HOME_DELTA, 'contacts'],
      ['/me/contactFolders', 'contacts'],
      ['/me/distributionLists', 'contact_groups'],
    ] as const) {
      t.s.fault = only(path, value(rows));
      expect((await read(t, { object })).code).toBe('bad_answer');
    }
  });

  it('a person to look up whose id is no id is bad_answer', async () => {
    const t = await start();
    const delta = {
      '@odata.deltaLink': `https://graph.microsoft.com/v1.0${HOME_DELTA}?$deltatoken=d`,
    };
    for (const id of ['a/../b', '', 7, null]) {
      const bads: JsonObject[] = [{ id, '@removed': { reason: 'changed' } }, { id }];
      for (const bad of bads) {
        t.s.fault = only(HOME_DELTA, value([bad], delta));
        expect((await read(t)).code).toBe('bad_answer');
      }
    }
  });

  it('a folder name of the wrong kind gives an empty cell', async () => {
    const t = await start();
    t.s.fault = only(`/me/contactFolders/${KUNDER_ID}`, () => json({ displayName: { a: 1 } }));
    const r = await read(t);
    expect(r.code).toBeNull();
    const kunder = r.rows.find((row) => row.id === KUNDER_PERSON_ID(1));
    expect(kunder?.cells.folder).toBeNull();
  });

  it('a cursor of another shape is cursor_expired without a request', async () => {
    const t = await start();
    for (const object of ['contacts', 'contact_groups']) {
      const fields = await t.s.fields(object);
      for (const cursor of ['{}', '{"v":1,"s":"end","home":null,"token":null,"folders":[]}', 'x']) {
        expect(await t.s.page(t.open, { object, fields, cursor })).toEqual({
          ok: false,
          code: 'cursor_expired',
        });
      }
    }
    expect(t.s.handed).toHaveLength(0);
  });
});
