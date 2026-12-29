// The fields and cells of the source `monday`, held against the made-up monday.com of fakes/monday.ts
// and against tables written by hand. Answers go through the connector's own `build` and `read`.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressResponse } from '@erp/egress';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { MONDAY_HOST, MONDAY_VERSION, monday } from '../../../src/connectors/types/monday.ts';
import {
  joinFields,
  type Outcome,
  type Paged,
  SOURCE_LIMITS,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import {
  askedColumns,
  boardFields,
  ID_FIELD,
  idText,
  type MondayNotice,
  NOTICE_CODES,
  PARENT_FIELD,
  rowReader,
  sumNotices,
} from '../../../src/intake/sources/monday-cells.ts';
import {
  BOARDS,
  ID_FIELD as FAKE_ID_FIELD,
  LIST_NOTICES,
  MONDAY_TOKEN,
  type MondayWorld,
  mondayFake,
  mondayWorld,
} from './fakes/monday.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// biome-ignore lint/suspicious/noExplicitAny: an answer is looked into by hand in every test
type Output = Record<string, any>;

const operationOf = (key: string) => {
  const found = monday.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};

/** What the operation gives out for what the made-up vendor says. */
async function output(world: MondayWorld, operation: string, input: JsonObject): Promise<Output> {
  const op = operationOf(operation);
  const { body } = op.build({ host: MONDAY_HOST, settings: {} }, input);
  const reply = await world.answer(
    {
      method: 'POST',
      path: '/v2',
      url: '/v2',
      query: {},
      headers: {
        host: MONDAY_HOST,
        authorization: MONDAY_TOKEN,
        'api-version': MONDAY_VERSION,
        'content-type': 'application/json',
      },
      body: body as string,
    },
    new Set([MONDAY_TOKEN]),
  );
  if ('hang' in reply) throw new Error('no answer');
  const response: EgressResponse = {
    status: reply.status,
    headers: reply.headers ?? {},
    body: new TextEncoder().encode(String(reply.body)),
    ms: 1,
    address: '127.0.0.1',
    call: { method: 'POST', host: MONDAY_HOST, path: '/v2' },
  };
  const out = op.read(response) as Output;
  if (out.error !== undefined) throw new Error(`${operation}: ${out.error}`);
  return out;
}

function value<T>(outcome: Outcome<T>): T {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.value;
}

/** A board's id, or the two of a subitem object. */
async function fieldsOfObject(world: MondayWorld, object: string): Promise<Paged<SourceField>> {
  const [parent = '', child] = object.split('.');
  const input: JsonObject = child === undefined ? { board: parent } : { board: child, parent };
  const { board } = await output(world, 'import_fields', input);
  return value(boardFields(object, board));
}

const named = (fields: readonly SourceField[], column: string): SourceField => {
  const found = fields.find((f) => f.column === column);
  if (found === undefined) throw new Error(`no field ${column}`);
  return found;
};

interface Read {
  rows: Map<string, Record<string, string | null>>;
  notices: MondayNotice[];
}

/** One page of a board read with the saved fields, as cells by column name. */
async function readPage(
  world: MondayWorld,
  object: string,
  fields: readonly SourceField[],
): Promise<Read> {
  const out = await output(world, 'import_page', {
    board: object,
    limit: 500,
    columns: askedColumns(fields),
    ...(fields.some((f) => f.key === PARENT_FIELD) && { all_levels: true }),
  });
  const read = rowReader(object, fields, out.board.columns);
  const rows: Read['rows'] = new Map();
  const notices: MondayNotice[] = [];
  for (const item of out.rows as JsonObject[]) {
    const row = value(read(item));
    rows.set(
      String(item.id),
      Object.fromEntries(fields.map((f, i) => [f.column, row.cells[i] ?? null])),
    );
    notices.push(...row.notices);
  }
  return { rows, notices: sumNotices(notices) };
}

const fakeObject = (key: string) => {
  const found = mondayFake.objects.find((o) => o.key === key);
  if (found === undefined) throw new Error(`the fake has no ${key}`);
  return found;
};

const byText = (notices: readonly object[]) => notices.map((n) => JSON.stringify(n)).sort();

// ---------- hand-made boards and rows ----------

const column = (id: string, type: string, title = id, settings: Json = {}): JsonObject => ({
  id,
  type,
  title,
  archived: false,
  settings,
});
const boardOf = (columns: JsonObject[], more: JsonObject = {}): JsonObject => ({
  hierarchy_type: 'classic',
  groups: [{ id: 'topics', title: 'Open' }],
  columns,
  ...more,
});
const made = (columns: JsonObject[], more: JsonObject = {}, object = '7') =>
  value(boardFields(object, boardOf(columns, more)));

const item = (values: JsonObject[], more: JsonObject = {}): JsonObject => ({
  id: '11',
  name: 'Row',
  created_at: '2026-03-02T08:00:00Z',
  updated_at: '2026-03-02T09:00:00+00:00',
  group: { id: 'topics', title: 'Open' },
  parent_item: null,
  column_values: values,
  ...more,
});

/** The cells of a row for the columns only, ours left out. */
function cellsOf(
  columns: JsonObject[],
  values: JsonObject[],
  pageColumns: Json = [],
  object = '7',
) {
  const fields = made(columns).items.filter((f) => f.custom);
  const row = value(rowReader(object, fields, pageColumns)(item(values)));
  return { cells: row.cells, notices: sumNotices(row.notices), fields };
}
const codes = (notices: readonly MondayNotice[]) => notices.map((n) => [n.code, n.count]);

const rolled = (id: string, fn: string | null) => ({
  id,
  capabilities: { calculated: fn === null ? null : { function: fn } },
});

const person = (id: Json, kind = 'person') => ({ id, kind });

// ---------- the tests ----------

describe('fields', () => {
  it('gives every object of the made-up account its columns and notices', async () => {
    const world = mondayWorld();
    const notices: object[] = [];
    for (const object of mondayFake.objects) {
      const page = await fieldsOfObject(world, object.key);
      const joined = joinFields([page]);
      expect(joined.fields.map((f) => f.column)).toEqual(object.columns);
      expect(joined.fields).toEqual(page.items);
      expect(page.cursor).toBeNull();
      notices.push(...(page.notices ?? []));
    }
    expect(byText(notices)).toEqual(byText(LIST_NOTICES.fields));
  });

  it('gives ours their own keys, types, options and targets', async () => {
    const world = mondayWorld();
    const { items } = await fieldsOfObject(world, BOARDS.projects);
    expect(items.slice(0, 6).map((f) => [f.key, f.column, f.type, f.label])).toEqual([
      [ID_FIELD, 'id', 'text', 'Item ID'],
      ['item.name', 'name', 'text', 'Name'],
      ['item.created_at', 'created_at', 'dateTime', 'Created'],
      ['item.updated_at', 'updated_at', 'dateTime', 'Last updated'],
      ['item.group', 'group', 'choice', 'Group'],
      [PARENT_FIELD, 'parent_item', 'reference', 'Parent item'],
    ]);
    expect(ID_FIELD).toBe(FAKE_ID_FIELD);
    expect(named(items, 'parent_item').refersTo).toBe(BOARDS.projects);
    const every = (await fieldsOfObject(world, BOARDS.everyType)).items;
    expect(every.some((f) => f.key === PARENT_FIELD)).toBe(false);
    expect(named(every, 'Customer').refersTo).toBe(BOARDS.customers);
    expect(named(every, 'Companies').refersTo).toBeUndefined();
    expect(named(every, 'After').refersTo).toBe(BOARDS.everyType);
    expect(named(every, 'group').options).toEqual([
      { value: 'topics', label: 'Open' },
      { value: 'later', label: 'Later' },
    ]);
    const child = `${BOARDS.jobs}.${BOARDS.jobsChild}`;
    const tasks = (await fieldsOfObject(world, child)).items;
    expect(tasks.some((f) => f.key === 'item.group')).toBe(false);
    expect(named(tasks, 'parent_item').refersTo).toBe(BOARDS.jobs);
    expect(askedColumns(tasks)).toEqual(['status', 'date0']);
  });

  it('maps every column type of the table', () => {
    const types = [
      ['text', 'text'],
      ['long_text', 'longText'],
      ['numbers', 'number'],
      ['status', 'choice'],
      ['dropdown', 'multiChoice'],
      ['tags', 'multiChoice'],
      ['date', 'dateTime'],
      ['timeline', 'date', 'date'],
      ['week', 'date', 'date'],
      ['hour', 'text'],
      ['checkbox', 'boolean'],
      ['people', 'user'],
      ['team', 'text'],
      ['email', 'email', 'text'],
      ['phone', 'phone'],
      ['link', 'url', 'text'],
      ['location', 'text'],
      ['country', 'text'],
      ['rating', 'number'],
      ['vote', 'number'],
      ['color_picker', 'text'],
      ['world_clock', 'text'],
      ['time_tracking', 'number'],
      ['board_relation', 'reference'],
      ['dependency', 'reference'],
    ] as const;
    const { items, notices } = made(types.map(([type]) => column(type, type)));
    expect(notices).toBeUndefined();
    expect(items.filter((f) => f.custom).map((f) => [f.key, f.type])).toEqual(
      types.flatMap(([type, first, second]) => [
        [type, first],
        ...(second === undefined
          ? []
          : [[`${type}.${type === 'link' || type === 'email' ? 'text' : 'until'}`, second]]),
      ]),
    );
  });

  it('gives two untitled columns of an unknown type two notices with two names', () => {
    const { items, notices } = made([column('a', 'brand_new', ''), column('b', 'brand_new', '')]);
    const [a, b] = items.filter((f) => f.custom);
    expect(a?.column).not.toBe(b?.column);
    expect(a?.column).toBeTruthy();
    expect(notices).toEqual([
      { code: 'column_type_unknown', object: '7', column: a?.column, count: 1 },
      { code: 'column_type_unknown', object: '7', column: b?.column, count: 1 },
    ]);
    expect(joinFields([{ items, cursor: null }]).fields).toEqual(items);
  });

  it('cuts at the limit of fields, counted, with no notice for a field that is gone', () => {
    const many = Array.from({ length: 600 }, (_, i) => column(`c${i}`, 'mystery'));
    const { items, notices = [] } = made(many);
    expect(items).toHaveLength(SOURCE_LIMITS.fields);
    expect(notices.at(-1)).toEqual({ code: 'too_many_fields', object: '7', count: 105 });
    expect(notices.filter((n) => n.code === 'column_type_unknown')).toHaveLength(495);
  });

  it('refuses a board that is not one, and settings it cannot read are counted', () => {
    for (const board of [
      null,
      [],
      boardOf([], { columns: null }),
      boardOf([], { groups: 7 }),
      boardOf([column('a.b', 'text')]),
      boardOf([column('a', 'text'), column('a', 'text')]),
      boardOf([], { columns: Array(20_001).fill(null) }),
    ]) {
      expect(boardFields('7', board as Json)).toEqual({ ok: false, code: 'bad_answer' });
    }
    const deep = `${'['.repeat(50_000)}${']'.repeat(50_000)}`;
    const texts: Json[] = [
      deep,
      `{"labels":${deep}}`,
      '{"labels"',
      'null',
      '12',
      ' '.repeat(3_000_000),
      { labels: 5 },
      { labels: [null] },
      { labels: [{ id: 2 ** 60, label: 'x' }] },
      { labels: Array(20_001).fill(1) },
    ];
    for (const settings of texts) {
      const { items, notices } = made([column('s', 'status', 'S', settings)]);
      expect(named(items, 'S').options, String(settings).slice(0, 30)).toBeUndefined();
      expect(notices).toEqual([
        { code: 'settings_unreadable', object: '7', column: 'S', count: 1 },
      ]);
    }
    const links = made([column('l', 'board_relation', 'L', { boardIds: [2 ** 60] })]);
    expect(named(links.items, 'L').refersTo).toBeUndefined();
    expect(links.notices?.map((n) => n.code)).toEqual(['settings_unreadable']);
  });
});

describe('cells', () => {
  it('reads Every type and Projects as written out in the fake', async () => {
    for (const oldSettings of [false, true]) {
      const world = mondayWorld();
      world.switches.oldSettings = oldSettings;
      for (const object of [BOARDS.everyType, BOARDS.projects]) {
        const { items } = await fieldsOfObject(world, object);
        const { rows, notices } = await readPage(world, object, items);
        const expected = fakeObject(object).rows;
        expect(rows.size).toBe(expected.length);
        for (const { id, cells } of expected) expect(rows.get(id), id).toEqual(cells);
        const wanted = mondayFake.notices?.filter((n) => n.object === object) ?? [];
        expect(byText(notices)).toEqual(byText(wanted));
      }
    }
  });

  const uk = { labels: [{ id: 3, label: 'Three', index: 0 }] };
  const same = <T>(x: T) => x;
  /** Type, settings, the vendor's value when empty and when full, and the cells of each. */
  const TABLE: [string, Json, JsonObject, (string | null)[], JsonObject, (string | null)[]][] = [
    ['text', {}, { text: '' }, [null], { text: 'a|b' }, ['a|b']],
    ['long_text', {}, { text: null }, [null], { text: 'a\nb\u0000' }, ['a\nb']],
    ['numbers', {}, { text: '' }, [null], { text: '-12.50' }, ['-12.50']],
    ['status', uk, { index: null, label: null }, [null], { index: 3, label: 'x' }, ['Three']],
    ['dropdown', uk, { values: [] }, [null], { values: [{ id: '3', label: 'x' }] }, ['Three']],
    ['tags', {}, { tags: [] }, [null], { tags: [{ id: '1', name: 'a|b' }] }, ['a/b']],
    [
      'date',
      {},
      { date: '', time: '', value: null },
      [null],
      { date: '2026-01-02', time: '', value: '{"date":"2026-01-02","time":"03:04"}' },
      ['2026-01-02T03:04:00.000Z'],
    ],
    [
      'timeline',
      {},
      { from: null, to: null },
      [null, null],
      { from: '2026-01-02T00:00:00+05:00', to: '2026-02-03' },
      ['2026-01-02', '2026-02-03'],
    ],
    [
      'week',
      {},
      { start_date: null, end_date: null },
      [null, null],
      { start_date: '2026-03-16', end_date: '2026-03-22' },
      ['2026-03-16', '2026-03-22'],
    ],
    ['hour', {}, { hour: null, minute: null }, [null], { hour: 0, minute: 5 }, ['00:05']],
    ['checkbox', {}, { checked: null }, ['false'], { checked: true }, ['true']],
    [
      'people',
      {},
      { persons_and_teams: null },
      [null],
      { persons_and_teams: [person('5'), person(6)] },
      ['5|6'],
    ],
    ['person', {}, { text: null }, [null], { text: 'Ada' }, ['Ada']],
    ['team', {}, { text: null }, [null], { text: 'Night' }, ['Night']],
    ['item_assignees', {}, { text: null }, [null], { text: 'Ada' }, ['Ada']],
    [
      'email',
      {},
      { email: null, label: null },
      [null, null],
      { email: 'a@example.com', label: 'Ann' },
      ['a@example.com', 'Ann'],
    ],
    [
      'phone',
      {},
      { phone: null, country_short_name: null },
      [null],
      { phone: '0701740605', country_short_name: 'SE' },
      ['+46701740605'],
    ],
    [
      'link',
      {},
      { url: null, url_text: '' },
      [null, null],
      { url: 'https://example.com', url_text: 'https://example.com' },
      ['https://example.com', null],
    ],
    ['location', {}, { address: null }, [null], { address: 'Main 1' }, ['Main 1']],
    ['country', {}, { country_value: null }, [null], { country_value: { code: 'SE' } }, ['SE']],
    ['rating', {}, { rating: null }, [null], { rating: 4 }, ['4']],
    ['vote', {}, { vote_count: 0 }, ['0'], { vote_count: 12 }, ['12']],
    ['color_picker', {}, { text: null }, [null], { text: '#fff' }, ['#fff']],
    ['world_clock', {}, { text: '' }, [null], { text: 'Europe/Oslo' }, ['Europe/Oslo']],
    ['time_tracking', {}, { duration: 0 }, ['0'], { duration: 5_430 }, ['90.5']],
    [
      'board_relation',
      {},
      { linked_item_ids: [] },
      [null],
      { linked_item_ids: ['1', '2'] },
      ['1|2'],
    ],
    ['dependency', {}, { dependency_ids: [] }, [null], { dependency_ids: ['3'] }, ['3']],
    ['integration', {}, { text: '' }, [null], { text: 'T-1' }, ['T-1']],
    ['group', {}, { text: '' }, [null], { text: 'G' }, ['G']],
    ['unsupported', {}, { text: null }, [null], { text: 'u' }, ['u']],
    ['never_heard_of', {}, { text: null }, [null], { text: 'n' }, ['n']],
  ];

  it.each(TABLE)('%s, empty and full', (type, settings, empty, none, full, cells) => {
    for (const [value, expected] of [
      [empty, none],
      [full, cells],
    ] as const) {
      const got = cellsOf([column('c', type, 'C', settings)], [{ ...same(value), id: 'c', type }]);
      expect(got.cells).toEqual(expected);
      expect(got.notices).toEqual([]);
    }
    // A row without the column is an empty cell, and nothing is said.
    const absent = cellsOf([column('c', type, 'C', settings)], []);
    expect(absent.cells.every((c) => c === null)).toBe(true);
    expect(absent.notices).toEqual([]);
  });

  it('counts a typed member that is not there, once for each cell it empties', () => {
    const typed = TABLE.filter(([, , empty]) => !('text' in empty));
    for (const [type, settings] of typed) {
      const got = cellsOf([column('c', type, 'C', settings)], [{ id: 'c', type, text: 'x' }]);
      expect(
        got.cells.every((c) => c === null),
        type,
      ).toBe(true);
      expect(
        got.notices.map((n) => n.code),
        type,
      ).toEqual(got.cells.map(() => 'cell_unreadable'));
    }
  });

  it('gives a telephone number the code of its country only where one reading is right', () => {
    for (const [phone, country, cell] of [
      ['0701740605', 'SE', '+46701740605'],
      ['46701740605', 'SE', '+46701740605'],
      // With a + in front it would be a Belgian number, but the country is given.
      ['3235550123', 'US', '+13235550123'],
      ['12025550123', 'US', '+12025550123'],
      // +49 151 12345678, or 04915 112345678 without its 0.
      ['4915112345678', 'DE', '4915112345678'],
      ['015112345678', 'DE', '+4915112345678'],
      ['5551234567', 'US', '5551234567'],
      ['0701740605', '', '0701740605'],
      ['0701740605 / 0701740606', 'SE', '0701740605 / 0701740606'],
    ]) {
      const got = cellsOf(
        [column('c', 'phone', 'C')],
        [{ id: 'c', type: 'phone', phone: phone as string, country_short_name: country as string }],
      );
      expect([got.cells, got.notices], phone).toEqual([[cell], []]);
    }
  });

  it('counts a cell once when it cannot be read after a part of it was', () => {
    const drop = cellsOf(
      [column('c', 'dropdown', 'C', uk)],
      [{ id: 'c', type: 'dropdown', values: [{ id: '9', label: 'New' }, null] }],
    );
    expect([drop.cells, codes(drop.notices)]).toEqual([[null], [['cell_unreadable', 1]]]);
    const people = cellsOf(
      [column('p', 'people', 'P')],
      [{ id: 'p', type: 'people', persons_and_teams: [person('5', 'team'), null] }],
    );
    expect([people.cells, codes(people.notices)]).toEqual([[null], [['cell_unreadable', 1]]]);
  });

  it('keeps the saved label after a rename, and counts an option added since', async () => {
    const world = mondayWorld();
    const { items } = await fieldsOfObject(world, BOARDS.everyType);
    world.setLabel(BOARDS.everyType, 'status', { id: 7, label: 'Renamed', order: 1 });
    world.setLabel(BOARDS.everyType, 'status', { id: 9, label: 'New|one', order: 4 });
    world.setLabel(BOARDS.everyType, 'dropdown', { id: 8, label: 'Added', order: 3 });
    world.setLabel(BOARDS.everyType, 'dropdown', { id: 2, label: 'Build', order: 1, off: true });
    world.setGroup(BOARDS.everyType, 'later', 'Much later');
    world.editRow('8200000002', { cells: { status: 9, dropdown: [8, 8] } });
    const { rows, notices } = await readPage(world, BOARDS.everyType, items);
    expect(rows.get('8200000001')).toMatchObject({
      Stage: 'Won',
      Services: 'Build/fit|Design',
      group: 'Open',
    });
    expect(rows.get('8200000002')).toMatchObject({ Stage: 'New/one', Services: 'Added|Added' });
    expect(rows.get('8200000003')).toMatchObject({ Services: 'Old service', group: 'Later' });
    expect(notices.filter((n) => n.code === 'option_unknown')).toEqual([
      { code: 'option_unknown', object: BOARDS.everyType, column: 'Stage', count: 1 },
      { code: 'option_unknown', object: BOARDS.everyType, column: 'Services', count: 1 },
    ]);
  });

  it('leaves an option without a name empty, and takes the row label of a group not saved', () => {
    const settings = { labels: [{ id: 5, label: '', index: 0 }] };
    const status = { id: 'c', type: 'status', index: 5, label: null };
    const named = cellsOf([column('c', 'status', 'C', settings)], [status]);
    expect([named.cells, named.notices]).toEqual([[null], []]);
    const { items } = made([]);
    const read = rowReader('7', items, []);
    const row = value(read(item([], { group: { id: 'new', title: 'Fresh|one' } })));
    expect(row.cells[4]).toBe('Fresh/one');
    expect(codes(row.notices)).toEqual([['option_unknown', 1]]);
  });

  it('counts a time of the item that cannot be read, and refuses what cannot be believed', () => {
    const read = rowReader('7', made([]).items, []);
    const row = value(read(item([], { created_at: 'yesterday', updated_at: null, name: null })));
    expect(row.cells).toEqual(['11', null, null, null, 'Open']);
    expect(codes(row.notices)).toEqual([['cell_unreadable', 1]]);
    for (const wrong of [
      null,
      7,
      item([], { id: null }),
      item([], { id: 2 ** 60 }),
      item([], { column_values: null }),
      item([null as unknown as JsonObject]),
      item([{ text: 'x' }]),
    ]) {
      expect(read(wrong as Json)).toEqual({ ok: false, code: 'bad_answer' });
    }
  });
});

describe('calculated', () => {
  const settings = { labels: [{ id: 7, label: 'Won', index: 0 }] };
  const columns = [
    column('s', 'status', 'S', settings),
    column('n', 'numbers', 'N'),
    column('d', 'date', 'D'),
    column('t', 'timeline', 'T'),
  ];
  const page = [
    rolled('s', 'COUNT_KEYS'),
    rolled('n', 'SUM'),
    rolled('d', 'MAX'),
    rolled('t', 'MIN'),
  ];
  const values = (leaf: boolean, battery: Json = [{ key: '7', count: 1 }]): JsonObject[] => [
    { id: 's', type: 'status', is_leaf: leaf, text: null, battery_value: battery },
    { id: 'n', type: 'numbers', is_leaf: leaf, text: '5' },
    { id: 'd', type: 'date', is_leaf: leaf, date: '2026-01-01', value: '{"date":"2026-01-01"}' },
    { id: 't', type: 'timeline', is_leaf: leaf, from: '2026-01-01', to: '2026-01-02' },
  ];

  it('keeps every value of a leaf and empties and counts every cell of a parent', () => {
    const leaf = cellsOf(columns, values(true), page);
    expect(leaf.cells).toEqual(['Won', '5', '2026-01-01', '2026-01-01', '2026-01-02']);
    expect(leaf.notices).toEqual([]);
    const parent = cellsOf(columns, values(false), page);
    expect(parent.cells).toEqual([null, null, null, null, null]);
    expect(parent.notices.map((n) => [n.code, n.column, n.count])).toEqual(
      ['S', 'N', 'D', 'T'].map((name) => ['cells_calculated', name, 1]),
    );
  });

  it('takes NONE and null for no calculation: the value is the item’s own', () => {
    for (const fn of ['NONE', null]) {
      const own = cellsOf([column('n', 'numbers', 'N')], values(false), [rolled('n', fn)]);
      expect([own.cells, own.notices]).toEqual([['5'], []]);
    }
    const summed = cellsOf([column('n', 'numbers', 'N')], values(false), [rolled('n', 'SUM')]);
    expect([summed.cells, codes(summed.notices)]).toEqual([[null], [['cells_calculated', 1]]]);
  });

  it('reads the battery of a leaf: none is empty, several or no option is unreadable', () => {
    const of = (battery: Json) =>
      cellsOf([column('s', 'status', 'S', settings)], values(true, battery), page);
    expect([of([]).cells, of([]).notices]).toEqual([[null], []]);
    for (const battery of [
      [{ key: '7' }, { key: '7' }],
      [{ key: '8' }],
      [{ key: 'constructor' }],
      [null],
      null,
    ]) {
      const got = of(battery);
      expect([got.cells, codes(got.notices)]).toEqual([[null], [['cell_unreadable', 1]]]);
    }
  });

  it('believes no row of a page that does not say what is calculated', () => {
    const fields = made(columns).items;
    for (const unsaid of [undefined, null, {}, Array(20_001).fill({ id: 'x' })] as Json[]) {
      expect(rowReader('7', fields, unsaid)(item(values(false)))).toEqual({
        ok: false,
        code: 'bad_answer',
      });
    }
  });

  it('keeps the status, number and date of a classic parent with subitems', async () => {
    const world = mondayWorld();
    const { items } = await fieldsOfObject(world, BOARDS.jobs);
    const { rows, notices } = await readPage(world, BOARDS.jobs, items);
    expect(rows.get('8600000001')).toMatchObject({ Stage: 'Won', Hours: '0' });
    expect(notices).toEqual([]);
    const dated = cellsOf(columns.slice(2, 3), values(false), [{ id: 'd' }]);
    expect(dated.cells).toEqual(['2026-01-01']);
  });
});

describe('links', () => {
  it('gives the ids of two boards, never the shown names, with no target and one notice', () => {
    const settings = { boardIds: [1, 2] };
    const columns = [column('l', 'board_relation', 'L', settings)];
    const fields = made(columns);
    expect(named(fields.items, 'L').refersTo).toBeUndefined();
    expect(fields.notices).toEqual([
      { code: 'links_to_several_boards', object: '7', column: 'L', count: 2 },
    ]);
    const got = cellsOf(columns, [
      {
        id: 'l',
        type: 'board_relation',
        text: null,
        display_value: 'A, B',
        linked_item_ids: ['10', 20],
      },
    ]);
    expect([got.cells, got.notices]).toEqual([['10|20'], []]);
    const old = made([column('l', 'dependency', 'L', '{"boardIds":[9]}')]);
    expect(named(old.items, 'L').refersTo).toBe('9');
  });

  it('counts a list that is not there and refuses an id no number holds', () => {
    const columns = [column('l', 'board_relation', 'L')];
    const of = (ids: Json) =>
      cellsOf(columns, [{ id: 'l', type: 'board_relation', text: null, linked_item_ids: ids }]);
    for (const ids of [null, '1', [{}], ['1', '']]) {
      expect(codes(of(ids).notices), JSON.stringify(ids)).toEqual([['cell_unreadable', 1]]);
    }
    expect(() => of([2 ** 60])).toThrow('bad_answer');
  });
});

describe('dates', () => {
  const date = (entry: JsonObject) =>
    cellsOf([column('d', 'date', 'D')], [{ id: 'd', type: 'date', ...entry }]);

  it('gives one cell for one moment in every zone, and keeps a plain day', async () => {
    for (const zoneMinutes of [780, -600, 0]) {
      const world = mondayWorld();
      world.switches.zoneMinutes = zoneMinutes;
      const { items } = await fieldsOfObject(world, BOARDS.everyType);
      const { rows } = await readPage(world, BOARDS.everyType, items);
      expect(rows.get('8200000001')?.Due).toBe('2026-06-15T09:00:00.000Z');
      expect(rows.get('8200000003')?.Due).toBe('2026-06-15T22:30:00.000Z');
      expect(rows.get('8200000004')?.Due).toBe('2026-06-15');
    }
  });

  it('empties and counts a date that cannot be read, never guessing', () => {
    const shown = { date: '2026-06-16', time: '10:30' };
    const bad: (JsonObject | { value: Json })[] = [
      { value: null },
      { value: '{"date":' },
      { value: '7' },
      { value: 7 },
      { value: '{"date":"2026-02-30"}' },
      { value: '{"date":"2026-06-15T10:00:00"}' },
      { value: '{"date":"2026-06-15","time":"25:00:00"}' },
      { value: '{"date":"2026-06-15","time":900}' },
      { value: '{}' },
      { value: ' '.repeat(10_001) },
      {},
    ];
    for (const one of bad) {
      const got = date({ ...shown, ...one });
      expect([got.cells, codes(got.notices)], JSON.stringify(one).slice(0, 60)).toEqual([
        [null],
        [['cell_unreadable', 1]],
      ]);
    }
    const object = date({ ...shown, value: { date: '2026-06-15', time: null } });
    expect(object.cells).toEqual(['2026-06-15']);
    const range = cellsOf(
      [column('t', 'timeline', 'T')],
      [{ id: 't', type: 'timeline', from: '2026-01-01', to: 'soon' }],
    );
    expect(range.cells).toEqual(['2026-01-01', null]);
    expect(range.notices.map((n) => [n.column, n.count])).toEqual([['T_until', 1]]);
  });
});

describe('people', () => {
  const columns = [column('p', 'people', 'P')];
  const of = (all: Json) => cellsOf(columns, [{ id: 'p', type: 'people', persons_and_teams: all }]);

  it('keeps every person and counts teams and agents', () => {
    const got = of([person('5'), person('5', 'team'), person('61', 'agent'), person('7')]);
    expect(got.cells).toEqual(['5|7']);
    expect(codes(got.notices)).toEqual([['teams_left_out', 2]]);
    const only = of([person('5', 'team')]);
    expect([only.cells, codes(only.notices)]).toEqual([[null], [['teams_left_out', 1]]]);
    expect(codes(of([null]).notices)).toEqual([['cell_unreadable', 1]]);
    expect(() => of([person(2 ** 53 + 2)])).toThrow('bad_answer');
  });
});

describe('numbers', () => {
  it('takes the decimal text as it is, never the float', () => {
    const table: [string, string | null, number][] = [
      ['12345678901234567890', '12345678901234567890', 0],
      ['0.1', '0.1', 0],
      ['1234567.89', '1234567.89', 0],
      ['0', '0', 0],
      ['-.5', '-.5', 0],
      ['', null, 0],
      ['1,5', null, 1],
      ['1e+21', null, 1],
      ['$5', null, 1],
      ['NaN', null, 1],
    ];
    for (const [text, cell, unreadable] of table) {
      const got = cellsOf(
        [column('n', 'numbers', 'N')],
        [{ id: 'n', type: 'numbers', text, number: 1, symbol: '$' }],
      );
      expect([got.cells, got.notices.length], text).toEqual([[cell], unreadable]);
    }
  });

  it('gives a unit as one notice and never a currency', () => {
    const units: JsonObject[] = [
      { symbol: '$' },
      { symbol: 'kr' },
      { symbol: 'custom', custom_unit: 'm' },
    ];
    for (const unit of units) {
      const { items, notices } = made([column('n', 'numbers', 'N', { unit })]);
      expect(items.some((f) => f.type === 'money' || f.type === 'currency')).toBe(false);
      expect(notices).toEqual([{ code: 'number_unit', object: '7', column: 'N', count: 1 }]);
    }
    expect(made([column('n', 'numbers', 'N', { unit: { symbol: '' } })]).notices).toBeUndefined();
  });

  it('refuses ids no double holds, as numbers', () => {
    expect([idText(2 ** 53 - 1), idText(2 ** 53), idText(-1), idText(1.5), idText('')]).toEqual([
      '9007199254740991',
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('odd names', () => {
  it('lets no column hide one of ours, nor the other way round', () => {
    const columns = ['name_', 'id', 'group', 'parent_id', 'updated_at', 'parent_item'].map((id) =>
      column(id, 'text', id),
    );
    columns.push(column('g2', 'text', 'Group'), column('n2', 'text', 'Name'));
    const { items } = made([column('name', 'name', 'Name'), ...columns]);
    expect(new Set(items.map((f) => f.key)).size).toBe(items.length);
    expect(items).toHaveLength(5 + columns.length);
    expect(new Set(items.map((f) => f.column)).size).toBe(items.length);
    const values = columns.map((c) => ({ id: c.id as string, type: 'text', text: `v ${c.id}` }));
    const row = value(rowReader('7', items, [])(item(values)));
    expect(row.cells.slice(0, 5)).toEqual([
      '11',
      'Row',
      '2026-03-02T08:00:00.000Z',
      '2026-03-02T09:00:00.000Z',
      'Open',
    ]);
    expect(row.cells.slice(5)).toEqual(columns.map((c) => `v ${c.id}`));
  });

  it('reads both fields of a column whose id is the first half of our keys', () => {
    const got = cellsOf(
      [column('item', 'link', 'Site')],
      [{ id: 'item', type: 'link', url: 'https://example.com', url_text: 'Shop' }],
    );
    expect(got.fields.map((f) => f.key)).toEqual(['item', 'item.text']);
    expect([got.cells, got.notices]).toEqual([['https://example.com', 'Shop'], []]);
    const range = cellsOf(
      [column('item', 'timeline', 'When')],
      [{ id: 'item', type: 'timeline', from: '2026-01-01', to: '2026-01-02' }],
    );
    expect([range.cells, range.notices]).toEqual([['2026-01-01', '2026-01-02'], []]);
  });

  it('treats the names of the prototype as names like any other', () => {
    const names = ['constructor', 'toString', '__proto__', 'hasOwnProperty'];
    const columns = names.map((id) =>
      column(id, 'status', id, JSON.stringify({ labels: { '7': 'Seven' } })),
    );
    const groups = names.map((id) => ({ id, title: `G ${id}` }));
    const { items } = made(columns, { groups });
    const read = rowReader('7', items, [rolled('nothing', 'SUM')]);
    const empty = value(read(item([], { group: { id: 'valueOf', title: '' } })));
    expect(empty.cells.slice(4)).toEqual([null, null, null, null, null]);
    expect(empty.notices).toEqual([]);
    const full = value(
      read(
        item(
          names.map((id) => ({ id, type: 'status', index: 7, label: 'x' })),
          { group: { id: '__proto__', title: 'x' } },
        ),
      ),
    );
    expect(full.cells.slice(4)).toEqual(['G __proto__', 'Seven', 'Seven', 'Seven', 'Seven']);
    const rolledUp = cellsOf(
      [column('s', 'status', 'S')],
      [{ id: 's', type: 'status', is_leaf: true, battery_value: [{ key: 'toString' }] }],
      [rolled('s', 'SUM')],
    );
    expect(rolledUp.cells).toEqual([null]);
  });
});

describe('sizes', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => String(1_000_000_000 + i));

  it('ends a long list after a whole id and counts the rest', () => {
    const all = ids(12_000);
    const got = cellsOf(
      [column('l', 'board_relation', 'L')],
      [{ id: 'l', type: 'board_relation', linked_item_ids: all }],
    );
    const kept = (got.cells[0] as string).split('|');
    expect((got.cells[0] as string).length).toBeLessThanOrEqual(SOURCE_LIMITS.cellChars);
    expect(kept).toEqual(all.slice(0, kept.length));
    expect(codes(got.notices)).toEqual([['ids_cut', all.length - kept.length]]);
    const people = cellsOf(
      [column('p', 'people', 'P')],
      [{ id: 'p', type: 'people', persons_and_teams: all.map((id) => person(id)) }],
    );
    expect(codes(people.notices)).toEqual([['ids_cut', 12_000 - kept.length]]);
    const tags = cellsOf(
      [column('t', 'tags', 'T')],
      [{ id: 't', type: 'tags', tags: all.map((id) => ({ id, name: id })) }],
    );
    expect(codes(tags.notices)).toEqual([['ids_cut', 12_000 - kept.length]]);
    expect((tags.cells[0] as string).split('|')).toEqual(kept);
  });

  it('does not look at the links that no longer fit, nor at members of a list too long', () => {
    let looks = 0;
    const counted = <T extends object>(list: T): T =>
      new Proxy(list, {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) looks++;
          return Reflect.get(target, key, receiver);
        },
      });
    cellsOf(
      [column('l', 'board_relation', 'L')],
      [{ id: 'l', type: 'board_relation', linked_item_ids: counted(ids(100_000)) }],
    );
    expect(looks).toBeLessThan(10_000);
    looks = 0;
    const read = rowReader('7', made([]).items, []);
    expect(read(item(counted(Array(100_000).fill({ id: 'a' }))))).toMatchObject({ ok: false });
    expect(boardFields('7', boardOf([], { columns: counted(Array(1_000_000).fill(1)) })).ok).toBe(
      false,
    );
    made([], { groups: counted(Array(1_000_000).fill(1)) });
    made([column('s', 'status', 'S', { labels: counted(Array(1_000_000).fill(1)) })]);
    expect(looks).toBe(0);
  });

  it('looks at each value and each option a fixed number of times, not once for each field', () => {
    let looks = 0;
    const columns = Array.from({ length: 495 }, (_, i) => column(`c${i}`, 'text'));
    const { items } = made(columns);
    const values = columns.map((c) => ({
      type: 'text',
      text: 'x',
      get id() {
        looks++;
        return c.id as string;
      },
    }));
    const read = rowReader('7', items, []);
    for (let row = 0; row < 10; row++) value(read(item(values)));
    expect(looks).toBe(10 * values.length);
  });

  it('is too large when the cells of one page hold too many characters', () => {
    const long = 'x'.repeat(50_000);
    const settings = { labels: [{ id: 1, label: long, index: 0 }] };
    const fields = made([column('s', 'status', 'S', settings)]).items;
    const read = rowReader('7', fields, []);
    const row = item([{ id: 's', type: 'status', index: 1, label: long }]);
    let taken = 0;
    let last = read(row);
    while (last.ok && taken < 2_000) {
      taken++;
      last = read(row);
    }
    expect(last).toEqual({ ok: false, code: 'too_large' });
    expect(taken).toBeGreaterThan(1_000);
    expect(taken).toBeLessThan(1_300);
    // A new page counts anew.
    expect(rowReader('7', fields, [])(row).ok).toBe(true);
  });
});

describe('options', () => {
  const shuffled = [
    { id: 7, label: 'Won', index: 1 },
    { id: 1, label: 'Lost|gone', index: 0 },
    { id: 0, label: 'Asked', index: 2 },
  ];
  const wanted = [
    { value: '1', label: 'Lost/gone' },
    { value: '7', label: 'Won' },
    { value: '0', label: 'Asked' },
  ];
  const optionsOf = (type: string, settings: Json) =>
    named(made([column('c', type, 'C', settings)]).items, 'C').options;

  it('takes the label id, orders by the settings index, and reads both forms', () => {
    expect(optionsOf('status', { labels: shuffled })).toEqual(wanted);
    expect(optionsOf('status', JSON.stringify({ labels: shuffled }))).toEqual(wanted);
    expect(optionsOf('status', '{"labels":{"7":"Won","1":"Lost|gone","0":"Asked"}}')).toEqual([
      { value: '0', label: 'Asked' },
      { value: '1', label: 'Lost/gone' },
      { value: '7', label: 'Won' },
    ]);
    const drop = [
      { value: '2', label: 'B' },
      { value: '1', label: 'A' },
    ];
    expect(
      optionsOf('dropdown', {
        labels: [
          { id: 2, label: 'B', is_deactivated: true },
          { id: 1, label: 'A' },
          { id: 1, label: 'twice' },
        ],
      }),
    ).toEqual(drop);
    expect(optionsOf('dropdown', '{"labels":[{"id":2,"name":"B"},{"id":1,"name":"A"}]}')).toEqual(
      drop,
    );
    expect(optionsOf('status', {})).toEqual([]);
  });

  it('has one literal list of codes, and every code given is in it', () => {
    expect(NOTICE_CODES).toHaveLength(21);
    expect(new Set(NOTICE_CODES).size).toBe(21);
    for (const notice of [...LIST_NOTICES.fields, ...(mondayFake.notices ?? [])]) {
      expect(NOTICE_CODES).toContain(notice.code);
    }
  });

  it('gives each code of fields and cells with the members of the table', () => {
    const columns = [
      column('f', 'formula', 'F'),
      column('u', 'last_updated', 'U'),
      column('d', 'doc', 'D'),
      column('x', 'brand_new', 'X'),
      column('l', 'board_relation', 'L', { boardIds: [1, 2] }),
      column('n', 'numbers', 'N', { unit: { symbol: '$' } }),
      column('s', 'status', 'S', 'no JSON'),
      column('p', 'people', 'P'),
      column('t', 'tags', 'T'),
      ...Array.from({ length: 500 }, (_, i) => column(`c${i}`, 'text')),
    ];
    const { items, notices: ofFields = [] } = made(columns);
    const row = value(
      rowReader('7', items, [rolled('x', 'SUM')])(
        item([
          { id: 'x', type: 'brand_new', is_leaf: false, text: '5' },
          { id: 'n', type: 'numbers', text: 'five' },
          { id: 's', type: 'status', index: 1, label: 'Own' },
          { id: 'p', type: 'people', persons_and_teams: [person('5', 'team')] },
          { id: 't', type: 'tags', tags: [{ name: 'x'.repeat(SOURCE_LIMITS.cellChars + 1) }] },
        ]),
      ),
    );
    const members = (notices: readonly SourceNotice[]) =>
      notices.map((n) => [n.code, n.object, n.column, n.count]);
    expect(members(ofFields)).toEqual([
      ['columns_calculated', '7', undefined, 1],
      ['columns_held_elsewhere', '7', undefined, 1],
      ['columns_with_files', '7', undefined, 1],
      ['column_type_unknown', '7', 'X', 1],
      ['links_to_several_boards', '7', 'L', 2],
      ['number_unit', '7', 'N', 1],
      ['settings_unreadable', '7', 'S', 1],
      ['too_many_fields', '7', undefined, 11],
    ]);
    expect(members(row.notices)).toEqual([
      ['cells_calculated', '7', 'X', 1],
      ['cell_unreadable', '7', 'N', 1],
      ['option_unknown', '7', 'S', 1],
      ['teams_left_out', '7', 'P', 1],
      ['ids_cut', '7', 'T', 1],
    ]);
  });
});
