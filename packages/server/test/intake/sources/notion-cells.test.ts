// The columns and cells of the source `notion`. The expected values are written out by hand.
import { describe, expect, it } from 'vitest';
import type { SourceNotice } from '../../../src/intake/sources/define.ts';
import {
  fieldsOf,
  fill,
  isFieldKey,
  type NotionResult,
  type NotionRow,
  NotionShapeError,
  OWN_FIELDS,
  propertiesOf,
  rowOf,
  sumNotices,
} from '../../../src/intake/sources/notion-cells.ts';

type Json = Record<string, unknown>;

const UUID_A = '11111111-2222-4333-a444-555555555555';
const UUID_B = 'aaaaaaaa-bbbb-4ccc-addd-eeeeeeeeeeee';
const CREATED = '2026-03-02T08:00:00.000Z';
const EDITED = '2026-03-03T09:30:00.000Z';

/** A schema from `[name, id, type, config?]`. */
function schema(...columns: [string, string, string, Json?][]): Json {
  const properties: Json = {};
  for (const [name, id, type, config] of columns) {
    Object.defineProperty(properties, name, {
      value: { id, name, type, [type]: config ?? {} },
      enumerable: true,
    });
  }
  return properties;
}

const pageOf = (properties: Json, more: Json = {}): Json => ({
  object: 'page',
  id: UUID_A,
  created_time: CREATED,
  last_edited_time: EDITED,
  in_trash: false,
  is_archived: false,
  url: 'https://app.notion.com/p/x',
  properties,
  ...more,
});

const asRow = (result: NotionResult): NotionRow => {
  if (result.kind !== 'row') throw new Error(`not a row: ${result.kind}`);
  return result;
};

const OWN = OWN_FIELDS.length;

/** Reads one value of one column of `type`: the cells after our own, and the notices. */
function read(type: string, value: unknown, config?: Json, columnType = type) {
  const { fields } = fieldsOf(schema(['C', 'c', columnType, config]));
  const property: Json = { id: 'c', type };
  if (value !== undefined) property[type] = value;
  const row = asRow(rowOf([pageOf({ C: property })], fields));
  return { cells: row.cells.slice(OWN), notices: row.notices, row, fields };
}

const notRead = (code = 'value_not_read', column = 'C'): SourceNotice[] => [
  { code, column, count: 1 },
];
const text = (...pieces: string[]) => pieces.map((p) => ({ type: 'text', plain_text: p }));
const user = (id: string, object = 'user') => ({ object, id });
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-a000-${String(i).padStart(12, '0')}`,
  }));
const joinedIds = (n: number) =>
  ids(n)
    .map((one) => one.id)
    .join('|');

describe('property ids', () => {
  it('leaves out and counts an id that cannot be used, and keeps the others', () => {
    const made = fieldsOf(
      schema(
        ['a', '%2e%2e', 'url'],
        ['b', 'x'.repeat(10_000), 'url'],
        ['c', '%3AUP%3C', 'url'],
        ['d', 'f%5C%5C%3Ap', 'url'],
        ['e', 'a!b', 'url'],
      ),
    );
    expect(made.fields.slice(OWN).map((f) => f.key)).toEqual(['%3AUP%3C', 'f%5C%5C%3Ap', 'a!b']);
    expect(made.notices).toEqual([{ code: 'column_not_readable', count: 2 }]);
  });

  it('counts an id used twice and keeps the first', () => {
    const made = fieldsOf(schema(['a', 'same', 'url'], ['b', 'same', 'email']));
    expect(made.fields.slice(OWN).map((f) => f.label)).toEqual(['a']);
    expect(made.notices).toEqual([{ code: 'column_not_readable', count: 1 }]);
  });

  it('takes `page` as any other id, although our own keys start with it', () => {
    const made = fieldsOf(schema(['Due', 'page', 'date']));
    expect(propertiesOf(made.fields)).toEqual(['page']);
    const date = { start: '2026-01-01', end: '2026-01-02' };
    const due = asRow(rowOf([pageOf({ Due: { id: 'page', type: 'date', date } })], made.fields));
    expect(due.cells.slice(OWN)).toEqual(['2026-01-01', '2026-01-02']);
    expect(due.notices).toEqual([]);
    const money = fieldsOf(schema(['Sum', 'page', 'number', { format: 'euro' }]));
    const sum = { id: 'page', type: 'number', number: 5 };
    const row = asRow(rowOf([pageOf({ Sum: sum })], money.fields));
    expect(row.cells.slice(OWN)).toEqual(['5', 'EUR']);
    expect(row.notices).toEqual([]);
  });

  it('gives of 300 long ids only the fields that can be asked for', () => {
    const columns = Array.from({ length: 300 }, (_, i): [string, string, string] => [
      `n${i}`,
      String(i).padStart(60, 'i'),
      'url',
    ]);
    const made = fieldsOf(schema(...columns));
    const kept = made.fields.length - OWN;
    expect(kept).toBeLessThan(300);
    expect(made.notices).toEqual([{ code: 'too_many_columns', count: 300 - kept }]);
    const asked = propertiesOf(made.fields);
    expect(asked).toHaveLength(kept);
  });
});

describe('own columns', () => {
  it('stand first, in this order, with the types of the brief', () => {
    expect(OWN_FIELDS.map((f) => [f.key, f.column, f.type, f.custom])).toEqual([
      ['page:id', 'id', 'text', false],
      ['page:created_time', 'created_time', 'dateTime', false],
      ['page:last_edited_time', 'last_edited_time', 'dateTime', false],
      ['page:is_archived', 'is_archived', 'boolean', false],
      ['page:url', 'url', 'url', false],
    ]);
    expect(fieldsOf({}).fields).toEqual(OWN_FIELDS);
    expect(propertiesOf(OWN_FIELDS)).toEqual([]);
  });

  it('are filled from the page', () => {
    const row = asRow(rowOf([pageOf({}, { is_archived: true })], OWN_FIELDS));
    expect(row.cells).toEqual([UUID_A, CREATED, EDITED, 'true', 'https://app.notion.com/p/x']);
    expect(row).toMatchObject({ id: UUID_A, created: CREATED, changedAt: EDITED, notices: [] });
  });

  it('are empty for null and counted when they are odd', () => {
    const empty = asRow(rowOf([pageOf({}, { is_archived: null, url: null })], OWN_FIELDS));
    expect(empty.cells.slice(3)).toEqual([null, null]);
    expect(empty.notices).toEqual([]);
    const strange = asRow(rowOf([pageOf({}, { is_archived: 'no', url: 7 })], OWN_FIELDS));
    expect(strange.cells.slice(3)).toEqual([null, null]);
    expect(strange.notices.map((n) => n.column)).toEqual(['is_archived', 'url']);
  });
});

describe('fields', () => {
  it('keep the order of the answer with relations last, and make second columns', () => {
    const made = fieldsOf(
      schema(
        ['Rel', 'r', 'relation', { data_source_id: UUID_B.replaceAll('-', '') }],
        ['Due', 'd', 'date'],
        ['Sum', 'n', 'number', { format: 'euro' }],
        ['Press', 'p', 'button'],
        ['', 'e', 'email'],
      ),
    );
    expect(made.fields.slice(OWN).map((f) => [f.key, f.column, f.type])).toEqual([
      ['d', 'Due', 'dateTime'],
      ['d:end', 'Due (end)', 'dateTime'],
      ['n', 'Sum', 'money'],
      ['n:currency.EUR', 'Sum (currency)', 'currency'],
      ['e', 'e', 'email'],
      ['r', 'Rel', 'reference'],
    ]);
    expect(made.fields.slice(OWN).every((f) => f.custom)).toBe(true);
    expect(made.relations).toEqual([{ key: 'r', target: UUID_B }]);
    expect(made.notices).toEqual([]);
    expect(propertiesOf(made.fields)).toEqual(['d', 'n', 'e', 'r']);
  });

  it('counts computed columns and takes options by id', () => {
    const made = fieldsOf(
      schema(
        ['F', 'f', 'formula'],
        ['R', 'r', 'rollup'],
        [
          'S',
          's',
          'select',
          { options: [{ id: 'k', name: 'a|b' }, { name: 'no id' }, { id: '' }] },
        ],
        ['U', 'u', 'something_new'],
      ),
    );
    expect(made.fields.slice(OWN).map((f) => f.type)).toEqual([
      'other',
      'other',
      'choice',
      'other',
    ]);
    expect(made.fields[OWN + 2]?.options).toEqual([{ value: 'k', label: 'a/b' }]);
    expect(made.notices).toEqual([{ code: 'computed_columns', count: 2 }]);
  });

  it('counts a column without a usable description, and throws for no description at all', () => {
    expect(fieldsOf({ a: null, b: 3 }).notices).toEqual([
      { code: 'column_not_readable', count: 2 },
    ]);
    expect(() => fieldsOf(null)).toThrow(NotionShapeError);
    expect(() => fieldsOf([])).toThrow(NotionShapeError);
  });
});

describe('text', () => {
  it.each([
    ['title', [], null, []],
    ['title', text('Long ', 'na|me'), 'Long na|me', []],
    ['title', [{ type: 'text' }], null, notRead()],
    ['rich_text', null, null, []],
    ['rich_text', text('two\nlines'), 'two\nlines', []],
    ['rich_text', 'bare', null, notRead()],
    ['rich_text', undefined, null, notRead()],
  ])('%s %j', (type, value, cell, notices) => {
    expect(read(type, value)).toMatchObject({ cells: [cell], notices });
  });

  it('is a long text for rich_text and a text for title', () => {
    expect(read('title', []).fields[OWN]?.type).toBe('text');
    expect(read('rich_text', []).fields[OWN]?.type).toBe('longText');
  });
});

describe('numbers', () => {
  it.each([
    [null, [null], []],
    [-0.5, ['-0.5'], []],
    [1e21, ['1000000000000000000000'], []],
    ['12', [null], notRead()],
  ])('number %j', (value, cells, notices) => {
    expect(read('number', value)).toMatchObject({ cells, notices });
  });

  it.each([
    [null, [null, null]],
    [12.5, ['12.5', 'SEK']],
  ])('money %j', (value, cells) => {
    const format = cells[1] === null ? 'yen' : 'euro';
    const got = read('number', value, { format }).cells;
    expect(got).toEqual(cells[1] === null ? cells : ['12.5', 'EUR']);
  });

  it('keeps a number whose currency is not sure without a currency column, and says so', () => {
    for (const format of ['dollar', 'krona', 'franc', 'dirham', 'riyal', 'bitcoin']) {
      const made = fieldsOf(schema(['Sum', 'n', 'number', { format }]));
      expect(made.fields.slice(OWN).map((f) => f.type)).toEqual(['number']);
      expect(made.notices).toEqual([{ code: 'currency_not_sure', column: 'Sum', count: 1 }]);
    }
    const unknown = fieldsOf(schema(['Sum', 'n', 'number', { format: 'constructor' }]));
    expect(unknown.fields).toHaveLength(OWN + 1);
    expect(unknown.notices).toEqual([]);
  });
});

describe('choices', () => {
  const config = { options: [{ id: 'k1', name: 'Saved' }] };
  it.each([
    ['select', null, null, []],
    ['select', { id: 'k1', name: 'Renamed' }, 'Saved', []],
    ['select', { id: 'k9', name: 'a|b' }, 'a/b', []],
    ['status', { id: 'k9' }, 'k9', []],
    ['status', 'Saved', null, notRead()],
    ['multi_select', [], null, []],
    ['multi_select', [{ id: 'k1' }, { id: 'z', name: 'x|y' }], 'Saved|x/y', []],
    ['multi_select', [{ id: 'k1' }, 5], null, notRead()],
  ])('%s %j', (type, value, cell, notices) => {
    expect(read(type, value, config)).toMatchObject({ cells: [cell], notices });
  });
});

describe('dates', () => {
  const date = (start: unknown, end: unknown = null, zone: unknown = null) => ({
    start,
    end,
    time_zone: zone,
  });
  it.each([
    ['empty', null, [null, null], []],
    ['a plain date', date('2026-09-15'), ['2026-09-15', null], []],
    [
      'an offset',
      date('2026-09-15T10:00:00.000+02:00', '2026-09-16'),
      ['2026-09-15T08:00:00.000Z', '2026-09-16'],
      [],
    ],
    [
      'a zone',
      date('2026-07-01T12:00:00', '2026-01-01T12:00', 'Europe/Stockholm'),
      ['2026-07-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z'],
      [],
    ],
    ['no offset, no zone', date('2026-07-01T12:00:00'), [null, null], notRead('date_not_read')],
    ['a space, no zone', date('2026-07-01 12:00:00'), [null, null], notRead('date_not_read')],
    [
      'an unknown zone',
      date('2026-07-01T12:00', null, 'No/Where'),
      [null, null],
      notRead('date_not_read'),
    ],
    ['no date', date('soon'), [null, null], notRead('date_not_read')],
    ['no start', date(null), [null, null], notRead('date_not_read')],
    [
      'an end without a readable start',
      date('soon', '2026-01-02'),
      [null, null],
      [...notRead('date_not_read'), ...notRead('date_not_read', 'C (end)')],
    ],
    [
      'an odd end',
      date('2026-01-01', 'x'),
      ['2026-01-01', null],
      notRead('date_not_read', 'C (end)'),
    ],
  ])('%s', (_name, value, cells, notices) => {
    expect(read('date', value)).toMatchObject({ cells, notices });
  });

  it.each(['created_time', 'last_edited_time'])('%s is a time in UTC', (type) => {
    expect(read(type, null).cells).toEqual([null]);
    expect(read(type, '2026-01-01T01:00:00+01:00').cells).toEqual(['2026-01-01T00:00:00.000Z']);
    expect(read(type, 'today')).toMatchObject({ cells: [null], notices: notRead('date_not_read') });
  });
});

describe('people', () => {
  it.each([
    ['people', [], null, []],
    ['people', [user(UUID_A), user(UUID_B.replaceAll('-', ''))], `${UUID_A}|${UUID_B}`, []],
    [
      'people',
      [{ object: 'group', id: UUID_A, name: null }],
      UUID_A,
      [{ code: 'person_is_group', column: 'C', count: 1 }],
    ],
    ['people', [{ object: 'user' }], null, notRead()],
    ['created_by', null, null, []],
    ['created_by', user(UUID_A), UUID_A, []],
    ['last_edited_by', user(UUID_B), UUID_B, []],
    ['last_edited_by', 'x', null, notRead()],
  ])('%s %j', (type, value, cell, notices) => {
    expect(read(type, value)).toMatchObject({ cells: [cell], notices });
  });
});

describe('relations', () => {
  it.each([
    [[], null, []],
    [[{ id: UUID_A }, { id: UUID_B.replaceAll('-', '') }], `${UUID_A}|${UUID_B}`, []],
    [[{}], null, notRead()],
  ])('%j', (value, cell, notices) => {
    expect(read('relation', value)).toMatchObject({ cells: [cell], notices });
  });
});

describe('files', () => {
  const host = 'prod-files.example-storage.com';
  const address = (stamp: string) =>
    `https://${host}/w/report.pdf?X-Amz-Signature=${stamp}&X-Amz-Date=${stamp}`;
  const files = (stamp: string) => [
    { name: 'report|1.pdf', type: 'file', file: { url: address(stamp), expiry_time: stamp } },
    { name: address(stamp), type: 'external', external: { url: address(stamp) } },
    { name: `${host} copy`, type: 'file', file: { url: address(stamp) } },
    { name: 'plan.txt', type: 'external', external: { url: 'https://example.org/plan.txt' } },
  ];
  const leak = /example-storage|X-Amz-|expiry_time|:\/\//;

  it('gives names and never an address, also in a rollup and in notices', () => {
    for (const [type, value] of [
      ['files', files('one')],
      ['rollup', { type: 'array', array: [{ type: 'files', files: files('one') }] }],
    ] as const) {
      const got = read(type, value);
      expect(got.cells).toEqual(['report/1.pdf|plan.txt']);
      expect(got.notices).toEqual([{ code: 'value_not_read', column: 'C', count: 2 }]);
      expect(JSON.stringify([got.cells, got.notices])).not.toMatch(leak);
    }
  });

  it.each([
    ['Example.COM/w/a.pdf', 'https://Example.COM/w/a.pdf'],
    ['EXAMPLE.com', 'https://example.com/w/a.pdf'],
    ['bücher.example/a', 'https://bücher.example/a'],
    ['example.com:81/a', 'https://me:pw@example.com:81/a'],
  ])('knows the address in the name %s, however it is written', (name, url) => {
    const got = read('files', [{ name, type: 'external', external: { url } }, { name: 'b.txt' }]);
    expect(got).toMatchObject({ cells: ['b.txt'], notices: notRead() });
  });

  it('gives equal cells for two readings with new addresses', () => {
    expect(read('files', files('one')).cells).toEqual(read('files', files('two')).cells);
  });

  it('is empty without files and counted when nothing can be shown', () => {
    expect(read('files', [])).toMatchObject({ cells: [null], notices: [] });
    expect(read('files', [{ type: 'file' }])).toMatchObject({
      cells: [null],
      notices: notRead(),
    });
    expect(read('files', {})).toMatchObject({ cells: [null], notices: notRead() });
  });

  it('keeps the addresses of url columns and of the page', () => {
    expect(read('url', address('one')).cells).toEqual([address('one')]);
    expect(read('url', 'x').row.cells[4]).toBe('https://app.notion.com/p/x');
  });
});

describe('formula and rollup', () => {
  const formula = (type: string, value: unknown) => ({ type, [type]: value });
  const rollup = (...array: unknown[]) => ({ type: 'array', array });
  it.each([
    ['formula', formula('string', null), null, []],
    ['formula', formula('string', 'a|b'), 'a|b', []],
    ['formula', formula('number', 16), '16', []],
    ['formula', formula('boolean', false), 'false', []],
    ['formula', formula('date', { start: '2026-01-01', end: null }), '2026-01-01', []],
    [
      'formula',
      formula('date', { start: '2026-01-01', end: '2026-01-02' }),
      '2026-01-01/2026-01-02',
      [],
    ],
    ['formula', formula('unsupported', {}), null, notRead()],
    ['formula', formula('unsupported', null), null, notRead()],
    ['formula', formula('later', 1), null, notRead()],
    ['formula', formula('number', '1'), null, notRead()],
    ['rollup', { type: 'number', number: 8 }, '8', []],
    ['rollup', { type: 'number', number: null }, null, []],
    ['rollup', { type: 'date', date: { start: '2026-01-01' } }, '2026-01-01', []],
    ['rollup', rollup(), null, []],
    [
      'rollup',
      rollup(
        { type: 'title', title: text('a|', 'b') },
        { type: 'number', number: null },
        { type: 'number', number: 2 },
        { type: 'relation', relation: [{ id: UUID_A }, { id: UUID_B }] },
      ),
      `a/b|2|${UUID_A}|${UUID_B}`,
      [],
    ],
    [
      'rollup',
      rollup({ type: 'number', number: 2 }, { type: 'mystery', mystery: 1 }),
      null,
      notRead(),
    ],
    ['rollup', rollup({ type: 'rollup', rollup: rollup() }), null, notRead()],
    ['rollup', { type: 'unsupported', unsupported: {} }, null, notRead()],
    ['rollup', { type: 'incomplete', incomplete: {} }, null, notRead()],
  ])('%s %j', (type, value, cell, notices) => {
    expect(read(type, value)).toMatchObject({ cells: [cell], notices });
  });

  it('puts a computed date into a date column that became a formula', () => {
    const value = formula('date', { start: '2026-01-01', end: '2026-01-02' });
    expect(read('formula', value, undefined, 'date').cells).toEqual(['2026-01-01', '2026-01-02']);
  });
});

describe('other types', () => {
  it.each([
    ['checkbox', false, 'false', []],
    ['checkbox', null, null, []],
    ['checkbox', 'yes', null, notRead()],
    ['url', null, null, []],
    ['url', 'not an address', 'not an address', []],
    ['url', 3, null, notRead()],
    ['email', '', null, []],
    ['email', 'a@example.com', 'a@example.com', []],
    ['email', {}, null, notRead()],
    ['phone_number', null, null, []],
    ['phone_number', '+46 8 1', '+46 8 1', []],
    ['phone_number', 8, null, notRead()],
    ['unique_id', { number: null, prefix: 'T' }, null, []],
    ['unique_id', { number: 12, prefix: 'T' }, 'T-12', []],
    ['unique_id', { number: 12, prefix: null }, '12', []],
    ['unique_id', { number: 12, prefix: 4 }, null, notRead()],
    ['place', null, null, []],
    ['place', { address: 'Quay 1', name: 'Pier' }, 'Quay 1', []],
    ['place', { address: null, name: 'Pier' }, 'Pier', []],
    ['place', { lat: 1, lon: 2, address: null, name: null }, null, notRead()],
    ['verification', null, null, []],
    ['verification', { state: 'verified' }, 'verified', []],
    ['verification', {}, null, notRead()],
    ['location', null, null, []],
    ['location', [], null, []],
    ['location', { secret: 'raw' }, null, notRead()],
  ])('%s %j', (type, value, cell, notices) => {
    expect(read(type, value)).toMatchObject({ cells: [cell], notices });
  });

  it('leaves empty and counts an id whose number is absent or no safe integer', () => {
    for (const number of [1.5, 2 ** 60, '1', undefined]) {
      const got = read('unique_id', { number, prefix: 'T' });
      expect(got).toMatchObject({ cells: [null], notices: notRead() });
    }
    expect(read('unique_id', { prefix: 'T' })).toMatchObject({ cells: [null], notices: notRead() });
  });

  it('gives a button no column', () => {
    expect(fieldsOf(schema(['B', 'b', 'button'])).fields).toEqual(OWN_FIELDS);
  });

  it('counts an end that a changed column has no place for', () => {
    const value = { start: '2026-01-01', end: '2026-01-02' };
    expect(read('date', value, undefined, 'created_time')).toMatchObject({
      cells: ['2026-01-01'],
      notices: notRead(),
    });
  });

  it('reads a changed column by the type of the value, and counts what does not fit', () => {
    expect(read('rich_text', text('5'), undefined, 'number')).toMatchObject({
      cells: [null],
      notices: notRead(),
    });
    expect(read('number', 5, undefined, 'rich_text')).toMatchObject({ cells: ['5'], notices: [] });
    expect(read('select', { id: 'a', name: 'A' }, undefined, 'multi_select').cells).toEqual(['A']);
    expect(read('number', 5, undefined, 'date')).toMatchObject({
      cells: [null, null],
      notices: notRead(),
    });
  });
});

describe('rows', () => {
  const columns = schema(['Name', 'T%3Ax', 'title'], ['Note', 'n', 'rich_text']);
  const { fields } = fieldsOf(columns);
  const values = (name: string, note: string) => ({
    Name: { id: 'T%3Ax', type: 'title', title: text(name) },
    Note: { id: 'n', type: 'rich_text', rich_text: text(note) },
  });

  it('knows a title with another id, and skips what was not asked for', () => {
    const extra = {
      ...values('a', 'b'),
      _external_object_url: { type: 'url', url: 'x' },
      one: { id: 'zz' },
      two: { id: 'zz' },
      odd: 3,
    };
    const row = asRow(rowOf([pageOf(extra)], fields));
    expect(row.cells.slice(OWN)).toEqual(['a', 'b']);
    expect(row.notices).toEqual([]);
  });

  it('finds values by id when names are swapped', () => {
    const { Name, Note } = values('name', 'note');
    const row = asRow(rowOf([pageOf({ Note: Name, Name: Note })], fields));
    expect(row.cells.slice(OWN)).toEqual(['name', 'note']);
  });

  it('keeps columns of every name apart', () => {
    const names = ['id', 'Due', 'Due (end)', '__proto__', 'constructor', '', 'x', 'x'];
    const columns = names.map((name, i) => ({ name, id: `p${i}` }));
    const properties: Json = {};
    columns.forEach(({ name, id }, i) => {
      properties[`k${i}`] = { id, name, type: i === 1 ? 'date' : 'url' };
    });
    const made = fieldsOf(properties);
    expect(made.fields.map((f) => f.column)).toEqual([
      ...OWN_FIELDS.map((f) => f.column),
      'id_2',
      'Due',
      'Due (end)',
      'Due (end)_2',
      '__proto__',
      'constructor',
      'p5',
      'x',
      'x_2',
    ]);
    const given: Json = {};
    columns.forEach(({ id }, i) => {
      given[`k${i}`] =
        i === 1
          ? { id, type: 'date', date: { start: '2026-01-01', end: '2026-01-02' } }
          : { id, type: 'url', url: `v${i}` };
    });
    expect(asRow(rowOf([pageOf(given)], made.fields)).cells.slice(OWN)).toEqual([
      'v0',
      '2026-01-01',
      '2026-01-02',
      'v2',
      'v3',
      'v4',
      'v5',
      'v6',
      'v7',
    ]);
  });

  it('joins the groups of columns, and names what no group holds', () => {
    const { Name, Note } = values('a', 'b');
    const both = asRow(rowOf([pageOf({ Name }), pageOf({ Note })], fields));
    expect(both.cells.slice(OWN)).toEqual(['a', 'b']);
    const one = asRow(rowOf([pageOf({ Name })], fields));
    expect(one.cells.slice(OWN)).toEqual(['a', null]);
    expect(one.missing).toEqual(['n']);
  });

  it('throws for one id twice in one part', () => {
    const { Name } = values('a', 'b');
    expect(() => rowOf([pageOf({ Name, Again: Name })], fields)).toThrow(NotionShapeError);
  });

  it('hands on any id that is not empty, as it came', () => {
    const id = 'bad\u0000\uD800';
    expect(asRow(rowOf([pageOf({}, { id })], fields)).id).toBe(id);
  });

  it('knows other results, trashed pages and archived rows', () => {
    expect(rowOf([{ object: 'data_source', created_time: CREATED }], fields)).toEqual({
      kind: 'other',
      created: CREATED,
    });
    expect(rowOf([pageOf({}, { in_trash: true })], fields)).toEqual({
      kind: 'deleted',
      id: UUID_A,
      created: CREATED,
    });
    expect(rowOf([pageOf({}, { is_archived: true })], fields).kind).toBe('row');
  });

  it.each([
    ['partial', { object: 'page', id: UUID_A }],
    ['no time of creation', pageOf({}, { created_time: '2026-01-01' })],
    ['no id', pageOf({}, { id: '\u0000' })],
    ['no properties', pageOf({}, { properties: null })],
    ['no time of change', pageOf({}, { last_edited_time: null })],
    ['other without a time', { object: 'data_source' }],
    ['no object', 'page'],
  ])('throws for %s', (_name, result) => {
    expect(() => rowOf([result], fields)).toThrow(NotionShapeError);
  });

  it('throws for no parts', () => {
    expect(() => rowOf([], fields)).toThrow(NotionShapeError);
  });
});

describe('gaps', () => {
  const column = (type: string, value: unknown, more: Json = {}) => {
    const { fields } = fieldsOf(schema(['C', 'c', type]));
    const property = { id: 'c', type, [type]: value, ...more };
    return asRow(rowOf([pageOf({ C: property })], fields));
  };
  const mentions = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      type: 'mention',
      mention: { type: 'user', user: { object: 'user', id: UUID_A } },
      plain_text: `${i};`,
    }));
  const people = (n: number) => ids(n).map(({ id }) => ({ object: 'user', id }));
  const numbers = (n: number) => Array.from({ length: n }, () => ({ type: 'number', number: 1 }));
  const items = (type: string, values: unknown[]) =>
    values.map((value) => ({ object: 'property_item', id: 'c', type, [type]: value }));
  const gapOf = (row: NotionRow) => {
    const [gap] = row.gaps;
    if (gap === undefined) throw new Error('no gap');
    return gap;
  };

  const spans = (n: number, type: string) =>
    Array.from({ length: n }, () => ({ type: 'mention', mention: { type }, plain_text: 'x' }));
  const options = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `o${i}` }));
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i}` }));
  const unsure = [{ code: 'may_be_cut', column: 'C', count: 1 }];

  it.each([
    [24, 'page', false],
    [25, 'page', true],
    [40, 'page', true],
    [24, 'user', false],
    [25, 'user', true],
    [40, 'user', true],
    [40, 'date', false],
    [40, 'link_preview', false],
    [40, 'database', false],
  ])('%s mentions of %s: a gap %s', (n, type, gap) => {
    for (const kind of ['title', 'rich_text']) {
      const row = column(kind, spans(n, type));
      expect(row.gaps.map((one) => one.sure)).toEqual(gap ? [false] : []);
      expect(row.notices).toEqual(gap ? unsure : []);
    }
  });

  it('adds the mentions of pages and of people up, and dates to neither', () => {
    const pieces = [...spans(12, 'page'), ...spans(13, 'user'), ...spans(20, 'date')];
    expect(column('title', pieces).gaps).toHaveLength(1);
    expect(column('title', pieces.slice(1)).gaps).toHaveLength(0);
  });

  it.each([
    [99, false],
    [100, true],
    [101, true],
  ])('%s pieces of a text: a gap %s', (n, gap) => {
    for (const type of ['title', 'rich_text']) {
      const row = column(type, text(...Array(n).fill('a')));
      expect(row.gaps.map((one) => one.sure)).toEqual(gap ? [false] : []);
      expect(row.notices).toEqual(gap ? unsure : []);
    }
  });

  it.each([
    ['multi_select', options(99), false],
    ['multi_select', options(100), true],
    ['files', files(99), false],
    ['files', files(100), true],
  ])('%s of many: the notice alone %#', (type, value, said) => {
    const row = column(type, value);
    expect(row.gaps).toEqual([]);
    expect(row.notices).toEqual(said ? unsure : []);
    const rolled = column('rollup', { type: 'array', array: [{ type, [type]: value }] });
    expect(rolled.gaps).toEqual([]);
    expect(rolled.notices).toEqual(said ? unsure : []);
  });

  it('says of a gap with a full list both, and after filling the list', () => {
    const full = { type: 'files', files: files(100) };
    const relation = { type: 'relation', relation: ids(3), has_more: true };
    const row = column('rollup', { type: 'array', array: [full, relation] });
    expect(row.gaps.map((gap) => gap.sure)).toEqual([true]);
    expect(row.notices.map((notice) => notice.code)).toEqual(['values_cut', 'may_be_cut']);
    const all = [...items('files', [files(100)]), ...items('relation', ids(4))];
    const filled = fill(row, gapOf(row), all, true);
    expect(filled.gaps).toEqual([]);
    expect(filled.notices).toEqual(unsure);
    const many = column('rollup', { type: 'array', array: Array(25).fill(full) });
    expect(fill(many, gapOf(many), items('number', Array(2_500).fill(1)), true).notices).toEqual(
      [],
    );
  });

  it.each([
    [26, false],
    [99, false],
    [100, true],
    [101, true],
  ])('a rollup array of %s: a gap %s', (n, gap) => {
    const row = column('rollup', { type: 'array', array: numbers(n) });
    expect(row.gaps.map((one) => one.sure)).toEqual(gap ? [false] : []);
  });

  it.each([
    ['relation', 'relation', ids(2)],
    ['relation', 'relation', []],
    ['rollup', 'relation', ids(1)],
    ['people', 'people', people(2)],
    ['rollup', 'relation', ids(2)],
    ['rollup', 'people', people(2)],
  ])('leaves the gap of a %s when an item of %s holds a list', (kind, type, value) => {
    const whole = {
      relation: ids(25),
      people: people(25),
      rollup: { type: 'array', array: numbers(25) },
    }[kind];
    const row = column(kind, whole);
    expect(fill(row, gapOf(row), items(type, Array(30).fill(value)), true)).toBe(row);
  });

  it.each([
    ['relation', ids(25), { has_more: true }, true],
    ['relation', ids(3), { has_more: true }, true],
    ['relation', ids(30), {}, true],
    ['relation', ids(25), {}, false],
    ['relation', ids(30), { has_more: false }, null],
    ['people', people(24), {}, null],
    ['people', people(25), {}, false],
    ['people', people(26), {}, false],
    ['title', mentions(24), {}, null],
    ['title', mentions(25), {}, false],
    ['rich_text', mentions(25), {}, false],
    ['rollup', { type: 'array', array: numbers(24) }, {}, null],
    ['rollup', { type: 'array', array: numbers(25) }, {}, false],
    [
      'rollup',
      { type: 'array', array: [{ type: 'relation', relation: ids(25), has_more: true }] },
      {},
      true,
    ],
    ['rollup', { type: 'array', array: [{ type: 'people', people: people(25) }] }, {}, false],
    ['rollup', { type: 'array', array: [{ type: 'title', title: mentions(25) }] }, {}, false],
    ['rollup', { type: 'array', array: [{ type: 'people', people: people(24) }] }, {}, null],
    // Nothing to show among the first values, which is not "no value".
    ['relation', [], { has_more: true }, true],
    ['rollup', { type: 'array', array: Array(25).fill({ type: 'date', date: null }) }, {}, false],
  ])('%s gives sure %s', (type, value, more, sure) => {
    const row = column(type, value, more);
    expect(row.gaps.map((gap) => gap.sure)).toEqual(sure === null ? [] : [sure]);
    expect(row.notices).toEqual(
      sure === null ? [] : [{ code: sure ? 'values_cut' : 'may_be_cut', column: 'C', count: 1 }],
    );
  });

  it('fills a cell with all items and drops the gap and its notice', () => {
    const row = column('relation', ids(25), { has_more: true });
    const filled = fill(row, gapOf(row), items('relation', ids(30)), true);
    expect(filled.cells[OWN]).toBe(joinedIds(30));
    expect(filled.gaps).toEqual([]);
    expect(filled.notices).toEqual([]);
    expect(row.gaps).toHaveLength(1);
  });

  it('fills texts and people, and counts the groups anew', () => {
    const title = column('title', mentions(25));
    const pieces = items('title', [...mentions(26)]);
    expect(fill(title, gapOf(title), pieces, true).cells[OWN]).toContain('25;');
    const row = column('people', people(25));
    const all = items('people', [...people(25), { object: 'group', id: UUID_A }]);
    const filled = fill(row, gapOf(row), all, true);
    expect(filled.cells[OWN]).toBe(`${joinedIds(25)}|${UUID_A}`);
    expect(filled.notices).toEqual([{ code: 'person_is_group', column: 'C', count: 1 }]);
  });

  it('fills a rollup array, but not one with texts', () => {
    const row = column('rollup', { type: 'array', array: numbers(25) });
    const all = items(
      'number',
      Array.from({ length: 27 }, () => 2),
    );
    expect(fill(row, gapOf(row), all, true).cells[OWN]).toBe(Array(27).fill('2').join('|'));
    const linked = items('relation', ids(26));
    expect(fill(row, gapOf(row), linked, true).cells[OWN]).toBe(joinedIds(26));
    for (const type of ['title', 'rich_text']) {
      const texts = [...all, ...items(type, text('a'))];
      expect(fill(row, gapOf(row), texts, true)).toBe(row);
    }
  });

  it('fills an empty cell, and closes the gap when all items are empty', () => {
    const dates = Array(25).fill({ type: 'date', date: null });
    const row = column('rollup', { type: 'array', array: dates });
    expect(row.cells[OWN]).toBeNull();
    const all = items('date', [...Array(25).fill(null), { start: '2026-01-01', end: null }]);
    expect(fill(row, gapOf(row), all, true).cells[OWN]).toBe('2026-01-01');
    const none = fill(row, gapOf(row), items('date', Array(26).fill(null)), true);
    expect(none).toMatchObject({ gaps: [], notices: [] });
    expect(none.cells[OWN]).toBeNull();
  });

  it('counts anew what all items of a rollup of files leave out', () => {
    const file = { name: 'https://example.com/a', type: 'external' };
    const good = { name: 'a.txt', type: 'external' };
    const row = column('rollup', {
      type: 'array',
      array: Array.from({ length: 25 }, () => ({ type: 'files', files: [file, good] })),
    });
    const all = items(
      'files',
      Array.from({ length: 26 }, () => [file, good]),
    );
    const filled = fill(row, gapOf(row), all, true);
    expect(filled.notices).toEqual([{ code: 'value_not_read', column: 'C', count: 26 }]);
  });

  it('leaves what is there when the items are not all or cannot be read', () => {
    const row = column('relation', ids(25), { has_more: true });
    const gap = gapOf(row);
    expect(fill(row, gap, items('relation', ids(30)), false)).toBe(row);
    expect(fill(row, gap, [], true)).toBe(row);
    expect(fill(row, gap, items('people', people(30)), true)).toBe(row);
    expect(fill(row, gap, items('relation', [...ids(30), {}]), true)).toBe(row);
    expect(fill(row, gap, [...items('relation', ids(30)), null], true)).toBe(row);
  });

  it.each([
    ['relation', ids(25), { has_more: true }, 25],
    ['relation', [], { has_more: true }, 0],
    ['people', people(27), {}, 27],
    ['title', [...mentions(25), ...text('a')], {}, 26],
    ['rollup', { type: 'array', array: numbers(25) }, {}, 25],
    [
      'rollup',
      {
        type: 'array',
        array: [
          { type: 'relation', relation: ids(25), has_more: true },
          { type: 'relation', relation: ids(2), has_more: false },
          { type: 'relation', relation: [], has_more: false },
          { type: 'date', date: null },
        ],
      },
      {},
      28,
    ],
  ])('a gap of a %s knows how many entries the row showed %#', (type, value, more, shown) => {
    expect(gapOf(column(type, value, more)).shown).toBe(shown);
  });

  it('leaves a gap when the items are fewer than the row showed, or, for a sure one, no more', () => {
    const sure = column('relation', ids(25), { has_more: true });
    const maybe = column('people', people(25));
    const filled = (row: NotionRow, type: string, values: unknown[]) =>
      fill(row, gapOf(row), items(type, values), true).gaps.length === 0;
    expect([24, 25, 26].map((n) => filled(sure, 'relation', ids(n)))).toEqual([false, false, true]);
    expect([24, 25, 26].map((n) => filled(maybe, 'people', people(n)))).toEqual([
      false,
      true,
      true,
    ]);
    const lists = { type: 'relation', relation: ids(25), has_more: true };
    const rolled = column('rollup', { type: 'array', array: [lists, lists] });
    expect([50, 51].map((n) => filled(rolled, 'relation', ids(n)))).toEqual([false, true]);
  });

  it('gives no gap for a value that did not fit its column', () => {
    const { fields } = fieldsOf(schema(['C', 'c', 'number']));
    const property = { id: 'c', type: 'relation', relation: ids(25), has_more: true };
    const row = asRow(rowOf([pageOf({ C: property })], fields));
    expect(row.gaps).toEqual([]);
    expect(row.notices).toEqual(notRead());
  });

  it('adds up the notices of many rows per column', () => {
    const one = { code: 'may_be_cut', column: 'C', count: 1 };
    expect(sumNotices([one, one, { ...one, column: 'D' }])).toEqual([
      { ...one, count: 2 },
      { ...one, column: 'D' },
    ]);
  });
});

describe('the keys of fields', () => {
  it('are ours, a property id, or one with what we add to it', () => {
    const made = fieldsOf(
      schema(['A', '%3AUP%3C', 'date'], ['B', 'b', 'number', { format: 'euro' }]),
    );
    expect(made.fields.every((field) => isFieldKey(field.key))).toBe(true);
    for (const key of ['', ':end', '..', 'a b', 'a/b', 'a:', 'a:x', 'a:end:end', 'page:other']) {
      expect([key, isFieldKey(key)]).toEqual([key, false]);
    }
  });
});

describe('limits', () => {
  /** `n` entries that count how often one is looked at. */
  const counted = (n: number, entry: (i: number) => unknown) => {
    const seen = { looked: 0 };
    const of: Json = {};
    for (let i = 0; i < n; i += 1) {
      Object.defineProperty(of, `n${i}`, {
        enumerable: true,
        get: () => {
          seen.looked += 1;
          return entry(i);
        },
      });
    }
    return { of, seen };
  };

  it('refuses 100,000 properties before one is looked at', () => {
    const { of, seen } = counted(100_000, (i) => ({ id: `p${i}`, type: 'url' }));
    expect(() => fieldsOf(of)).toThrow(NotionShapeError);
    expect(seen.looked).toBe(0);
  });

  it('keeps at most 500 fields, and only those a read can ask for', () => {
    const columns = Array.from({ length: 300 }, (_, i): [string, string, string] => [
      `n${i}`,
      `p${i}`,
      'date',
    ]);
    const made = fieldsOf(schema(...columns));
    expect(made.fields).toHaveLength(499);
    expect(made.notices).toEqual([{ code: 'too_many_columns', count: 53 }]);
  });

  it('stops joining a title of 100,000 pieces soon after a full cell', () => {
    let looked = 0;
    const piece = {
      get plain_text() {
        looked += 1;
        return 'abcdefghij';
      },
    };
    const got = read('title', Array(100_000).fill(piece));
    expect(got.cells[0]?.length).toBe(100_010);
    // Once to be read; the test of mentions looks at `type` only.
    expect(looked).toBeLessThan(25_000);
  });

  it('cuts 100,000 options and says so', () => {
    let looked = 0;
    const options = Array.from({ length: 100_000 }, (_, i) => ({
      get id() {
        looked += 1;
        return `o${i}`;
      },
      name: `n${i}`,
    }));
    const made = fieldsOf(
      schema(
        ['A', 'a', 'select', { options }],
        ['B', 'b', 'multi_select', { options }],
        ['C', 'c', 'status', { options }],
      ),
    );
    expect(made.fields.slice(OWN).map((f) => f.options?.length)).toEqual([10_000, 10_000, 0]);
    expect(made.notices).toEqual([{ code: 'options_cut', count: 280_000 }]);
    expect(looked).toBeLessThanOrEqual(40_000);
  });
});

describe('after an attack', () => {
  it('knows the currency of every format of the vendor that has one', () => {
    // The list of reference/property-object, "Number", in its order.
    const formats =
      'number number_with_commas percent dollar australian_dollar canadian_dollar ' +
      'singapore_dollar euro pound yen ruble rupee won yuan real lira rupiah franc ' +
      'hong_kong_dollar new_zealand_dollar krona norwegian_krone mexican_peso rand ' +
      'new_taiwan_dollar danish_krone zloty baht forint koruna shekel chilean_peso ' +
      'philippine_peso dirham colombian_peso riyal ringgit leu argentine_peso uruguayan_peso ' +
      'peruvian_sol vietnamese_dong pakistani_rupee nigerian_naira bitcoin';
    const without = formats.split(' ').filter((format) => {
      const { fields } = fieldsOf(schema(['C', 'c', 'number', { format }]));
      return fields.length === OWN + 1;
    });
    expect(without).toEqual(
      'number number_with_commas percent dollar franc krona dirham riyal bitcoin'.split(' '),
    );
    for (const [format, code] of [
      ['vietnamese_dong', 'VND'],
      ['pakistani_rupee', 'PKR'],
      ['nigerian_naira', 'NGN'],
    ]) {
      expect(read('number', 5, { format }).cells).toEqual(['5', code]);
    }
  });

  it.each([
    ['example.com/a.pdf', 'https://www.example.com/x'],
    ['www.example.com/a.pdf', 'https://example.com/x'],
    ['see www.example.com', 'https://www.example.com/x'],
    ['https:/elsewhere.org/a', 'https://example.com/x'],
    ['HTTP:/elsewhere.org', 'https://example.com/x'],
    ['example.com', 'https:/www.example.com/x'],
  ])('leaves out the file name %s of the address %s', (name, url) => {
    const got = read('files', [{ name, type: 'external', external: { url } }]);
    expect(got.cells).toEqual([null]);
    expect(got.notices).toEqual(notRead());
  });

  it('keeps a file name that only holds `www.`', () => {
    const file = { name: 'www.txt', external: { url: 'https://www.example.com/x' } };
    expect(read('files', [file]).cells).toEqual(['www.txt']);
  });

  it.each(['url', 'email', 'phone_number'])(
    'counts a list or file names in a column that was %s',
    (columnType) => {
      for (const [type, value] of [
        ['files', [{ name: 'a.txt' }]],
        ['rollup', { type: 'array', array: [{ type: 'url', url: 'https://example.com' }] }],
        ['multi_select', [{ id: 'o', name: 'n' }]],
      ] as const) {
        const got = read(type, value, undefined, columnType);
        expect([type, got.cells, got.notices]).toEqual([type, [null], notRead()]);
      }
      const written = read('rich_text', text('a', 'b'), undefined, columnType);
      expect(written.cells).toEqual(['ab']);
    },
  );
});
