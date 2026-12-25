// The source `jobber` against the made-up Jobber of fakes/jobber.ts: the eight plain lists, quote
// lines and client notes, the questions `users` and `fields`, what goes wrong and what is waited for,
// what a read of changes gives, and the kit's cases. Columns, texts of requests and expected cells are
// written out by hand, here and in the fake.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { parse } from 'graphql';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConnection, updateConnection } from '../../../src/connectors/index.ts';
import {
  defineIntakeSource,
  getIntakeSource,
  intakeSources,
  joinFields,
  type ReadState,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { standardFields } from '../../../src/intake/sources/jobber-fields.ts';
import { askSource, type SourceQuestions } from '../../../src/intake/sources/run.ts';
import { gid, type JobberWorld, jobberFake } from './fakes/jobber.ts';
import {
  type Drive,
  type DriveOptions,
  type Fault,
  faults,
  prepareKit,
  type StartedSource,
  sourceCases,
  startSource,
} from './kit.ts';

vi.setConfig({ testTimeout: 60_000 });

const found = getIntakeSource('jobber');
if (found === undefined) throw new Error('the source jobber is not registered');
const jobber = found;

let s: StartedSource;
let world: JobberWorld;
beforeAll(prepareKit, 60_000);
// The kit's cases start sources of their own, and the gate is one for the process.
const ofTheKit = (suite: string | undefined) => suite === `source cases: ${jobber.key}`;
beforeEach(async ({ task }) => {
  if (ofTheKit(task.suite?.name)) return;
  s = await startSource(jobber, jobberFake);
  world = s.world as JobberWorld;
});
afterEach(async ({ task }) => {
  if (!ofTheKit(task.suite?.name)) await s.close();
});

sourceCases(jobber, jobberFake);

// ---------- small ways to ask ----------

const ADDRESS = 'street1 street2 city province postalCode country'.split(' ');
const under = (of: string, names: readonly string[]) => names.map((name) => `${of}_${name}`);
const words = (text: string) => text.split(' ');

/** The columns of each object, in order. */
const COLUMNS: Record<string, string[]> = {
  clients: [
    ...words('id isCompany companyName title firstName lastName name secondaryName'),
    ...words('emails emails_all phones phones_all'),
    ...under('billingAddress', ADDRESS),
    ...words('isLead isArchived balance tags createdAt updatedAt jobberWebUri'),
    ...['Gate code', 'title_2', 'Twin', 'Twin_2', 'Color', 'Lot size', 'Dogs', 'Has alarm'],
    ...['Yard_length', 'Yard_width', 'Color_2', 'Folder'],
  ],
  properties: [
    ...words('id client name'),
    ...under('address', ADDRESS),
    ...words('isBillingAddress Access Roof'),
  ],
  requests: words(
    'id title requestStatus source client property contactName companyName email phone createdAt updatedAt',
  ),
  quotes: [
    ...words('id quoteNumber title message quoteStatus client property request'),
    ...under('amounts', words('subtotal discountAmount taxAmount depositAmount total')),
    ...words('discount_rate discount_type sentAt createdAt updatedAt Margin'),
  ],
  jobs: words(
    'id jobNumber title instructions jobStatus jobType billingType client property quote request ' +
      'startAt endAt completedAt total createdAt updatedAt Crew',
  ),
  visits: words(
    'id title instructions startAt endAt allDay isComplete completedAt visitStatus job client ' +
      'property invoice assignedUsers createdAt',
  ),
  invoices: [
    ...words('id invoiceNumber subject message invoiceStatus issuedDate dueDate receivedDate'),
    ...words('client jobs'),
    ...under(
      'amounts',
      words('subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal'),
    ),
    ...words('amounts_invoiceBalance amounts_total createdAt updatedAt'),
    'PO number',
  ],
  users: words(
    'id name_first name_last name_full email phone status isAccountOwner isAccountAdmin',
  ),
};
const NAMES = Object.keys(COLUMNS);
/** Every object the source names, in the order it reads them. */
const ALL = [
  ...words(
    'clients properties requests quotes quote_lines jobs visits invoices users client_notes',
  ),
];

/** The objects a read of changes asks Jobber about; the others are read whole. */
const SINCE_OBJECTS = words('clients requests quotes jobs invoices');

/** How the text of every request for an object begins; users are asked by state. */
const BEGINS: Record<string, string[]> = {
  ...Object.fromEntries(
    NAMES.map((name) => [
      name,
      [
        `query ($first: Int!, $after: String) { ${name}(first: $first, after: $after) { nodes { id `,
      ],
    ]),
  ),
  users: ['ACTIVATED', 'DEACTIVATED'].map(
    (state) =>
      'query ($first: Int!, $after: String) ' +
      `{ users(first: $first, after: $after, filter: { status: ${state} }) { nodes { id `,
  ),
};

const fakeOf = (object: string) => {
  const one = jobberFake.objects.find((o) => o.key === object);
  if (one === undefined) throw new Error(`the fake has no ${object}`);
  return one;
};
interface Sent {
  query: string;
  variables: JsonObject;
}
const sentIn = (req: Pick<RecordedRequest, 'body'>): Sent => JSON.parse(req.body);
const sent = (from = 0): Sent[] => s.requests.slice(from).map(sentIn);
const isFields = (req: RecordedRequest) => req.body.includes('customFieldConfigurations(');
/** The kind of custom field a request asks for. */
const kindOf = (query: string) => /valueType: (\w+)/.exec(query)?.[1] ?? '';

/** A state from which a read begins with this size. */
const sized = (size: number): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
});

/** A complete read of an object. */
async function read(object: string, options: DriveOptions = {}): Promise<Drive> {
  const d = await s.drive(object, options);
  expect(d.end.state).toBe('done');
  return d;
}
/** Runs once, after this page of a read. */
const after = (page: number, work: () => void) => (d: { pages: number }) => {
  if (d.pages === page) work();
};
const cell = (d: Drive, id: string, column: string) => d.rows.get(id)?.cells.get(column);

/** The sums of the notices, by code and column. */
function sums(notices: readonly SourceNotice[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { code, column, count } of notices) {
    const key = column === undefined ? code : `${code} ${column}`;
    out[key] = (out[key] ?? 0) + count;
  }
  return out;
}
/** What the notices say of rows that may be missing, one by one. */
const lost = (d: Pick<Drive, 'notices'>) =>
  d.notices.filter(({ code }) => /^rows?_/.test(code)).map((n) => [n.code, n.object, n.count]);

async function ask<K extends 'account' | 'objects' | 'fields' | 'pipelines' | 'users' | 'files'>(
  what: K,
  cursor: string | null = null,
  object?: string,
) {
  const q = { cursor, params: {}, ...(object !== undefined && { object }) };
  return askSource(await s.open(), what, q as unknown as SourceQuestions[K]['query']);
}
async function good<K extends 'fields' | 'users'>(
  what: K,
  cursor: string | null = null,
  object?: string,
): Promise<SourceQuestions[K]['answer']> {
  const answer = await ask(what, cursor, object);
  if (!answer.ok) throw new Error(`${what}: ${answer.code}`);
  return answer.value;
}

/** One page of an object, by itself. */
async function page(
  object: string,
  q: { cursor?: string | null; size?: number; since?: { at: string } } = {},
  fields?: SourceField[],
) {
  const saved = fields ?? (await s.fields(object));
  return s.page(await s.open(), { object, fields: saved, ...q });
}
async function goodPage(...args: Parameters<typeof page>) {
  const answer = await page(...args);
  if (!answer.ok) throw new Error(`${args[0]}: ${answer.code}`);
  return answer.value.page;
}

const JSON_TYPE = { 'content-type': 'application/json' };
const says = (body: Json, status = 200): TestReply => ({
  status,
  headers: JSON_TYPE,
  body: JSON.stringify(body),
});
const errors = (message: string, code?: string): TestReply =>
  says({ errors: [{ message, ...(code !== undefined && { extensions: { code } }) }] });

/** A page of the list a request asks for. */
function listSays(
  req: RecordedRequest,
  nodes: Json[],
  next: string | null = null,
  totalCount = nodes.length,
): TestReply {
  const root = /\) \{ (\w+)\(/.exec(sentIn(req).query)?.[1] ?? '';
  const pageInfo = { hasNextPage: next !== null, endCursor: next };
  return says({ data: { [root]: { nodes, totalCount, pageInfo } } });
}
/** Definitions of custom fields by kind, all on one page; everything else is asked of `rest`. */
const defined =
  (kinds: Record<string, Json[]>, rest: Fault = (_req, real) => real()): Fault =>
  (req, real) =>
    isFields(req) ? listSays(req, kinds[kindOf(sentIn(req).query)] ?? []) : rest(req, real);
const definition = (id: Json, name: string, more: JsonObject = {}): JsonObject => ({
  id,
  name,
  unit: null,
  dropdownOptions: null,
  ...more,
});
const edited = (change: Parameters<typeof faults.edit>[1]) => faults.edit(jobberFake, change);
/** Changes the answers of requests that carry a cursor of Jobber's, or of those that do not. */
const when =
  (which: (body: Sent) => boolean, fault: Fault): Fault =>
  (req, real) =>
    which(sentIn(req)) ? fault(req, real) : real();
const carries = ({ variables }: Sent) => variables.after !== undefined;
/** What a cursor of `fields` holds of a kind that goes on: Jobber's cursor, its sum, rows seen. */
const going = { next: 'c1', total: 9, seen: 1 };

// ---------- the lists ----------

describe('plain lists', () => {
  it('is registered behind its own feature, with operations that only read', () => {
    expect(intakeSources()).toContain(jobber);
    expect(jobber).toMatchObject({
      key: 'jobber',
      feature: 'intake.jobber',
      connectors: ['jobber'],
      kind: 'field_service',
      operations: ['import_account', 'import_fields', 'import_page', 'import_rest'],
      params: [],
      pace: { pageSize: 50, maxCalls: 1, minIntervalMs: 150, timeoutMs: 10_000 },
    });
    expect(() => defineIntakeSource({ ...jobber, key: 'other' })).toThrow(/of the source/);
  });

  it('names its ten objects without a call, five read since a time', async () => {
    const objects = await ask('objects');
    expect(objects).toEqual({
      ok: true,
      value: {
        items: ALL.map((key) => ({
          key,
          label: key,
          idField: 'id',
          count: null,
          changes: SINCE_OBJECTS.includes(key) ? 'since' : 'full',
        })),
        cursor: null,
      },
    });
    expect(await ask('objects', '1')).toEqual({ ok: false, code: 'cursor_expired' });
    for (const what of ['pipelines', 'files'] as const) {
      expect(await ask(what)).toEqual({ ok: false, code: 'not_found' });
    }
    expect(await page('notes', {}, [])).toEqual({ ok: false, code: 'not_found' });
    expect(await ask('fields', null, 'toString')).toEqual({ ok: false, code: 'not_found' });
    expect(s.handed).toHaveLength(0);
  });

  it('says whose account it reads', async () => {
    const value = { id: gid('Account', 1), label: 'Nordkaj Service AB' };
    expect(await ask('account')).toEqual({ ok: true, value });
    world.hide('Account', 'nulls');
    expect(await ask('account')).toEqual({ ok: false, code: 'not_allowed' });
  });

  it.each(NAMES)('reads %s whole, also stopped between any two pages', async (object) => {
    const { rows } = fakeOf(object);
    const from = s.requests.length;
    const fields = await s.fields(object);
    expect(fields.map((field) => field.column)).toEqual(COLUMNS[object]);

    const whole = await read(object, { fields });
    expect(whole.log.map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
    for (const { id, changedAt, cells = {} } of rows) {
      expect(whole.rows.get(id)?.changedAt).toBe(changedAt);
      for (const [column, value] of Object.entries(cells)) {
        expect([id, column, cell(whole, id, column)]).toEqual([id, column, value]);
      }
    }
    const want = jobberFake.notices.filter((notice) => notice.object === object);
    expect(sums(whole.notices)).toEqual(sums(want));

    for (const size of [50, 7]) {
      const before = s.requests.length;
      const cut = await read(object, { fields, cut: true, state: sized(size) });
      expect(cut.log.map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
      expect(cut.rows).toEqual(whole.rows);
      expect(sums(cut.notices)).toEqual(sums(want));
      expect(cut.stops).toBeGreaterThanOrEqual(cut.pages - 1);
      expect(cut.askedAfterEnd).toBe(0);
      expect(s.requests.length - before).toBe(cut.pages);
      expect(cut.pages).toBeGreaterThanOrEqual(Math.ceil(rows.length / size));
      // Of every request, not only of the first.
      for (const { variables } of sent(before)) expect(variables.first).toBe(size);
    }
    // A read of changes of a `full` object reads everything; the others are in `what changed`.
    if (!SINCE_OBJECTS.includes(object)) {
      const since = { at: '2026-03-06T12:00:00.000Z' };
      expect((await read(object, { fields, since })).log).toEqual(whole.log);
    }

    const begins = BEGINS[object] ?? [];
    const lists = sent(from).filter(({ query }) => !query.includes('customFieldConfigurations('));
    expect(lists.length).toBeGreaterThan(4);
    for (const { query, variables } of lists) {
      expect(begins.filter((text) => query.startsWith(text))).toHaveLength(1);
      expect(query.match(/filter:/g) ?? []).toHaveLength(object === 'users' ? 1 : 0);
      expect(query).not.toMatch(/sort:|\$since|updatedAt:/);
      expect(Object.keys(variables)).toEqual(
        variables.after === undefined ? ['first'] : ['first', 'after'],
      );
    }
    expect(s.badRequests()).toEqual([]);
  });

  it.each(NAMES)('says nothing of lost rows of %s when nothing changes', async (object) => {
    const fields = await s.fields(object);
    for (const shift of [false, true]) {
      if (shift) world.shift();
      for (const size of [1, 7, 50]) {
        const d = await read(object, { fields, state: sized(size) });
        expect(d.rows.size).toBe(fakeOf(object).rows.length);
        expect(lost(d)).toEqual([]);
      }
    }
  });

  it('takes two ids that differ by U+0000 as one row, the later one', async () => {
    const ids: Record<string, string> = {
      [gid('Client', 3)]: 'same',
      [gid('Client', 7)]: 'sa\u0000me',
    };
    s.fault = edited({ row: (row) => ({ ...row, id: ids[row.id as string] ?? (row.id as Json) }) });
    const d = await read('clients');
    expect(d.rows.size).toBe(162);
    expect(d.log.filter(({ id }) => id === 'same')).toHaveLength(1);
    expect(cell(d, 'same', 'Gate code')).toBe('G7');
    expect(lost(d)).toEqual([['row_repeated', 'clients', 1]]);
  });

  it('counts a row twice on one page as nothing but repeated, also the last one', async () => {
    // The last row of page 1 stands in the place of the one before it too.
    const twice = gid('Client', 49);
    s.fault = edited({
      row: (row) => (row.id === twice ? { ...row, id: gid('Client', 50) } : row),
    });
    const d = await read('clients');
    expect(d.rows.size).toBe(162);
    expect(cell(d, gid('Client', 50), 'Gate code')).toBe('G50');
    expect(lost(d)).toEqual([['row_repeated', 'clients', 1]]);
  });

  it.each(NAMES)('gives rows_fewer when a row of %s goes between two pages', async (object) => {
    world.shift();
    const { rows } = fakeOf(object);
    const gone = rows[2]?.id as string;
    const d = await read(object, {
      state: sized(20),
      afterPage: after(1, () => world.deleteRow(object, gone)),
    });
    // Row 21 is passed over; without the notice nothing would say so.
    expect(d.rows.size).toBe(rows.length - 1);
    expect(d.rows.has(rows[20]?.id as string)).toBe(false);
    expect(lost(d)).toEqual([['rows_fewer', object, 1]]);
  });

  it('is not misled by a row that joins in one gap and one that goes in the next', async () => {
    world.shift();
    const d = await read('clients', {
      afterPage: (now) => {
        if (now.pages === 1) world.insertRow('clients', 'last');
        if (now.pages === 2) world.deleteRow('clients', gid('Client', 40));
      },
    });
    expect(d.rows.has(gid('Client', 101))).toBe(false);
    expect(lost(d)).toEqual([['rows_fewer', 'clients', 1]]);
  });

  it('gives rows_moved when a row joins before our place', async () => {
    world.shift();
    let id = '';
    const d = await read('clients', {
      afterPage: after(1, () => {
        id = world.insertRow('clients', 'first');
      }),
    });
    expect(d.rows.has(id)).toBe(false);
    expect(lost(d)).toEqual([['rows_moved', 'clients', 1]]);
  });

  it('sees our last row also when two rows join before our place', async () => {
    world.shift();
    const d = await read('clients', {
      afterPage: after(1, () => {
        world.insertRow('clients', 'first');
        world.insertRow('clients', 'first');
      }),
    });
    // The last row of page 1 is the second of page 2.
    expect(d.raw[1]?.ids[1]).toBe(gid('Client', 50));
    expect(lost(d)).toEqual([['rows_moved', 'clients', 1]]);
  });

  it('says it at the end when fewer rows came than the last sum', async () => {
    // Two rows of the second page are left out without a word, the sum stands.
    s.fault = when(carries, async (_req, real) => {
      const reply = (await real()) as { body: string };
      const body = JSON.parse(reply.body);
      body.data.requests.nodes.splice(3, 2);
      return { ...reply, body: JSON.stringify(body) } as TestReply;
    });
    const d = await read('requests');
    expect(d.rows.size).toBe(78);
    expect(d.pages).toBe(2);
    expect(lost(d)).toEqual([['rows_fewer', 'requests', 2]]);
  });

  it('goes on after a page without rows, or with few, and keeps the last row in mind', async () => {
    const row = (n: number) => ({ id: `r${n}` });
    const answers: [Json[], string | null, number][] = [
      [[], 'c1', 5],
      [[row(1), row(2)], 'c2', 5],
      // The sum falls on a page without rows.
      [[], 'c3', 4],
      [[row(2), row(3)], 'c4', 4],
      [[row(4)], null, 4],
    ];
    let n = 0;
    const fields = await s.fields('requests');
    s.fault = (req) => {
      const [rows, next, total] = answers[n] ?? [[], null, 0];
      n += 1;
      return listSays(req, rows, next, total);
    };
    const d = await read('requests', { fields });
    expect(d.raw.map(({ ids }) => ids)).toEqual([[], ['r1', 'r2'], [], ['r2', 'r3'], ['r4']]);
    expect(lost(d)).toEqual([
      ['rows_fewer', 'requests', 1],
      ['rows_moved', 'requests', 1],
    ]);
  });

  it('reads the saved columns, whatever Jobber has added since', async () => {
    const d = await read('clients', { afterPage: after(1, () => world.addField('clients')) });
    for (const { table } of d.raw) expect(table.columns).toEqual(COLUMNS.clients);
    // The new values are counted, not dropped: 113 rows after the first page, the one with none too.
    expect(sums(d.notices).custom_value_unplaced).toBe(2 + 113);
  });

  it('refuses more rows than it asked for, before cells are made', async () => {
    const fields = await s.fields('jobs');
    s.fault = faults.flood(60);
    expect(await page('jobs', {}, fields)).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = faults.flood(7);
    expect(await page('jobs', { size: 6 }, fields)).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = null;
    // Jobber cuts at 100 without a word, so no more is asked.
    expect((await goodPage('jobs', { size: 1_000 }, fields)).ids).toHaveLength(100);
  });

  it.each([
    ['none', undefined],
    ['null', null],
    ['empty', ''],
    ['only U+0000', '\u0000'],
    ['an object', { id: 'a' }],
    ['a number JSON cannot hold', 2 ** 60],
    ['longer than any id', 'x'.repeat(501)],
  ])('refuses a page with a row whose id is %s', async (_what, id) => {
    const fields = await s.fields('requests');
    s.fault = (req) => listSays(req, [{ id: 'a' }, id === undefined ? {} : { id }], 'c1', 9);
    expect(await page('requests', {}, fields)).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = (req) => listSays(req, [id === undefined ? {} : { id }, { id: 'a' }]);
    expect(await page('requests', {}, fields)).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('takes only cursors it wrote, for the same time, without a call', async () => {
    const fields = await s.fields('clients');
    // Early enough for more than one page of changes.
    const since = { at: '2026-03-02T08:30:00.000Z' };
    const { cursor } = await goodPage('clients', {}, fields);
    const place = JSON.parse(cursor as string);
    expect(place).toEqual({
      list: 'clients',
      next: expect.any(String),
      total: 163,
      seen: 50,
      last: gid('Client', 50),
      since: null,
    });
    const timed = await goodPage('clients', { since }, fields);
    expect(JSON.parse(timed.cursor as string).since).toBe(since.at);

    const users = await s.fields('users');
    const both = await read('users', { fields: users });
    expect(both.pages).toBe(3);
    const second = await goodPage('users', {}, users);
    const turn = await goodPage('users', { cursor: second.cursor }, users);
    const begun = JSON.parse(turn.cursor as string);
    expect(begun).toEqual({ list: 'users_deactivated', seen: 0, since: null });

    const from = s.handed.length;
    const expired = { ok: false, code: 'cursor_expired' };
    expect(await page('clients', { cursor, since }, fields)).toEqual(expired);
    expect(await page('clients', { cursor: timed.cursor }, fields)).toEqual(expired);
    const other = { at: '2026-03-02T08:30:01.000Z' };
    expect(await page('clients', { cursor: timed.cursor, since: other }, fields)).toEqual(expired);
    expect(await page('jobs', { cursor }, fields)).toEqual(expired);
    const { since: _since, ...timeless } = place;
    const { last: _last, ...nobody } = place;
    const { total: _total, ...sumless } = place;
    const { next: _next, ...nowhere } = place;
    const wrong: Json[] = [
      ...[timeless, nobody, sumless, nowhere],
      { ...place, more: 1 },
      { ...place, pages: 1 },
      { ...place, list: 'users_deactivated' },
      { ...place, list: 'toString' },
      { ...place, next: 'a b' },
      { ...place, next: '{{secret:oauthAccessToken}}' },
      { ...place, next: 'a'.repeat(2_049) },
      { ...place, next: 7 },
      { ...place, total: -1 },
      { ...place, total: 2 ** 53 },
      { ...place, total: '163' },
      { ...place, seen: 1.5 },
      { ...place, seen: 0 },
      { ...place, last: '' },
      { ...place, last: 'x'.repeat(501) },
      { list: 'clients', seen: 0, since: null },
      ...[null, [], 'x', 5],
    ];
    for (const one of wrong) {
      expect(await page('clients', { cursor: JSON.stringify(one) }, fields)).toEqual(expired);
    }
    for (const text of ['x', '{', '{}', place.next]) {
      expect(await page('clients', { cursor: text }, fields)).toEqual(expired);
    }
    const first = JSON.stringify({ ...begun, list: 'users_activated' });
    expect(await page('users', { cursor: first }, users)).toEqual(expired);
    const given = JSON.stringify({ ...begun, seen: 3, last: 'a' });
    expect(await page('users', { cursor: given }, users)).toEqual(expired);
    expect(s.handed).toHaveLength(from);
  });
});

// ---------- users ----------

/** A list that never ends: `nextOf` gives the next place of answer `n`, from 1. */
function endless(nextOf: (n: number) => string, nodes: (n: number) => Json[]): Fault {
  let n = 0;
  return (req) => {
    n += 1;
    return listSays(req, nodes(n), nextOf(n), 1_000_000);
  };
}
const TURNS: [string, (n: number) => string][] = [
  ['new cursors for ever', (n) => `c${n}`],
  ['two cursors in turn', (n) => `c${n % 2}`],
];

/** Asks on until the end or a code; how many pages came, and the code. */
async function askOn(what: 'fields' | 'users', cursor: string | null, object?: string) {
  let at = cursor;
  for (let pages = 0; pages < 2_000; pages += 1) {
    const answer = await ask(what, at, object);
    if (!answer.ok) return { pages, code: answer.code };
    at = answer.value.cursor;
    if (at === null) return { pages: pages + 1, code: null };
  }
  throw new Error(`${what} does not end`);
}

describe('users', () => {
  it('gives the users of both states, over more than a page', async () => {
    const from = s.requests.length;
    const pages = await s.all('users');
    expect(pages.map(({ items }) => items.length)).toEqual([50, 5, 20]);
    expect(pages.flatMap(({ notices = [] }) => notices)).toEqual([]);
    const users = pages.flatMap(({ items }) => items);
    expect(users).toEqual(jobberFake.users);
    expect(users[0]).toEqual({
      id: gid('User', 1),
      name: 'Alva Aspvik',
      email: 'user1@example.com',
      active: true,
      role: 'owner',
    });
    expect(users.map(({ role }) => role).slice(1, 3)).toEqual(['admin', null]);
    expect([users[54]?.active, users[55]?.active]).toEqual([true, false]);
    const states = sent(from).map(({ query }) => /status: (\w+) \}/.exec(query)?.[1]);
    expect(states).toEqual(['ACTIVATED', 'ACTIVATED', 'DEACTIVATED']);
    for (const { variables } of sent(from)) expect(variables.first).toBe(50);
  });

  it('gives a user whose name or e-mail is missing', async () => {
    const changes: Record<string, JsonObject> = {
      [gid('User', 1)]: { name: null },
      [gid('User', 2)]: { name: { first: 'Bosse', last: 'Brolund', full: null } },
      [gid('User', 3)]: { name: { first: null, last: 'Castberg', full: '' }, email: null },
      [gid('User', 4)]: { name: { first: null, last: null, full: null }, email: { raw: null } },
      [gid('User', 60)]: { name: null, isAccountOwner: null, isAccountAdmin: null },
    };
    s.fault = edited({ row: (row) => ({ ...row, ...changes[row.id as string] }) });
    const users = (await s.all('users')).flatMap(({ items }) => items);
    expect(users).toHaveLength(75);
    expect(users.slice(0, 4).map(({ name, email }) => [name, email])).toEqual([
      ['', 'user1@example.com'],
      ['Bosse Brolund', 'user2@example.com'],
      ['Castberg', null],
      ['', null],
    ]);
    expect(users[59]).toMatchObject({ name: '', active: false, role: null });
  });

  it('counts what may be lost, each state with its own sum', async () => {
    world.shift();
    const notices: SourceNotice[] = [];
    const all = await s.tryAll('users', undefined, (pages) => {
      notices.push(...(pages.at(-1)?.notices ?? []));
      if (pages.length === 1) world.deleteRow('users', gid('User', 3));
      if (pages.length === 2) world.deleteRow('users', gid('User', 60));
    });
    // User 51 is passed over; user 60 went before his list was begun, so its sum never fell.
    const ids = all.ok ? all.value.flatMap(({ items }) => items.map(({ id }) => id)) : [];
    expect(ids).toHaveLength(73);
    expect(ids).not.toContain(gid('User', 51));
    expect(notices).toEqual([{ code: 'rows_fewer', object: 'users', count: 1 }]);
  });

  it('counts a user who comes twice, and one who joins before our place', async () => {
    world.shift();
    const first = await good('users');
    world.insertRow('users', 'first');
    const second = await good('users', first.cursor);
    expect(second.notices).toEqual([{ code: 'rows_moved', object: 'users', count: 1 }]);
    s.fault = (req) => listSays(req, [{ id: 'a' }, { id: 'a\u0000', name: { full: 'Ada' } }]);
    const twice = await good('users');
    expect(twice.items).toEqual([{ id: 'a', name: 'Ada', email: null, active: true, role: null }]);
    expect(twice.notices).toEqual([{ code: 'row_repeated', object: 'users', count: 1 }]);
  });

  it.each(TURNS)('ends %s at 1,000 pages', async (_what, nextOf) => {
    const { cursor } = await good('users');
    const place = JSON.parse(cursor as string);
    expect(place).toMatchObject({ list: 'users_activated', pages: 1, seen: 50, total: 55 });
    expect(place).not.toHaveProperty('since');
    const near = JSON.stringify({ ...place, pages: 990 });
    for (const rows of [(n: number) => [{ id: `u${n}` }], () => []]) {
      s.fault = endless(nextOf, rows);
      const from = s.handed.length;
      // Page 1,000 is asked and says that more follow.
      expect(await askOn('users', near)).toEqual({ pages: 9, code: 'bad_answer' });
      expect(s.handed.length - from).toBe(10);
    }
    s.fault = null;
    const last = JSON.stringify({ list: 'users_deactivated', seen: 0, pages: 999 });
    expect(await askOn('users', last)).toEqual({ pages: 1, code: null });
  });

  it('takes only cursors it wrote, without a call', async () => {
    const { cursor } = await good('users');
    const place = JSON.parse(cursor as string);
    const from = s.handed.length;
    for (const wrong of [
      ...[
        { ...place, pages: 0 },
        { ...place, pages: 1_000 },
        { ...place, pages: undefined },
      ],
      { ...place, since: null },
      { ...place, list: 'clients' },
      { list: 'users_activated', seen: 0, pages: 1 },
    ]) {
      const answer = await ask('users', JSON.stringify(wrong));
      expect(answer).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(s.handed).toHaveLength(from);
  });
});

// ---------- fields ----------

const KINDS = ['TEXT', 'NUMERIC', 'TRUE_FALSE', 'AREA', 'DROPDOWN', 'LINK'];
const noticesOf = (pages: { notices?: SourceNotice[] }[]) =>
  pages.flatMap(({ notices = [] }) => notices);

describe('fields', () => {
  it('gives the standard ones first, then every kind, one call a page', async () => {
    const from = s.requests.length;
    const pages = await s.all('fields', 'clients');
    expect(sent(from).map(({ query }) => kindOf(query))).toEqual(KINDS);
    for (const { query, variables } of sent(from)) {
      expect(query).toContain('appliesTo: ALL_CLIENTS');
      expect(variables).toEqual({ first: 50 });
    }
    expect(pages.map(({ items }) => items.length)).toEqual([25 + 5, 2, 1, 2, 1, 1]);
    const { fields } = joinFields(pages);
    expect(fields.map(({ column }) => column)).toEqual(COLUMNS.clients);
    expect(fields.map(({ custom }) => custom)).toEqual([
      ...Array(25).fill(false),
      ...Array(12).fill(true),
    ]);
    const own = fields.slice(25).map(({ column, label, type, options }) => {
      return [column, label, type, options?.map(({ value }) => value).join()];
    });
    expect(own).toEqual([
      ['Gate code', 'Gate code', 'text', undefined],
      ['title_2', 'title', 'text', undefined],
      ['Twin', 'Twin', 'text', undefined],
      ['Twin_2', 'Twin', 'text', undefined],
      ['Color', 'Color', 'text', undefined],
      ['Lot size', 'Lot size (m2)', 'number', undefined],
      ['Dogs', 'Dogs', 'number', undefined],
      ['Has alarm', 'Has alarm', 'boolean', undefined],
      ['Yard_length', 'Yard (length)', 'number', undefined],
      ['Yard_width', 'Yard (width)', 'number', undefined],
      ['Color_2', 'Color', 'choice', 'Red,Green,Blue'],
      ['Folder', 'Folder', 'url', undefined],
    ]);
  });

  it('asks nothing for requests and visits', async () => {
    const from = s.handed.length;
    for (const object of ['requests', 'visits']) {
      const { items, cursor } = await good('fields', null, object);
      expect(items.map(({ column }) => column)).toEqual(COLUMNS[object]);
      expect(cursor).toBeNull();
      const place = JSON.stringify({ object, kind: 'NUMERIC', pages: 1 });
      const expired = { ok: false, code: 'cursor_expired' };
      expect(await ask('fields', place, object)).toEqual(expired);
    }
    expect(s.handed).toHaveLength(from);
  });

  it('says once that the currency of money is not known', async () => {
    const money: Record<string, number> = { clients: 1, quotes: 5, jobs: 1, invoices: 8 };
    for (const object of NAMES) {
      const pages = await s.all('fields', object);
      const count = money[object];
      const want = count === undefined ? [] : [{ code: 'currency_unknown', object, count }];
      expect(
        noticesOf(pages.slice(0, 1)).filter(({ code }) => code === 'currency_unknown'),
      ).toEqual(want);
      expect(noticesOf(pages.slice(1)).map(({ code }) => code)).not.toContain('currency_unknown');
    }
  });

  it('counts the custom fields of users and gives none', async () => {
    const from = s.requests.length;
    const pages = await s.all('fields', 'users');
    expect(sent(from).map(({ query }) => kindOf(query))).toEqual(KINDS);
    for (const { query } of sent(from)) expect(query).toContain('appliesTo: TEAM');
    expect(pages.flatMap(({ items }) => items.map(({ column }) => column))).toEqual(COLUMNS.users);
    const one = { code: 'custom_fields_not_read', object: 'users', count: 1 };
    expect(pages.map(({ notices = [] }) => notices)).toEqual([[one], [one], [], [], [], []]);
    // Only counted, so one without an id is no fault.
    s.fault = defined({ LINK: [definition('', 'A'), definition(null, 'B'), definition('c', 'C')] });
    expect(noticesOf(await s.all('fields', 'users'))).toEqual([{ ...one, count: 3 }]);
  });

  const HIDDEN = [{ code: 'custom_fields_hidden', object: 'users', count: 1 }];
  it.each<[string, () => TestReply]>([
    ['refused', () => errors('No such value TEAM')],
    ['refused with 400', () => says({}, 400)],
    ['hidden', () => errors('An object of type X was hidden due to permissions')],
    ['hidden with 403', () => says({}, 403)],
  ])('keeps the standard fields of users when the custom ones are %s', async (_what, reply) => {
    s.fault = reply;
    const from = s.handed.length;
    const [only, ...others] = await s.all('fields', 'users');
    expect(only?.items.map(({ column }) => column)).toEqual(COLUMNS.users);
    expect([only?.notices, others.length, s.handed.length - from]).toEqual([HIDDEN, 0, 1]);

    // At a later kind, and with a cursor of Jobber's, whose refusal is no reason to begin anew.
    s.fault = null;
    const { cursor } = await good('fields', null, 'users');
    const used = JSON.stringify({ object: 'users', kind: 'TEXT', ...going, pages: 1 });
    s.fault = reply;
    for (const place of [cursor, used]) {
      const answer = await good('fields', place, 'users');
      expect(answer).toEqual({ items: [], cursor: null, notices: HIDDEN });
    }
  });

  it('passes on every other failure of the custom fields of users', async () => {
    s.fault = faults.status(503);
    expect(await ask('fields', null, 'users')).toEqual({ ok: false, code: 'unavailable' });
    world.hide('CustomFieldConfiguration', 'nothing');
    s.fault = null;
    expect(noticesOf(await s.all('fields', 'users'))).toEqual(HIDDEN);
    // Of any other object the list of fields would not be whole.
    expect(await ask('fields', null, 'jobs')).toEqual({ ok: false, code: 'not_allowed' });
  });

  it('reads the definitions of a kind to their end', async () => {
    const all = Array.from({ length: 120 }, (_, i) => definition(`d${i}`, `Field ${i}`));
    s.fault = (req) => {
      const { query, variables } = sentIn(req);
      if (kindOf(query) !== 'TEXT') return listSays(req, []);
      const from = Number(String(variables.after ?? 'c0').slice(1));
      const to = from + Number(variables.first);
      return listSays(req, all.slice(from, to), to < all.length ? `c${to}` : null, 120);
    };
    const pages = await s.all('fields', 'jobs');
    expect(pages).toHaveLength(3 + 5);
    const columns = joinFields(pages).fields.map(({ column }) => column);
    expect(columns).toEqual([
      ...(COLUMNS.jobs as string[]).slice(0, -1),
      ...all.map(({ name }) => name),
    ]);
  });

  it('refuses more definitions than were asked for', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => definition(`d${i}`, `F${i}`));
    s.fault = defined({ TEXT: many(50) });
    expect((await good('fields', null, 'jobs')).items).toHaveLength(17 + 50);
    s.fault = defined({ TEXT: many(51) });
    expect(await ask('fields', null, 'jobs')).toEqual({ ok: false, code: 'bad_answer' });
  });

  it.each<[string, Json]>([
    ['without an id', { name: 'Crew' }],
    ['with the id null', definition(null, 'Crew')],
    ['with an empty id', definition('', 'Crew')],
    ['with an id of U+0000', definition('\u0000', 'Crew')],
    ['that is null', null],
  ])('refuses a definition %s', async (_what, one) => {
    s.fault = defined({ TEXT: [definition('a', 'Crew'), one] });
    expect(await ask('fields', null, 'jobs')).toEqual({ ok: false, code: 'bad_answer' });
    s.fault = defined({ DROPDOWN: [one] });
    expect(await s.tryAll('fields', 'jobs')).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('gives a definition added between two reads to the second one', async () => {
    const before = await s.fields('properties');
    world.addField('properties');
    const old = await read('properties', { fields: before });
    expect(old.raw[0]?.table.columns).toEqual(COLUMNS.properties);
    expect(sums(old.notices)).toEqual({ custom_value_unplaced: 80 });
    const now = await read('properties');
    expect(cell(now, gid('Property', 1), 'Added 1')).toBe('new');
    expect(sums(now.notices)).toEqual({});
  });

  /** Jobs whose custom values are these, with these definitions of texts. */
  const jobsWith = (names: [string, string][], values: [string, string][]): Fault =>
    defined(
      { TEXT: names.map(([id, name]) => definition(id, name)) },
      edited({
        row: (row) => ({
          ...row,
          customFields: values.map(([label, valueText]) => ({
            __typename: 'CustomFieldText',
            label,
            valueText,
          })),
        }),
      }),
    );

  it('puts each value in its own column after two definitions exchanged their names', async () => {
    const job = gid('Job', 1);
    const byKey = async () => {
      const fields = await s.fields('jobs');
      const d = await read('jobs', { fields });
      expect(sums(d.notices)).toEqual({ notes_not_read: 3, lines_not_read: 7 });
      const own = fields.filter(({ custom }) => custom);
      return own.map(({ key, column }) => [key, column, cell(d, job, column)]);
    };
    s.fault = jobsWith(
      [
        ['one', 'Crew'],
        ['two', 'Van'],
      ],
      [
        ['Crew', 'Blue crew'],
        ['Van', 'Van 7'],
      ],
    );
    expect(await byKey()).toEqual([
      ['one', 'Crew', 'Blue crew'],
      ['two', 'Van', 'Van 7'],
    ]);
    // The values go with their definitions, under the new names.
    s.fault = jobsWith(
      [
        ['one', 'Van'],
        ['two', 'Crew'],
      ],
      [
        ['Van', 'Blue crew'],
        ['Crew', 'Van 7'],
      ],
    );
    expect(await byKey()).toEqual([
      ['one', 'Van', 'Blue crew'],
      ['two', 'Crew', 'Van 7'],
    ]);
  });

  it('places no value of a name that two definitions have, and counts each', async () => {
    s.fault = jobsWith(
      [
        ['one', 'Crew'],
        ['two', 'Van'],
        ['three', 'Crew'],
      ],
      [
        ['Crew', 'Blue crew'],
        ['Van', 'Van 7'],
      ],
    );
    const d = await read('jobs');
    for (const { cells } of d.rows.values()) {
      expect([cells.get('Crew'), cells.get('Van'), cells.get('Crew_2')]).toEqual([
        null,
        'Van 7',
        null,
      ]);
    }
    expect(sums(d.notices).custom_value_unplaced).toBe(120);
  });

  it('keeps a custom field named title apart from the title', async () => {
    const d = await read('clients');
    const client = gid('Client', 51);
    expect([cell(d, client, 'title'), cell(d, client, 'title_2')]).toEqual([
      'Dr',
      'Harbour master',
    ]);
  });

  it.each(TURNS)('ends %s at 200 pages', async (_what, nextOf) => {
    for (const rows of [(n: number) => [definition(`d${n}`, `Field ${n}`)], () => []]) {
      s.fault = endless(nextOf, rows);
      const from = s.handed.length;
      expect(await askOn('fields', null, 'jobs')).toEqual({ pages: 199, code: 'bad_answer' });
      expect(s.handed.length - from).toBe(200);
    }
    // The pages of all kinds count together, and 200 of them may end well.
    s.fault = null;
    const near = (kind: string, pages: number) => JSON.stringify({ object: 'jobs', kind, pages });
    expect(await askOn('fields', near('LINK', 199), 'jobs')).toEqual({ pages: 1, code: null });
    const code = 'bad_answer';
    expect(await askOn('fields', near('DROPDOWN', 199), 'jobs')).toEqual({ pages: 0, code });
  });

  it('takes only cursors it wrote, for the same object, without a call', async () => {
    const { cursor } = await good('fields', null, 'jobs');
    const place = JSON.parse(cursor as string);
    expect(place).toEqual({ object: 'jobs', kind: 'NUMERIC', pages: 1 });
    const from = s.handed.length;
    for (const wrong of [
      ...[
        { ...place, pages: 0 },
        { ...place, pages: 200 },
        { ...place, pages: undefined },
      ],
      ...[
        { ...place, kind: 'TEXT' },
        { ...place, kind: 'OTHER' },
        { ...place, ...going, next: 'a b' },
      ],
      ...[{ ...place, object: 'quotes' }, { ...place, seen: 0 }, 'x'],
      // A kind that goes on has its sum and its count, and one that begins has neither.
      ...[
        { ...place, next: 'c1' },
        { ...place, next: 'c1', total: 9 },
        { ...place, next: 'c1', seen: 1 },
        { ...place, total: 9, seen: 1 },
      ],
      { ...place, ...going, total: -1 },
      { ...place, ...going, seen: '1' },
    ]) {
      const answer = await ask('fields', JSON.stringify(wrong), 'jobs');
      expect(answer).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(s.handed).toHaveLength(from);
  });
});

// ---------- failures ----------

const dear = { requestedQueryCost: 12_000, throttleStatus: { maximumAvailable: 10_000 } };
/** What goes wrong, the code on a request without a cursor of Jobber's, and with one. */
const FAILURES: [string, () => TestReply, string, string][] = [
  ['401', () => says({}, 401), 'signed_out', 'signed_out'],
  ['403', () => says({}, 403), 'not_allowed', 'not_allowed'],
  ['404', () => says({}, 404), 'not_found', 'not_found'],
  ['429', () => says({}, 429), 'rate_limited', 'rate_limited'],
  ['500', () => says({}, 500), 'unavailable', 'unavailable'],
  ['503', () => says({}, 503), 'unavailable', 'unavailable'],
  ['400', () => says({}, 400), 'refused', 'cursor_expired'],
  ['422', () => says({}, 422), 'refused', 'refused'],
  ['an unknown error', () => errors('Invalid cursor'), 'refused', 'cursor_expired'],
  ['THROTTLED', () => errors('Throttled', 'THROTTLED'), 'rate_limited', 'rate_limited'],
  [
    'a cost above the pool',
    () =>
      says({
        errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }],
        extensions: { cost: dear },
      }),
    'too_large',
    'too_large',
  ],
  ['UNAUTHENTICATED', () => errors('Who?', 'UNAUTHENTICATED'), 'signed_out', 'signed_out'],
  ['a server fault', () => errors('Oh', 'INTERNAL_SERVER_ERROR'), 'unavailable', 'unavailable'],
  [
    'a hidden field',
    () => errors('The field jobs on an object of type Query was hidden due to permissions'),
    'not_allowed',
    'not_allowed',
  ],
  ['no JSON', () => ({ status: 200, body: '<html>' }), 'bad_answer', 'bad_answer'],
  ['no data', () => says({ data: null }), 'bad_answer', 'bad_answer'],
  ['an empty 200', () => ({ status: 200, body: '' }), 'bad_answer', 'bad_answer'],
  [
    'an answer over 4 MiB',
    () => ({ status: 200, headers: JSON_TYPE, body: ' '.repeat(4_194_305) }),
    'too_large',
    'too_large',
  ],
];

describe('failures', () => {
  it.each(FAILURES)('answers %s on a first page and later', async (_what, reply, first, later) => {
    const jobs = await s.fields('jobs');
    const { cursor } = await goodPage('jobs', {}, jobs);
    const users = (await good('users')).cursor;
    const place = { object: 'jobs', kind: 'AREA', pages: 4 };
    s.fault = reply;
    const from = s.handed.length;
    for (const [code, ...asked] of [
      [first, () => page('jobs', {}, jobs), () => ask('users'), () => ask('fields', null, 'jobs')],
      // A list that begins inside the read carries no cursor of Jobber's.
      [first, () => ask('fields', JSON.stringify(place), 'jobs')],
      [later, () => page('jobs', { cursor }, jobs), () => ask('users', users)],
      [later, () => ask('fields', JSON.stringify({ ...place, ...going }), 'jobs')],
    ] as [string, ...(() => Promise<unknown>)[]][]) {
      for (const one of asked) expect(await one()).toEqual({ ok: false, code });
    }
    expect(s.handed.length - from).toBe(7);
  });

  it('answers connection_off on a first page and later', async () => {
    const fields = await s.fields('jobs');
    const open = await s.open();
    const { page: one } = await s.goodPage(open, { object: 'jobs', fields });
    const row = await readConnection(s.db, s.connectionId);
    const change = { id: s.connectionId, status: 'disabled' as const };
    await updateConnection(s.db, s.actor, { ...change, expectedVersion: row?.version as number });
    for (const cursor of [null, one.cursor]) {
      const answer = await s.page(open, { object: 'jobs', fields, cursor });
      expect(answer).toEqual({ ok: false, code: 'connection_off' });
    }
  });

  it('starts nothing anew over a fault that passes', async () => {
    const d = await read('clients', {
      afterPage: after(2, () => {
        s.once = { fault: faults.status(503) };
      }),
    });
    expect(d.refusals.map(({ code }) => code)).toEqual(['unavailable']);
    expect(d.log.map(({ id }) => id)).toEqual(fakeOf('clients').rows.map(({ id }) => id));
  });

  it('ends a read whose cursor Jobber takes no longer', async () => {
    const afterPage = after(1, () => world.expireCursors());
    const d = await s.drive('clients', { afterPage });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'cursor_expired' }, 1]);
  });

  const deactivated = ({ query }: Sent) => query.includes('status: DEACTIVATED');
  const numeric = ({ query }: Sent) => query.includes('valueType: NUMERIC');

  it.each([
    ['an error', () => errors('Invalid')],
    ['400', () => says({}, 400)],
  ])('passes on refused by %s where a list begins inside the read', async (_what, reply) => {
    s.fault = when((body) => deactivated(body) || numeric(body), reply);
    const fields = joinFields([await good('fields', null, 'users')]).fields;
    const d = await s.drive('users', { fields });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'refused' }, 2]);
    expect(await s.tryAll('users')).toEqual({ ok: false, code: 'refused' });
    expect(await s.tryAll('fields', 'jobs')).toEqual({ ok: false, code: 'refused' });
  });

  it.each([204, 304])('takes an empty %i as the end only of nothing', async (status) => {
    const nothing = faults.empty(status);
    const clients = await s.fields('clients');
    const users = await s.fields('users');
    s.fault = when((body) => deactivated(body) || numeric(body), nothing);
    const d = await s.drive('users', { fields: users });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 2]);
    expect(await s.tryAll('users')).toEqual({ ok: false, code: 'bad_answer' });
    expect(await s.tryAll('fields', 'jobs')).toEqual({ ok: false, code: 'bad_answer' });
    expect(await s.tryAll('fields', 'users')).toEqual({ ok: false, code: 'bad_answer' });

    s.fault = when(carries, nothing);
    const later = await s.drive('clients', { fields: clients });
    expect([later.end, later.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 1]);
    expect(await s.tryAll('users')).toEqual({ ok: false, code: 'bad_answer' });

    s.fault = nothing;
    const empty = await read('clients', { fields: clients });
    expect([empty.rows.size, empty.pages, lost(empty)]).toEqual([0, 1, []]);
    // Of users there is a second list, which would be passed over without a word (TIMPVJS08).
    expect(await ask('users')).toEqual({ ok: false, code: 'bad_answer' });
    const begun = await s.drive('users', { fields: users });
    expect([begun.end, begun.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 0]);
    const { items, cursor } = await good('fields', null, 'jobs');
    expect([items.length, cursor]).toEqual([17, null]);
  });

  it.each([
    ['with rows', false],
    ['without rows', true],
  ])('ends the same next place for ever, %s, at the second page', async (_what, noRows) => {
    const fields = await s.fields('clients');
    s.fault = (req) => listSays(req, noRows ? [] : [{ id: 'a' }], 'same', 9);
    const d = await s.drive('clients', { fields });
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 1]);
    s.fault = (req) => listSays(req, noRows ? [] : [definition('a', 'A')], 'same', 9);
    expect(await askOn('users', null)).toEqual({ pages: 1, code: 'bad_answer' });
    expect(await askOn('fields', null, 'jobs')).toEqual({ pages: 1, code: 'bad_answer' });
  });

  it.each([
    [
      'a row',
      (body: { data: { clients: { nodes: Json[] } } }) => (body.data.clients.nodes[3] = null),
    ],
    [
      'an object inside a row',
      (body: { data: { clients: { nodes: Json[] } } }) =>
        ((body.data.clients.nodes[3] as JsonObject).tags = null),
    ],
  ])('stops an object where %s of a page is hidden; the first page stays', async (_what, hide) => {
    s.fault = when(
      ({ query, variables }) => query.includes('{ clients(') && variables.after !== undefined,
      async (_req, real) => {
        const reply = (await real()) as { body: string };
        const body = JSON.parse(reply.body);
        hide(body);
        body.errors = [{ message: 'An object of type Tag was hidden due to permissions' }];
        return { ...reply, body: JSON.stringify(body) } as TestReply;
      },
    );
    const d = await s.drive('clients');
    expect(d.end).toMatchObject({ state: 'stopped', code: 'not_allowed' });
    expect(d.log.map(({ id }) => id)).toEqual(
      fakeOf('clients')
        .rows.slice(0, 50)
        .map(({ id }) => id),
    );
    expect(d.askedAfterEnd).toBe(1);
  });

  it('gives no empty list for an object the app may not read', async () => {
    world.hide('Visit', 'nothing');
    const d = await s.drive('visits');
    expect([d.end, d.pages]).toMatchObject([{ state: 'stopped', code: 'not_allowed' }, 0]);
  });

  it('asks for fewer rows after an answer that is too large or too dear', async () => {
    const fields = await s.fields('clients');
    s.fault = faults.tooLargeOver(jobberFake, 12);
    const large = await read('clients', { fields });
    expect(large.rows.size).toBe(163);
    expect(lost(large)).toEqual([]);
    s.fault = null;
    // 67 points a client: 25 of them are the most that fit.
    world.pool(2_000, 2_000);
    const from = s.requests.length;
    const dearer = await read('clients', { fields });
    expect(dearer.rows.size).toBe(163);
    expect(new Set(sent(from).map(({ variables }) => variables.first))).toEqual(new Set([50, 25]));
  });
});

// ---------- waits ----------

/** The pool says that so much is left when `requested` was asked; `rate` points come a second. */
const left =
  (requested: number, available: number, rate: number, rest?: Fault): Fault =>
  async (req, real) => {
    const reply = (await (rest ?? ((_req, r) => r()))(req, real)) as { body: string };
    const body = JSON.parse(reply.body);
    body.extensions = {
      cost: {
        requestedQueryCost: requested,
        throttleStatus: {
          maximumAvailable: 10_000,
          currentlyAvailable: available,
          restoreRate: rate,
        },
      },
    };
    return { ...reply, body: JSON.stringify(body) } as TestReply;
  };

describe('waits', () => {
  it('hands on what the pool needs, as it came', async () => {
    const fields = await s.fields('clients');
    s.fault = left(3_350, 1_000, 500);
    const start = s.clock.now().getTime();
    const d = await read('clients', { fields });
    expect(d.raw.map(({ waitMs }) => waitMs)).toEqual([4_700, 4_700, 4_700, 4_700]);
    expect(s.clock.now().getTime() - start).toBeGreaterThanOrEqual(3 * 4_700);
    s.fault = left(3_350, 0, 0.001);
    expect((await goodPage('clients', {}, fields)).waitMs).toBe(86_400_000);
    s.fault = left(3_350, 3_350, 500);
    expect(await goodPage('clients', {}, fields)).not.toHaveProperty('waitMs');
  });

  it('hands it on with a page without rows', async () => {
    const fields = await s.fields('clients');
    let n = 0;
    s.fault = left(3_350, 850, 500, (req) => {
      n += 1;
      return listSays(req, n === 3 ? [{ id: 'a' }] : [], n === 3 ? null : `c${n}`, 1);
    });
    const d = await read('clients', { fields });
    expect(d.raw.map(({ ids, waitMs }) => [ids.length, waitMs])).toEqual([
      [0, 5_000],
      [0, 5_000],
      [1, 5_000],
    ]);
  });

  it.each(['clients', 'jobs'])('hands it on in a read of the changes of %s', async (object) => {
    const fields = await s.fields(object);
    s.fault = left(3_350, 1_000, 500);
    // Two pages each; that of the last changed rows says it too.
    const at = object === 'jobs' ? '2026-03-06T12:00:00Z' : '2026-03-02T09:30:00Z';
    const d = await read(object, { fields, since: { at } });
    expect(d.raw.map(({ waitMs }) => waitMs)).toEqual([4_700, 4_700]);
  });

  it('has no wait for the questions: a pool that is spent is rate_limited', async () => {
    s.fault = left(250, 0, 500);
    for (const answer of [await good('users'), await good('fields', null, 'jobs')]) {
      expect(answer).not.toHaveProperty('waitMs');
    }
    s.fault = null;
    world.pool(100);
    expect(await ask('users')).toEqual({ ok: false, code: 'rate_limited' });
    expect(await ask('fields', null, 'jobs')).toEqual({ ok: false, code: 'rate_limited' });
  });

  it('says once in a read that another version answered', async () => {
    world.oldVersion();
    for (const object of ['clients', 'users']) {
      const d = await read(object);
      expect(d.pages).toBeGreaterThan(2);
      const old = (pages: Drive['raw']) =>
        pages.flatMap(({ notices = [] }) => notices.filter(({ code }) => code === 'version_old'));
      expect(old(d.raw.slice(0, 1))).toEqual([{ code: 'version_old', count: 1 }]);
      expect(old(d.raw.slice(1))).toEqual([]);
    }
  });
});

// ---------- quote lines and client notes ----------

const quote = (n: number) => gid('Quote', n);
const client = (n: number) => gid('Client', n);
const LINES = 'quote_lines';
const NOTES = 'client_notes';
const isRest = ({ query }: Sent) => query.startsWith('query ($id: EncodedId!');
const isIds = ({ query }: Sent) => /\{ (quote|client)_ids: /.test(query);
/** A fault for the pages of parents only, or for the lists of one parent only. */
const onRest = (fault: Fault) => when(isRest, fault);
const overLimit: TestReply = { status: 200, headers: JSON_TYPE, body: ' '.repeat(4_194_305) };

/** A read by single pages, each with its own size; the cursor in front of each is kept. */
async function walk(object: string, sizeOf: (n: number) => number = () => 50) {
  const fields = await s.fields(object);
  const pages: { cursor: JsonObject | null; ids: string[]; notices: SourceNotice[] }[] = [];
  let cursor: string | null = null;
  do {
    const got = await goodPage(object, { cursor, size: sizeOf(pages.length) }, fields);
    pages.push({
      cursor: cursor === null ? null : JSON.parse(cursor),
      ids: got.ids,
      notices: got.notices ?? [],
    });
    cursor = got.cursor;
    expect(pages.length).toBeLessThan(200);
  } while (cursor !== null);
  return pages;
}
const idsOfFake = (object: string) => fakeOf(object).rows.map(({ id }) => id);
const sorted = (ids: Iterable<string>) => [...ids].sort();
const noticesFor = (object: string) =>
  sums(jobberFake.notices.filter((notice) => notice.object === object));
const noDeleted = (d: Drive) => {
  expect(d.deleted).toEqual([]);
  for (const one of d.raw) expect(one).not.toHaveProperty('deleted');
};

/** A cursor of client notes in front of a page whose parents are asked by their ids alone. */
const bareCursor = JSON.stringify({ list: NOTES, seen: 0, bare: true, since: null });

describe('long lists', () => {
  it.each([LINES, NOTES])('reads %s whole, also stopped between any two calls', async (object) => {
    const { rows } = fakeOf(object);
    const fields = await s.fields(object);
    expect(fields.map((field) => field.column)).toEqual(fakeOf(object).columns);
    const whole = await read(object, { fields });
    // The lines of 0, 20, 21 and 47, of a quote last on a page and of the last quote.
    expect(sorted(whole.rows.keys())).toEqual(sorted(idsOfFake(object)));
    for (const { id, changedAt, cells = {} } of rows) {
      expect(whole.rows.get(id)?.changedAt).toBe(changedAt);
      for (const [column, value] of Object.entries(cells)) {
        expect([id, column, cell(whole, id, column)]).toEqual([id, column, value]);
      }
    }
    expect(sums(whole.notices)).toEqual(noticesFor(object));
    noDeleted(whole);
    for (const size of [50, 7]) {
      const cut = await read(object, { fields, cut: true, state: sized(size) });
      expect(cut.rows).toEqual(whole.rows);
      expect(sums(cut.notices)).toEqual(noticesFor(object));
      expect(cut.stops).toBeGreaterThanOrEqual(cut.pages - 1);
      expect(cut.askedAfterEnd).toBe(0);
    }
    expect(s.badRequests()).toEqual([]);
  });

  it('gives each parent its lines, however many it has', async () => {
    const d = await read(LINES);
    const counts = new Map<unknown, number>();
    for (const { cells } of d.rows.values()) {
      counts.set(cells.get('quote'), (counts.get(cells.get('quote')) ?? 0) + 1);
    }
    expect([...counts]).toEqual(
      expect.arrayContaining([
        [quote(4), 20],
        [quote(5), 21],
        [quote(20), 47],
        [quote(40), 22],
        [quote(45), 21],
      ]),
    );
    expect(counts.has(quote(7))).toBe(false);
    const notes = await read(NOTES);
    expect(cell(notes, gid('Note', 1), 'client')).toBe(client(1));
    const of4 = [...notes.rows.values()].filter(({ cells }) => cells.get('client') === client(4));
    expect(of4).toHaveLength(25);
  });

  it.each([
    [LINES, 'quote', 'quotes', 20, 8],
    [NOTES, 'client', 'clients', 10, 50],
  ])('sends the requests that are meant for %s', async (object, one, list, most, parents) => {
    const pages = await walk(object);
    const requests = sent().filter(({ query }) => !query.includes('customFieldConfigurations('));
    expect(requests).toHaveLength(pages.length);
    let rests = 0;
    pages.forEach(({ cursor }, i) => {
      const { query, variables } = requests[i] as Sent;
      const more = cursor?.more as [string, string][] | undefined;
      if (more === undefined) {
        const start = `query ($first: Int!, $after: String) { ${object}: ${list}(first: $first, `;
        expect(query.startsWith(start)).toBe(true);
        expect(variables.first).toBe(parents === 8 ? 20 : parents);
      } else {
        rests += 1;
        const start = `query ($id: EncodedId!, $first: Int!, $after: String) { ${one}(id: $id) { id `;
        expect(query.startsWith(start)).toBe(true);
        expect(variables).toEqual({ id: more[0]?.[0], first: most, after: more[0]?.[1] });
      }
      expect(isIds(requests[i] as Sent)).toBe(false);
    });
    expect(rests).toBeGreaterThan(2);
    // The last quote has more lines: they are read after the last page of parents.
    const last = pages.at(-1)?.cursor;
    expect([last?.more !== undefined, last?.next]).toEqual([
      object === LINES,
      object === LINES ? undefined : expect.any(String),
    ]);
  });

  it('keeps the earlier lines of a parent that is gone in the middle', async () => {
    // Page 3 is the first further answer of quote 20, which has 40 of its 47 lines then.
    const d = await read(LINES, {
      afterPage: after(3, () => world.deleteRow('quotes', quote(20))),
    });
    const of20 = [...d.rows.values()].filter(({ cells }) => cells.get('quote') === quote(20));
    expect(of20).toHaveLength(40);
    expect(d.rows.size).toBe(143 - 7);
    expect(sums(d.notices)).toEqual({ ...noticesFor(LINES), parent_gone: 1, rows_fewer: 1 });
    expect(d.notices.filter(({ code }) => code === 'parent_gone')).toEqual([
      { code: 'parent_gone', object: LINES, count: 1 },
    ]);
    noDeleted(d);
  });

  it.each([
    ['with rows', [{ id: 'one' }]],
    ['without rows', []],
  ])('ends a list of one parent, %s, whose next place stays the same', async (_what, nodes) => {
    const fields = await s.fields(NOTES);
    let rests = 0;
    s.fault = onRest((req) => {
      rests += 1;
      const pageInfo = { hasNextPage: true, endCursor: 'same' };
      const notes = { nodes, totalCount: 30, pageInfo };
      return says({ data: { client: { id: sentIn(req).variables.id as string, notes } } });
    });
    const d = await s.drive(NOTES, { fields });
    expect([d.end, rests]).toMatchObject([{ state: 'stopped', code: 'bad_answer' }, 2]);
  });

  it('hands on the waits of a list of one parent and of parents asked by id', async () => {
    const fields = await s.fields(NOTES);
    const first = await goodPage(NOTES, {}, fields);
    s.fault = left(3_000, 1_000, 500);
    expect((await goodPage(NOTES, { cursor: first.cursor }, fields)).waitMs).toBe(4_000);
    const bare = await goodPage(NOTES, { cursor: bareCursor, size: 1 }, fields);
    expect(bare.waitMs).toBe(4_000);
    expect(isIds(sent().at(-1) as Sent)).toBe(true);
  });

  it('hands on again a line that comes again in a later answer', async () => {
    world.repeatLine(quote(5));
    const d = await read(LINES);
    expect(d.rows.size).toBe(143);
    expect(d.log.filter(({ id }) => id === gid('LineItem', 30))).toHaveLength(2);
    expect(sums(d.notices)).toEqual(noticesFor(LINES));
  });

  /** Client 150 has notes that are together more than an answer may be. */
  const fat = (texts: string[]) => world.setNotes(client(150), texts);
  const notesOf150 = (d: Drive) =>
    [...d.rows.values()].filter(({ cells }) => cells.get('client') === client(150));

  it('goes on past a parent too large for a page, at every size down to 1', async () => {
    fat(Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(450_000, 'x')));
    const fields = await s.fields(NOTES);
    for (const cut of [false, true]) {
      const from = s.requests.length;
      const d = await read(NOTES, { fields, cut, maxPages: 100 });
      expect(notesOf150(d)).toHaveLength(10);
      expect(d.rows.size).toBe(49 + 10);
      expect(d.state?.size).toBe(1);
      expect(sums(d.notices)).toEqual({});
      const requests = sent(from);
      expect(new Set(requests.filter((r) => !isRest(r)).map((r) => r.variables.first))).toEqual(
        new Set([50, 25, 12, 6, 3, 1]),
      );
      // Asked by id once, for the one parent, which is then read row by row.
      const ids = requests.findIndex(isIds);
      expect(requests.filter(isIds)).toHaveLength(1);
      const rows = requests.slice(ids + 1, ids + 11);
      expect(rows.map((r) => [isRest(r), r.variables.id, r.variables.first])).toEqual(
        Array(10).fill([true, client(150), 1]),
      );
      expect(rows[0]?.variables.after).toBeUndefined();
      // The clients after it were asked, one at a time.
      expect(requests.slice(ids + 11)).toHaveLength(13);
    }
  });

  it('leaves out a single note bigger than an answer, and counts the parent cut', async () => {
    fat(['before', 'x'.repeat(4_200_000), 'after']);
    world.setNotes(client(160), ['behind']);
    const fields = await s.fields(NOTES);
    for (const cut of [false, true]) {
      const d = await read(NOTES, { fields, cut, maxPages: 100 });
      expect(notesOf150(d).map(({ cells }) => cells.get('message'))).toEqual(['before']);
      expect(d.rows.size).toBe(49 + 2);
      expect(d.notices).toEqual([{ code: 'parent_cut', object: NOTES, count: 1 }]);
      noDeleted(d);
    }
  });

  it('stops with too_large when one parent by its id alone is too large', async () => {
    const fields = await s.fields(NOTES);
    s.fault = () => overLimit;
    const from = s.handed.length;
    const d = await s.drive(NOTES, { fields, state: sized(1), cut: true });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'too_large' });
    expect([d.pages, d.rows.size]).toEqual([1, 0]);
    expect(s.handed.length - from).toBe(2);
    expect(JSON.parse(d.state?.cursor as string)).toEqual(JSON.parse(bareCursor));
  });

  it('asks for fewer lines of one parent while some are waiting', async () => {
    const pages = await walk(LINES, (n) => (n === 0 ? 50 : 3));
    expect(new Set(pages.flatMap(({ ids }) => ids))).toEqual(new Set(idsOfFake(LINES)));
    const rest = sent().filter(isRest);
    expect(new Set(rest.map((r) => r.variables.first))).toEqual(new Set([3]));
    expect(rest.length).toBeGreaterThan(9);
  });

  it('takes lines of one parent at 5 that are too large at 20', async () => {
    const fields = await s.fields(LINES);
    s.fault = onRest((req, real) =>
      (sentIn(req).variables.first as number) > 5 ? overLimit : real(),
    );
    const d = await read(LINES, { fields, cut: true });
    expect(sorted(d.rows.keys())).toEqual(sorted(idsOfFake(LINES)));
    expect(sums(d.notices)).toEqual(noticesFor(LINES));
    expect(
      sent()
        .filter(isRest)
        .map((r) => r.variables.first),
    ).toContain(3);
  });

  /** A list of notes that goes on behind a cursor of this text. */
  const goingOn = (endCursor: string) => ({
    nodes: [],
    totalCount: 11,
    pageInfo: { hasNextPage: true, endCursor },
  });
  const bodyOf = async (real: () => Promise<TestReply>, change: (data: never) => void) => {
    const reply = (await real()) as { body: string };
    const body = JSON.parse(reply.body);
    change(body.data as never);
    return { ...reply, body: JSON.stringify(body) } as TestReply;
  };

  it('asks for fewer parents when those waiting would not fit a cursor', async () => {
    const fields = await s.fields(NOTES);
    // Every parent of a page has more.
    s.fault = (_req, real) =>
      bodyOf(real, (data: Page['data']) => {
        for (const row of data.client_notes.nodes) row.notes = goingOn('c'.repeat(2_048));
      });
    expect(await page(NOTES, {}, fields)).toEqual({ ok: false, code: 'too_large' });
    const d = await s.part(NOTES, 1, { fields });
    expect([d.pages, d.state?.size]).toEqual([1, 25]);
    expect(d.state?.cursor?.length).toBeLessThan(65_536);
    // 31 would fit now, but not once the cursor of the first parent has grown.
    expect(await page(NOTES, { size: 31 }, fields)).toEqual({ ok: false, code: 'too_large' });
    // A queue as full as it may be still takes the longest cursor its first parent can get.
    const { cursor } = await goodPage(NOTES, { size: 29 }, fields);
    expect(cursor?.length).toBeGreaterThan(60_000);
    s.fault = onRest((req) => {
      const id = sentIn(req).variables.id as string;
      return says({ data: { client: { id, notes: goingOn('"'.repeat(2_048)) } } });
    });
    const next = await goodPage(NOTES, { cursor, size: 29 }, fields);
    expect(next.cursor?.length).toBeGreaterThan(cursor?.length as number);
    expect(next.cursor?.length).toBeLessThanOrEqual(65_536);
  });

  it.each([204, 304])('takes an empty %i to a list of one parent as no end', async (status) => {
    const fields = await s.fields(NOTES);
    const first = await goodPage(NOTES, {}, fields);
    const bare = await goodPage(NOTES, { cursor: bareCursor, size: 1 }, fields);
    expect(JSON.parse(bare.cursor as string).more).toEqual([[client(1), null, null, 0]]);
    s.fault = faults.empty(status);
    const code = 'bad_answer';
    for (const cursor of [first.cursor, bare.cursor, bareCursor]) {
      expect(await page(NOTES, { cursor, size: 1 }, fields)).toEqual({ ok: false, code });
    }
  });

  it('drops a parent passed by id that is gone before its list is read', async () => {
    const fields = await s.fields(NOTES);
    const bare = await goodPage(NOTES, { cursor: bareCursor, size: 1 }, fields);
    world.deleteRow('clients', client(1));
    s.fault = left(3_000, 1_000, 500);
    const gone = await goodPage(NOTES, { cursor: bare.cursor, size: 1 }, fields);
    expect(gone.waitMs).toBe(4_000);
    expect([gone.ids, gone.notices]).toEqual([
      [],
      [{ code: 'parent_gone', object: NOTES, count: 1 }],
    ]);
    expect(JSON.parse(gone.cursor as string)).not.toHaveProperty('more');
  });

  it('says that another version answered when the first page was too large', async () => {
    const fields = await s.fields(NOTES);
    world.oldVersion();
    s.fault = (req, real) => (isRest(sentIn(req)) || isIds(sentIn(req)) ? real() : overLimit);
    const old = { code: 'version_old', count: 1 };
    const first = await goodPage(NOTES, { size: 1 }, fields);
    expect(JSON.parse(first.cursor as string)).toEqual(JSON.parse(bareCursor));
    expect(first.notices).toEqual([]);
    const bare = await goodPage(NOTES, { cursor: first.cursor, size: 1 }, fields);
    expect(bare.notices).toEqual([old]);
    const rest = await goodPage(NOTES, { cursor: bare.cursor, size: 1 }, fields);
    expect([rest.ids, rest.notices]).toEqual([[gid('Note', 1)], []]);
  });

  it('lets a parent that comes twice on a page wait once, and counts its rows', async () => {
    const fields = await s.fields(NOTES);
    s.fault = (_req, real) =>
      bodyOf(real, (data: Page['data']) => {
        // Client 3 has 11 notes, 10 of them on this page, and stands in the place of client 5 too.
        const { nodes } = data.client_notes;
        nodes[4] = nodes[2] as JsonObject;
      });
    const got = await goodPage(NOTES, {}, fields);
    const { more, seen } = JSON.parse(got.cursor as string);
    expect(more.map(([id]: string[]) => id)).toEqual([client(3), client(4)]);
    expect([got.ids.length, seen]).toEqual([1 + 10 + 10 + 10, 50]);
    expect(got.notices).toEqual([{ code: 'row_repeated', object: NOTES, count: 10 }]);
  });

  type Page = { data: { client_notes: { nodes: JsonObject[] } } };
  const notesIn = (row: JsonObject) => row.notes as { nodes: JsonObject[]; pageInfo: JsonObject };
  it.each<[string, (rows: JsonObject[]) => void]>([
    ['a parent without an id', (rows) => delete (rows[0] as JsonObject).id],
    ['a parent with more and an id with a space', (rows) => ((rows[2] as JsonObject).id = 'a b')],
    ['a parent with more and a number as id', (rows) => ((rows[2] as JsonObject).id = 7)],
    ['a line without an id', (rows) => delete notesIn(rows[0] as JsonObject).nodes[0]?.id],
    [
      'more lines than asked',
      (rows) => {
        const list = notesIn(rows[2] as JsonObject);
        list.nodes.push({ id: 'one more' });
      },
    ],
  ])('refuses a page of parents with %s', async (_what, spoil) => {
    const fields = await s.fields(NOTES);
    s.fault = async (_req, real) => {
      const reply = (await real()) as { body: string };
      const body = JSON.parse(reply.body) as Page;
      spoil(body.data.client_notes.nodes);
      return { ...reply, body: JSON.stringify(body) } as TestReply;
    };
    expect(await page(NOTES, {}, fields)).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('takes only cursors it wrote, for the same object and time, without a call', async () => {
    const fields = await s.fields(NOTES);
    const { cursor } = await goodPage(NOTES, {}, fields);
    const place = JSON.parse(cursor as string);
    expect(place).toEqual({
      list: NOTES,
      next: expect.any(String),
      total: 163,
      seen: 50,
      last: client(50),
      more: [
        [client(3), expect.any(String), 11, 10],
        [client(4), expect.any(String), 25, 10],
      ],
      since: null,
    });
    const lines = await s.fields(LINES);
    const from = s.handed.length;
    const expired = { ok: false, code: 'cursor_expired' };
    expect(await page(LINES, { cursor }, lines)).toEqual(expired);
    const since = { at: '2026-03-02T10:30:00.000Z' };
    expect(await page(NOTES, { cursor, since }, fields)).toEqual(expired);
    const { total: _total, ...sumless } = place;
    const { next: _next, more: _more, ...nowhere } = place;
    for (const wrong of [
      sumless,
      nowhere,
      { ...place, bare: true },
      { ...place, more: [] },
      { ...place, more: [[client(3), null, 11, 0]] },
      { ...place, more: [[client(3), 'c1', null, 10]] },
      { ...place, more: [['a b', 'c1', 11, 10]] },
      { list: NOTES, seen: 0, since: null },
      { list: NOTES, seen: 0, bare: false, since: null },
    ]) {
      expect(await page(NOTES, { cursor: JSON.stringify(wrong) }, fields)).toEqual(expired);
    }
    expect(s.handed).toHaveLength(from);
  });
});

describe('rows lost', () => {
  const fewer = (object: string, count = 1) => [['rows_fewer', object, count]];
  /** As `lost`, without the line the fake gives twice in one answer, which is no row lost. */
  const missed = (d: Drive) => lost(d).filter(([code]) => code !== 'row_repeated');

  it.each([
    [LINES, 'quotes', quote(3)],
    [NOTES, 'clients', client(8)],
  ])('gives rows_fewer for %s when a parent goes between two pages', async (object, list, id) => {
    world.shift();
    const d = await read(object, { afterPage: after(1, () => world.deleteRow(list, id)) });
    expect(missed(d)).toEqual(fewer(object));
  });

  it.each([false, true])(
    'gives rows_fewer when a line goes before its list is read on (offset: %s)',
    async (shift) => {
      if (shift) world.shift();
      const gone = gid('LineItem', 34);
      const d = await read(LINES, {
        afterPage: after(1, () => world.deleteRow(LINES, gone)),
      });
      // LineItem 34 is one of the 21 lines of quote 5, given on the first page.
      expect(cell(d, gone, 'quote')).toBe(quote(5));
      expect(missed(d)).toEqual(fewer(LINES));
    },
  );

  it('compares with the sum of the answer before, not with the first', async () => {
    const d = await read(LINES, {
      afterPage: (now) => {
        if (now.pages === 3) world.addLines(quote(20), 20);
        if (now.pages === 4) {
          const [row] = [...now.rows].filter(([, { cells }]) => cells.get('quote') === quote(20));
          world.deleteRow(LINES, row?.[0] as string);
        }
      },
    });
    expect(missed(d)).toEqual(fewer(LINES));
  });

  it('says it when a list ends short of its own sum, on the page of parents too', async () => {
    const short = (name: string) =>
      async function fault(req: RecordedRequest, real: () => Promise<TestReply>) {
        const reply = (await real()) as { body: string };
        const body = JSON.parse(reply.body);
        if (name === 'page' && !isRest(sentIn(req))) {
          body.data.client_notes.nodes[1].notes.nodes.pop();
        } else if (name === 'rest' && isRest(sentIn(req))) {
          body.data.client.notes.nodes.pop();
        }
        return { ...reply, body: JSON.stringify(body) } as TestReply;
      };
    s.fault = short('page') as Fault;
    // Client 2 has 10 notes and no more: every page of parents loses one of its second client.
    const d = await read(NOTES);
    expect(lost(d)).toEqual(fewer(NOTES));
    s.fault = short('rest') as Fault;
    const rest = await read(NOTES);
    // The last answer of each of the two long lists is one short.
    expect(sums(rest.notices)).toEqual({ rows_fewer: 3 });
  });

  it('gives rows_moved when a quote joins before the first', async () => {
    world.shift();
    const d = await read(LINES, {
      afterPage: after(1, () => world.insertRow('quotes', 'first')),
    });
    expect(missed(d)).toEqual([['rows_moved', LINES, 1]]);
    expect(sorted(d.rows.keys())).toEqual(sorted(idsOfFake(LINES)));
  });

  it.each([LINES, NOTES])('says nothing of %s when nothing changes', async (object) => {
    const fields = await s.fields(object);
    for (const shift of [false, true]) {
      if (shift) world.shift();
      for (const size of [1, 7, 50]) {
        if (object === LINES) world.repeatLine(quote(5));
        const d = await read(object, { fields, state: sized(size), maxPages: 300 });
        expect(d.rows.size).toBe(fakeOf(object).rows.length);
        expect(missed(d)).toEqual([]);
        expect(sums(d.notices).row_repeated).toBe(noticesFor(object).row_repeated);
      }
    }
  });

  it('counts, over all objects, the notes and lines that are not read', async () => {
    const counted: Record<string, number[]> = {};
    for (const object of ALL) {
      const { notes_not_read = 0, lines_not_read = 0 } = sums((await read(object)).notices);
      counted[object] = [notes_not_read, lines_not_read];
    }
    // By the fake's making: notes of requests 2 and 3, quotes 1 and 4, jobs 2 and 1, visits 1 and
    // 2, invoices 6; lines of jobs 4 and 3, visits 5, invoices 2 and 9. Those of clients and the
    // lines of quotes are read.
    expect(counted).toEqual({
      clients: [0, 0],
      properties: [0, 0],
      requests: [5, 0],
      quotes: [5, 0],
      quote_lines: [0, 0],
      jobs: [3, 7],
      visits: [3, 5],
      invoices: [6, 11],
      users: [0, 0],
      client_notes: [0, 0],
    });
  });
});

// ---------- reading, and reading what changed ----------

/** One row of each object with its cells, typed from the fake's data by hand. */
const EXPECTED: [string, string, Record<string, string | null>][] = [
  [
    'clients',
    gid('Client', 1),
    {
      isCompany: 'false',
      firstName: 'Bosse',
      lastName: 'Brolund',
      name: 'Bosse Brolund',
      emails: 'client1@example.com',
      phones: '+46 70 174 06 01',
      billingAddress_street1: 'Hamngatan 1',
      billingAddress_city: 'Uddevalla',
      balance: '0',
      createdAt: '2026-01-15T09:30:00.000Z',
      updatedAt: '2026-03-02T08:00:00.000Z',
      jobberWebUri: 'https://secure.getjobber.com/clients/1',
      'Gate code': 'G1',
    },
  ],
  [
    'properties',
    gid('Property', 2),
    {
      client: gid('Client', 2),
      name: 'Yard 2',
      address_street1: 'Hamngatan 102',
      isBillingAddress: 'false',
      Access: 'Side gate',
    },
  ],
  [
    'requests',
    gid('Request', 2),
    {
      title: 'Request 2',
      requestStatus: 'new',
      client: gid('Client', 2),
      property: gid('Property', 2),
      contactName: 'Bosse Brolund',
      email: 'request2@example.com',
      updatedAt: '2026-03-03T08:01:00.000Z',
    },
  ],
  [
    'quotes',
    gid('Quote', 2),
    {
      quoteNumber: 'Q-2',
      quoteStatus: 'draft',
      request: gid('Request', 2),
      amounts_total: '1125',
      discount_type: 'Percent',
      sentAt: null,
      updatedAt: '2026-03-04T08:01:00.000Z',
    },
  ],
  [
    'quote_lines',
    gid('LineItem', 2),
    {
      quote: gid('Quote', 1),
      name: 'Line 2',
      description: 'Work and parts',
      quantity: '2',
      unitPrice: '150',
      totalPrice: '300',
      category: 'SERVICE',
      taxable: 'true',
      optional: 'false',
    },
  ],
  [
    'jobs',
    gid('Job', 2),
    {
      jobNumber: '1002',
      jobStatus: 'active',
      jobType: 'ONE_OFF',
      billingType: 'FIXED_PRICE',
      quote: gid('Quote', 2),
      total: '4500.25',
      completedAt: null,
      updatedAt: '2026-03-06T10:54:00.000Z',
      Crew: 'Blue crew',
    },
  ],
  [
    'visits',
    gid('Visit', 1),
    {
      title: 'Visit 1',
      isComplete: 'true',
      visitStatus: 'COMPLETED',
      job: gid('Job', 1),
      invoice: gid('Invoice', 1),
      assignedUsers: `${gid('User', 1)}|${gid('User', 2)}`,
    },
  ],
  [
    'invoices',
    gid('Invoice', 2),
    {
      invoiceNumber: 'INV-2',
      subject: 'For services 2',
      invoiceStatus: 'awaiting_payment',
      dueDate: '2026-03-03T00:00:00.000Z',
      jobs: gid('Job', 2),
      amounts_paymentsTotal: '900',
      amounts_invoiceBalance: '0.5',
      'PO number': 'PO-77',
    },
  ],
  [
    'users',
    gid('User', 1),
    {
      name_first: 'Alva',
      name_full: 'Alva Aspvik',
      email: 'user1@example.com',
      phone: '+46 70 174 06 00',
      status: 'ACTIVATED',
      isAccountOwner: 'true',
    },
  ],
  [
    'client_notes',
    gid('Note', 1),
    { client: gid('Client', 1), message: 'Note 1: call before you come.' },
  ],
];

/** The text of a read of changes: the filter of four lists, the sorting of jobs. */
const FILTERED = 'filter: { updatedAt';
const SORTED = 'sort: [{ key: UPDATED_AT';
const isDefinitions = ({ query }: Sent) => query.includes('customFieldConfigurations(');

/** Whether the document selects the field at this path below its list. */
function selects(query: string, path: readonly string[]): boolean {
  type Node = { name?: { value: string }; selectionSet?: { selections: readonly unknown[] } };
  let here = (parse(query).definitions[0] ?? {}) as Node;
  for (const name of path) {
    const inside = (here.selectionSet?.selections ?? []) as Node[];
    const next = inside.find((f) => f.name?.value === name);
    if (next === undefined) return false;
    here = next;
  }
  return true;
}

describe('reading', () => {
  it.each(EXPECTED)('gives the cells of a row of %s', async (object, id, cells) => {
    const d = await read(object);
    for (const [column, value] of Object.entries(cells)) {
      expect([column, cell(d, id, column)]).toEqual([column, value]);
    }
  });

  it.each(ALL)('asks for every standard column of %s', async (object) => {
    const fields = await s.fields(object);
    const from = s.requests.length;
    await goodPage(object, {}, fields);
    const [{ query } = { query: '' }] = sent(from);
    const inside: Record<string, string> = { quote_lines: 'lineItems', client_notes: 'notes' };
    const parent: Record<string, string> = { quote_lines: 'quote', client_notes: 'client' };
    // The list, under whatever name the document gives it, then the rows.
    const root = /\) \{ (?:\w+: )?(\w+)\(/.exec(query)?.[1] ?? '';
    const list = inside[object];
    const rows = list === undefined ? [root, 'nodes'] : [root, 'nodes', list, 'nodes'];
    const standard = standardFields(object).map((field) => field.column);
    expect(standard.length).toBeGreaterThan(2);
    for (const column of standard) {
      // A line or note has its parent from the row around it.
      const path =
        column === parent[object]
          ? [root, 'nodes', 'id']
          : [...rows, ...column.replace(/_all$/, '').split('_')];
      expect([column, selects(query, path)]).toEqual([column, true]);
    }
  });

  it.each(ALL)('sends the question meant for %s, in a full read and since', async (object) => {
    const fields = await s.fields(object);
    let from = s.requests.length;
    await read(object, { fields, maxPages: 300 });
    for (const { query, variables } of sent(from).filter((q) => !isDefinitions(q))) {
      expect(query).not.toContain(FILTERED);
      expect(query).not.toContain(SORTED);
      expect(variables).not.toHaveProperty('since');
    }
    from = s.requests.length;
    await read(object, { fields, since: { at: '2026-03-06T12:00:00.000Z' }, maxPages: 300 });
    const asked = sent(from).filter((q) => !isDefinitions(q));
    expect(asked.length).toBeGreaterThan(0);
    const filtered = ['clients', 'requests', 'quotes', 'invoices'].includes(object);
    for (const { query, variables } of asked) {
      expect(query.includes(FILTERED)).toBe(filtered);
      expect(query.includes(SORTED)).toBe(object === 'jobs');
      expect(variables.since).toBe(filtered ? '2026-03-06T11:59:59Z' : undefined);
      if (filtered) expect(query).toContain(`{ ${object}(first: $first, after: $after, filter:`);
      if (object === 'jobs') expect(query).toContain('{ jobs(first: $first, after: $after, sort:');
    }
    if (object === 'jobs') expect(asked).toHaveLength(2);
  });
});

describe('what changed', () => {
  const AT = '2026-03-06T12:00:00.000Z';
  const job = (n: number) => gid('Job', n);
  /** The job without a time, the five of the very moment and the 46 newer ones. */
  const CHANGED_JOBS = [31, ...Array.from({ length: 51 }, (_, i) => 70 + i)].map(job);
  const clientsFrom = (n: number) => Array.from({ length: 164 - n }, (_, i) => client(n + i));

  it.each([1, 3, 26, 47, 48, 50])(
    'keeps the jobs of the very moment on both sides of a page end (size %i)',
    async (size) => {
      for (const shift of [false, true]) {
        if (shift) world.shift();
        const d = await read('jobs', { since: { at: AT }, state: sized(size) });
        expect(sorted(d.rows.keys())).toEqual(sorted(CHANGED_JOBS));
        // Job 69 is 1 ms older: no page follows the one that holds it.
        expect(d.pages).toBe(Math.floor(CHANGED_JOBS.length / size) + 1);
        expect(lost(d)).toEqual([]);
      }
    },
  );

  it('keeps equal times over a page end in a filtered list, and drops 1 ms older', async () => {
    const at = '2026-03-02T10:30:00.000Z';
    // Client 150 is 1 ms older; three of the changed ones are put at the very moment.
    for (const n of [152, 153, 154]) world.touch('clients', client(n), '2026-03-02T10:30:00Z');
    for (const size of [1, 2, 3]) {
      const d = await read('clients', { since: { at }, state: sized(size) });
      expect(sorted(d.rows.keys())).toEqual(sorted(clientsFrom(151)));
      expect(d.rows.has(client(150))).toBe(false);
    }
  });

  it('gives the same rows whether the filter takes the very moment or not', async () => {
    // Asked a second earlier, so also a client of exactly that earlier moment may come: left out.
    world.touch('clients', client(3), '2026-03-02T10:29:59Z');
    for (const inclusive of [false, true]) {
      if (inclusive) world.inclusive();
      const d = await read('clients', { since: { at: '2026-03-02T10:30:00.000Z' } });
      expect(sorted(d.rows.keys())).toEqual(sorted(clientsFrom(151)));
    }
  });

  it('keeps a job without a time, which ends nothing, and judges every row by itself', async () => {
    const fields = await s.fields('jobs');
    const of = (id: string, updatedAt: string | null) => ({ id, updatedAt });
    const newer = '2026-03-06T13:00:00Z';
    s.fault = (req) =>
      listSays(req, [of('a', newer), of('b', null), of('c', 'soon'), of('d', AT)], 'c1', 9);
    const goesOn = await goodPage('jobs', { since: { at: AT } }, fields);
    expect(goesOn.ids).toEqual(['a', 'b', 'c', 'd']);
    expect(goesOn.cursor).not.toBeNull();
    // Rows behind the first older one are kept all the same; only no page follows.
    s.fault = (req) =>
      listSays(req, [of('a', '2026-03-06T11:00:00Z'), of('b', newer), of('c', null)], 'c1', 9);
    const ends = await goodPage('jobs', { since: { at: AT } }, fields);
    expect(ends.ids).toEqual(['b', 'c']);
    expect(ends.changedAt).toEqual(['2026-03-06T13:00:00.000Z', null]);
    expect(ends.cursor).toBeNull();
    expect((ends.notices ?? []).filter(({ code }) => /^rows?_/.test(code))).toEqual([]);
  });

  it.each(['requests', 'clients'])('keeps a row of %s without a time', async (object) => {
    const fields = await s.fields(object);
    s.fault = (req) => listSays(req, [{ id: 'a', updatedAt: null }, { id: 'b' }]);
    const got = await goodPage(object, { since: { at: AT } }, fields);
    expect(got.ids).toEqual(['a', 'b']);
  });

  it.each(SINCE_OBJECTS)('takes `since.at` of %s with and without parts', async (object) => {
    const fields = await s.fields(object);
    const reads = [];
    for (const at of ['2026-03-02T10:30:00Z', '2026-03-02T10:30:00.000Z']) {
      const from = s.requests.length;
      const d = await read(object, { fields, since: { at } });
      reads.push([[...d.rows.keys()], sent(from).map(({ variables }) => variables.since)]);
    }
    expect(reads[0]).toEqual(reads[1]);
  });

  it('refuses a `since.at` that is no time, without a call', async () => {
    const fields = await s.fields('clients');
    const from = s.handed.length;
    const got = await page('clients', { since: { at: 'yesterday' } }, fields);
    expect(got).toEqual({ ok: false, code: 'refused' });
    expect(s.handed).toHaveLength(from);
  });

  it.each(SINCE_OBJECTS)('says nothing of lost rows of %s without a change', async (object) => {
    const fields = await s.fields(object);
    for (const shift of [false, true]) {
      if (shift) world.shift();
      for (const size of [1, 7, 50]) {
        for (const at of ['2026-03-02T08:30:00Z', AT, '2020-01-01T00:00:00Z']) {
          const d = await read(object, { fields, since: { at }, state: sized(size) });
          expect(lost(d)).toEqual([]);
        }
      }
    }
  });

  it('holds the sum against the rows when the list of jobs itself ends short', async () => {
    s.fault = when(carries, async (_req, real) => {
      const reply = (await real()) as { body: string };
      const body = JSON.parse(reply.body);
      body.data.jobs.nodes.pop();
      return { ...reply, body: JSON.stringify(body) } as TestReply;
    });
    const d = await read('jobs', { since: { at: '2020-01-01T00:00:00Z' } });
    // One row is gone from each of the two answers that follow a cursor.
    expect(d.pages).toBe(3);
    expect(sums(d.notices).rows_fewer).toBe(2);
  });

  it('gives rows_fewer when a job goes between two pages', async () => {
    world.shift();
    const d = await read('jobs', {
      since: { at: AT },
      afterPage: after(1, () => world.deleteRow('jobs', job(100))),
    });
    // The first job of page 2 is passed over; without the notice nothing would say so.
    expect(d.rows.size).toBe(CHANGED_JOBS.length - 1);
    expect(lost(d)).toEqual([['rows_fewer', 'jobs', 1]]);
  });

  it('gives rows_fewer when a client goes after another one has joined', async () => {
    world.shift();
    const d = await read('clients', {
      since: { at: '2026-03-02T08:30:00Z' },
      afterPage: (now) => {
        if (now.pages === 1) world.touch('clients', client(3), '2026-03-02T12:00:00Z');
        if (now.pages === 2) world.deleteRow('clients', client(40));
      },
    });
    expect(sums(d.notices).rows_fewer).toBe(1);
  });

  it('gives rows_moved when a job beyond the first page changes between two pages', async () => {
    world.shift();
    const d = await read('jobs', {
      since: { at: AT },
      afterPage: after(1, () => world.touch('jobs', job(1), '2026-03-07T00:00:00Z')),
    });
    // It moved to the front: the next read of changes brings it.
    expect(d.rows.has(job(1))).toBe(false);
    expect(lost(d)).toEqual([['rows_moved', 'jobs', 1]]);
    const next = await read('jobs', { since: { at: '2026-03-06T23:00:00Z' } });
    expect(next.rows.has(job(1))).toBe(true);
  });
});
