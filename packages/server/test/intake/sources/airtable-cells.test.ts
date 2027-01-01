// The columns and cells of the source `airtable`, with fixed cases. The expected values are written
// out by hand; nothing here is computed by the code under test.
import { describe, expect, it } from 'vitest';
import {
  airtableFields,
  airtableRow,
  attachmentsOf,
  sumNotices,
} from '../../../src/intake/sources/airtable-cells.ts';
import { joinFields } from '../../../src/intake/sources/cells.ts';
import type { SourceField, SourceNotice } from '../../../src/intake/sources/define.ts';

const BASE = 'appAAA';
const TABLES = [{ id: 'tblOne' }, { id: 'tblTwo' }];

type Schema = { type: string; options?: unknown; name?: string; id?: string };

const table = (...fields: Schema[]) => ({
  id: 'tblOne',
  fields: fields.map((field, i) => ({ id: `fld${i + 1}`, name: `F${i + 1}`, ...field })),
});

/** The fields as a read gets them: through `joinFields`. */
function saved(...schema: Schema[]): SourceField[] {
  const { fields } = airtableFields(BASE, table(...schema), TABLES);
  return joinFields([{ items: fields, cursor: null }]).fields;
}

const noticesOfFields = (...schema: Schema[]): SourceNotice[] =>
  airtableFields(BASE, table(...schema), TABLES).notices;

/** The cells of one field (and of its extra columns) for one value of `fld1`. */
function read(schema: Schema, value?: unknown) {
  const fields = saved(schema);
  const row = airtableRow(
    { id: 'rec1', fields: value === undefined ? {} : { fld1: value } },
    fields,
  );
  if (row === null) throw new Error('no row');
  const [id, first, created, ...rest] = row.cells;
  expect(id).toBe('rec1');
  expect(created).toBeNull();
  return { cells: [first, ...rest], codes: row.notices.map((n) => n.code) };
}

const result = (type: string, options?: unknown) => ({ result: { type, options } });
const choices = (...names: string[]) => ({
  choices: names.map((name, i) => ({ id: `s${i}`, name })),
});

describe('columns', () => {
  it('puts the id first, the fields in order, then createdTime, then what is made', () => {
    const { fields, notices } = airtableFields(
      BASE,
      table(
        { type: 'singleLineText', name: 'Name' },
        { type: 'currency', name: 'Price', options: { symbol: '€' } },
        { type: 'singleCollaborator', name: 'Owner' },
      ),
      TABLES,
    );
    expect(notices).toEqual([]);
    expect(fields.map((f) => [f.key, f.column, f.label, f.custom, f.type])).toEqual([
      ['id', 'id', 'id', false, 'text'],
      ['fld1', 'Name', 'Name', true, 'text'],
      ['fld2', 'Price', 'Price', true, 'money'],
      ['fld3', 'Owner', 'Owner', true, 'user'],
      ['createdTime', 'createdTime', 'createdTime', false, 'dateTime'],
      ['fld2:currency', 'Price_currency', 'Price_currency', true, 'currency'],
      ['fld3:name', 'Owner_name', 'Owner_name', true, 'text'],
      ['fld3:email', 'Owner_email', 'Owner_email', true, 'email'],
    ]);
  });

  it.each([
    ['singleLineText', 'text'],
    ['multilineText', 'longText'],
    ['richText', 'longText'],
    ['email', 'email'],
    ['url', 'url'],
    ['phoneNumber', 'phone'],
    ['number', 'number'],
    ['percent', 'number'],
    ['rating', 'number'],
    ['duration', 'number'],
    ['count', 'number'],
    ['autoNumber', 'number'],
    ['currency', 'money'],
    ['checkbox', 'boolean'],
    ['date', 'date'],
    ['dateTime', 'dateTime'],
    ['createdTime', 'dateTime'],
    ['lastModifiedTime', 'dateTime'],
    ['singleSelect', 'choice'],
    ['externalSyncSource', 'choice'],
    ['multipleSelects', 'multiChoice'],
    ['singleCollaborator', 'user'],
    ['createdBy', 'user'],
    ['lastModifiedBy', 'user'],
    ['multipleCollaborators', 'user'],
    ['multipleRecordLinks', 'reference'],
    ['multipleAttachments', 'other'],
    ['barcode', 'text'],
    ['aiText', 'longText'],
    ['somethingNew', 'other'],
    ['constructor', 'other'],
  ])('%s is %s', (airtable, type) => {
    expect(saved({ type: airtable })[1]?.type).toBe(type);
  });

  it('gives button and manualSort no column, nor a broken field', () => {
    const schema = [
      { type: 'button' },
      { type: 'manualSort' },
      { type: 'formula', options: { isValid: false } },
    ];
    expect(saved(...schema).map((f) => f.key)).toEqual(['id', 'createdTime']);
    expect(noticesOfFields(...schema)).toEqual([
      { code: 'field_left_out', count: 2 },
      { code: 'field_broken', count: 1 },
    ]);
  });

  it('gives options by name, with `|` written `/` in the label', () => {
    expect(saved({ type: 'singleSelect', options: choices('A|B', 'C') })[1]?.options).toEqual([
      { value: 'A|B', label: 'A/B' },
      { value: 'C', label: 'C' },
    ]);
  });

  it('names a linked table only when it is of the base, the own one included', () => {
    const to = (linkedTableId: string) =>
      saved({ type: 'multipleRecordLinks', options: { linkedTableId } })[1]?.refersTo;
    expect(to('tblTwo')).toBe('appAAA:tblTwo');
    expect(to('tblOne')).toBe('appAAA:tblOne');
    expect(to('tblElsewhere')).toBeUndefined();
  });

  it('leaves an empty name empty, and `joinFields` names it', () => {
    const { fields } = airtableFields(BASE, table({ type: 'number', name: '' }), TABLES);
    expect(fields[1]).toMatchObject({ column: '', label: '' });
    expect(saved({ type: 'number', name: '' })[1]?.column).toBe('column_2');
  });
});

describe('cells', () => {
  // [Airtable type, options, a full value, its cells, a wrong value, its cells]
  const amount = { symbol: '€' };
  const links = { linkedTableId: 'tblTwo' };
  const person = { id: 'usr1', name: 'Ada', email: 'ada@x.test' };
  it.each<[string, unknown, unknown, (string | null)[], unknown, (string | null)[]]>([
    ['singleLineText', undefined, ' a|b ', [' a|b '], 5, ['5']],
    ['multilineText', undefined, 'a\nb', ['a\nb'], true, ['true']],
    ['richText', undefined, '**a**', ['**a**'], { a: 1 }, ['{"a":1}']],
    ['email', undefined, 'a@x.test', ['a@x.test'], 5, ['5']],
    ['url', undefined, 'https://x.test/', ['https://x.test/'], 5, ['5']],
    ['phoneNumber', undefined, '(415) 555', ['(415) 555'], 5, ['5']],
    ['number', undefined, -1.5, ['-1.5'], '12', [null]],
    ['percent', undefined, 0.123, ['0.123'], '12%', [null]],
    ['rating', undefined, 3, ['3'], '3', [null]],
    ['duration', undefined, 3600, ['3600'], '1:00', [null]],
    ['count', undefined, 0, ['0'], true, [null]],
    ['autoNumber', undefined, 7, ['7'], {}, [null]],
    ['currency', amount, 9.5, ['9.5', 'EUR'], '9.5', [null, null]],
    ['checkbox', undefined, true, ['true'], 'yes', [null]],
    ['date', undefined, '2022-09-05', ['2022-09-05'], '5/9/2022', [null]],
    ['dateTime', undefined, '2022-09-05T07:00:00.000Z', ['2022-09-05T07:00:00.000Z'], 5, [null]],
    ['createdTime', undefined, '2022-08-29', ['2022-08-29'], 'soon', [null]],
    [
      'lastModifiedTime',
      undefined,
      '2022-08-29T09:00:00+02:00',
      ['2022-08-29T07:00:00.000Z'],
      false,
      [null],
    ],
    ['singleSelect', choices('A|B'), 'A|B', ['A/B'], 4, ['4']],
    ['externalSyncSource', choices('Sync'), 'Sync', ['Sync'], 4, ['4']],
    ['multipleSelects', choices('A|B', 'C'), ['A|B', 'C', 'New'], ['A/B|C|New'], 4, ['4']],
    [
      'singleCollaborator',
      undefined,
      person,
      ['usr1', 'Ada', 'ada@x.test'],
      'x',
      ['x', null, null],
    ],
    ['createdBy', undefined, person, ['usr1', 'Ada', 'ada@x.test'], 5, ['5', null, null]],
    ['lastModifiedBy', undefined, { id: 'usr2' }, ['usr2', null, null], 5, ['5', null, null]],
    [
      'multipleCollaborators',
      undefined,
      [person],
      ['usr1', 'Ada', 'ada@x.test'],
      'x',
      ['x', null, null],
    ],
    ['multipleRecordLinks', links, ['rec1', 'rec2'], ['rec1|rec2'], 5, ['5']],
    [
      'multipleAttachments',
      undefined,
      [{ id: 'att1', filename: 'a|b.pdf' }],
      ['a/b.pdf'],
      5,
      ['5'],
    ],
    ['barcode', undefined, { type: 'upce', text: '0123' }, ['0123'], { text: 5 }, ['5']],
    ['aiText', undefined, { state: 'generated', value: 'hi', isStale: false }, ['hi'], 5, ['5']],
    ['somethingNew', undefined, { a: [1] }, ['{"a":[1]}'], 'x', ['x']],
  ])('%s: full, missing, null, wrong', (type, options, full, cells, wrong, wrongCells) => {
    const empty = cells.map(() => null);
    expect(read({ type, options }, full)).toEqual({ cells, codes: [] });
    expect(read({ type, options })).toEqual({ cells: empty, codes: [] });
    expect(read({ type, options }, null)).toEqual({ cells: empty, codes: [] });
    // A column of type `other` takes anything: attachments are saved like an unknown type.
    const codes = ['somethingNew', 'multipleAttachments'].includes(type) ? [] : ['odd_cells'];
    expect(read({ type, options }, wrong)).toEqual({ cells: wrongCells, codes });
  });

  it('keeps empty text, empty lists and `false` as nothing', () => {
    expect(read({ type: 'singleLineText' }, '')).toEqual({ cells: [null], codes: [] });
    expect(read({ type: 'multipleSelects' }, [])).toEqual({ cells: [null], codes: [] });
    expect(read({ type: 'somethingNew' }, [])).toEqual({ cells: [null], codes: [] });
    expect(read({ type: 'checkbox' }, false)).toEqual({ cells: [null], codes: [] });
    expect(read({ type: 'number' }, Number.NaN)).toEqual({ cells: [null], codes: ['odd_cells'] });
  });

  it('keeps a type that is new as JSON text, whatever its members are called', () => {
    const cell = (value: unknown) => read({ type: 'somethingNew' }, value);
    expect(cell({ state: 'open', city: 'X' })).toEqual({
      cells: ['{"state":"open","city":"X"}'],
      codes: [],
    });
    expect(cell({ text: 't', lang: 'en' })).toEqual({
      cells: ['{"text":"t","lang":"en"}'],
      codes: [],
    });
    expect(cell([{ id: 'x', text: 'a|b' }])).toEqual({
      cells: ['[{"id":"x","text":"a|b"}]'],
      codes: [],
    });
    expect(cell({ state: 'failed', error: 'e' })).toEqual({
      cells: ['{"state":"failed","error":"e"}'],
      codes: [],
    });
  });

  it('is not led astray by members Airtable may add to files, people and links', () => {
    const more = { state: 'active', text: 't' };
    expect(
      read({ type: 'multipleAttachments' }, [{ id: 'a', filename: 'x.pdf', ...more }]),
    ).toEqual({ cells: ['x.pdf'], codes: [] });
    expect(read({ type: 'singleCollaborator' }, { ...person, ...more })).toEqual({
      cells: ['usr1', 'Ada', 'ada@x.test'],
      codes: [],
    });
    expect(read({ type: 'multipleRecordLinks' }, [{ id: 'rec1', name: 'A', ...more }])).toEqual({
      cells: ['rec1'],
      codes: [],
    });
  });

  it('gives the record id and createdTime', () => {
    const row = airtableRow(
      { id: 'rec9', createdTime: '2022-09-05T07:00:00Z', fields: {} },
      saved(),
    );
    expect(row?.cells).toEqual(['rec9', '2022-09-05T07:00:00.000Z']);
  });

  it('gives no row without a text id or an object of fields', () => {
    const odd: unknown[] = [
      undefined,
      null,
      5,
      [],
      {},
      { id: 'r' },
      { id: 5, fields: {} },
      { id: '\u0000', fields: {} },
      { id: 'r', fields: [] },
      { id: 'r', fields: null },
    ];
    for (const record of odd) expect(airtableRow(record, saved())).toBeNull();
  });
});

describe('lists', () => {
  it('joins several values by `|`, one inside written `/`, nothing as null', () => {
    const lookup = { type: 'multipleLookupValues', options: result('singleLineText') };
    expect(read(lookup, ['a|b', null, '', 'c'])).toEqual({ cells: ['a/b|c'], codes: [] });
    expect(read(lookup, [null, ''])).toEqual({ cells: [null], codes: [] });
    expect(read(lookup, [1, true, ['x', ['y']]])).toEqual({ cells: ['1|true|x|y'], codes: [] });
  });

  it('joins a computed list although the schema says one value', () => {
    const formula = { type: 'formula', options: result('number') };
    expect(read(formula, [1, 2])).toEqual({ cells: ['1|2'], codes: [] });
    expect(read(formula, [1, 'x'])).toEqual({ cells: ['1'], codes: ['odd_cells'] });
  });

  it('takes links given as objects', () => {
    expect(read({ type: 'multipleRecordLinks' }, [{ id: 'rec1', name: 'A' }])).toEqual({
      cells: ['rec1'],
      codes: [],
    });
  });

  it('lists attachments of the fields asked for', () => {
    const record = {
      fields: {
        a: [{ id: 'att1', filename: 'x.pdf', size: 3 }, { filename: 'no id' }, null],
        b: [{ id: 'att2', filename: 'y', size: -1 }],
        c: [{ id: 'att3', filename: 'z' }],
      },
    };
    expect(attachmentsOf(record, ['a', 'b', 'a', 'none', '__proto__'])).toEqual({
      files: [
        { id: 'att1', name: 'x.pdf', size: 3 },
        { id: 'att2', name: 'y', size: null },
      ],
      // The one without an id and the empty place.
      broken: 2,
    });
    expect(attachmentsOf(null, ['a'])).toEqual({ files: [], broken: 0 });
    expect(attachmentsOf(record, undefined as never)).toEqual({ files: [], broken: 0 });
  });

  it('counts a value of attachments that is there and no list', () => {
    for (const value of ['x.pdf', '', 0, false, { id: 'att1', filename: 'x' }]) {
      expect(attachmentsOf({ fields: { a: value } }, ['a'])).toEqual({ files: [], broken: 1 });
    }
    for (const value of [null, undefined, []]) {
      expect(attachmentsOf({ fields: { a: value } }, ['a'])).toEqual({ files: [], broken: 0 });
    }
  });
});

describe('currency', () => {
  const money = (symbol: unknown) => ({ type: 'currency', options: { symbol } });

  it.each([
    ['€', 'EUR'],
    ['£', 'GBP'],
    ['zł', 'PLN'],
    ['₹', 'INR'],
    ['₺', 'TRY'],
    ['₴', 'UAH'],
    ['₪', 'ILS'],
    ['₩', 'KRW'],
    ['USD', 'USD'],
  ])('%s is %s', (symbol, code) => {
    expect(saved(money(symbol))[3]?.options).toEqual([{ value: code, label: symbol }]);
    expect(read(money(symbol), 1)).toEqual({ cells: ['1', code], codes: [] });
    expect(noticesOfFields(money(symbol))).toEqual([]);
  });

  it.each(['$', 'kr', '¥', 'ZZZ', 'usd', '', undefined, 5, '__proto__'])(
    '%s is not read',
    (symbol) => {
      expect(saved(money(symbol))[3]?.options).toBeUndefined();
      expect(read(money(symbol), 1)).toEqual({ cells: ['1', null], codes: [] });
      expect(noticesOfFields(money(symbol))).toEqual([
        { code: 'currency_not_read', column: 'F1', count: 1 },
      ]);
    },
  );

  it('reads a symbol with spaces round it', () => {
    expect(saved(money(' € '))[3]?.options).toEqual([{ value: 'EUR', label: '€' }]);
  });

  it('has no code without an amount, zero being one', () => {
    expect(read(money('€'), 0)).toEqual({ cells: ['0', 'EUR'], codes: [] });
    expect(read(money('€'))).toEqual({ cells: [null, null], codes: [] });
    expect(read(money('€'), { error: '#ERROR!' })).toEqual({
      cells: [null, null],
      codes: ['error_cells'],
    });
  });
});

describe('computed', () => {
  it('reads a formula and a rollup by the type of the result, with its extra columns', () => {
    for (const type of ['formula', 'rollup']) {
      const money = { type, options: result('currency', { symbol: '£' }) };
      expect(saved(money)[1]?.type).toBe('money');
      expect(read(money, 2)).toEqual({ cells: ['2', 'GBP'], codes: [] });
      expect(saved({ type })[1]?.type).toBe('text');
      expect(read({ type }, 'x')).toEqual({ cells: ['x'], codes: [] });
      expect(read({ type }, 2)).toEqual({ cells: ['2'], codes: ['odd_cells'] });
    }
  });

  it('gives a formula that is a select no options unless the result names them', () => {
    const bare = { type: 'formula', options: result('singleSelect') };
    expect(saved(bare)[1]).toMatchObject({ type: 'choice' });
    expect(saved(bare)[1]?.options).toBeUndefined();
    expect(read(bare, 'A|B')).toEqual({ cells: ['A/B'], codes: [] });
    const named = { type: 'formula', options: result('singleSelect', choices('A')) };
    expect(saved(named)[1]?.options).toEqual([{ value: 'A', label: 'A' }]);
  });

  const lookup = (type: string, options?: unknown) => ({
    type: 'multipleLookupValues',
    options: result(type, options),
  });

  it('reads a lookup by the type of the result', () => {
    expect(saved(lookup('singleSelect', choices('A')))[1]?.type).toBe('multiChoice');
    expect(read(lookup('multipleSelects'), ['A', 'B'])).toEqual({ cells: ['A|B'], codes: [] });
    const link = lookup('multipleRecordLinks', { linkedTableId: 'tblTwo' });
    expect(saved(link)[1]).toMatchObject({ type: 'reference', refersTo: 'appAAA:tblTwo' });
    expect(saved(lookup('createdBy')).map((f) => f.type)).toEqual([
      'text',
      'user',
      'dateTime',
      'text',
      'email',
    ]);
    expect(saved(lookup('currency', { symbol: '€' })).map((f) => f.type)).toEqual([
      'text',
      'text',
      'dateTime',
    ]);
    expect(read(lookup('number'), [1, 2.5])).toEqual({ cells: ['1|2.5'], codes: [] });
    expect(read(lookup('barcode'), [{ text: 'a' }, { text: 'b' }])).toEqual({
      cells: ['a|b'],
      codes: [],
    });
    expect(read(lookup('aiText'), [{ state: 'generated', value: 'v' }])).toEqual({
      cells: ['v'],
      codes: [],
    });
    expect(read(lookup('multipleAttachments'), [{ id: 'att1', filename: 'f' }])).toEqual({
      cells: ['f'],
      codes: [],
    });
    expect(saved({ type: 'multipleLookupValues' })[1]?.type).toBe('text');
  });

  it('follows a result of a result, and stops in a schema that is deep', () => {
    let deep: unknown = { type: 'number' };
    for (let i = 0; i < 10_000; i += 1) deep = { type: 'formula', options: { result: deep } };
    expect(saved(deep as Schema)[1]?.type).toBe('text');
    expect(saved(lookup('formula', result('number')))[1]?.type).toBe('text');
    expect(saved({ type: 'formula', options: result('rollup', result('number')) })[1]?.type).toBe(
      'number',
    );
  });
});

describe('people', () => {
  const many = { type: 'multipleCollaborators' };

  it('keeps the places, an unknown one empty', () => {
    const value = [
      { id: 'u1', email: 'a|b@x.test' },
      { id: 'u2', name: 'B|C' },
    ];
    expect(read(many, value)).toEqual({
      cells: ['u1|u2', '|B/C', 'a/b@x.test|'],
      codes: [],
    });
  });

  it('is null when all are unknown', () => {
    expect(read(many, [{ id: 'u1' }, { id: 'u2' }])).toEqual({
      cells: ['u1|u2', null, null],
      codes: [],
    });
    expect(read(many, [])).toEqual({ cells: [null, null, null], codes: [] });
  });

  it('leaves out an error and counts it once', () => {
    expect(read(many, [{ error: 'x' }, { id: 'u1', name: 'A' }, { error: 'y' }])).toEqual({
      cells: ['u1', 'A', null],
      codes: ['error_cells'],
    });
  });
});

describe('notices', () => {
  it('names the fields that are special', () => {
    expect(
      noticesOfFields(
        { type: 'percent' },
        { type: 'duration' },
        { type: 'newThing' },
        { type: 'formula', options: result('percent') },
        { type: 'count', options: { isValid: false } },
      ),
    ).toEqual([
      { code: 'percent_as_fraction', column: 'F1', count: 1 },
      { code: 'duration_in_seconds', column: 'F2', count: 1 },
      { code: 'field_unknown', column: 'F3', count: 1 },
      { code: 'percent_as_fraction', column: 'F4', count: 1 },
      { code: 'field_broken', count: 1 },
    ]);
  });

  it('has no column for a field without a name, or without a column', () => {
    expect(
      noticesOfFields(
        { type: 'percent', name: '' },
        { type: 'percent', name: '\u0000' },
        { type: 'button', name: '' },
        { type: 'button', name: 'Send' },
        { type: 'count', name: 'Broken', options: { isValid: false } },
      ),
    ).toEqual([
      { code: 'percent_as_fraction', count: 2 },
      { code: 'field_left_out', count: 2 },
      { code: 'field_broken', count: 1 },
    ]);
  });

  it('counts an error in an unnamed field without a column, on the saved fields', () => {
    const fields = saved({ type: 'percent', name: '' });
    expect(fields[1]?.column).toBe('column_2');
    const row = airtableRow({ id: 'r', fields: { fld1: { specialValue: 'NaN' } } }, fields);
    expect(row?.cells).toEqual(['r', null, null]);
    expect(row?.notices).toEqual([{ code: 'error_cells', count: 1 }]);
  });

  it('tells an AI text that is not ready from an empty one, and errors in any column', () => {
    const ai = { type: 'aiText' };
    expect(read(ai, { state: 'empty', value: null })).toEqual({ cells: [null], codes: [] });
    expect(read(ai, { state: 'loading', value: 'old' })).toEqual({
      cells: [null],
      codes: ['ai_not_ready'],
    });
    expect(read(ai, { state: 'error', errorType: 'e', value: null })).toEqual({
      cells: [null],
      codes: ['ai_not_ready'],
    });
    for (const type of ['singleLineText', 'checkbox', 'date', 'singleSelect', 'somethingNew']) {
      expect(read({ type }, { error: '#ERROR!' })).toEqual({
        cells: [null],
        codes: ['error_cells'],
      });
      expect(read({ type }, [{ specialValue: 'NaN' }])).toEqual({
        cells: [null],
        codes: ['error_cells'],
      });
    }
  });

  it('counts a cell once, however many values of it are wrong', () => {
    const fields = saved({ type: 'formula', options: result('number') });
    const row = airtableRow({ id: 'r', fields: { fld1: ['x', { error: 'a' }, 'y'] } }, fields);
    expect(row?.notices).toEqual([
      { code: 'error_cells', column: 'F1', count: 1 },
      { code: 'odd_cells', column: 'F1', count: 1 },
    ]);
  });

  it('gives no column to a field that is not valid or whose id cannot be a key', () => {
    const fields = [
      { id: 'fld1', name: 'A', type: 'number', isValid: false },
      { id: 'fld2:name', name: 'B', type: 'number' },
      { id: 'f'.repeat(201), name: 'C', type: 'number' },
      { name: 'D', type: 'number' },
      { id: 'fld5', name: 'E', type: 'number' },
    ];
    const answer = airtableFields(BASE, { fields }, TABLES);
    expect(answer.fields.map((f) => f.key)).toEqual(['id', 'fld5', 'createdTime']);
    expect(answer.notices).toEqual([{ code: 'field_broken', count: 4 }]);
  });

  it('counts by column', () => {
    const row = airtableRow(
      { id: 'r', fields: { fld1: 'x', fld2: 'y' } },
      saved({ type: 'number' }, { type: 'number' }),
    );
    expect(row?.notices).toEqual([
      { code: 'odd_cells', column: 'F1', count: 1 },
      { code: 'odd_cells', column: 'F2', count: 1 },
    ]);
  });
});

describe('hostile', () => {
  it('reads fields named `__proto__` and no member it does not own', () => {
    const schema = table({ type: 'singleLineText', id: '__proto__', name: '__proto__' });
    const { fields } = airtableFields(BASE, schema, TABLES);
    const joined = joinFields([{ items: fields, cursor: null }]).fields;
    const record = JSON.parse('{"id":"r","fields":{"__proto__":"v"}}');
    expect(airtableRow(record, joined)?.cells).toEqual(['r', 'v', null]);
    expect(airtableRow({ id: 'r', fields: {} }, joined)?.cells).toEqual(['r', null, null]);
    const inherited = saved({ type: 'singleLineText', id: 'toString' });
    expect(airtableRow({ id: 'r', fields: {} }, inherited)?.cells).toEqual(['r', null, null]);
  });

  it('takes a value of 100,000 characters and names that long', () => {
    const long = 'a'.repeat(100_000);
    expect(read({ type: 'multilineText' }, long).cells).toEqual([long]);
    const fields = saved(
      { type: 'currency', name: long },
      { type: 'singleSelect', options: choices(long) },
    );
    for (const field of fields) expect(field.column.length).toBeLessThanOrEqual(100_000);
  });

  it('takes a value that is deep', () => {
    let list: unknown = 'x';
    let object: unknown = 'x';
    for (let i = 0; i < 20_000; i += 1) {
      list = [list];
      object = { a: object };
    }
    expect(read({ type: 'multipleSelects' }, list).cells).toEqual(['x']);
    expect(read({ type: 'somethingNew' }, object)).toEqual({ cells: [null], codes: ['odd_cells'] });
    const loop: unknown[] = ['x'];
    loop.push(loop);
    expect(read({ type: 'multipleSelects' }, loop).cells).toEqual(['x']);
  });

  it('takes a schema that is no object, and whatever else it is given', () => {
    const odd: unknown[] = [undefined, null, 0, 'x', [], {}, { fields: 'x' }, Symbol('s')];
    for (const schema of odd) {
      const { fields } = airtableFields(BASE, schema, schema);
      expect(fields.map((f) => f.key)).toEqual(['id', 'createdTime']);
      expect(airtableRow({ id: 'r', fields: {} }, schema as never)?.cells).toEqual([]);
    }
    expect(airtableFields(null as never, { fields: odd }, undefined).notices).toEqual([
      { code: 'field_broken', count: 8 },
    ]);
    const fields = [null, 5, {}, { key: 5 }] as never;
    expect(airtableRow({ id: 'r', fields: {} }, fields)?.cells).toEqual([null, null, null, null]);
  });

  it('gives 500 fields so that only the last of the customer is lost', () => {
    const types = ['singleCollaborator', 'currency', 'singleLineText'];
    const schema = Array.from({ length: 500 }, (_, i) => ({ type: types[i % 3] as string }));
    const { fields } = airtableFields(BASE, table(...schema), TABLES);
    const kept = joinFields([{ items: fields, cursor: null }]).fields;
    expect(kept).toHaveLength(500);
    expect(kept[0]?.key).toBe('id');
    expect(kept[1]?.key).toBe('fld1');
    expect(kept[499]?.key).toBe('fld499');
  });

  it('cuts 500 people fields at 1,000 items and counts the rest', () => {
    const schema = Array.from({ length: 500 }, () => ({ type: 'multipleCollaborators' }));
    const { fields, notices } = airtableFields(BASE, table(...schema), TABLES);
    expect(fields).toHaveLength(1000);
    expect(notices).toEqual([{ code: 'too_many_fields', count: 502 }]);
  });

  it('never gives more notices than the runner takes', () => {
    const schema = Array.from({ length: 3000 }, () => ({ type: 'percent' }));
    const { notices } = airtableFields(BASE, table(...schema), TABLES);
    expect(notices.length).toBeLessThanOrEqual(1000);
    const percents = notices.filter((n) => n.code === 'percent_as_fraction');
    expect(percents.length).toBeGreaterThan(900);
    expect(percents.reduce((sum, n) => sum + n.count, 0)).toBe(3000);
    expect(notices.at(-1)).toEqual({ code: 'too_many_fields', count: 2002 });
  });

  it('takes long names with a notice in every cell without seconds of CPU', () => {
    const names = Array.from({ length: 498 }, (_, i) => `${'n'.repeat(8_000)}${i}`);
    const fields: SourceField[] = names.map((name, i) => ({
      key: `fld${i}`,
      column: name,
      label: name,
      custom: true,
      type: 'number',
    }));
    const value = [{ error: '#ERROR!' }, { state: 'x' }, 'x'];
    const cells = Object.fromEntries(fields.map((field) => [field.key, value]));
    const before = process.cpuUsage();
    const rows = Array.from({ length: 100 }, (_, i) =>
      airtableRow({ id: `rec${i}`, fields: cells }, fields),
    );
    const notices = sumNotices(rows.flatMap((row) => row?.notices ?? []));
    const spent = process.cpuUsage(before);
    // About 7 s when each notice makes a text of its code and name.
    expect((spent.user + spent.system) / 1000).toBeLessThan(2_000);
    expect(notices.length).toBeLessThanOrEqual(1_000);
    expect(notices.reduce((sum, notice) => sum + notice.count, 0)).toBe(498 * 100 * 3);
  });

  it('reads 100 records of 500 fields in under 200 ms of CPU', () => {
    const schema = Array.from({ length: 499 }, () => ({ type: 'singleLineText' }));
    const fields = saved(...schema);
    expect(fields).toHaveLength(500);
    const record = {
      id: 'r',
      fields: Object.fromEntries(schema.map((_, i) => [`fld${i + 1}`, `value ${i}`])),
    };
    for (let i = 0; i < 10; i += 1) airtableRow(record, fields);
    // The least of five rounds: a busy machine adds to one, never takes from it. About 30 ms; a code
    // that goes through the record for each column takes more than the limit in every round.
    const rounds = Array.from({ length: 5 }, () => {
      const before = process.cpuUsage();
      for (let i = 0; i < 100; i += 1) airtableRow(record, fields);
      const spent = process.cpuUsage(before);
      return (spent.user + spent.system) / 1000;
    });
    expect(Math.min(...rounds)).toBeLessThan(200);
  });
});
