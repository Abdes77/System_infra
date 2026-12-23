// The source `microsoft_contacts` against the made-up Outlook address book of fakes/microsoft.ts:
// the cases of the kit that need no read of changes, then the folders, pages, groups and answers the
// kit does not know.

import type { Json, JsonObject } from '@erp/config';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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
import { SOURCE_CASES } from './cases.ts';
import { EXTRA_CASES } from './cases-extra.ts';
import {
  ALDRE_ID,
  DEFAULT_ID,
  GROUP_IDS,
  HOME_ID,
  KUNDER_ID,
  KUNDER_PERSON_ID,
  LEVERANTORER_ID,
  type MicrosoftWorld,
  type MicrosoftWorldOptions,
  microsoftFake,
  microsoftWorld,
  NORR_ID,
  NORR_PERSON_ID,
  PRIVAT_ID,
  ROOT_ID,
} from './fakes/microsoft.ts';
import { type Fault, faults, prepareKit, runCase, type StartedSource, startSource } from './kit.ts';

const found = getIntakeSource('microsoft_contacts');
if (found === undefined) throw new Error('the source microsoft_contacts is not registered');
const microsoftContacts = found;

beforeAll(prepareKit, 60_000);

/** The cases that read changes come with the read of changes. */
const LATER = ['mark', 'expired-mark', 'deleted'];

describe('kit cases', () => {
  for (const { id, expects } of [...SOURCE_CASES, ...EXTRA_CASES]) {
    if (LATER.includes(id)) continue;
    it(`[${id}] ${expects}`, async () => {
      await runCase(id, microsoftContacts, microsoftFake);
    });
  }
});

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

async function start(options: MicrosoftWorldOptions = {}) {
  const fake = { ...microsoftFake, world: () => microsoftWorld(options) };
  const s = await startSource(microsoftContacts, fake);
  started = s;
  return { s, world: s.world as MicrosoftWorld, open: await s.open() };
}
type Started = Awaited<ReturnType<typeof start>>;

interface Read {
  /** Every row handed on, a row twice twice. */
  rows: { id: string; cells: Record<string, string | null> }[];
  notices: SourceNotice[];
  mark: string | null;
  /** `null`: read to the end. */
  code: string | null;
  pages: number;
}

interface Options {
  object?: string;
  size?: number | ((page: number) => number);
  /** Runs after each page, with its number from 1. */
  after?: (page: number, read: ReadPage) => void;
}

/** Page by page to the end, or to the first failure. */
async function read({ s, open }: Started, options: Options = {}): Promise<Read> {
  const { object = 'contacts', size = 100, after } = options;
  const fields: SourceField[] = await s.fields(object);
  const out: Read = { rows: [], notices: [], mark: null, code: null, pages: 0 };
  let cursor: string | null = null;
  do {
    const asked: number = s.handed.length;
    const q = { object, fields, cursor, size: typeof size === 'number' ? size : size(out.pages) };
    const answer = await s.page(open, q);
    expect(s.handed.length - asked).toBeLessThanOrEqual(2);
    if (!answer.ok) return { ...out, code: answer.code };
    const { page } = answer.value;
    out.pages += 1;
    page.table.rows.forEach((row, i) => {
      const cells = Object.fromEntries(page.table.columns.map((c, at) => [c, row[at] ?? null]));
      out.rows.push({ id: page.ids[i] as string, cells });
    });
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

describe('moved', () => {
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
      const t = await start();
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

  it('a folder without a token: no start for changes, said once', async () => {
    const t = await start();
    t.world.noToken(KUNDER_ID);
    const r = await read(t);
    expect(r.code).toBeNull();
    expect(distinct(r)).toBe(ALL - 45);
    expect(codes(r)).toEqual([['changes_not_kept', 1]]);
    expect(JSON.parse(r.mark as string)).toEqual({ v: 1, none: true });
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
      const t = await start({ lists });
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

  it.each([204, 304])('a %i at the first request of a list: no rows of it', async (status) => {
    const t = await start();
    t.s.fault = only(HOME_DELTA, faults.empty(status));
    const people = await read(t);
    expect(people.code).toBeNull();
    expect(distinct(people)).toBe(ALL - 320);
    expect(codes(people)).toEqual([['changes_not_kept', 1]]);
    t.s.fault = only('/me/contactFolders', faults.empty(status));
    const folders = await read(t);
    expect(folders.code).toBeNull();
    expect(folderCells(folders)).toEqual({ '': 320, Privat: 18 });
    t.s.fault = only('/me/distributionLists', faults.empty(status));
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
      const t = await start({ lists });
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

  it('a removed person and a person without a member are bad_answer until lookups exist', async () => {
    const t = await start();
    const row = Object.fromEntries(PEOPLE_MEMBERS.map((name) => [name, null]));
    const delta = {
      '@odata.deltaLink': `https://graph.microsoft.com/v1.0${HOME_DELTA}?$deltatoken=d`,
    };
    for (const bad of [{ ...row, id: 'p1', '@removed': { reason: 'changed' } }, { id: 'p1' }]) {
      t.s.fault = only(HOME_DELTA, value([bad], delta));
      expect((await read(t)).code).toBe('bad_answer');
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
