// The source `google_contacts` against the made-up Google Contacts of fakes/google-contacts.ts: every
// case of the kit (KIMP20 to KIMP22), then its own rules, also against answers this file writes.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getIntakeSource,
  type ReadQuery,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { json } from './fakes/google.ts';
import {
  ACCOUNT,
  type GoogleContactsWorld,
  googleContactsFake,
  MY_CONTACTS,
} from './fakes/google-contacts.ts';
import { faults, prepareKit, type StartedSource, sourceCases, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('google_contacts');
if (found === undefined) throw new Error('the source google_contacts is not registered');
const googleContacts = found;

// A case reads thousands of rows through the gate, several seconds of work beside the other files.
vi.setConfig({ testTimeout: 60_000 });

sourceCases(googleContacts, googleContactsFake);

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(googleContacts, googleContactsFake);
});
afterEach(() => s.close());

// ---------- small ways to ask ----------

const PEOPLE = 'contacts';
const GROUPS = 'contact_groups';
const world = (): GoogleContactsWorld => s.world as GoogleContactsWorld;
const peopleObject = googleContactsFake.objects[0] as (typeof googleContactsFake.objects)[number];
const COLUMNS = peopleObject.columns;
const AT = '2025-01-01T00:00:00.000Z';

const urlOf = (url: string) => new URL(url, 'https://test.invalid');
const askedSince = (from: number) => s.handed.slice(from).map((h) => urlOf(h.url));

/** Answers every page of people, or of groups, with what `answers` gives in turn; the last stays. */
function give(path: string, ...answers: Json[]): void {
  let n = 0;
  s.fault = (req: RecordedRequest, real) => {
    if (req.path !== path) return real();
    const answer = answers[Math.min(n, answers.length - 1)] as Json;
    n += 1;
    return json(answer);
  };
}
const CONNECTIONS = '/v1/people/me/connections';
const GROUP_PATH = '/v1/contactGroups';

const entry = (value: JsonObject, metadata: JsonObject = {}): JsonObject => ({
  metadata,
  ...value,
});
/** A person with one entry in the address book, `id`. */
const person = (id: string, fields: JsonObject = {}): JsonObject => ({
  resourceName: `people/c${id}`,
  metadata: {
    sources: [{ type: 'CONTACT', id, updateTime: '2025-02-02T02:02:02.123456Z' }],
  },
  ...fields,
});

const query = (fields: SourceField[], over: Partial<ReadQuery> = {}) => ({
  object: PEOPLE,
  fields,
  ...over,
});
async function good(fields: SourceField[], over: Partial<ReadQuery> = {}) {
  return (await s.goodPage(await s.open(), query(fields, over))).page;
}
const codeOf = async (fields: SourceField[], over: Partial<ReadQuery> = {}) => {
  const result = await s.page(await s.open(), query(fields, over));
  return result.ok ? 'ok' : result.code;
};
/** The rows of one page of these people, as objects by column. */
async function rowsOf(fields: SourceField[], ...people: JsonObject[]) {
  give(CONNECTIONS, { connections: people });
  const page = await good(fields);
  return page.table.rows.map((row) =>
    Object.fromEntries(page.table.columns.map((c, i) => [c, row[i]])),
  );
}
const ask = async (what: 'objects' | 'fields' | 'account', object?: string, cursor = null) =>
  askSource(await s.open(), what, { cursor, params: {}, object } as never) as Promise<
    | { ok: true; value: { items: never[]; notices?: SourceNotice[] } & JsonObject }
    | { ok: false; code: string }
  >;

// ---------- its own rules ----------

describe('registered', () => {
  it('as an address book with its pace and the four operations', () => {
    expect(googleContacts).toMatchObject({
      feature: 'intake.google_contacts',
      kind: 'address_book',
      params: [],
      connectors: ['google_contacts'],
      operations: ['import_page', 'import_groups', 'import_account', 'import_count'],
      pace: { minIntervalMs: 700, pageSize: 200, maxCalls: 1, timeoutMs: 10_000 },
    });
  });

  it('names the account, and leaves it unnamed after a 403 only', async () => {
    expect(await ask('account')).toEqual({ ok: true, value: ACCOUNT });
    s.fault = faults.status(403);
    expect(await ask('account')).toEqual({ ok: true, value: { id: null, label: null } });
    s.fault = faults.status(404);
    expect(await ask('account')).toEqual({ ok: false, code: 'not_found' });
    s.fault = faults.empty(204);
    expect(await ask('account')).toEqual({ ok: true, value: { id: null, label: null } });
  });

  it('lists two objects with one count', async () => {
    const listed = await ask('objects');
    expect(listed.ok && listed.value.items).toEqual([
      {
        key: PEOPLE,
        label: 'Contacts',
        idField: 'contact_source_id',
        count: 1621,
        changes: 'mark',
      },
      { key: GROUPS, label: 'Labels', idField: 'resourceName', count: null, changes: 'full' },
    ]);
  });

  it('asks nothing for another object or for a cursor of a list', async () => {
    const fields = await s.fields(GROUPS);
    const from = s.handed.length;
    expect(await ask('fields', 'deals_x')).toEqual({ ok: false, code: 'not_found' });
    expect(await codeOf(fields, { object: 'other' })).toBe('not_found');
    for (const what of ['objects', 'fields'] as const) {
      expect(await ask(what, PEOPLE, 'x' as never)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(s.handed.length).toBe(from);
  });
});

describe('columns', () => {
  it('are fixed, with their types, and the memberships have the saved groups as options', async () => {
    const from = s.handed.length;
    const fields = await s.fields(PEOPLE);
    expect(s.handed.length).toBe(from + 1);
    expect(fields.map((f) => f.key)).toEqual(COLUMNS);
    expect(fields.every((f) => f.column === f.key && f.label === f.key && !f.custom)).toBe(true);
    const types = Object.fromEntries(fields.map((f) => [f.key, f.type]));
    expect(types).toMatchObject({
      contact_source_id: 'text',
      email: 'email',
      phone: 'phone',
      address: 'longText',
      streetAddress: 'text',
      birthday: 'date',
      birthdayText: 'text',
      note: 'longText',
      url: 'url',
      urls: 'other',
      memberships: 'multiChoice',
      updateTime: 'dateTime',
    });
    expect(fields.find((f) => f.key === 'memberships')).toMatchObject({
      refersTo: GROUPS,
      options: [
        { value: 'contactGroups/starred', label: 'starred' },
        { value: 'contactGroups/3a1f09c2b7d4e001', label: 'Kunder' },
        { value: 'contactGroups/3a1f09c2b7d4e002', label: 'VIP/Guld' },
        { value: 'contactGroups/3a1f09c2b7d4e003', label: 'Leverantörer' },
      ],
    });
  });

  it('hold each person of the fake as written by hand, every other cell empty', async () => {
    const d = await s.drive(PEOPLE);
    expect(d.end.state).toBe('done');
    const byHand = peopleObject.rows.slice(0, 19);
    expect(byHand).toHaveLength(19);
    for (const row of byHand) {
      const read = d.rows.get(row.id);
      expect(read?.changedAt).toBe(row.changedAt);
      expect(Object.fromEntries(read?.cells ?? [])).toEqual({
        ...Object.fromEntries(COLUMNS.map((c) => [c, null])),
        ...row.cells,
      });
    }
    expect(d.rows.size).toBe(1620);
  });
});

describe('main entry', () => {
  const at = (value: string, metadata: JsonObject = {}) => entry({ value }, metadata);

  it('is the primary one, else the source primary one, else the first with a value', async () => {
    const fields = await s.fields(PEOPLE);
    const emails = (...list: JsonObject[]) => ({ emailAddresses: list });
    const rows = await rowsOf(
      fields,
      person('1', emails(at('a'), at('b', { sourcePrimary: true }), at('c', { primary: true }))),
      person('2', emails(at('a'), at('b', { sourcePrimary: true }))),
      person('3', emails(entry({ type: 'x' }), at(''), at('c'), at('d'))),
      person('4', emails(entry({ type: 'x' }))),
      person('5', {
        phoneNumbers: [entry({ canonicalForm: '+4670' }), entry({ value: '070' })],
        names: [entry({ familyName: 'A' }), entry({ familyName: 'B' }, { primary: true })],
        organizations: [entry({ type: 'work' }), entry({ title: 'Chef' })],
        addresses: [entry({ type: 'home' }), entry({ city: 'Lund' })],
      }),
    );
    expect(rows.map((r) => r.email)).toEqual(['c', 'b', 'c', null, null]);
    expect(rows[3]?.emailAddresses).toBe('[{"type":"x"}]');
    expect(rows[4]).toMatchObject({
      phone: '+4670',
      familyName: 'B',
      jobTitle: 'Chef',
      city: 'Lund',
    });
  });

  it('of the names is the first that fills a column, whichever column it is', async () => {
    const fields = await s.fields(PEOPLE);
    const parts = [
      'displayName',
      'honorificPrefix',
      'givenName',
      'middleName',
      'familyName',
      'honorificSuffix',
    ];
    const rows = await rowsOf(
      fields,
      ...parts.map((part, i) =>
        person(String(i + 1), {
          names: [entry({ unstructuredName: 'x' }), entry({ [part]: 'A' }), entry({ [part]: 'B' })],
        }),
      ),
    );
    expect(rows.map((row, i) => row[parts[i] as string])).toEqual(parts.map(() => 'A'));
  });

  it('takes the id from the first entry of the address book, whatever stands before it', async () => {
    const fields = await s.fields(PEOPLE);
    const others = [
      'ACCOUNT',
      'PROFILE',
      'DOMAIN_PROFILE',
      'OTHER_CONTACT',
      'DOMAIN_CONTACT',
      'SOURCE_TYPE_UNSPECIFIED',
    ].map((type) => ({ type, id: type }));
    const withSources = (sources: JsonObject[]) => ({
      resourceName: 'people/1',
      metadata: { sources },
    });
    give(CONNECTIONS, {
      connections: [
        withSources([...others, { type: 'CONTACT', id: 'ab' }]),
        withSources(others),
        withSources([{ id: 'no-type' }]),
        { resourceName: 'people/2' },
      ],
    });
    const page = await good(fields);
    expect(page.ids).toEqual(['ab']);
    expect(page.changedAt).toEqual([null]);
    expect(page.notices).toEqual([{ code: 'row_without_id', count: 3 }]);
  });

  it('refuses an entry of the address book without an id', async () => {
    const fields = await s.fields(PEOPLE);
    for (const id of [undefined, null, '', '\u0000', 7]) {
      give(CONNECTIONS, {
        connections: [
          { metadata: { sources: [{ type: 'CONTACT', ...(id !== undefined && { id }) }] } },
        ],
      });
      expect(await codeOf(fields)).toBe('bad_answer');
    }
  });
});

describe('birthdays', () => {
  it('are a date when whole and real, and text otherwise', async () => {
    const fields = await s.fields(PEOPLE);
    const cases: [JsonObject, string | null, string | null][] = [
      [{ date: { year: 1980, month: 5, day: 17 } }, '1980-05-17', null],
      [{ date: { year: 2024, month: 2, day: 29 }, text: 'x' }, '2024-02-29', null],
      [{ date: { month: 2, day: 29 } }, null, '--02-29'],
      [{ date: { year: 0, month: 3, day: 4 } }, null, '--03-04'],
      [{ date: { year: 1985, month: 3 } }, null, '1985-03'],
      [{ date: { year: 85 } }, null, '0085'],
      [{ date: { year: 2023, month: 2, day: 29 }, text: 'skottdag' }, null, 'skottdag'],
      [{ date: { year: 1990, month: 13, day: 1 }, text: 'x' }, null, 'x'],
      [{ date: { year: 1990, day: 1 }, text: 'y' }, null, 'y'],
      [{ date: { month: 4 } }, null, null],
      [{ date: { year: '1990', month: 1, day: 1 } }, null, null],
      [{ date: { year: 100_000, month: 1, day: 1 } }, null, null],
      [{ text: 'midsommar' }, null, 'midsommar'],
      [{}, null, null],
    ];
    const rows = await rowsOf(
      fields,
      ...cases.map(([value], i) => person(String(i + 1), { birthdays: [entry(value)] })),
    );
    expect(rows.map((r) => [r.birthday, r.birthdayText])).toEqual(cases.map(([, d, t]) => [d, t]));
  });

  it('write the date of an event the same way, or leave it out', async () => {
    const fields = await s.fields(PEOPLE);
    const [row] = await rowsOf(
      fields,
      person('1', {
        events: [
          entry({ type: 'a', date: { month: 6, day: 12 } }),
          entry({ date: { year: 2000, month: 2, day: 30 }, type: 'b' }),
        ],
      }),
    );
    expect(row?.events).toBe('[{"type":"a","date":"--06-12"},{"type":"b"}]');
  });
});

describe('groups', () => {
  it('are rows, the system ones too, and their list of fields asks nothing', async () => {
    const from = s.handed.length;
    const fields = await s.fields(GROUPS);
    expect(s.handed.length).toBe(from);
    expect(fields.map((f) => [f.key, f.type])).toEqual([
      ['resourceName', 'text'],
      ['name', 'text'],
      ['groupType', 'text'],
      ['memberCount', 'number'],
      ['updateTime', 'dateTime'],
    ]);
    const d = await s.drive(GROUPS, { fields, since: { at: AT, mark: 'nonsense' } });
    expect(d.end.state).toBe('done');
    expect([...d.rows.keys()]).toContain(MY_CONTACTS);
    expect(d.rows.size).toBe(5);
  });

  it('say when there are more than one answer of options', async () => {
    give(GROUP_PATH, { contactGroups: [{ resourceName: 'contactGroups/a' }], nextPageToken: 'n' });
    const listed = await ask('fields', PEOPLE);
    expect(listed.ok && listed.value.notices).toEqual([
      { code: 'too_many_options', column: 'memberships', count: 1 },
    ]);
  });

  it('refuse a group without a resource name, in the options and in the rows', async () => {
    const fields = await s.fields(GROUPS);
    const groups: JsonObject[] = [{ name: 'x' }, { resourceName: '' }, { resourceName: null }];
    for (const group of groups) {
      give(GROUP_PATH, { contactGroups: [group] });
      expect(await ask('fields', PEOPLE)).toEqual({ ok: false, code: 'bad_answer' });
      expect(await codeOf(fields, { object: GROUPS })).toBe('bad_answer');
    }
  });
});

describe('changes', () => {
  it('reads from the mark, with a changed resource name and both ways of deletion', async () => {
    const whole = await s.drive(PEOPLE);
    const mark = whole.end.state === 'done' ? (whole.end.mark as string) : '';
    expect(mark).toMatch(/^1\.200\./);
    world().change(PEOPLE);
    const from = s.handed.length;
    const d = await s.drive(PEOPLE, { since: { at: AT, mark } });
    expect([...d.rows.keys()].sort()).toEqual(peopleObject.mark?.rows.map((r) => r.id).sort());
    expect(d.rows.get('4f2a9c0000000004')?.cells.get('resourceName')).toBe(
      'people/117200000000000000004',
    );
    // 20 with its sources, 21 by its resource name only.
    expect(d.deleted.sort()).toEqual(['4f2a9c0000000014', '4f2a9c0000000015']);
    expect(askedSince(from).at(-1)?.searchParams.get('syncToken')).toBe(
      mark.slice('1.200.'.length),
    );
  });

  it('works with tokens that hold dots, quotes and the signs of an address', async () => {
    world().strangeTokens();
    const whole = await s.drive(PEOPLE);
    const mark = whole.end.state === 'done' ? (whole.end.mark as string) : '';
    expect(mark).toContain('"');
    expect(whole.rows.size).toBe(1620);
    world().change(PEOPLE);
    const d = await s.drive(PEOPLE, { since: { at: AT, mark } });
    expect(d.rows.size).toBe(3);
  });

  it('counts a deleted person once, lets a row of one page win and counts one without an id', async () => {
    const fields = await s.fields(PEOPLE);
    const gone = (resourceName: string, sources?: JsonObject[]) => ({
      resourceName,
      metadata: { deleted: true, ...(sources && { sources }) },
    });
    give(CONNECTIONS, {
      connections: [
        gone('people/c18446744073709551615'),
        gone('people/c255'),
        gone('people/x', [{ type: 'CONTACT', id: 'ff' }]),
        // The id of the entry counts, not the one the resource name would give.
        gone('people/c17', [{ type: 'CONTACT', id: 'ab12' }]),
        gone('people/c10'),
        person('a'),
        gone('people/117'),
        gone('people/c1x'),
        gone(`people/c${'9'.repeat(100_000)}`),
      ],
    });
    const page = await good(fields, { since: { at: AT, mark: '1.200.t' } });
    expect(page.ids).toEqual(['a']);
    expect(page.deleted).toEqual(['ffffffffffffffff', 'ff', 'ab12']);
    expect(page.notices).toEqual([{ code: 'deleted_without_id', count: 3 }]);
  });

  it('refuses a mark of another version or form without a request', async () => {
    const fields = await s.fields(PEOPLE);
    const from = s.handed.length;
    const marks = [
      '2.200.t',
      '1.0.t',
      '1.1001.t',
      '1.200.',
      '1.200',
      '1.x.t',
      't',
      '',
      '1.200.a b',
      '1.200.{{secret:oauthAccessToken}}',
      `1.200.${'a'.repeat(16_385)}`,
    ];
    for (const mark of marks) {
      expect(await codeOf(fields, { since: { at: AT, mark } })).toBe('cursor_expired');
    }
    expect(s.handed.length).toBe(from);
  });

  it('takes a 400 or 410 to a call with a token as an expired one, else as it is', async () => {
    const fields = await s.fields(PEOPLE);
    const cursor = JSON.stringify({ v: 1, p: 'p', s: 200 });
    const since = { at: AT, mark: '1.200.t' };
    for (const status of [400, 410]) {
      s.fault = faults.status(status);
      expect(await codeOf(fields, { cursor })).toBe('cursor_expired');
      expect(await codeOf(fields, { since })).toBe('cursor_expired');
      expect(await codeOf(fields)).toBe('refused');
      expect(await codeOf(fields, { object: GROUPS, cursor })).toBe('cursor_expired');
      expect(await codeOf(fields, { object: GROUPS })).toBe('refused');
    }
    s.fault = faults.status(429);
    expect(await codeOf(fields, { cursor })).toBe('rate_limited');
  });

  it('sends the sync token with every page of a sync', async () => {
    const fields = await s.fields(PEOPLE);
    give(
      CONNECTIONS,
      { connections: [person('1')], nextPageToken: 'p2' },
      { connections: [person('2')], nextSyncToken: 'new.token' },
    );
    const from = s.handed.length;
    const d = await s.drive(PEOPLE, { fields, since: { at: AT, mark: '1.50.old.token' } });
    const asked = askedSince(from).map((u) => [
      u.searchParams.get('pageSize'),
      u.searchParams.get('syncToken'),
      u.searchParams.get('pageToken'),
    ]);
    expect(asked).toEqual([
      ['50', 'old.token', null],
      ['50', 'old.token', 'p2'],
    ]);
    expect(d.end.state === 'done' && d.end.mark).toBe('1.50.new.token');
  });
});

describe('sizes', () => {
  it('reads the changes after a full read that was lowered to 100', async () => {
    const fields = await s.fields(PEOPLE);
    s.fault = faults.tooLargeOver(googleContactsFake, 100);
    const whole = await s.drive(PEOPLE, { fields });
    const mark = whole.end.state === 'done' ? (whole.end.mark as string) : '';
    expect(mark).toMatch(/^1\.100\./);
    expect(whole.rows.size).toBe(1620);
    s.fault = null;
    world().change(PEOPLE);
    const from = s.handed.length;
    const d = await s.drive(PEOPLE, { fields, since: { at: AT, mark } });
    expect(d.end.state).toBe('done');
    expect(d.rows.size).toBe(3);
    expect(askedSince(from).at(-1)?.searchParams.get('pageSize')).toBe('100');
  });

  it('keeps the size of the first call, and a lower one in the middle starts anew', async () => {
    const fields = await s.fields(PEOPLE);
    const first = await good(fields, { size: 200 });
    const from = s.handed.length;
    const second = await good(fields, { cursor: first.cursor, size: 1000 });
    expect(askedSince(from)[0]?.searchParams.get('pageSize')).toBe('200');
    expect(JSON.parse(second.cursor as string).s).toBe(200);
    expect(await codeOf(fields, { cursor: first.cursor, size: 100 })).toBe('cursor_expired');
  });

  it('ends as expired when the runner lowers the size in the middle of a read', async () => {
    const d = await s.drive(PEOPLE, {
      afterPage: ({ pages }) => {
        if (pages === 2) s.fault = faults.tooLargeOver(googleContactsFake, 100);
      },
    });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
  });

  it('ends when the caller starts anew with the lowered size, not with the one of the pace', async () => {
    const fields = await s.fields(PEOPLE);
    const limited = faults.tooLargeOver(googleContactsFake, 100);
    // Only a page in the middle is too large.
    s.fault = (req, real) =>
      urlOf(req.url).searchParams.has('pageToken') ? limited(req, real) : real();
    const stopped = await s.drive(PEOPLE, { fields });
    expect(stopped.end).toMatchObject({ code: 'cursor_expired', read: { size: 100 } });
    const same = await s.drive(PEOPLE, { fields });
    expect(same.end).toMatchObject({ code: 'cursor_expired' });
    const state = { ...stopped.end.read, cursor: null, rows: 0, bytes: 0 };
    const anew = await s.drive(PEOPLE, { fields, state });
    expect(anew.end.state === 'done' && anew.end.mark).toMatch(/^1\.100\./);
    expect(anew.rows.size).toBe(1620);
  });

  it('keeps the size of the first call in the cursor and the mark when a smaller one is taken', async () => {
    const fields = await s.fields(PEOPLE);
    const cursor = JSON.stringify({ v: 1, p: 'p', s: 200 });
    give(CONNECTIONS, { nextPageToken: 'q', nextSyncToken: 'early' }, { nextSyncToken: 'last' });
    const from = s.handed.length;
    const middle = await good(fields, { cursor, size: 100 });
    expect(JSON.parse(middle.cursor as string)).toEqual({ v: 1, p: 'q', s: 200 });
    // A sync token before the last page is none.
    expect(middle.mark).toBeUndefined();
    expect((await good(fields, { cursor: middle.cursor, size: 100 })).mark).toBe('1.200.last');
    expect(askedSince(from).map((u) => u.searchParams.get('pageSize'))).toEqual(['100', '100']);
  });

  it('takes no cursor that was not written here', async () => {
    const fields = await s.fields(PEOPLE);
    const from = s.handed.length;
    for (const cursor of [
      'x',
      '{}',
      '"p"',
      '{"v":2,"p":"p","s":200}',
      '{"v":1,"p":"p","s":0}',
      '{"v":1,"p":"p","s":1001}',
      '{"v":1,"p":"a b","s":200}',
      '{"v":1,"p":"p","s":200,"x":1}',
    ]) {
      expect(await codeOf(fields, { cursor })).toBe('cursor_expired');
    }
    expect(s.handed.length).toBe(from);
  });
});

describe('columns stay', () => {
  it('after a new group and a new custom key, and lose nothing', async () => {
    const fields = await s.fields(PEOPLE);
    const d = await s.drive(PEOPLE, {
      fields,
      afterPage: ({ pages }) => {
        if (pages !== 1) return;
        world().addGroup();
        world().addCustomKey();
      },
    });
    expect(d.end.state).toBe('done');
    expect(d.rows.size).toBe(1620);
    for (const page of d.raw) expect(page.table.columns).toEqual(COLUMNS);
    const later = d.rows.get((0x4f2a9c0000000000n + 500n).toString(16))?.cells;
    expect(later?.get('memberships')).toBe(
      'Kunder|VIP/Guld|starred|contactGroups/3a1f09c2b7d4e004',
    );
    expect(later?.get('userDefined')).toBe('[{"key":"Kundklubb","value":"Ja"}]');
  });
});

describe('hostile answers', () => {
  it('sends a next and a sync that are addresses as values only', async () => {
    const fields = await s.fields(PEOPLE);
    const next = 'https://evil.invalid/x?pageSize=1#y';
    give(CONNECTIONS, { nextPageToken: next }, { nextSyncToken: next });
    const from = s.handed.length;
    const d = await s.drive(PEOPLE, { fields });
    expect(d.end.state === 'done' && d.end.mark).toBe(`1.200.${next}`);
    const [, second] = askedSince(from);
    expect(second?.hostname).toBe('people.googleapis.com');
    expect(second?.searchParams.getAll('pageSize')).toEqual(['200']);
    expect(second?.searchParams.get('pageToken')).toBe(next);
  });

  for (const status of [204, 304]) {
    it(`takes an empty ${status} as no rows at first and as bad later`, async () => {
      const fields = await s.fields(PEOPLE);
      s.fault = faults.empty(status);
      const cursor = JSON.stringify({ v: 1, p: 'p', s: 200 });
      for (const object of [PEOPLE, GROUPS]) {
        const first = await good(fields, { object });
        expect([first.ids, first.cursor, first.mark]).toEqual([[], null, undefined]);
        expect(await codeOf(fields, { object, cursor })).toBe('bad_answer');
      }
      expect((await good(fields, { since: { at: AT, mark: '1.200.t' } })).ids).toEqual([]);
    });
  }

  it('takes an answer with nothing in it after a page token as bad, never as the end', async () => {
    const fields = await s.fields(PEOPLE);
    const nothings: Json[] = [{}, { totalItems: 500 }, { connections: [], contactGroups: [] }];
    for (const nothing of nothings) {
      // 2 people of 500, then nothing: this was `done`.
      give(CONNECTIONS, { connections: [person('1'), person('2')], nextPageToken: 'p' }, nothing);
      const d = await s.drive(PEOPLE, { fields });
      expect([...d.rows.keys()]).toEqual(['1', '2']);
      expect(d.end.state).not.toBe('done');
      expect(d.end).toMatchObject({ code: 'bad_answer' });
      const cursor = JSON.stringify({ v: 1, p: 'p', s: 200 });
      const since = { at: AT, mark: '1.200.t' };
      expect(await codeOf(fields, { cursor, since })).toBe('bad_answer');
      give(GROUP_PATH, nothing);
      expect(await codeOf([], { object: GROUPS, cursor })).toBe('bad_answer');
      // Without a page token it is an address book, or a list of labels, with nothing in it.
      expect((await good([], { object: GROUPS })).cursor).toBeNull();
      give(CONNECTIONS, nothing);
      expect((await good(fields)).ids).toEqual([]);
    }
  });

  it('takes a last page with only a sync token, a next page or a deletion as it is', async () => {
    const cursor = JSON.stringify({ v: 1, p: 'p', s: 200 });
    give(CONNECTIONS, { nextSyncToken: 'end' }, { nextPageToken: 'q' });
    expect((await good([], { cursor })).mark).toBe('1.200.end');
    expect(JSON.parse((await good([], { cursor })).cursor as string).p).toBe('q');
    give(CONNECTIONS, { connections: [person('1', { metadata: { deleted: true } })] });
    expect((await good([], { cursor })).deleted).toEqual(['1']);
    // The list of labels ends with a sync token too, though it is not read by one.
    give(GROUP_PATH, { nextSyncToken: 'end' });
    const labels = await good([], { object: GROUPS, cursor });
    expect([labels.ids, labels.cursor, labels.mark]).toEqual([[], null, undefined]);
  });

  it('refuses answers of another shape, and too many rows before it looks at one', async () => {
    const fields = await s.fields(PEOPLE);
    const rows: Json[] = [
      person('1', { names: 'x' }),
      person('1', { emailAddresses: [1] }),
      person('1', { birthdays: [{ date: 'x' }] }),
      person('1', { memberships: {} }),
      { metadata: { sources: {} } },
      { metadata: [] },
    ];
    for (const row of rows) {
      give(CONNECTIONS, { connections: [row] });
      expect(await codeOf(fields)).toBe('bad_answer');
    }
    give(CONNECTIONS, { connections: Array.from({ length: 1001 }, () => ({})) });
    expect(await codeOf(fields)).toBe('bad_answer');
  });

  it('keeps a text of the vendor as text', async () => {
    const fields = await s.fields(PEOPLE);
    const [row] = await rowsOf(
      fields,
      person('1', {
        names: [entry({ givenName: 'a\u0000b\ud800', familyName: { x: 1 } })],
        userDefined: [entry({ key: '__proto__', value: '=1+1' })],
      }),
    );
    expect(row).toMatchObject({
      givenName: 'ab\uFFFD',
      familyName: '{"x":1}',
      userDefined: '[{"key":"__proto__","value":"=1+1"}]',
    });
  });
});
