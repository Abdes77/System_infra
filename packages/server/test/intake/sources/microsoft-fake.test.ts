// The made-up Outlook contacts of fakes/microsoft.ts: every rule of its answers, its mailbox, the
// hand-made people and groups, `change`, the expiry of tokens, what `microsoftWorld` can do on
// purpose, and the kit's `edit` and `asked`. No server: the world is asked directly.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ALDRE_ID,
  ALDRE_NAME,
  BIN_ID,
  CHANGE_DELETED,
  CONTACT_COLUMNS,
  DEFAULT_ID,
  GROUP_COLUMNS,
  GROUP_IDS,
  HAND_IDS,
  HOME_ID,
  KUNDER_ID,
  KUNDER_PERSON_ID,
  LEVERANTORER_ID,
  LONG_NOTES,
  type MicrosoftWorld,
  microsoftFake,
  microsoftWorld,
  NEW_IDS,
  NORR_ID,
  NORR_PERSON_ID,
  NYTT_ID,
  PEOPLE_SELECT_SENT,
  PRIVAT_ID,
  PRIVAT_PERSON_ID,
  ROOT_ID,
} from './fakes/microsoft.ts';
import type { AnswerChange } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const IMMUTABLE = 'IdType="ImmutableId"';
const SELECT = `$select=${PEOPLE_SELECT_SENT}`;
const TOKEN = 'access';
const hand = (n: number): string => HAND_IDS[n] as string;
const folder = (id: string): string => `/me/contactFolders/${encodeURIComponent(id)}`;

interface Given {
  prefer?: string;
  size?: number;
  method?: string;
  bearer?: string | null;
}

/** A request as the fake gets it. `path` and `query` are as in Graph's addresses. */
function request(path: string, query = '', given: Given = {}): RecordedRequest {
  const { size, method = 'GET', bearer = TOKEN } = given;
  const prefer =
    given.prefer ?? (size === undefined ? IMMUTABLE : `${IMMUTABLE}, odata.maxpagesize=${size}`);
  const url = query === '' ? `/v1.0${path}` : `/v1.0${path}?${query}`;
  return {
    method,
    path: `/v1.0${path}`,
    query: {},
    url,
    headers: { prefer, ...(bearer !== null && { authorization: `Bearer ${bearer}` }) },
    body: '',
  };
}

function ask(world: MicrosoftWorld, path: string, query = '', given: Given = {}) {
  const reply = world.answer(request(path, query, given), new Set([TOKEN])) as Exclude<
    TestReply,
    { hang: true }
  >;
  const text = String(reply.body ?? '');
  const body = (text === '' ? {} : JSON.parse(text)) as JsonObject;
  return { status: reply.status, body, text, headers: reply.headers ?? {} };
}
type Answer = ReturnType<typeof ask>;

const codeOf = (a: Answer): string => (a.body.error as JsonObject | undefined)?.code as string;
const rowsOf = (a: Answer): JsonObject[] => a.body.value as JsonObject[];
const ids = (a: Answer): string[] => rowsOf(a).map((row) => row.id as string);
const nextOf = (a: Answer) => a.body['@odata.nextLink'] as string | undefined;
const deltaOf = (a: Answer) => a.body['@odata.deltaLink'] as string | undefined;
/** The token in a link, as a connector would take it out. */
const tokenOf = (link: string): string =>
  new URL(link).searchParams.values().next().value as string;
const tokenQuery = (link: string): string => {
  const url = new URL(link);
  const [name, value] = url.searchParams.entries().next().value as [string, string];
  return `${name}=${encodeURIComponent(value)}`;
};

/** A first call of a folder's delta, or one with a token. */
const delta = (world: MicrosoftWorld, id: string | null, query = SELECT, size = 1_000): Answer =>
  ask(world, id === null ? '/me/contacts/delta' : `${folder(id)}/contacts/delta`, query, {
    size,
  });

/** A whole round: all pages from the given query on, and the delta link. */
function round(world: MicrosoftWorld, id: string | null, query = SELECT, size = 100) {
  const pages: Answer[] = [];
  let next = query;
  for (;;) {
    const page = delta(world, id, next, size);
    expect(page.status).toBe(200);
    pages.push(page);
    const link = nextOf(page);
    if (link === undefined) break;
    next = tokenQuery(link);
  }
  const rows = pages.flatMap(rowsOf);
  return { pages, rows, link: deltaOf(pages.at(-1) as Answer) as string };
}

/** All people of the mailbox, folder by folder. */
const FOLDERS = [HOME_ID, KUNDER_ID, NORR_ID, ALDRE_ID, LEVERANTORER_ID, PRIVAT_ID];
const mailbox = (world: MicrosoftWorld): JsonObject[] =>
  FOLDERS.flatMap((id) => round(world, id).rows);
const person = (world: MicrosoftWorld, id: string) =>
  ask(world, `/me/contacts/${encodeURIComponent(id)}`, SELECT);
const childFolders = (world: MicrosoftWorld, id: string, query = '') =>
  ask(
    world,
    `${folder(id)}/childFolders`,
    `$select=id,parentFolderId&$top=100${query === '' ? '' : `&${query}`}`,
  );
const topFolders = (world: MicrosoftWorld, query = '') =>
  ask(
    world,
    '/me/contactFolders',
    `$select=id,parentFolderId&$top=100${query === '' ? '' : `&${query}`}`,
  );
const groupList = (world: MicrosoftWorld, query = '') =>
  ask(world, '/me/distributionLists', `$select=id&$top=100${query === '' ? '' : `&${query}`}`);
const group = (world: MicrosoftWorld, id: string) =>
  ask(world, `/me/distributionLists/${encodeURIComponent(id)}`, '$expand=members');

describe('answers', () => {
  it('refuses another method, no token and a wrong token in the form of Graph', () => {
    const world = microsoftWorld();
    expect(ask(world, '/me', '', { method: 'POST' }).status).toBe(405);
    for (const bearer of [null, 'other']) {
      const answer = ask(world, '/me', '', { bearer });
      expect(answer.status).toBe(401);
      const error = answer.body.error as JsonObject;
      expect(error.code).toBe('InvalidAuthenticationToken');
      expect(Object.keys(error)).toEqual(['code', 'message', 'innerError']);
      expect(Object.keys(error.innerError as JsonObject)).toEqual(['request-id', 'date']);
    }
  });

  it('wants its preferences, and only them', () => {
    const world = microsoftWorld();
    const account = '$select=id,displayName,mail,userPrincipalName';
    for (const prefer of ['', 'odata.maxpagesize=10', `${IMMUTABLE}, respond-async`]) {
      expect(ask(world, '/me', account, { prefer }).status).toBe(400);
    }
    expect(ask(world, '/me', account, { size: 10 }).status).toBe(400);
    expect(ask(world, '/me', account).status).toBe(200);
    const path = `${folder(HOME_ID)}/contacts/delta`;
    for (const prefer of [
      IMMUTABLE,
      `${IMMUTABLE}, odata.maxpagesize=0`,
      `${IMMUTABLE}, odata.maxpagesize=1001`,
      `${IMMUTABLE}, odata.maxpagesize=5, odata.maxpagesize=5`,
      'odata.maxpagesize=5',
    ]) {
      expect(ask(world, path, SELECT, { prefer }).status).toBe(400);
    }
    expect(ask(world, path, SELECT, { size: 1_000 }).status).toBe(200);
  });

  it('refuses unknown paths and unknown, empty, repeated or changed query names', () => {
    const world = microsoftWorld();
    expect(ask(world, '/me/events').status).toBe(400);
    expect(ask(world, '/me/contacts/a/b').status).toBe(400);
    for (const query of [
      '$select=id&$top=1',
      '$select=id,parentFolderId&$top=2',
      '$select=id,parentFolderId',
      '$select=id,parentFolderId&$top=1&$skip=1',
      '$select=id,parentFolderId&$top=1&$top=1',
      '$select=id,parentFolderId&$top=1&$filter=a',
      '$select=&$top=1',
    ]) {
      expect(ask(world, '/me/contacts', query).status, query).toBe(400);
    }
    expect(delta(world, HOME_ID, `${SELECT}&$top=5`).status).toBe(400);
    expect(delta(world, HOME_ID, '$select=id').status).toBe(400);
  });

  it('holds every other path to its own query, and a list token to its list', () => {
    const world = microsoftWorld({ lists: 'token' });
    const one = `/me/contacts/${encodeURIComponent(hand(1))}`;
    const board = `/me/distributionLists/${encodeURIComponent(GROUP_IDS.styrelsen)}`;
    const folders = '$select=id,parentFolderId&$top=100';
    for (const [path, query] of [
      ['/me', ''],
      ['/me', '$select=id'],
      [one, ''],
      [one, '$select=id'],
      [one, `${SELECT}&$expand=extensions`],
      [folder(KUNDER_ID), '$select=id,parentFolderId'],
      ['/me/contactFolders', '$select=id,parentFolderId'],
      ['/me/contactFolders', '$select=id,displayName,parentFolderId&$top=100'],
      ['/me/contactFolders', `${folders}&$skip=-1`],
      ['/me/contactFolders', `${folders}&$expand=childFolders`],
      [`${folder(KUNDER_ID)}/childFolders`, '$select=id,parentFolderId&$top=50'],
      ['/me/distributionLists', folders],
      [board, ''],
      [board, '$expand=owners'],
      // The address of a next link is not one the fake answers.
      [`/me/contactFolders('${HOME_ID}')/contacts/delta`, SELECT],
    ] as const) {
      const size = path.endsWith('/delta') ? { size: 100 } : {};
      const answer = ask(world, path, query, size);
      expect([answer.status, codeOf(answer)], `${path}?${query}`).toEqual([400, 'BadRequest']);
    }
    world.addFolders(150);
    const next = tokenQuery(nextOf(topFolders(world)) as string);
    expect(topFolders(world, next).status).toBe(200);
    expect(topFolders(world, `${next}&$skip=100`).status).toBe(400);
    expect(childFolders(world, ROOT_ID, next).status).toBe(400);
    expect(groupList(world, next).status).toBe(400);
  });

  it('gives the home request, one person and one folder', () => {
    const world = microsoftWorld();
    const home = ask(world, '/me/contacts', '$select=id,parentFolderId&$top=1');
    expect(rowsOf(home)).toEqual([{ id: DEFAULT_ID(1), parentFolderId: HOME_ID }]);
    expect(nextOf(home)).toContain('$skip=1');
    const one = person(world, hand(20));
    expect(one.status).toBe(200);
    expect(Object.keys(one.body).slice(1)).toEqual(PEOPLE_SELECT_SENT.split(','));
    expect(one.body.parentFolderId).toBe(PRIVAT_ID);
    const gone = person(world, 'AAAA');
    expect([gone.status, codeOf(gone)]).toEqual([404, 'ErrorItemNotFound']);
    const named = ask(world, folder(ALDRE_ID), '$select=id,displayName,parentFolderId');
    expect(named.body).toMatchObject({ displayName: ALDRE_NAME, parentFolderId: NORR_ID });
    expect(ask(world, folder('nope'), '$select=id,displayName,parentFolderId').status).toBe(404);
    const me = ask(world, '/me', '$select=id,displayName,mail,userPrincipalName');
    expect(me.body).toMatchObject({
      id: microsoftFake.account.id,
      mail: microsoftFake.account.label,
    });
  });

  it('gives a delta page with one link, the next by its token until the last', () => {
    const world = microsoftWorld();
    const whole = round(world, HOME_ID);
    expect(whole.pages.map((page) => rowsOf(page).length)).toEqual([100, 100, 100, 20]);
    for (const page of whole.pages) {
      expect(Object.keys(page.body)[0]).toBe('@odata.context');
      expect([nextOf(page), deltaOf(page)].filter(Boolean)).toHaveLength(1);
    }
    const prefix = `https://graph.microsoft.com/v1.0/me/contactFolders('${HOME_ID}')/contacts/delta?`;
    expect(nextOf(whole.pages[0] as Answer)).toContain(`${prefix}$skiptoken=`);
    expect(whole.link).toContain(`${prefix}$deltatoken=`);
    const exact = round(world, HOME_ID, SELECT, 80);
    expect(exact.pages.map((page) => rowsOf(page).length)).toEqual([80, 80, 80, 80]);
    expect(exact.link).toContain('$deltatoken=');
    expect(round(world, ALDRE_ID).rows).toEqual([]);
    expect(round(world, ALDRE_ID).link).toContain('$deltatoken=');
  });

  it('gives opaque tokens of 300 characters, encoded in the links', () => {
    const world = microsoftWorld();
    const { pages, link } = round(world, HOME_ID);
    const given = [...pages.slice(0, -1).map((page) => nextOf(page) as string), link];
    for (const one of given) {
      const token = tokenOf(one);
      expect(token).toHaveLength(300);
      expect(token).toMatch(/^[A-Za-z0-9_.~+/=-]+$/);
      for (const sign of ['-', '_', '.', '~', '+', '/', '=']) expect(token).toContain(sign);
      expect(one.slice(one.indexOf('?'))).toContain('%2B');
      for (const text of [HOME_ID, DEFAULT_ID(1), 'Alva', 'Contacts']) {
        expect(token.toLowerCase()).not.toContain(text.toLowerCase());
        expect(Buffer.from(token, 'base64').toString('latin1')).not.toContain(text);
      }
    }
    expect(new Set(given.map(tokenOf)).size).toBe(given.length);
  });

  it('takes a token only at its own address and unchanged', () => {
    const world = microsoftWorld();
    const own = round(world, HOME_ID).link;
    const me = round(world, null).link;
    expect(me).toContain(`contactFolders('${HOME_ID}')`);
    for (const [id, link] of [
      [HOME_ID, me],
      [null, own],
      [KUNDER_ID, own],
    ] as const) {
      expect(delta(world, id, tokenQuery(link)).status).toBe(400);
    }
    expect(delta(world, HOME_ID, `${tokenQuery(own)}x`).status).toBe(400);
    expect(delta(world, HOME_ID, `$skiptoken=${encodeURIComponent(tokenOf(own))}`).status).toBe(
      400,
    );
    expect(delta(world, HOME_ID, `${tokenQuery(own)}&${SELECT}`).status).toBe(400);
    expect(delta(world, HOME_ID, tokenQuery(own)).status).toBe(200);
    expect(delta(world, null, tokenQuery(me)).status).toBe(200);
  });

  it('gives a changed row whole and one that left as removed', () => {
    const world = microsoftWorld();
    const link = round(world, HOME_ID).link;
    world.movePerson(hand(1), KUNDER_ID);
    world.deleteRow('contacts', DEFAULT_ID(3));
    const changed = round(world, HOME_ID, tokenQuery(link)).rows;
    expect(changed).toEqual([
      { id: hand(1), '@removed': { reason: 'deleted' } },
      { id: DEFAULT_ID(3), '@removed': { reason: 'deleted' } },
    ]);
  });

  it('ends skip tokens and delta tokens apart', () => {
    const world = microsoftWorld();
    const first = delta(world, HOME_ID, SELECT, 100);
    const link = round(world, HOME_ID).link;
    world.expireCursors();
    const skip = delta(world, HOME_ID, tokenQuery(nextOf(first) as string), 100);
    expect([skip.status, codeOf(skip)]).toEqual([400, 'syncStateNotFound']);
    expect(delta(world, HOME_ID, tokenQuery(link)).status).toBe(200);
    world.expireMarks();
    const gone = delta(world, HOME_ID, tokenQuery(link));
    expect([gone.status, codeOf(gone)]).toEqual([410, 'syncStateNotFound']);
    expect(gone.headers.location).toBe(
      `https://graph.microsoft.com/v1.0/me/contactFolders('${HOME_ID}')/contacts/delta?$deltatoken=`,
    );
  });

  it('gives lists of 100 and then a next link, by $skip or $skiptoken', () => {
    for (const lists of ['skip', 'token'] as const) {
      const world = microsoftWorld({ lists });
      world.addFolders(150);
      const first = topFolders(world);
      expect(rowsOf(first)).toHaveLength(100);
      const link = nextOf(first) as string;
      expect(link).toContain(lists === 'skip' ? '$skip=100' : '$skiptoken=');
      const second = topFolders(world, tokenQuery(link).replace('%24', '$'));
      expect(second.status).toBe(200);
      expect(rowsOf(second)).toHaveLength(53);
      expect(nextOf(second)).toBeUndefined();
      if (lists === 'token') {
        world.expireCursors();
        const old = topFolders(world, tokenQuery(link));
        expect([old.status, codeOf(old)]).toEqual([400, 'syncStateNotFound']);
      }
    }
    expect(childFolders(microsoftWorld(), 'nope').status).toBe(404);
    expect(topFolders(microsoftWorld(), '$skiptoken=made-up').status).toBe(400);
  });
});

describe('folders', () => {
  it('lists the top folders under a root no list names, and the default one among them', () => {
    const world = microsoftWorld();
    const top = [HOME_ID, KUNDER_ID, LEVERANTORER_ID];
    expect(ids(topFolders(world))).toEqual(top);
    expect(ids(childFolders(world, ROOT_ID))).toEqual(top);
    expect(rowsOf(topFolders(world)).map((row) => row.parentFolderId)).toEqual([
      ROOT_ID,
      ROOT_ID,
      ROOT_ID,
    ]);
    const hidden = microsoftWorld({ defaultListed: false });
    expect(ids(topFolders(hidden))).toEqual([KUNDER_ID, LEVERANTORER_ID]);
    expect(ids(childFolders(hidden, ROOT_ID))).toEqual(top);
    expect(childFolders(microsoftWorld({ root: 'gone' }), ROOT_ID).status).toBe(404);
  });

  it('gives the folders below, one level at a time', () => {
    const world = microsoftWorld();
    expect(ids(childFolders(world, HOME_ID))).toEqual([PRIVAT_ID]);
    expect(ids(childFolders(world, KUNDER_ID))).toEqual([NORR_ID]);
    expect(ids(childFolders(world, NORR_ID))).toEqual([ALDRE_ID]);
    expect(ids(childFolders(world, ALDRE_ID))).toEqual([]);
    expect(ids(childFolders(world, PRIVAT_ID))).toEqual([]);
  });

  it('has 425 people in six folders', () => {
    const world = microsoftWorld();
    expect(FOLDERS.map((id) => round(world, id).rows.length)).toEqual([320, 45, 12, 0, 30, 18]);
    expect(mailbox(world)).toHaveLength(425);
  });

  it('has mail at example.com and mobile numbers of the range kept for fiction only', () => {
    let numbers = 0;
    for (const row of mailbox(microsoftWorld())) {
      for (const { address } of row.emailAddresses as { address: string }[]) {
        expect(address).toMatch(/^$|^\/o=|@example\.com$/i);
      }
      const { mobilePhone, businessPhones, homePhones } = row as Record<string, Json>;
      for (const number of [mobilePhone, businessPhones, homePhones].flat()) {
        if (number === null || number === '') continue;
        numbers += 1;
        // 070-174 06 05 to 070-174 06 99.
        expect(number).toMatch(/^\+46 70 174 06 (0[5-9]|[1-9]\d)$/);
      }
    }
    expect(numbers).toBeGreaterThan(100);
  });

  it('has ids like those of Microsoft, apart also when case is ignored', () => {
    const rows = mailbox(microsoftWorld());
    const all = [
      ...rows.map((row) => row.id as string),
      ...FOLDERS,
      ROOT_ID,
      NYTT_ID,
      BIN_ID,
      ...Object.values(GROUP_IDS),
      ...Object.values(NEW_IDS),
    ];
    for (const id of all) {
      expect(id).toMatch(/^[A-Za-z0-9_=-]+$/);
      expect(id.length).toBeGreaterThanOrEqual(60);
      expect(id.length).toBeLessThanOrEqual(160);
    }
    expect(new Set(all.map((id) => id.toLowerCase())).size).toBe(all.length);
  });

  it('keeps the first 100 rows of the default folder short and the long ones after', () => {
    const rows = round(microsoftWorld(), HOME_ID).rows;
    const bytes = rows.map((row) => Buffer.byteLength(JSON.stringify(row)));
    const first = bytes.slice(0, 100);
    expect(first.reduce((a, b) => a + b, 0) / 100).toBeLessThanOrEqual(1_200);
    // None of them is long by itself either: only so does the repeated page stay small.
    expect(Math.max(...first)).toBeLessThanOrEqual(1_300);
    for (const n of [1, 14]) {
      expect(rows.findIndex((row) => row.id === hand(n))).toBeGreaterThanOrEqual(100);
    }
    for (const i of [0, 100, 200, 300]) expect(rows[i]?.displayName).toBeTruthy();
  });

  it('keeps a first page repeated to 3,100 rows under 4 MiB', () => {
    const page = delta(microsoftWorld(), HOME_ID, SELECT, 100);
    const rows = Array.from({ length: 31 }, () => rowsOf(page)).flat();
    expect(rows).toHaveLength(3_100);
    const text = JSON.stringify({ ...page.body, value: rows });
    expect(Buffer.byteLength(text)).toBeLessThan(4_194_304);
  });

  it('reads whole in fewer than 60 pages', () => {
    const world = microsoftWorld();
    const people = FOLDERS.reduce((sum, id) => sum + round(world, id).pages.length, 0);
    // home, the top list, the children of each folder, the groups and their list.
    expect(people + 2 + FOLDERS.length + 1 + 3).toBeLessThan(60);
  });
});

describe('people', () => {
  const world = microsoftWorld();
  const rows = new Map(mailbox(world).map((row) => [row.id as string, row]));
  const get = (n: number) => rows.get(hand(n)) as Record<string, Json>;

  it('has person 1 with everything filled', () => {
    const one = get(1);
    for (const name of PEOPLE_SELECT_SENT.split(',')) expect(one[name], name).toBeTruthy();
    expect(one.emailAddresses).toHaveLength(3);
    expect(one.businessPhones).toHaveLength(2);
    expect(one.homePhones).toHaveLength(2);
    for (const address of ['businessAddress', 'homeAddress', 'otherAddress']) {
      expect(Object.keys(one[address] as JsonObject)).toHaveLength(5);
    }
    expect(one.birthday).toBe('1980-05-17T11:59:00Z');
    expect(one.categories).toHaveLength(2);
  });

  it('has the people with odd addresses, numbers and birthdays', () => {
    expect((get(2).emailAddresses as JsonObject[])[0]?.address).toBe('');
    expect((get(2).emailAddresses as JsonObject[])[1]?.address).toContain('@example.com');
    expect([get(3).mobilePhone, get(3).homePhones]).toEqual([null, []]);
    expect((get(3).businessPhones as Json[]).length).toBeGreaterThan(0);
    expect([get(4).mobilePhone, get(4).businessPhones]).toEqual([null, []]);
    expect((get(5).emailAddresses as JsonObject[])[0]?.address).toMatch(/^\/o=ExchangeLabs/);
    expect(get(5).emailAddresses as JsonObject[]).toHaveLength(2);
    expect(get(6).emailAddresses as JsonObject[]).toHaveLength(1);
    expect((get(6).emailAddresses as JsonObject[])[0]?.address).toMatch(/^\/o=/i);
    expect([7, 8, 9, 10].map((n) => get(n).birthday)).toEqual([
      '1604-02-29T00:00:00Z',
      '0001-01-01T00:00:00Z',
      '4501-01-01T00:00:00Z',
      '1979-12-31T23:00:00Z',
    ]);
  });

  it('has the people with little in them, much text, odd signs and equal times', () => {
    expect([get(11).displayName, get(11).companyName]).toEqual([null, 'Sundets Rör AB']);
    expect(get(12).otherAddress).toBeTruthy();
    expect([get(12).displayName, get(12).companyName]).toEqual([null, null]);
    for (const [name, value] of Object.entries(get(13))) {
      if (['id', 'parentFolderId', 'createdDateTime', 'lastModifiedDateTime'].includes(name)) {
        continue;
      }
      expect(['null', '""', '[]', '{}'], name).toContain(JSON.stringify(value));
    }
    expect(LONG_NOTES).toHaveLength(30_000);
    expect(get(14).personalNotes).toBe(LONG_NOTES);
    for (const sign of ['\n', '"', "'", '\u{1F6E5}']) expect(LONG_NOTES).toContain(sign);
    expect(get(15).categories).toEqual(['VIP|Guld', 'Öst, väst']);
    expect(get(16).displayName).toBe('=1+1');
    expect(get(17).lastModifiedDateTime).toBe(get(18).lastModifiedDateTime);
    expect([get(19).parentFolderId, get(19).businessAddress]).toEqual([
      NORR_ID,
      { street: 'Skeppsgatan 4' },
    ]);
    expect(get(20).parentFolderId).toBe(PRIVAT_ID);
    expect([get(20).children, get(20).imAddresses].every((list) => (list as Json[]).length)).toBe(
      true,
    );
  });

  it('writes every column of both objects in some row, and every row the fake has', () => {
    for (const object of microsoftFake.objects) {
      const columns = object.key === 'contacts' ? CONTACT_COLUMNS : GROUP_COLUMNS;
      expect(object.columns).toEqual(columns);
      for (const column of columns) {
        expect(
          object.rows.some((row) => typeof row.cells?.[column] === 'string'),
          column,
        ).toBe(true);
      }
    }
    const contacts = microsoftFake.objects[0];
    expect(contacts?.rows.map((row) => row.id).sort()).toEqual([...rows.keys()].sort());
    for (const row of contacts?.rows ?? []) {
      const time = rows.get(row.id)?.lastModifiedDateTime as string;
      expect(row.changedAt).toBe(time.replace('Z', '.000Z'));
      expect(row.cells?.folder === null).toBe(rows.get(row.id)?.parentFolderId === HOME_ID);
    }
    // Members that go into their cell as they are: the hand-typed cell is the text of the row.
    const plain = CONTACT_COLUMNS.filter((column) => typeof get(1)[column] === 'string').filter(
      (column) => !['birthday', 'createdDateTime', 'lastModifiedDateTime'].includes(column),
    );
    expect(plain).toHaveLength(25);
    for (let n = 1; n <= 20; n += 1) {
      const cells = contacts?.rows.find((row) => row.id === hand(n))?.cells;
      expect(Object.keys(cells ?? {}).sort()).toEqual([...CONTACT_COLUMNS].sort());
      for (const column of plain)
        expect(cells?.[column], `${n} ${column}`).toBe(get(n)[column] || null);
    }
    expect(microsoftFake.notices).toEqual([
      { code: 'internal_address', object: 'contacts', column: 'email', count: 2 },
    ]);
  });
});

describe('groups', () => {
  it('lists three and gives each with its members', () => {
    const world = microsoftWorld();
    expect(ids(groupList(world))).toEqual(Object.values(GROUP_IDS));
    const board = group(world, GROUP_IDS.styrelsen).body;
    expect(board.displayName).toBe('Styrelsen');
    expect(board.categories).toBeTruthy();
    expect(board.notes).toBeTruthy();
    expect((board.members as JsonObject[]).map((m) => m.type)).toEqual([
      'contact',
      'oneOff',
      'mailbox',
      'privateDL',
    ]);
    expect((group(world, GROUP_IDS.vip).body.members as Json[]).length).toBe(1);
    expect(group(world, GROUP_IDS.vip).body.displayName).toBe('VIP|Guld');
    expect(group(world, GROUP_IDS.tom).body).toMatchObject({ members: [], notes: null });
    expect(group(world, 'gone').status).toBe(404);
  });

  it('adds, cuts, removes and refuses them', () => {
    const world = microsoftWorld();
    world.addGroups(120);
    expect(rowsOf(groupList(world))).toHaveLength(100);
    expect(rowsOf(groupList(world, '$skip=100'))).toHaveLength(23);
    world.cutMembers(GROUP_IDS.styrelsen);
    expect(group(world, GROUP_IDS.styrelsen).body['members@odata.nextLink']).toContain(
      'https://graph.microsoft.com/',
    );
    world.removeGroup(GROUP_IDS.vip);
    expect(group(world, GROUP_IDS.vip).status).toBe(404);
    world.deleteRow('contact_groups', GROUP_IDS.tom);
    expect(group(world, GROUP_IDS.tom).status).toBe(404);
    for (const status of [400, 403, 404, 503]) {
      const refusing = microsoftWorld({ groups: status });
      expect(groupList(refusing).status).toBe(status);
      expect(group(refusing, GROUP_IDS.tom).status).toBe(status);
      expect(topFolders(refusing).status).toBe(200);
    }
  });
});

describe('world', () => {
  it('changes what the object mark names, with no moved person', () => {
    const world = microsoftWorld();
    const links = new Map(FOLDERS.map((id) => [id, round(world, id).link]));
    world.addField('contacts');
    world.change('contacts');
    expect(ids(childFolders(world, LEVERANTORER_ID))).toEqual([NYTT_ID]);
    const rows: JsonObject[] = [];
    for (const [id, link] of links) rows.push(...round(world, id, tokenQuery(link)).rows);
    rows.push(...round(world, NYTT_ID).rows);
    const gone = rows.filter((row) => row['@removed'] !== undefined).map((row) => row.id);
    const changed = rows.filter((row) => row['@removed'] === undefined);
    const mark = microsoftFake.objects[0]?.mark;
    expect(gone.sort()).toEqual([...CHANGE_DELETED].sort());
    expect(mark?.deleted).toEqual(CHANGE_DELETED);
    expect(changed.map((row) => row.id).sort()).toEqual(mark?.rows.map((row) => row.id).sort());
    for (const row of mark?.rows ?? []) {
      const found = changed.find((r) => r.id === row.id);
      expect(row.changedAt).toBe(String(found?.lastModifiedDateTime).replace('Z', '.000Z'));
      expect(found?.displayName).toBe(row.cells?.displayName);
    }
    expect(changed.find((r) => r.id === hand(3))?.mobilePhone).toBe('+46 70 174 06 33');
    for (const id of CHANGE_DELETED) expect(person(world, id).status).toBe(404);
    for (const id of FOLDERS) {
      expect(round(world, id, tokenQuery(round(world, id).link)).rows).toEqual([]);
    }
  });

  it('moves a person, into and out of the default folder, and bins one', () => {
    const world = microsoftWorld();
    const home = round(world, HOME_ID).link;
    const kunder = round(world, KUNDER_ID).link;
    world.movePerson(hand(1), KUNDER_ID);
    world.movePerson(KUNDER_PERSON_ID(1), HOME_ID);
    const fromHome = round(world, HOME_ID, tokenQuery(home)).rows;
    expect(fromHome.map((row) => [row.id, row['@removed'] !== undefined])).toEqual([
      [hand(1), true],
      [KUNDER_PERSON_ID(1), false],
    ]);
    const inKunder = round(world, KUNDER_ID, tokenQuery(kunder)).rows;
    expect(inKunder.find((row) => row.id === hand(1))?.parentFolderId).toBe(KUNDER_ID);
    world.binPerson(hand(2));
    expect(person(world, hand(2)).body.parentFolderId).toBe(BIN_ID);
    expect(mailbox(world).filter((row) => row.id === hand(2))).toEqual([]);
  });

  it('removes, renames and empties folders', () => {
    const world = microsoftWorld();
    world.renameFolder(NORR_ID, 'Söder');
    expect(
      ask(world, folder(NORR_ID), '$select=id,displayName,parentFolderId').body.displayName,
    ).toBe('Söder');
    world.removeFolder(KUNDER_ID);
    expect(ids(topFolders(world))).toEqual([HOME_ID, LEVERANTORER_ID]);
    world.moveFolder(PRIVAT_ID, LEVERANTORER_ID);
    expect(ids(childFolders(world, HOME_ID))).toEqual([]);
    expect(ids(childFolders(world, LEVERANTORER_ID))).toEqual([PRIVAT_ID]);
    expect(round(world, PRIVAT_ID).rows).toHaveLength(18);
    for (const id of [KUNDER_ID, NORR_ID, ALDRE_ID]) {
      expect(ask(world, folder(id), '$select=id,displayName,parentFolderId').status).toBe(404);
      expect(childFolders(world, id).status).toBe(404);
      expect(delta(world, id).status).toBe(404);
    }
    expect(person(world, KUNDER_PERSON_ID(1)).status).toBe(404);
    const listed = microsoftWorld();
    listed.removeFolder(LEVERANTORER_ID, { listed: true });
    expect(ids(topFolders(listed))).toContain(LEVERANTORER_ID);
    expect(delta(listed, LEVERANTORER_ID).status).toBe(404);
    const emptied = microsoftWorld();
    emptied.emptyDefault();
    expect(mailbox(emptied)).toHaveLength(105);
    expect(rowsOf(ask(emptied, '/me/contacts', '$select=id,parentFolderId&$top=1'))).toEqual([]);
  });

  it('makes many folders, a loop and endless ones', () => {
    const world = microsoftWorld();
    const flat = world.addFolders(3, KUNDER_ID);
    expect(ids(childFolders(world, KUNDER_ID))).toEqual([NORR_ID, ...flat]);
    const chain = world.addFolders(3, undefined, { chain: true });
    expect(ids(topFolders(world))).toContain(chain[0]);
    expect(ids(childFolders(world, chain[0] as string))).toEqual([chain[1]]);
    expect(ids(childFolders(world, chain[1] as string))).toEqual([chain[2]]);
    world.loopFolders();
    expect(ids(childFolders(world, ALDRE_ID))).toEqual([KUNDER_ID]);
    world.endlessFolders();
    let at = LEVERANTORER_ID;
    for (let i = 0; i < 10; i += 1) {
      const below = ids(childFolders(world, at));
      expect(below.length).toBeGreaterThan(0);
      at = below.at(-1) as string;
      expect(ids(childFolders(world, at)).length).toBeGreaterThan(0);
    }
  });

  it('gives partial rows, long tokens and repeated or removed rows', () => {
    const world = microsoftWorld();
    const link = round(world, HOME_ID).link;
    world.partRows();
    world.change('contacts');
    expect(round(world, HOME_ID, tokenQuery(link)).rows).toContainEqual({
      id: hand(3),
      mobilePhone: '+46 70 174 06 33',
      lastModifiedDateTime: '2026-02-22T04:00:00Z',
    });
    world.longTokens(9_000);
    expect(tokenOf(round(world, HOME_ID).link)).toHaveLength(9_000);
    world.repeatRow(hand(1));
    world.rowAndRemoved(hand(2));
    const rows = round(world, HOME_ID).rows;
    expect(rows.filter((row) => row.id === hand(1))).toHaveLength(2);
    expect(
      rows.filter((row) => row.id === hand(2)).map((r) => r['@removed'] !== undefined),
    ).toEqual([false, true]);
  });

  it('gives empty answers when asked to', () => {
    const world = microsoftWorld();
    world.noToken(NORR_ID);
    expect(delta(world, NORR_ID).status).toBe(204);
    world.emptyAfter('delta');
    world.emptyAfter('folders');
    world.emptyAfter('groups');
    world.addFolders(150);
    world.addGroups(150);
    const first = delta(world, HOME_ID, SELECT, 100);
    expect(first.status).toBe(200);
    expect(delta(world, HOME_ID, tokenQuery(nextOf(first) as string), 100).status).toBe(204);
    expect(topFolders(world).status).toBe(200);
    expect(topFolders(world, '$skip=100').status).toBe(204);
    expect(groupList(world).status).toBe(200);
    expect(groupList(world, '$skip=100').status).toBe(204);
  });

  it('gives one empty answer to a delta token, or the same delta link', () => {
    const world = microsoftWorld();
    const link = round(world, HOME_ID).link;
    world.change('contacts');
    world.emptyChanges(HOME_ID);
    expect(delta(world, HOME_ID, tokenQuery(link)).status).toBe(204);
    const again = delta(world, HOME_ID, tokenQuery(link));
    expect(rowsOf(again).map((row) => row.id)).toContain(NEW_IDS.home);
    const same = microsoftWorld();
    same.sameDeltaLink();
    const start = round(same, HOME_ID).link;
    const quiet = delta(same, HOME_ID, tokenQuery(start));
    expect(tokenOf(deltaOf(quiet) as string)).toBe(tokenOf(start));
    expect(deltaOf(delta(world, HOME_ID, tokenQuery(deltaOf(again) as string)))).not.toBe(
      deltaOf(again),
    );
  });

  it('keeps the people of one world from another', () => {
    const world = microsoftFake.world();
    world.deleteRow('contacts', PRIVAT_PERSON_ID(1));
    expect(person(microsoftFake.world() as MicrosoftWorld, PRIVAT_PERSON_ID(1)).status).toBe(200);
    expect(person(world as MicrosoftWorld, PRIVAT_PERSON_ID(1)).status).toBe(404);
    expect(person(world as MicrosoftWorld, NORR_PERSON_ID(1)).status).toBe(200);
  });
});

describe('edit', () => {
  const { edit } = microsoftFake;
  const world = microsoftWorld();
  const bodyOf = (path: string, query: string, given: Given = {}) => {
    const req = request(path, query, given);
    return { req, body: ask(world, path, query, given).body };
  };
  const mark: AnswerChange = { row: (row) => ({ ...row, marked: true }) };
  const delta1 = () => bodyOf(`${folder(HOME_ID)}/contacts/delta`, SELECT, { size: 100 });
  const lastDelta = () => bodyOf(`${folder(ALDRE_ID)}/contacts/delta`, SELECT, { size: 100 });
  const home = () => bodyOf('/me/contacts', '$select=id,parentFolderId&$top=1');
  const list = () => bodyOf('/me/contactFolders', '$select=id,parentFolderId&$top=100');
  const one = () => bodyOf(`/me/distributionLists/${GROUP_IDS.tom}`, '$expand=members');
  const who = () => bodyOf(`/me/contacts/${encodeURIComponent(hand(1))}`, SELECT);
  const what = () => bodyOf(folder(KUNDER_ID), '$select=id,displayName,parentFolderId');

  it('writes the next place over the delta link, in the same kind of link', () => {
    for (const { req, body } of [lastDelta(), delta1()]) {
      const out = edit(req, body, { next: '1001' });
      expect(out['@odata.deltaLink']).toBeUndefined();
      expect(out['@odata.nextLink']).toContain('/contacts/delta?$skiptoken=1001');
    }
    for (const { req, body } of [home(), list()]) {
      expect(edit(req, body, { next: '7' })['@odata.nextLink']).toContain('?$skiptoken=7');
    }
    const { req, body } = lastDelta();
    const foreign = 'https://evil.example.com/next';
    expect(edit(req, body, { next: foreign })['@odata.nextLink']).toBe(foreign);
  });

  it('writes nothing over one group, person or folder, and empties rows', () => {
    for (const { req, body } of [one(), who(), what()]) {
      expect(edit(req, body, { next: '5', noRows: true })).toEqual(body);
    }
    for (const { req, body } of [delta1(), home(), list()]) {
      expect(edit(req, body, { noRows: true }).value).toEqual([]);
    }
  });

  it('gives each row, but none that was removed, nor those of home, person or folder', () => {
    for (const { req, body } of [delta1(), list()]) {
      const rows = edit(req, body, mark).value as JsonObject[];
      expect(rows.every((row) => row.marked === true)).toBe(true);
    }
    const { req, body } = delta1();
    const removed = { id: 'x', '@removed': { reason: 'deleted' } };
    const mixed = { ...body, value: [removed, ...(body.value as Json[])] };
    const out = edit(req, mixed, mark).value as JsonObject[];
    expect(out[0]).toEqual(removed);
    expect(out[1]?.marked).toBe(true);
    for (const given of [home(), who(), what()]) {
      expect(edit(given.req, given.body, mark)).toEqual(given.body);
    }
    const group = one();
    expect(edit(group.req, group.body, mark).marked).toBe(true);
  });
});

describe('asked', () => {
  const { asked, inputs, paths, freeText, ids: idNames } = microsoftFake;

  it('says the page size of a delta request and nothing else', () => {
    const path = `${folder(HOME_ID)}/contacts/delta`;
    expect(asked(request(path, SELECT, { size: 25 }))).toBe(25);
    expect(asked(request('/me/contacts/delta', SELECT, { size: 100 }))).toBe(100);
    for (const other of ['/me/contacts', folder(HOME_ID), '/me/distributionLists']) {
      expect(asked(request(other, ''))).toBeNull();
    }
  });

  it('knows the paths, the names of free text and ids, and samples for every operation', () => {
    const match = (path: string) => paths.some((pattern) => pattern.test(`/v1.0${path}`));
    for (const path of [
      '/me',
      '/me/contacts',
      '/me/contacts/delta',
      '/me/contacts/abc%3D',
      '/me/contactFolders',
      folder(HOME_ID),
      `${folder(HOME_ID)}/childFolders`,
      `${folder(HOME_ID)}/contacts/delta`,
      '/me/distributionLists',
      '/me/distributionLists/x',
    ]) {
      expect(match(path), path).toBe(true);
    }
    expect(match('/me/events')).toBe(false);
    for (const name of ['personalNotes', 'businessHomePage']) expect(freeText).toContain(name);
    expect(freeText).not.toContain('reason');
    expect(freeText).not.toContain('type');
    expect(idNames).toEqual(['id', 'parentFolderId', 'memberId']);
    expect(Object.keys(inputs).sort()).toEqual([
      'current_user',
      'import_account',
      'import_folder',
      'import_folders',
      'import_group',
      'import_groups',
      'import_home',
      'import_page',
      'import_person',
    ]);
  });
});
