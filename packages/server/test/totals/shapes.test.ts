// TS9MS04: the shapes of figure and chart blocks (design part 32, 2.17 step 1). Pure, no database.
import type { Expr, ExprNode, FieldDef, Operand, RecordTypeDef, SchemaView } from '@erp/records';
import type { TotalsShape } from '@erp/records/rollup-plan';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { defineTotalsShapes, totalsShapesOf } from '../../src/totals/shapes.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const id = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const TYPE_ID = id(1);
const OTHER_TYPE_ID = id(2);
const field = (n: number, key: string, type: FieldDef['type']): FieldDef => ({
  id: id(0x100 + n),
  key,
  type,
  ...(type === 'choice' ? { options: [{ id: 'a' }, { id: 'b' }] } : {}),
});
const FIELDS = {
  amount: field(1, 'amount', 'money'),
  qty: field(2, 'qty', 'number'),
  status: field(3, 'status', 'choice'),
  due: field(4, 'due', 'date'),
  closed: field(5, 'closed', 'date'),
  at: field(6, 'at', 'dateTime'),
  note: field(7, 'note', 'longText'),
  tags: field(8, 'tags', 'multiChoice'),
  title: field(9, 'title', 'text'),
};
const F = Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v.id])) as Record<
  keyof typeof FIELDS,
  string
>;
const type: RecordTypeDef = {
  id: TYPE_ID,
  key: 'deal',
  storage: 'json',
  fields: Object.values(FIELDS),
};
const other: RecordTypeDef = { id: OTHER_TYPE_ID, key: 'other', storage: 'json', fields: [] };
const schema: SchemaView = { types: [type, other] };

const fld = (name: string): Operand => ({ field: name });
const val = (value: string | number | boolean): Operand => ({ value });
const vr = (name: string): Operand => ({ var: name }) as Operand;
const e = (root: ExprNode): Expr => ({ v: 1, root });
const eq = (left: Operand, right: Operand): ExprNode => ({ op: 'eq', left, right });
const op2 = (o: 'lt' | 'lte' | 'gt' | 'gte' | 'contains') => (left: Operand, right: Operand) =>
  ({ op: o, left, right }) as ExprNode;
const [lt, , gt, gte, contains] = (['lt', 'lte', 'gt', 'gte', 'contains'] as const).map(op2) as [
  ReturnType<typeof op2>,
  ReturnType<typeof op2>,
  ReturnType<typeof op2>,
  ReturnType<typeof op2>,
  ReturnType<typeof op2>,
];
const and = (...args: ExprNode[]): ExprNode => ({ op: 'and', args });
const inList = (left: Operand, right: Operand[]): ExprNode => ({ op: 'in', left, right });

const count = { fn: 'count' };
const shapes = (blockType: string, settings: unknown): TotalsShape[] =>
  totalsShapesOf({ type: blockType, settings }, schema);
const figure = (extra: Record<string, unknown>) =>
  shapes('figure', { typeId: TYPE_ID, measure: count, ...extra });
const chart = (extra: Record<string, unknown>) =>
  shapes('chart', { typeId: TYPE_ID, measure: count, groupBy: { field: F.status }, ...extra });
const plain = (dateField: string | null, dims: string[], measures: string[]): TotalsShape[] => [
  { typeId: TYPE_ID, dateField, dims, measures },
];
const unplannable = (reason: string): TotalsShape[] => [
  { typeId: TYPE_ID, unplannable: reason as never },
];

describe('figure measure', () => {
  it('count asks for no measured field, with or without a stray field', () => {
    expect(figure({})).toEqual(plain(null, [], []));
    expect(figure({ measure: { fn: 'count', field: 42 } })).toEqual(plain(null, [], []));
  });
  it('sum and avg of a number, a money and a system number field', () => {
    expect(figure({ measure: { fn: 'sum', field: F.amount } })).toEqual(
      plain(null, [], [F.amount]),
    );
    expect(figure({ measure: { fn: 'avg', field: F.qty } })).toEqual(plain(null, [], [F.qty]));
    expect(figure({ measure: { fn: 'sum', field: 'version' } })).toEqual(
      plain(null, [], ['version']),
    );
  });
  it('a field that cannot be totalled or does not exist is a measure problem', () => {
    for (const field of [F.title, F.due, F.status, 'nope', 'id', '']) {
      expect(figure({ measure: { fn: 'sum', field } })).toEqual(unplannable('measure'));
    }
    expect(figure({ measure: { fn: 'sum' } })).toEqual(unplannable('measure'));
  });
});

describe('figure filter', () => {
  it('sets on a groupable field are dimensions, sorted and unique', () => {
    const filter = e(
      and(
        eq(fld(F.status), val('a')),
        inList(fld(F.title), [val('x'), val('y')]),
        eq(fld('ownerId'), vr('user.id')),
      ),
    );
    expect(figure({ filter })).toEqual(plain(null, [F.status, F.title, 'ownerId'].sort(), []));
  });
  it('variables count as some value', () => {
    expect(figure({ filter: e(eq(fld(F.status), vr('page.x'))) })).toEqual(
      plain(null, [F.status], []),
    );
  });
  it('a set on a date field makes it the date field', () => {
    expect(figure({ filter: e(eq(fld(F.due), val('2026-01-01'))) })).toEqual(plain(F.due, [], []));
  });
  it('ranges on a date or date-time field make it the date field', () => {
    expect(
      figure({
        filter: e(and(gte(fld(F.due), val('2026-01-01')), lt(fld(F.due), val('2027-01-01')))),
      }),
    ).toEqual(plain(F.due, [], []));
    expect(figure({ filter: e(gt(fld(F.at), val('2026-01-01T00:00:00.000Z'))) })).toEqual(
      plain(F.at, [], []),
    );
    expect(figure({ filter: e(gte(fld('createdAt'), vr('page.from'))) })).toEqual(
      plain('createdAt', [], []),
    );
  });
  it('a number range is not served', () => {
    expect(figure({ filter: e(gt(fld(F.qty), val(3))) })).toEqual(unplannable('filter'));
  });
  it('a set on id, on a non-groupable field or on a date-time is not served', () => {
    expect(figure({ filter: e(eq(fld('id'), val(id(9)))) })).toEqual(unplannable('filter'));
    expect(figure({ filter: e(inList(fld(F.qty), [val(1)])) })).toEqual(plain(null, [F.qty], []));
    expect(figure({ filter: e(eq(fld(F.amount), val(1))) })).toEqual(unplannable('filter'));
    expect(figure({ filter: e(eq(fld(F.at), val('2026-01-01T00:00:00.000Z'))) })).toEqual(
      unplannable('filter'),
    );
  });
  it('a condition that does not reduce is a filter problem', () => {
    expect(
      figure({ filter: e({ op: 'not', arg: eq(fld(F.status), val('a')) } as ExprNode) }),
    ).toEqual(unplannable('filter'));
    expect(figure({ filter: e(contains(fld(F.title), val('x'))) })).toEqual(unplannable('filter'));
    expect(figure({ filter: e(eq(fld('unknown_field'), val('x'))) })).toEqual(
      unplannable('filter'),
    );
  });
  it('two date fields are unplannable', () => {
    const filter = e(
      and(gte(fld(F.due), val('2026-01-01')), gte(fld(F.closed), val('2026-01-01'))),
    );
    expect(figure({ filter })).toEqual(unplannable('dateFields'));
  });
  it('a sum with a filter gives both', () => {
    expect(
      figure({
        measure: { fn: 'sum', field: F.amount },
        filter: e(and(eq(fld(F.status), val('a')), gte(fld(F.due), val('2026-01-01')))),
      }),
    ).toEqual(plain(F.due, [F.status], [F.amount]));
  });
});

describe('chart groupBy', () => {
  it('without a period a groupable field is a dimension', () => {
    expect(chart({})).toEqual(plain(null, [F.status], []));
    expect(chart({ groupBy: { field: F.title } })).toEqual(plain(null, [F.title], []));
  });
  it('with a period the field is the date field', () => {
    for (const [f, period] of [
      [F.due, 'month'],
      [F.at, 'day'],
      ['createdAt', 'week'],
    ] as const) {
      expect(chart({ groupBy: { field: f, period } })).toEqual(plain(f, [], []));
    }
  });
  it('a date field without a period is the date field, a date-time is not served', () => {
    expect(chart({ groupBy: { field: F.due } })).toEqual(plain(F.due, [], []));
    expect(chart({ groupBy: { field: F.at } })).toEqual(unplannable('group'));
  });
  it('a field that cannot be grouped is a group problem', () => {
    for (const groupBy of [
      { field: F.note },
      { field: F.tags },
      { field: F.amount },
      { field: 'id' },
      { field: 'nope' },
      { field: F.status, period: 'month' },
      { field: F.due, period: 'decade' },
    ]) {
      expect(chart({ groupBy })).toEqual(unplannable('group'));
    }
  });
  it('joins the group key, the filter and the measure', () => {
    expect(
      chart({
        groupBy: { field: F.due, period: 'month' },
        measure: { fn: 'avg', field: F.amount },
        filter: e(eq(fld(F.status), val('a'))),
      }),
    ).toEqual(plain(F.due, [F.status], [F.amount]));
    expect(
      chart({
        groupBy: { field: F.status },
        filter: e(inList(fld(F.status), [val('a'), val('b')])),
      }),
    ).toEqual(plain(null, [F.status], []));
  });
  it('two date fields are unplannable', () => {
    expect(
      chart({
        groupBy: { field: F.due, period: 'month' },
        filter: e(gte(fld(F.closed), val('2026-01-01'))),
      }),
    ).toEqual(unplannable('dateFields'));
    expect(
      chart({
        groupBy: { field: F.due, period: 'month' },
        filter: e(gte(fld(F.due), vr('page.a'))),
      }),
    ).toEqual(plain(F.due, [], []));
  });
});

describe('totalsShapesOf', () => {
  it('an unknown block type has no shape', () => {
    expect(shapes('text', { typeId: TYPE_ID })).toEqual([]);
    expect(shapes('constructor', {})).toEqual([]);
    expect(shapes('__proto__', null)).toEqual([]);
  });
  it('a type not in the schema', () => {
    expect(figure({ typeId: id(99) })).toEqual([{ typeId: id(99), unplannable: 'type' }]);
  });
  it('a type with no fields still plans a count', () => {
    expect(shapes('figure', { typeId: OTHER_TYPE_ID, measure: count })).toEqual([
      { typeId: OTHER_TYPE_ID, dateField: null, dims: [], measures: [] },
    ]);
  });
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'x'],
    ['a number', 7],
    ['an array', [{ typeId: TYPE_ID }]],
    ['no typeId', { measure: count }],
    ['typeId a number', { typeId: 5, measure: count }],
    ['typeId an object', { typeId: {}, measure: count }],
  ])('settings %s', (_n, settings) => {
    for (const blockType of ['figure', 'chart']) {
      expect(shapes(blockType, settings)).toEqual([{ typeId: null, unplannable: 'settings' }]);
    }
  });
  it.each([
    ['measure missing', { typeId: TYPE_ID, groupBy: { field: F.status } }, 'measure'],
    ['measure null', { typeId: TYPE_ID, measure: null }, 'measure'],
    ['measure a string', { typeId: TYPE_ID, measure: 'count' }, 'measure'],
    ['fn median', { typeId: TYPE_ID, measure: { fn: 'median', field: F.qty } }, 'measure'],
    ['fn missing', { typeId: TYPE_ID, measure: {} }, 'measure'],
    ['field 42', { typeId: TYPE_ID, measure: { fn: 'sum', field: 42 } }, 'measure'],
    ['field null', { typeId: TYPE_ID, measure: { fn: 'avg', field: null } }, 'measure'],
    ['groupBy a string', { typeId: TYPE_ID, measure: count, groupBy: 'x' }, 'group'],
    ['groupBy missing', { typeId: TYPE_ID, measure: count }, 'group'],
    ['groupBy an array', { typeId: TYPE_ID, measure: count, groupBy: [F.status] }, 'group'],
    ['groupBy field a number', { typeId: TYPE_ID, measure: count, groupBy: { field: 1 } }, 'group'],
    [
      'groupBy period null',
      { typeId: TYPE_ID, measure: count, groupBy: { field: F.due, period: null } },
      'group',
    ],
    [
      'filter { v: 2 }',
      { typeId: TYPE_ID, measure: count, groupBy: { field: F.status }, filter: { v: 2 } },
      'filter',
    ],
    [
      'filter null',
      { typeId: TYPE_ID, measure: count, groupBy: { field: F.status }, filter: null },
      'filter',
    ],
    [
      'filter a string',
      { typeId: TYPE_ID, measure: count, groupBy: { field: F.status }, filter: 'a' },
      'filter',
    ],
    [
      'deeply odd nesting',
      {
        typeId: TYPE_ID,
        measure: { fn: { fn: [{ fn: 'sum' }] }, field: [[[]]] },
        groupBy: { field: { field: { field: {} } } },
        filter: { v: 1, root: { op: 'and', args: [{ op: 'and', args: [null, [], 3] }] } },
      },
      'measure',
    ],
  ])('chart with %s', (_n, settings, reason) => {
    expect(shapes('chart', settings)).toEqual(unplannable(reason));
  });
  it('a hostile settings object never throws', () => {
    const hostile = new Proxy(
      {},
      {
        get: () => {
          throw new Error('boom');
        },
        getOwnPropertyDescriptor: () => {
          throw new Error('boom');
        },
        has: () => {
          throw new Error('boom');
        },
      },
    );
    expect(() => shapes('figure', hostile)).not.toThrow();
    expect(shapes('figure', hostile)).toEqual([{ typeId: null, unplannable: 'settings' }]);
    const cyclic: Record<string, unknown> = { typeId: TYPE_ID, measure: count };
    cyclic.filter = cyclic;
    expect(figure({ filter: cyclic })).toEqual(unplannable('filter'));
  });
  it('the shape of the same settings is the same on every call', () => {
    const settings = { typeId: TYPE_ID, measure: count, groupBy: { field: F.due, period: 'day' } };
    expect(shapes('chart', settings)).toEqual(shapes('chart', structuredClone(settings)));
  });
});

describe('defineTotalsShapes', () => {
  it('registers a block type, and a later registration replaces it', () => {
    const node = { type: 'report.test', settings: { typeId: TYPE_ID } };
    expect(totalsShapesOf(node, schema)).toEqual([]);
    defineTotalsShapes('report.test', (_s, t) => [
      { typeId: t.id, dateField: null, dims: ['a'], measures: [] },
    ]);
    expect(totalsShapesOf(node, schema)).toEqual([
      { typeId: TYPE_ID, dateField: null, dims: ['a'], measures: [] },
    ]);
    defineTotalsShapes('report.test', (_s, t) => [
      { typeId: t.id, dateField: null, dims: ['b'], measures: [] },
    ]);
    expect(totalsShapesOf(node, schema)).toEqual([
      { typeId: TYPE_ID, dateField: null, dims: ['b'], measures: [] },
    ]);
  });
  it('an extractor that throws gives settings', () => {
    defineTotalsShapes('report.boom', () => {
      throw new Error('x');
    });
    expect(totalsShapesOf({ type: 'report.boom', settings: { typeId: TYPE_ID } }, schema)).toEqual([
      { typeId: TYPE_ID, unplannable: 'settings' },
    ]);
  });
});

describe('a computed field is in no stored totals', () => {
  /** The blocks of the type while the fields of `ids` have a formula. */
  const view = (...ids: string[]): SchemaView => ({
    types: [
      {
        ...type,
        fields: type.fields.map((f) =>
          ids.includes(f.id) ? { ...f, computed: { formula: '1' } } : f,
        ),
      },
    ],
  });
  const of = (blockType: string, settings: Record<string, unknown>, ...ids: string[]) =>
    totalsShapesOf(
      { type: blockType, settings: { typeId: TYPE_ID, measure: count, ...settings } },
      view(...ids),
    );
  const cases: [string, string, Record<string, unknown>, string][] = [
    ['dimension of a chart', F.status, { groupBy: { field: F.status } }, 'group'],
    ['date field of a chart', F.due, { groupBy: { field: F.due, period: 'month' } }, 'group'],
    ['measured field', F.qty, { measure: { fn: 'sum', field: F.qty } }, 'measure'],
    ['filter field with a set', F.title, { filter: e(eq(fld(F.title), val('x'))) }, 'filter'],
    [
      'filter field with a range',
      F.due,
      { filter: e(gte(fld(F.due), val('2026-01-01'))) },
      'filter',
    ],
    [
      'filter field with a variable',
      F.title,
      { filter: e(eq(fld(F.title), vr('page.x'))) },
      'filter',
    ],
  ];
  it.each(cases)(
    'computed-refused: as %s the block is unplannable',
    (_name, ref, settings, why) => {
      const full = { groupBy: { field: 'ownerId' }, ...settings };
      expect(of('chart', full)[0]).not.toHaveProperty('unplannable');
      expect(of('chart', full, ref)).toEqual(unplannable(why));
      // A computed field the block does not name changes nothing.
      expect(of('chart', full, F.note)).toEqual(of('chart', full));
    },
  );
});

type Settings = Record<string, unknown>;
const BLOCKS = ['report.table', 'report.pivot', 'report.chart', 'report.compare'] as const;
type ReportBlock = (typeof BLOCKS)[number];
/** The fewest members each block has, as its settings ask. */
const FEWEST: Record<ReportBlock, Settings> = {
  'report.table': {
    typeId: TYPE_ID,
    groupBy: { field: F.status },
    measures: [{ key: 'n', fn: 'count' }],
  },
  'report.pivot': {
    typeId: TYPE_ID,
    rows: { field: F.status },
    columns: { field: F.title },
    measure: count,
  },
  'report.chart': { typeId: TYPE_ID, groupBy: { field: F.status }, measure: count, kind: 'bar' },
  'report.compare': {
    typeId: TYPE_ID,
    dateFieldId: F.due,
    fromVar: 'from',
    toVar: 'to',
    measure: count,
    compareWith: 'previousYear',
  },
};
const report = (blockType: ReportBlock, extra: Settings = {}) =>
  shapes(blockType, { ...FEWEST[blockType], ...extra });
const range = (fieldId: unknown) => ({ fieldId, fromVar: 'from', toVar: 'to' });
const filter = e(eq(fld('ownerId'), vr('user.id')));
const sum = { fn: 'sum', field: F.amount };
const dims = (...ids: string[]) => ids.sort();

describe('report blocks', () => {
  it('report-shapes: each block with the fewest members', () => {
    expect(report('report.table')).toEqual(plain(null, [F.status], []));
    expect(report('report.pivot')).toEqual(plain(null, dims(F.status, F.title), []));
    expect(report('report.chart')).toEqual(plain(null, [F.status], []));
    expect(report('report.compare')).toEqual(plain(F.due, [], []));
  });

  it('report-shapes: each block with all its members', () => {
    expect(
      report('report.table', {
        filter,
        range: range(F.due),
        thenBy: { field: F.title },
        measures: [
          { key: 'a', ...sum },
          { key: 'b', fn: 'avg', field: F.qty },
          { key: 'c', fn: 'count' },
        ],
        calculated: [{ key: 'd', formula: 'a / c' }],
        totalRow: true,
        sort: { by: 'a', dir: 'asc' },
        limit: 5,
      }),
    ).toEqual(plain(F.due, dims(F.status, F.title, 'ownerId'), dims(F.amount, F.qty)));
    expect(
      report('report.pivot', {
        filter,
        range: range(F.at),
        measure: sum,
        rowTotals: true,
        columnTotals: true,
        maxColumns: 3,
      }),
    ).toEqual(plain(F.at, dims(F.status, F.title, 'ownerId'), [F.amount]));
    expect(
      report('report.chart', {
        filter,
        range: range(F.due),
        seriesBy: { field: F.title },
        measure: sum,
      }),
    ).toEqual(plain(F.due, dims(F.status, F.title, 'ownerId'), [F.amount]));
    expect(report('report.compare', { filter, measure: sum, format: 'compact' })).toEqual(
      plain(F.due, ['ownerId'], [F.amount]),
    );
  });

  it('report-shapes: ten measures are read, and the same field twice is one entry', () => {
    const measures = Array.from({ length: 10 }, (_, i) => ({ key: `m${i}`, ...sum }));
    expect(report('report.table', { measures, thenBy: { field: F.status } })).toEqual(
      plain(null, [F.status], [F.amount]),
    );
    expect(report('report.pivot', { columns: { field: F.status } })).toEqual(
      plain(null, [F.status], []),
    );
    expect(report('report.chart', { seriesBy: { field: F.status } })).toEqual(
      plain(null, [F.status], []),
    );
  });

  it('report-shapes: a period on the field of the range is one date field', () => {
    const month = { field: F.due, period: 'month' };
    expect(report('report.table', { range: range(F.due), groupBy: month })).toEqual(
      plain(F.due, [], []),
    );
    expect(report('report.pivot', { range: range(F.due), rows: month })).toEqual(
      plain(F.due, [F.title], []),
    );
    expect(report('report.chart', { range: range(F.due), seriesBy: month })).toEqual(
      plain(F.due, [F.status], []),
    );
  });

  it('report-shapes: a range on another field than the period gives dateFields', () => {
    const month = { field: F.closed, period: 'month' };
    for (const [blockType, extra] of [
      ['report.table', { range: range(F.due), thenBy: month }],
      ['report.pivot', { range: range(F.due), columns: month }],
      ['report.chart', { range: range(F.due), groupBy: month }],
      ['report.compare', { filter: e(gte(fld(F.closed), val('2026-01-01'))) }],
    ] as const) {
      expect(report(blockType, extra)).toEqual(unplannable('dateFields'));
    }
  });

  it('report-shapes: report.list, report.params and report.export ask for no totals', () => {
    for (const blockType of ['report.list', 'report.params', 'report.export']) {
      expect(shapes(blockType, { typeId: TYPE_ID, measure: count })).toEqual([]);
    }
  });

  const badGroups = [
    null,
    1,
    'status',
    [],
    {},
    { field: 7 },
    { field: 'id' },
    { field: 'nope' },
    { field: '__proto__' },
    { field: F.note },
    { field: F.at },
    { field: F.status, period: 'month' },
    { field: F.due, period: null },
  ];
  const badMeasures = [
    undefined,
    null,
    'count',
    [],
    {},
    { fn: 'max' },
    { fn: 'sum' },
    { fn: 'sum', field: 3 },
    { fn: 'sum', field: F.title },
  ];
  const badDates = [undefined, null, 5, '', 'nope', '__proto__', F.status, F.amount, 'id'];
  const badRanges = [null, 'x', [], 1, ...badDates.map(range)];
  const measuresOf = (m: unknown) => [{ key: 'a', fn: 'count' }, m];
  /** For each block: the member, its wrong values and the reason they give. */
  const cases: Record<ReportBlock, [string, unknown[], string][]> = {
    'report.table': [
      [
        'measures',
        [
          undefined,
          null,
          {},
          'x',
          [],
          Array.from({ length: 11 }, () => ({ fn: 'count' })),
          ...badMeasures.map(measuresOf),
        ],
        'measure',
      ],
      ['filter', [null, 5, {}], 'filter'],
      ['range', badRanges, 'filter'],
      ['groupBy', [undefined, ...badGroups], 'group'],
      ['thenBy', badGroups, 'group'],
    ],
    'report.pivot': [
      ['measure', badMeasures, 'measure'],
      ['filter', [null, 5, {}], 'filter'],
      ['range', badRanges, 'filter'],
      ['rows', [undefined, ...badGroups], 'group'],
      ['columns', [undefined, ...badGroups], 'group'],
    ],
    'report.chart': [
      ['measure', badMeasures, 'measure'],
      ['filter', [null, 5, {}], 'filter'],
      ['range', badRanges, 'filter'],
      ['groupBy', [undefined, ...badGroups], 'group'],
      ['seriesBy', badGroups, 'group'],
    ],
    'report.compare': [
      ['measure', badMeasures, 'measure'],
      ['filter', [null, 5, {}], 'filter'],
      ['dateFieldId', badDates, 'filter'],
    ],
  };

  it.each(BLOCKS)('report-malformed: %s, a member that is wrong or missing', (blockType) => {
    for (const [key, values, reason] of cases[blockType]) {
      for (const value of values) {
        expect(report(blockType, { [key]: value }), `${key} ${JSON.stringify(value)}`).toEqual(
          unplannable(reason),
        );
      }
    }
  });

  it.each(BLOCKS)('report-malformed: %s, a hostile object is never a throw', (blockType) => {
    const boom = () => {
      throw new Error('boom');
    };
    for (const [key] of cases[blockType]) {
      const settings = { ...FEWEST[blockType] };
      Object.defineProperty(settings, key, { get: boom, enumerable: true });
      expect(shapes(blockType, settings), key).toEqual(unplannable('settings'));
    }
    // Members under `__proto__` are not the block's own: they are missing.
    const hidden = JSON.parse(
      `{"typeId":"${TYPE_ID}","__proto__":${JSON.stringify(FEWEST[blockType])}}`,
    );
    expect(shapes(blockType, hidden)).toEqual(unplannable('measure'));
    expect(shapes(blockType, Object.create(FEWEST[blockType]))).toEqual([
      { typeId: null, unplannable: 'settings' },
    ]);
  });

  it('report-computed: a computed field as measure, grouping and range', () => {
    const view = (fieldId: string): SchemaView => ({
      types: [
        {
          ...type,
          fields: type.fields.map((f) =>
            f.id === fieldId ? { ...f, computed: { formula: '1' } } : f,
          ),
        },
      ],
    });
    const of = (blockType: ReportBlock, extra: Settings, computed: string) =>
      totalsShapesOf(
        { type: blockType, settings: { ...FEWEST[blockType], ...extra } },
        view(computed),
      );
    const measures = [{ key: 'a', fn: 'sum', field: F.qty }];
    const measure = { fn: 'sum', field: F.qty };
    expect(of('report.table', { measures }, F.qty)).toEqual(unplannable('measure'));
    for (const blockType of ['report.pivot', 'report.chart', 'report.compare'] as const) {
      expect(of(blockType, { measure }, F.qty)).toEqual(unplannable('measure'));
    }
    expect(of('report.table', {}, F.status)).toEqual(unplannable('group'));
    expect(of('report.table', { thenBy: { field: F.title } }, F.title)).toEqual(
      unplannable('group'),
    );
    expect(of('report.pivot', {}, F.title)).toEqual(unplannable('group'));
    expect(of('report.chart', { seriesBy: { field: F.title } }, F.title)).toEqual(
      unplannable('group'),
    );
    for (const blockType of ['report.table', 'report.pivot', 'report.chart'] as const) {
      expect(of(blockType, { range: range(F.due) }, F.due)).toEqual(unplannable('filter'));
    }
    expect(of('report.compare', {}, F.due)).toEqual(unplannable('filter'));
  });
});
