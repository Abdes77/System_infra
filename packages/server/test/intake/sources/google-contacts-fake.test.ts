import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT,
  EMPTY_GROUP,
  googleContactsFake as fake,
  type GoogleContactsWorld,
  GROUP_FIELDS,
  googleContactsWorld,
  KUNDER,
  MY_CONTACTS,
  NOTE_HEAD,
  NOTE_TAIL,
  PERSON_FIELDS,
  PROFILE_ONLY,
  SOURCES,
  STARRED,
  STRANGE,
  UNLISTED_GROUP,
  VIP,
} from './fakes/google-contacts.ts';
import type { AnswerChange, FakeObject, FakeRow } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const TOKENS: ReadonlySet<string> = new Set(['t1']);
const CONNECTIONS = '/v1/people/me/connections';
const ME = '/v1/people/me';
const GROUPS = '/v1/contactGroups';

function request(path: string, search: string, token = 't1'): RecordedRequest {
  const url = `${path}?${search}`;
  return {
    method: 'GET',
    path,
    query: Object.fromEntries(new URL(url, 'https://test.invalid').searchParams),
    url,
    headers: { authorization: `Bearer ${token}` },
    body: '',
  };
}

type Extra = Record<string, string | undefined>;

function asking(path: string, base: Record<string, string>, extra: Extra = {}): RecordedRequest {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...base, ...extra })) {
    if (value !== undefined) query.set(name, value);
  }
  return request(path, query.toString());
}

const pageBase = (size: number) => ({
  pageSize: String(size),
  personFields: PERSON_FIELDS,
  sources: SOURCES,
  requestSyncToken: 'true',
  prettyPrint: 'false',
});
const people = (size = 200, extra: Extra = {}) => asking(CONNECTIONS, pageBase(size), extra);
const groups = (size = 1000, extra: Extra = {}) =>
  asking(
    GROUPS,
    { pageSize: String(size), groupFields: GROUP_FIELDS, prettyPrint: 'false' },
    extra,
  );
const countBase = {
  pageSize: '1',
  personFields: 'metadata',
  sources: SOURCES,
  prettyPrint: 'false',
};
const count = (extra: Extra = {}) => asking(CONNECTIONS, countBase, extra);
const me = (extra: Extra = {}) =>
  asking(ME, { personFields: 'metadata,names', prettyPrint: 'false' }, extra);

interface Meta {
  primary?: boolean;
  sourcePrimary?: boolean;
}
interface Entry {
  metadata?: Meta;
  value?: string;
  type?: string;
  canonicalForm?: string;
  displayName?: string;
  key?: string;
  text?: string;
  date?: { year?: number; month?: number; day?: number };
  formattedValue?: string;
  contactGroupMembership?: { contactGroupResourceName: string };
}
interface Person {
  resourceName: string;
  metadata: {
    sources?: { type: string; id: string; updateTime: string }[];
    deleted?: boolean;
    previousResourceNames?: string[];
  };
  [field: string]: unknown;
}
interface Group {
  resourceName: string;
  name: string;
  formattedName?: string;
  groupType: string;
  memberCount?: number;
  metadata?: { updateTime: string };
}
interface Body {
  connections?: Person[];
  contactGroups?: Group[];
  nextPageToken?: string;
  nextSyncToken?: string;
  totalItems?: number;
  error?: { status: string; details?: { reason: string }[] };
}

async function send(world: GoogleContactsWorld, req: RecordedRequest) {
  const reply: TestReply = await world.answer(req, TOKENS);
  if ('hang' in reply) throw new Error('the fake hangs');
  return { status: reply.status, body: JSON.parse(reply.body as string) as Body };
}

async function ok(world: GoogleContactsWorld, req: RecordedRequest): Promise<Body> {
  const { status, body } = await send(world, req);
  expect(status, JSON.stringify(body.error)).toBe(200);
  return body;
}

const refusal = async (req: RecordedRequest, world = googleContactsWorld()) => {
  const { status, body } = await send(world, req);
  return [status, body.error?.status];
};

const INVALID = [400, 'INVALID_ARGUMENT'];
const EXPIRED = [400, 'FAILED_PRECONDITION'];

/** All pages of a read, of people or of groups. */
async function readAll(
  world: GoogleContactsWorld,
  of: (extra: Extra) => RecordedRequest,
  extra: Extra = {},
  between?: (pages: number) => void,
) {
  const pages: Body[] = [];
  let pageToken: string | undefined;
  do {
    const body = await ok(world, of({ ...extra, pageToken }));
    pages.push(body);
    between?.(pages.length);
    pageToken = body.nextPageToken;
  } while (pageToken !== undefined);
  return {
    pages,
    rows: pages.flatMap((page) => page.connections ?? []),
    groups: pages.flatMap((page) => page.contactGroups ?? []),
    sync: pages.at(-1)?.nextSyncToken,
  };
}

const whole = (world = googleContactsWorld(), size = 200) =>
  readAll(world, (extra) => people(size, extra));

const sourceOf = (person: Person) => person.metadata.sources?.find((s) => s.type === 'CONTACT');
const idOf = (person: Person) => sourceOf(person)?.id;
const entries = (person: Person, field: string) => (person[field] ?? []) as Entry[];
const groupsOf = (person: Person) =>
  entries(person, 'memberships').map((m) => m.contactGroupMembership?.contactGroupResourceName);

let cached: Promise<Person[]> | undefined;
/** Person `n` of a new world, counted from 1. */
async function at(n: number): Promise<Person> {
  cached ??= whole().then((read) => read.rows);
  return (await cached)[n - 1] as Person;
}

const contacts = fake.objects[0] as FakeObject;
const labels = fake.objects[1] as FakeObject;

describe('answers', () => {
  it('takes only a known token', async () => {
    for (const req of [people(), groups(), me(), count()]) {
      req.headers.authorization = 'Bearer old';
      expect(await refusal(req)).toEqual([401, 'UNAUTHENTICATED']);
    }
  });

  it('refuses every query but the connector’s own', async () => {
    const bad = [
      people(200, { extra: '1' }),
      people(200, { prettyPrint: undefined }),
      people(200, { prettyPrint: 'true' }),
      people(200, { personFields: 'names' }),
      people(200, { personFields: undefined }),
      people(200, { sources: 'READ_SOURCE_TYPE_PROFILE' }),
      people(200, { sources: undefined }),
      people(200, { requestSyncToken: 'false' }),
      people(200, { requestSyncToken: undefined }),
      people(200, { pageSize: undefined }),
      people(0),
      people(1001),
      people(200, { pageSize: '2.5' }),
      groups(1000, { groupFields: 'name' }),
      groups(1000, { groupFields: undefined }),
      groups(1000, { syncToken: 'x' }),
      groups(1001),
      count({ pageSize: '2' }),
      count({ requestSyncToken: 'true' }),
      count({ pageToken: 'x' }),
      count({ syncToken: 'x' }),
      me({ personFields: 'names' }),
      me({ sources: SOURCES }),
      request(CONNECTIONS, `${people().url.split('?')[1]}&pageSize=200`),
    ];
    for (const req of bad) expect(await refusal(req), req.url).toEqual(INVALID);
    expect(await refusal(request('/v1/otherContacts', 'prettyPrint=false'))).toEqual([
      404,
      'NOT_FOUND',
    ]);
    expect(await refusal({ ...me(), method: 'POST' })).toEqual([404, 'NOT_FOUND']);
  });

  it('gives a next page token on all but the last page, a sync token only there', async () => {
    const read = await whole();
    expect(read.pages.map((page) => page.connections?.length)).toEqual([
      200, 200, 200, 200, 200, 200, 200, 200, 21,
    ]);
    expect(read.pages.map((page) => page.nextPageToken !== undefined)).toEqual([
      ...Array(8).fill(true),
      false,
    ]);
    expect(read.pages.map((page) => page.nextSyncToken !== undefined)).toEqual([
      ...Array(8).fill(false),
      true,
    ]);
    for (const page of read.pages) expect(page.totalItems).toBe(1621);
    for (const page of read.pages.slice(0, 8)) {
      expect(page.nextPageToken).toMatch(/^[A-Za-z0-9_-]{1,16384}$/);
    }
    expect(read.sync).toMatch(/^[A-Za-z0-9_-]{1,16384}$/);
    const last = await ok(googleContactsWorld(), groups());
    expect(last.nextPageToken).toBeUndefined();
    expect(last.nextSyncToken).toBeUndefined();
    expect(last.totalItems).toBe(5);
    const counted = await ok(googleContactsWorld(), count());
    expect(counted.nextSyncToken).toBeUndefined();
    expect(counted.totalItems).toBe(1621);
    expect(Object.keys(counted.connections?.[0] ?? {})).toEqual([
      'resourceName',
      'etag',
      'metadata',
    ]);
  });

  it('takes a page token only with the query it was given for', async () => {
    const world = googleContactsWorld();
    const pageToken = (await ok(world, people())).nextPageToken as string;
    await ok(world, people(200, { pageToken }));
    const syncToken = (await whole(world)).sync;
    for (const req of [
      people(100, { pageToken }),
      people(200, { pageToken, syncToken }),
      people(200, { pageToken: `${pageToken}/../../admin` }),
      people(200, { pageToken: 'abc' }),
      groups(1000, { pageToken }),
    ]) {
      expect(await refusal(req, world), req.url).toEqual(INVALID);
    }
    const first = (await ok(world, groups(2))).nextPageToken;
    expect(await refusal(groups(3, { pageToken: first }), world)).toEqual(INVALID);
    const synced = (await ok(world, people(1000, { syncToken: undefined }))).nextPageToken;
    expect(await refusal(people(999, { pageToken: synced }), world)).toEqual(INVALID);
  });

  it('takes a sync token only with the page size of its read', async () => {
    const world = googleContactsWorld();
    const { sync: syncToken } = await whole(world);
    await ok(world, people(200, { syncToken }));
    expect(await refusal(people(100, { syncToken }), world)).toEqual(INVALID);
    expect(await refusal(people(200, { syncToken: 'abc' }), world)).toEqual(INVALID);
  });

  it('answers a sync token it takes no longer with the reason', async () => {
    const world = googleContactsWorld();
    const { sync: syncToken } = await whole(world);
    world.expireMarks();
    const { status, body } = await send(world, people(200, { syncToken }));
    expect([status, body.error?.status]).toEqual(EXPIRED);
    expect(body.error?.details?.[0]?.reason).toBe('EXPIRED_SYNC_TOKEN');
  });

  it('writes the rows as the first list of objects of an answer', async () => {
    const world = googleContactsWorld();
    for (const [req, name] of [
      [people(), 'connections'],
      [groups(), 'contactGroups'],
    ] as const) {
      expect(Object.keys(await ok(world, req))[0]).toBe(name);
    }
  });

  it('leaves out 0 and false', async () => {
    const list = (await ok(googleContactsWorld(), groups())).contactGroups ?? [];
    expect(list[4]).not.toHaveProperty('memberCount');
    const rows = (await whole()).rows;
    expect(JSON.stringify(rows)).not.toContain('false');
  });
});

describe('people', () => {
  it('has 1,620 people with a contact source and one without, in the order of change', async () => {
    const { rows } = await whole();
    expect(rows).toHaveLength(1621);
    const ids = rows.flatMap((person) => idOf(person) ?? []);
    expect(ids).toHaveLength(1620);
    expect(new Set(ids).size).toBe(1620);
    const times = rows.slice(0, 1620).map((person) => sourceOf(person)?.updateTime as string);
    expect(times).toEqual([...times].sort());
    for (const time of times) expect(time).toMatch(/^2025-01-0\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
    for (const person of rows.slice(0, 1620)) {
      expect(person.resourceName).toBe(`people/c${BigInt(`0x${idOf(person)}`)}`);
    }
    const profile = rows[1620] as Person;
    expect(profile.resourceName).toBe(PROFILE_ONLY);
    expect(profile.metadata.sources?.map((s) => s.type)).toEqual(['PROFILE']);
    expect(fake.notices).toEqual([{ code: 'row_without_id', count: 1 }]);
  });

  it('names what a complete read gives, with a cell in every column', async () => {
    const { rows } = await whole();
    expect(contacts.rows.map((row) => [row.id, row.changedAt])).toEqual(
      rows.slice(0, 1620).map((person) => {
        const source = sourceOf(person) as { id: string; updateTime: string };
        return [source.id, `${source.updateTime.slice(0, 23)}Z`];
      }),
    );
    for (const column of contacts.columns) {
      expect(
        contacts.rows.some((row) => (row.cells?.[column] ?? null) !== null),
        column,
      ).toBe(true);
    }
    for (const row of contacts.rows) {
      for (const column of Object.keys(row.cells ?? {})) expect(contacts.columns).toContain(column);
    }
    const byHand = contacts.rows.slice(0, 19);
    for (const [i, row] of byHand.entries()) {
      const person = rows[i] as Person;
      expect(row.cells?.contact_source_id).toBe(idOf(person));
      expect(row.cells?.resourceName).toBe(person.resourceName);
      expect(row.cells?.displayName ?? undefined).toBe(entries(person, 'names')[0]?.displayName);
    }
  });

  it('has exactly one name for the first person of every page', async () => {
    const { pages } = await whole();
    for (const page of pages) {
      expect(entries(page.connections?.[0] as Person, 'names')).toHaveLength(1);
    }
  });

  it('1: has everything filled', async () => {
    const person = await at(1);
    for (const field of [
      'emailAddresses',
      'phoneNumbers',
      'organizations',
      'addresses',
      'urls',
      'events',
      'relations',
      'userDefined',
    ]) {
      expect(entries(person, field), field).toHaveLength(2);
    }
    expect(entries(person, 'names')[0]).toMatchObject({
      honorificPrefix: 'Dr.',
      honorificSuffix: 'PhD',
    });
    expect(entries(person, 'nicknames')).toHaveLength(1);
    expect(Object.keys(entries(person, 'addresses')[0] ?? {})).toEqual(
      expect.arrayContaining([
        'formattedValue',
        'streetAddress',
        'extendedAddress',
        'poBox',
        'postalCode',
        'city',
        'region',
        'country',
      ]),
    );
    expect(entries(person, 'birthdays')[0]?.date).toEqual({ year: 1980, month: 5, day: 17 });
    expect(entries(person, 'biographies')).toHaveLength(1);
    expect(groupsOf(person)).toEqual([MY_CONTACTS, KUNDER]);
  });

  it('2 and 3: flags the main mail and phone, or none', async () => {
    const two = await at(2);
    const flags = (field: string) => entries(two, field).map((e) => [e.metadata?.primary ?? null]);
    expect(entries(two, 'emailAddresses')).toHaveLength(3);
    expect(flags('emailAddresses')).toEqual([[null], [true], [null]]);
    expect(entries(two, 'phoneNumbers')[1]?.metadata).toMatchObject({ sourcePrimary: true });
    expect(entries(two, 'phoneNumbers')[1]?.metadata?.primary).toBeUndefined();
    expect(entries(two, 'phoneNumbers')[0]?.metadata?.sourcePrimary).toBeUndefined();
    for (const address of entries(two, 'addresses')) {
      expect(Object.keys(address.metadata ?? {})).toEqual(['source']);
    }
    const phones = entries(await at(3), 'phoneNumbers');
    expect(phones.map((p) => [p.value, p.canonicalForm])).toEqual([
      ['0701-74 06 05', undefined],
      ['070-174 06 06', '+46701740606'],
    ]);
  });

  it('4 to 7: has the partial and the impossible birthdays', async () => {
    const birthday = async (n: number) => {
      const entry = entries(await at(n), 'birthdays')[0];
      return [entry?.date, entry?.text];
    };
    expect(await birthday(4)).toEqual([{ month: 3, day: 4 }, undefined]);
    expect(await birthday(5)).toEqual([undefined, 'midsommarafton']);
    expect(await birthday(6)).toEqual([{ year: 1985, month: 3 }, undefined]);
    expect(await birthday(7)).toEqual([{ year: 1990, month: 2, day: 30 }, '30/2 1990']);
  });

  it('8 to 11: has people with little', async () => {
    const fields = async (n: number) =>
      Object.keys(await at(n)).filter((key) => !['resourceName', 'etag', 'metadata'].includes(key));
    expect(await fields(8)).toEqual(['organizations']);
    expect(await fields(9)).toEqual(['emailAddresses']);
    expect(await fields(10)).toEqual(['names']);
    expect(entries(await at(10), 'names')[0]?.displayName).toBe('Ylva');
    expect(await fields(11)).toEqual([]);
  });

  it('12 and 13: has a long note and a repeated key', async () => {
    const note = entries(await at(12), 'biographies')[0]?.value as string;
    expect(note).toHaveLength(30_000);
    expect(note.startsWith(NOTE_HEAD)).toBe(true);
    expect(note.endsWith(NOTE_TAIL)).toBe(true);
    for (const part of ['<p>', '\n', '\r\n', '🎉']) expect(note).toContain(part);
    expect(contacts.rows[11]?.cells?.note).toBe(note);
    const custom = entries(await at(13), 'userDefined');
    expect(custom.map((e) => [e.key, e.value])).toEqual([
      ['Storlek', 'M'],
      ['Storlek', 'L'],
    ]);
  });

  it('14 to 16: has the memberships', async () => {
    expect(groupsOf(await at(14))).toEqual([MY_CONTACTS]);
    expect(groupsOf(await at(15))).toEqual([MY_CONTACTS, KUNDER, VIP]);
    expect(groupsOf(await at(16))).toEqual([MY_CONTACTS, UNLISTED_GROUP]);
    const list = (await ok(googleContactsWorld(), groups())).contactGroups ?? [];
    expect(list.map((g) => g.resourceName)).not.toContain(UNLISTED_GROUP);
  });

  it('17 to 19: has a profile source first and two equal times', async () => {
    const seventeen = await at(17);
    expect(seventeen.metadata.sources?.map((s) => s.type)).toEqual(['PROFILE', 'CONTACT']);
    const [eighteen, nineteen] = [await at(18), await at(19)];
    expect(sourceOf(eighteen)?.updateTime).toBe(sourceOf(nineteen)?.updateTime);
    expect(idOf(eighteen)).not.toBe(idOf(nineteen));
  });

  it('answers people/me and the sample inputs', async () => {
    const body = (await ok(googleContactsWorld(), me())) as unknown as Person;
    expect(body.resourceName).toBe(ACCOUNT.id);
    expect(entries(body, 'names')[0]?.displayName).toBe(ACCOUNT.label);
    expect(fake.account).toEqual({ id: 'people/1084203990011', label: 'Tuva Nyberg' });

    expect(Object.keys(fake.inputs)).toEqual([
      'import_page',
      'import_groups',
      'import_account',
      'import_count',
      'check_access',
    ]);
    const world = googleContactsWorld();
    for (const input of fake.inputs.import_page ?? []) {
      const { size, page_token, sync_token } = input as Record<string, string | number>;
      await ok(
        world,
        people(Number(size), {
          pageToken: page_token as string | undefined,
          syncToken: sync_token as string | undefined,
        }),
      );
    }
    for (const input of fake.inputs.import_groups ?? []) {
      await ok(world, groups(Number(input.size), { pageToken: input.page_token as string }));
    }
  });
});

describe('groups', () => {
  it('has five groups, one without members and without a time', async () => {
    const body = await ok(googleContactsWorld(), groups());
    const list = body.contactGroups ?? [];
    expect(list.map((g) => [g.resourceName, g.name, g.groupType])).toEqual([
      [MY_CONTACTS, 'myContacts', 'SYSTEM_CONTACT_GROUP'],
      [STARRED, 'starred', 'SYSTEM_CONTACT_GROUP'],
      [KUNDER, 'Kunder', 'USER_CONTACT_GROUP'],
      [VIP, 'VIP|Guld', 'USER_CONTACT_GROUP'],
      [EMPTY_GROUP, 'Leverantörer', 'USER_CONTACT_GROUP'],
    ]);
    expect(list[4]?.metadata).toBeUndefined();
    expect(list[4]?.memberCount).toBeUndefined();
  });

  it('writes the rows as the groups are answered', async () => {
    const list = (await ok(googleContactsWorld(), groups())).contactGroups ?? [];
    const answered: FakeRow[] = list.map((g) => {
      const updateTime = g.metadata ? `${g.metadata.updateTime.slice(0, 23)}Z` : null;
      return {
        id: g.resourceName,
        changedAt: updateTime,
        cells: {
          resourceName: g.resourceName,
          name: g.name,
          groupType: g.groupType,
          memberCount: g.memberCount === undefined ? null : String(g.memberCount),
          updateTime,
        },
      };
    });
    expect(labels.rows).toEqual(answered);
    expect(labels.columns).toEqual(Object.keys(labels.rows[0]?.cells ?? {}));
  });

  it('is read by cursor in pages', async () => {
    const read = await readAll(googleContactsWorld(), (extra) => groups(2, extra));
    expect(read.pages.map((page) => page.contactGroups?.length)).toEqual([2, 2, 1]);
    for (const page of read.pages) expect(page.totalItems).toBe(5);
    expect([contacts.paging, labels.paging]).toEqual(['cursor', 'cursor']);
    expect([contacts.changes, labels.changes]).toEqual(['mark', 'full']);
    expect([contacts.idField, labels.idField]).toEqual(['contact_source_id', 'resourceName']);
  });
});

describe('world', () => {
  const changedRead = async () => {
    const world = googleContactsWorld();
    const { sync } = await whole(world);
    world.change('contacts');
    const read = await readAll(world, (extra) => people(200, extra), { syncToken: sync });
    return { world, sync, read };
  };

  it('change: a sync answer holds the three rows and the two deletions', async () => {
    const { world, read } = await changedRead();
    const [third, fourth, added, twenty, last] = read.rows;
    expect(read.rows).toHaveLength(5);
    expect(entries(third as Person, 'phoneNumbers')[0]?.value).toBe('070-174 06 33');
    expect(fourth?.resourceName).toBe('people/117200000000000000004');
    expect(fourth?.metadata.previousResourceNames).toEqual(['people/c5704543401832087556']);
    expect(idOf(fourth as Person)).toBe('4f2a9c0000000004');
    expect(idOf(added as Person)).toBe('4f2a9c0000000655');
    expect(twenty?.metadata.deleted).toBe(true);
    expect(idOf(twenty as Person)).toBe('4f2a9c0000000014');
    expect(last).toEqual({
      resourceName: 'people/c5704543401832087573',
      metadata: { deleted: true },
    });
    const mark = contacts.mark as NonNullable<FakeObject['mark']>;
    expect(
      [third, fourth, added].map((p) => [
        idOf(p as Person),
        p?.resourceName,
        `${sourceOf(p as Person)?.updateTime.slice(0, 23)}Z`,
      ]),
    ).toEqual(mark.rows.map((r) => [r.id, r.cells?.resourceName, r.changedAt]));
    expect(mark.deleted).toEqual(['4f2a9c0000000014', '4f2a9c0000000015']);
    const again = await ok(world, people(200, { syncToken: read.sync }));
    expect(again.connections).toBeUndefined();
    expect(again.nextSyncToken).toBeDefined();
  });

  it('change: a full read after it has the new data and no deletion', async () => {
    const { world } = await changedRead();
    const { rows } = await whole(world);
    expect(rows).toHaveLength(1620);
    expect(rows.some((p) => p.metadata.deleted)).toBe(false);
    expect(rows.some((p) => p.metadata.previousResourceNames !== undefined)).toBe(false);
    world.change('contacts');
    expect((await whole(world)).rows).toHaveLength(1620);
  });

  it('change: a sync in pages takes the sync token with each page', async () => {
    const world = googleContactsWorld();
    const { sync: syncToken } = await whole(world, 2);
    world.change('contacts');
    const read = await readAll(world, (extra) => people(2, extra), { syncToken });
    expect(read.pages.map((page) => page.connections?.length)).toEqual([2, 2, 1]);
    const pageToken = read.pages[0]?.nextPageToken;
    expect(await refusal(people(2, { pageToken }), world)).toEqual(INVALID);
  });

  it('expireMarks and expireCursors end every token given before', async () => {
    for (const expire of ['expireMarks', 'expireCursors'] as const) {
      const world = googleContactsWorld();
      const { sync: syncToken } = await whole(world);
      const pageToken = (await ok(world, people())).nextPageToken;
      const groupToken = (await ok(world, groups(2))).nextPageToken;
      world[expire]();
      expect(await refusal(people(200, { syncToken }), world)).toEqual(EXPIRED);
      expect(await refusal(people(200, { pageToken }), world)).toEqual(INVALID);
      expect(await refusal(groups(2, { pageToken: groupToken }), world)).toEqual(INVALID);
      const fresh = (await whole(world)).sync;
      await ok(world, people(200, { syncToken: fresh }));
    }
  });

  it('strangeTokens writes every sign into both tokens and takes only that form back', async () => {
    const world = googleContactsWorld();
    const plain = (await ok(world, people())).nextPageToken as string;
    world.strangeTokens();
    const { sync: syncToken } = await whole(world);
    const pageToken = (await ok(world, people())).nextPageToken as string;
    const groupToken = (await ok(world, groups(2))).nextPageToken as string;
    for (const token of [pageToken, groupToken, syncToken as string]) {
      for (const sign of '&=#?%/+^"<>\\|') expect(token, sign).toContain(sign);
      expect(token.startsWith(STRANGE[0]) && token.endsWith(STRANGE[1])).toBe(true);
    }
    await ok(world, people(200, { pageToken }));
    await ok(world, people(200, { syncToken }));
    await ok(world, groups(2, { pageToken: groupToken }));
    for (const other of [
      plain,
      pageToken.slice(0, -1),
      pageToken.replaceAll('+', ' '),
      decodeURIComponent(pageToken.replace(/%$/, '')),
    ]) {
      expect(await refusal(people(200, { pageToken: other }), world), other).toEqual(INVALID);
    }
    expect(await refusal(people(200, { pageToken }), googleContactsWorld())).toEqual(INVALID);
  });

  it('deleteRow removes a person without moving the pages, and tells a sync', async () => {
    const world = googleContactsWorld();
    const { sync: syncToken } = await whole(world);
    const first = await ok(world, people());
    world.deleteRow('contacts', '4f2a9c0000000001');
    const second = await ok(world, people(200, { pageToken: first.nextPageToken }));
    expect(idOf(second.connections?.[0] as Person)).toBe('4f2a9c00000000c9');
    const delta = await ok(world, people(200, { syncToken }));
    expect(delta.connections?.map((p) => [idOf(p), p.metadata.deleted])).toEqual([
      ['4f2a9c0000000001', true],
    ]);
    expect((await ok(world, count())).totalItems).toBe(1620);
    expect(() => world.deleteRow('contacts', 'nobody')).toThrow();
    world.deleteRow('contact_groups', KUNDER);
    const left = (await ok(world, groups())).contactGroups ?? [];
    expect(left.map((g) => g.resourceName)).not.toContain(KUNDER);
    expect((await whole(world)).rows.flatMap(groupsOf)).not.toContain(KUNDER);
    // Google leaves an empty list out: person 14 was in this one group only.
    world.deleteRow('contact_groups', MY_CONTACTS);
    expect((await whole(world)).rows[12]).not.toHaveProperty('memberships');
    // A group added after a deletion has a place of its own, so pages of one lose none.
    world.addGroup();
    const read = await readAll(world, (extra) => groups(1, extra));
    expect(read.groups.map((g) => g.name)).toEqual([
      'starred',
      'VIP|Guld',
      'Leverantörer',
      'Nya 2026',
    ]);
  });

  it('addField does nothing, and both objects say why', async () => {
    for (const object of fake.objects) {
      expect(object.fixedFields).toBe("Google's list of fields is fixed");
    }
    const world = googleContactsWorld();
    const before = await whole(world);
    world.addField('contacts');
    expect((await whole(world)).rows).toEqual(before.rows);
  });

  it('addGroup and addCustomKey reach everyone from place 201 on, between two pages', async () => {
    const world = googleContactsWorld();
    const read = await readAll(
      world,
      (extra) => people(200, extra),
      {},
      (pages) => {
        if (pages !== 1) return;
        world.addGroup();
        world.addCustomKey();
      },
    );
    expect(read.rows).toHaveLength(1621);
    const added = ((await ok(world, groups())).contactGroups ?? [])[5];
    expect(added).toMatchObject({ name: 'Nya 2026', memberCount: 1421 });
    const has = (person: Person) => [
      groupsOf(person).includes(added?.resourceName),
      entries(person, 'userDefined').some((e) => e.key === 'Kundklubb'),
    ];
    expect(read.rows.slice(0, 200).map(has)).toEqual(Array(200).fill([false, false]));
    expect(read.rows.slice(200).map(has)).toEqual(Array(1421).fill([true, true]));
  });
});

describe('edit', () => {
  const edited = async (req: RecordedRequest, change: AnswerChange): Promise<Body> => {
    const body = (await ok(googleContactsWorld(), req)) as unknown as JsonObject;
    return fake.edit(req, body, change) as unknown as Body;
  };

  it('next is written into nextPageToken', async () => {
    const address = 'https://foreign.example.test/v1/steal?cursor=x1';
    expect((await edited(people(), { next: address })).nextPageToken).toBe(address);
    const last = await edited(people(1000), { next: '1001' });
    expect(last.nextPageToken).toBe('1001');
    expect((await edited(groups(), { next: address })).nextPageToken).toBe(address);
    const delta = await edited(people(1000), { next: '7' });
    expect(delta.nextSyncToken).toBeUndefined();
  });

  it('noRows empties the list', async () => {
    expect((await edited(people(), { noRows: true })).connections).toBeUndefined();
    expect((await edited(groups(), { noRows: true })).contactGroups).toBeUndefined();
  });

  it('row shows a person as id and first name, and writes both back', async () => {
    const seen: JsonObject[] = [];
    const body = await edited(people(), {
      row: (row) => {
        seen.push(row);
        return { ...row, id: `${row.id}x`, displayName: 'Ny' };
      },
    });
    expect(seen).toHaveLength(200);
    expect(seen[0]).toEqual({
      id: '4f2a9c0000000001',
      displayName: 'Dr. Anna Maria Lindqvist, PhD',
    });
    // No name: none is made.
    expect(seen[7]).toEqual({ id: '4f2a9c0000000008' });
    const rows = body.connections as Person[];
    expect(idOf(rows[0] as Person)).toBe('4f2a9c0000000001x');
    expect(entries(rows[0] as Person, 'names')[0]?.displayName).toBe('Ny');
    expect(rows[7]?.names).toBeUndefined();
    // The contact source is written, not the profile source before it.
    expect(rows[16]?.metadata.sources?.map((s) => s.id)).toEqual([
      '117200000000000000017',
      '4f2a9c0000000011x',
    ]);
  });

  it('row writes back an id that is gone as gone, and null as null', async () => {
    const without = await edited(people(), { row: ({ id: _id, ...row }) => row });
    const gone = (without.connections as Person[])[0] as Person;
    expect(sourceOf(gone)).toBeDefined();
    expect(sourceOf(gone)).not.toHaveProperty('id');
    expect(entries(gone, 'names')[0]?.displayName).toBe('Dr. Anna Maria Lindqvist, PhD');
    const nulled = await edited(people(), { row: (row) => ({ ...row, id: null }) });
    expect(sourceOf((nulled.connections as Person[])[0] as Person)?.id).toBeNull();
  });

  it('row shows a group as itself, and leaves an account alone', async () => {
    const seen: JsonObject[] = [];
    const body = await edited(groups(), {
      row: (row) => {
        seen.push(row);
        return { ...row, name: `${row.name}!` };
      },
    });
    expect(seen.map((row) => row.name)).toEqual([
      'myContacts',
      'starred',
      'Kunder',
      'VIP|Guld',
      'Leverantörer',
    ]);
    expect(body.contactGroups?.[2]?.name).toBe('Kunder!');
    const account = (await ok(googleContactsWorld(), me())) as unknown as JsonObject;
    expect(fake.edit(me(), account, { noRows: true, next: '1' })).toEqual(account);
  });

  it('has the names of free text and of ids', () => {
    for (const name of ['displayName', 'givenName', 'familyName', 'value', 'name', 'title']) {
      expect(fake.freeText).toContain(name);
    }
    expect(fake.freeText).toContain('formattedValue');
    expect(fake.freeText).toContain('formattedType');
    expect(fake.freeText).not.toContain('type');
    expect(fake.ids).toEqual(['id', 'resourceName', 'contactGroupResourceName']);
    expect(contacts.raw).toEqual({ id: 'id', text: 'displayName', textColumn: 'displayName' });
    expect(labels.raw).toEqual({ id: 'resourceName', text: 'name', textColumn: 'name' });
  });
});

describe('asked', () => {
  it('is the page size of a page of people or groups, else null', () => {
    expect(fake.asked(people(200))).toBe(200);
    expect(fake.asked(groups(1000))).toBe(1000);
    expect(fake.asked(count())).toBeNull();
    expect(fake.asked(me())).toBeNull();
    expect(fake.asked(people(200, { sources: 'x' }))).toBeNull();
  });
});
