// `applyPlan`, rules A1 to A8: one row of a table and one object of a plan give the values of a
// record and the list of what could not be read.
import { describe, expect, it } from 'vitest';
import {
  type AppliedRow,
  applyPlan,
  type Cell,
  type IntakePlan,
  type PlanField,
  type PlanIssueCode,
  type PlanObject,
  planIssues,
  planSchema,
  type SourceTable,
  type Transform,
} from '../src/index.ts';
import { HOSTILE_TEXTS, isAppliedRow, LONG_TEXTS } from './generate.ts';
import { goodPlan, goodTables, goodTargets } from './plan-samples.ts';

const text: Transform = { kind: 'text' };

function field(
  key: string,
  from: PlanField['from'],
  transform: Transform = text,
  onError: PlanField['onError'] = 'skip_value',
): PlanField {
  return { to: { fieldKey: key }, from, transform, onError };
}

function object(fields: PlanField[], extra: Partial<PlanObject> = {}): PlanObject {
  return {
    source: 'companies',
    target: { typeKey: 'organisation' },
    match: { by: 'link' },
    fields,
    ...extra,
  };
}

/** One row under these columns. */
function apply(
  fields: PlanField[],
  row: Record<string, Cell>,
  extra: Partial<PlanObject> = {},
  options?: Parameters<typeof applyPlan>[3],
): AppliedRow {
  return applyPlan(object(fields, extra), Object.keys(row), Object.values(row), options);
}

const number: Transform = { kind: 'number', decimal: '.' };
const money: Transform = {
  kind: 'money',
  decimal: '.',
  currency: { column: 'Currency' },
};
const column = (name: string) => ({ column: name });
const oneIssue = (value: string) =>
  apply([field('n', column('N'), number)], { N: value }).issues[0]?.value;

// ---- the good plan

/** The row of each object of the good plan, in the plan's order. */
const GOOD_ROWS: Cell[][] = [
  ['C1', ' Acme AB ', 'acme.se', 'Info@Acme.SE', '08-123 456 78', '1 200', 'partner; vip'],
  ['P1', 'Anna von Berg', 'Anna@Example.com', 'C1', '1980-05-17', 'Yes', 'Swedish'],
  [
    'Roof',
    'R-7',
    '1.234,50',
    'eur',
    'Closed',
    'anna@example.com',
    'C1',
    '5 mars 2024',
    '31/01/2024 14:30',
    'Sven@Example.com',
    'u-17',
  ],
];

function applyGood(at: number): AppliedRow {
  const plan = goodPlan().objects[at] as PlanObject;
  return applyPlan(plan, goodTables()[at]?.columns ?? [], GOOD_ROWS[at] ?? []);
}

describe('applyPlan on the good plan', () => {
  it('good: a company', () => {
    expect(applyGood(0)).toEqual({
      sourceId: 'C1',
      values: {
        name: 'Acme AB',
        website: 'https://acme.se',
        email: 'info@acme.se',
        phone: '+46812345678',
        employees: 1200,
        tags: { options: [{ optionId: 'partner' }, { newOption: 'VIP' }] },
        turnover: { amount: 0, currency: 'SEK' },
      },
      issues: [],
      skip: false,
    });
  });

  it('good: a person', () => {
    expect(applyGood(1)).toEqual({
      sourceId: 'P1',
      values: {
        first_name: 'Anna',
        last_name: 'von Berg',
        email: 'anna@example.com',
        organisation: { reference: { object: 'companies', key: 'C1' } },
        birthday: '1980-05-17',
        newsletter: true,
        language: { option: { optionId: 'sv' } },
      },
      issues: [],
      skip: false,
    });
  });

  it('good: a deal', () => {
    expect(applyGood(2)).toEqual({
      sourceId: null,
      values: {
        name: 'Roof - R-7',
        amount: { amount: 123450, currency: 'EUR' },
        stage: { option: { optionId: 'won' } },
        person: { reference: { object: 'people', key: 'anna@example.com' } },
        organisation: { reference: { object: 'companies', key: 'C1' } },
        close_date: '2024-03-05',
        last_call: '2024-01-31T13:30:00.000Z',
        ownerId: { user: { by: 'email', key: 'sven@example.com' } },
        owner: { user: { by: 'sourceId', key: 'u-17' } },
      },
      issues: [],
      skip: false,
    });
  });
});

describe('A1 source text', () => {
  it('A1: a column the table does not have is empty', () => {
    const applied = apply([field('n', column('Nope'), number)], { N: '5' });
    expect(applied).toEqual({ sourceId: null, values: {}, issues: [], skip: false });
  });

  it('A1: a row that is too short has empty cells', () => {
    const fields = [field('a', column('A')), field('b', column('B'))];
    const applied = applyPlan(object(fields), ['A', 'B'], ['x']);
    expect(applied.values).toEqual({ a: 'x' });
    expect(applied.issues).toEqual([]);
  });

  it('A1: several columns are the trimmed cells that hold something, joined', () => {
    const fields = [field('a', { columns: ['A', 'B', 'Nope', 'C'], join: ' / ' })];
    const applied = apply(fields, { A: ' one ', B: '  \t', C: 'two' });
    expect(applied.values).toEqual({ a: 'one / two' });
  });

  it('A1: several empty columns give no value and no issue', () => {
    const fields = [field('n', { columns: ['A', 'B'], join: '-' }, number)];
    const applied = apply(fields, { A: ' ', B: null });
    expect(applied.values).toEqual({});
    expect(applied.issues).toEqual([]);
  });

  it('A1: a constant is its own text', () => {
    const applied = apply([field('n', { constant: ' 12.5 ' }, number)], {});
    expect(applied.values).toEqual({ n: 12.5 });
  });

  it('A1: a blank source gives no value and no issue', () => {
    const fields = [
      field('a', column('A'), number, 'skip_row'),
      field('b', column('B'), { kind: 'email' }, 'skip_row'),
      field('c', { constant: ' \u00a0 ' }, number, 'skip_row'),
    ];
    const applied = apply(fields, { A: ' \t\n', B: null });
    expect(applied).toEqual({ sourceId: null, values: {}, issues: [], skip: false });
  });

  it('A1: a repeated column name means its first', () => {
    const fields = [field('a', column('A'))];
    expect(applyPlan(object(fields), ['A', 'A'], ['first', 'second']).values).toEqual({
      a: 'first',
    });
    expect(applyPlan(object(fields), ['A', 'A'], [null, 'second']).values).toEqual({});
  });
});

describe('A2 values', () => {
  it('A2: values are keyed by field key, new field key and ownerId', () => {
    const fields: PlanField[] = [
      field('a', column('A')),
      { ...field('a', column('A')), to: { newField: { key: 'b', type: 'text', label: 'B' } } },
      { ...field('a', column('A')), to: { system: 'ownerId' } },
    ];
    expect(Object.keys(apply(fields, { A: 'x' }).values)).toEqual(['a', 'b', 'ownerId']);
  });

  it('A2: a field key __proto__ is an ordinary key and pollutes nothing', () => {
    const fields = [
      field(
        '__proto__',
        { constant: 'yes' },
        {
          kind: 'choice',
          map: {},
          other: 'new',
        },
      ),
      field('constructor', column('A')),
    ];
    const { values } = apply(fields, { A: 'x' });
    expect(Object.getPrototypeOf(values)).toBeNull();
    expect(Object.keys(values)).toEqual(['__proto__', 'constructor']);
    expect(Object.getOwnPropertyDescriptor(values, '__proto__')?.value).toEqual({
      option: { newOption: 'yes' },
    });
    expect(({} as Record<string, unknown>).option).toBeUndefined();
  });

  it('A2: of two fields with one key the first value stays', () => {
    const fields = [field('a', column('A')), field('a', column('B'))];
    expect(apply(fields, { A: 'first', B: 'second' }).values).toEqual({ a: 'first' });
  });

  it('A2: a first field without a value leaves the key to the next', () => {
    const fields = [
      field('a', column('A'), number),
      field('a', column('B'), number),
      field('a', column('C'), number),
    ];
    const applied = apply(fields, { A: 'no', B: '0', C: '2' });
    expect(applied.values).toEqual({ a: 0 });
    expect(applied.issues).toHaveLength(1);
  });
});

describe('A3 issues', () => {
  it('A3: an issue names the key, the column, the text and the code', () => {
    const applied = apply([field('n', column('N'), number)], { N: ' twelve ' });
    expect(applied.issues).toStrictEqual([
      { to: 'n', column: 'N', value: 'twelve', code: 'invalid_number' },
    ]);
    expect(applied.values).toEqual({});
  });

  it('A3: a joined or constant source names no column', () => {
    const fields = [
      field('a', { columns: ['A'], join: '' }, number),
      field('b', { constant: 'b' }, number),
    ];
    expect(apply(fields, { A: 'a' }).issues).toStrictEqual([
      { to: 'a', value: 'a', code: 'invalid_number' },
      { to: 'b', value: 'b', code: 'invalid_number' },
    ]);
  });

  it('A3: the text is cut to 80 characters', () => {
    expect(oneIssue('x'.repeat(80))).toBe('x'.repeat(80));
    expect(oneIssue('x'.repeat(200))).toBe('x'.repeat(80));
  });

  it('A3: the cut does not split a surrogate pair', () => {
    expect(oneIssue(`${'x'.repeat(79)}\u{1f600}y`)).toBe('x'.repeat(79));
    expect(oneIssue(`${'x'.repeat(78)}\u{1f600}y`)).toBe(`${'x'.repeat(78)}\u{1f600}`);
    // A lone half is no pair.
    expect(oneIssue(`${'x'.repeat(79)}\ud800y`)).toBe(`${'x'.repeat(79)}\ud800`);
  });

  it('A3: every field is tried and the issues follow the plan', () => {
    const fields = [
      field('d', column('D'), { kind: 'date', format: 'yyyy-MM-dd' }, 'skip_row'),
      field('a', column('A')),
      field('e', column('E'), { kind: 'email' }),
      field('n', column('N'), number),
    ];
    const applied = apply(fields, { N: 'n', A: 'a', E: 'e', D: 'd' });
    expect(applied.issues.map((issue) => [issue.to, issue.code])).toEqual([
      ['d', 'invalid_date'],
      ['e', 'invalid_email'],
      ['n', 'invalid_number'],
    ]);
    expect(applied.values).toEqual({ a: 'a' });
  });
});

describe('A4 skip', () => {
  const fields = [
    field('a', column('A')),
    field('n', column('N'), number, 'skip_row'),
    field('m', column('M'), number, 'skip_value'),
  ];

  it('A4: an issue of a skip_row field skips the row, the values given all the same', () => {
    const applied = apply(fields, { A: 'x', N: 'n', M: '2' });
    expect(applied.skip).toBe(true);
    expect(applied.values).toEqual({ a: 'x', m: 2 });
  });

  it('A4: an issue of a skip_value field skips nothing', () => {
    const applied = apply(fields, { A: 'x', N: '1', M: 'm' });
    expect(applied.skip).toBe(false);
    expect(applied.issues).toHaveLength(1);
  });

  it('A4: an empty skip_row field skips nothing', () => {
    expect(apply(fields, { A: 'x', N: '', M: '1' }).skip).toBe(false);
  });
});

describe('A5 sourceId', () => {
  const id = (row: Record<string, Cell>) => apply([], row, { sourceId: 'ID' }).sourceId;

  it('A5: it is the trimmed cell of the column', () => {
    expect(id({ ID: ' \tC 1\u00a0' })).toBe('C 1');
  });

  it('A5: a blank cell, a missing column and a short row give null', () => {
    expect(id({ ID: '  ' })).toBeNull();
    expect(id({ ID: null })).toBeNull();
    expect(id({ Other: 'C1' })).toBeNull();
    expect(applyPlan(object([], { sourceId: 'ID' }), ['A', 'ID'], ['a']).sourceId).toBeNull();
  });

  it('A5: without a column for it there is none', () => {
    expect(apply([], { ID: 'C1' }).sourceId).toBeNull();
  });
});

describe('A6 money with a currency column', () => {
  const amount = (row: Record<string, Cell>, options?: Parameters<typeof applyPlan>[3]) =>
    apply([field('m', column('Amount'), money)], row, {}, options);

  it('A6: the currency cell goes to the transform', () => {
    expect(amount({ Amount: '12.50', Currency: ' usd ' }).values).toEqual({
      m: { amount: 1250, currency: 'USD' },
    });
    expect(amount({ Amount: '12', Currency: 'JPY' }).values).toEqual({
      m: { amount: 12, currency: 'JPY' },
    });
  });

  it('A6: USD beside an amount in euro is unknown_currency and gives no value', () => {
    expect(amount({ Amount: '\u20ac100', Currency: 'USD' })).toStrictEqual({
      sourceId: null,
      values: Object.create(null),
      issues: [{ to: 'm', column: 'Amount', value: '\u20ac100', code: 'unknown_currency' }],
      skip: false,
    });
  });

  it('A6: a currency cell that is none is the text of the issue', () => {
    expect(amount({ Amount: '100', Currency: 'XQZ' }).issues[0]?.value).toBe('XQZ');
  });

  it('A6: an empty or missing currency cell leaves it to the mark and the default', () => {
    expect(amount({ Amount: '\u20ac5', Currency: '' }).values).toEqual({
      m: { amount: 500, currency: 'EUR' },
    });
    const sek = { defaultCurrency: 'SEK' };
    expect(amount({ Amount: '5' }, sek).values).toEqual({ m: { amount: 500, currency: 'SEK' } });
    expect(amount({ Amount: '5' }).issues[0]?.code).toBe('unknown_currency');
  });

  it('A6: the default country reaches a phone beside it', () => {
    const fields = [field('p', column('P'), { kind: 'phone' })];
    const options = { defaultCountry: 'SE' };
    expect(apply(fields, { P: '08-123 456 78' }, {}, options).values).toEqual({
      p: '+46812345678',
    });
    expect(apply(fields, { P: '08-123 456 78' }).issues[0]?.code).toBe('invalid_phone');
  });
});

// ---- A7

interface Spoiled {
  plan: IntakePlan;
  /** The object the issue is about. */
  at: number;
  tables?: Pick<SourceTable, 'name' | 'columns'>[];
}

/** The good plan with one thing wrong, in the object at `at`. */
function spoil(at: number, change: (object: PlanObject) => void): Spoiled {
  const plan = goodPlan();
  change(plan.objects[at] as PlanObject);
  return { plan, at };
}
const spoilField = (at: number, key: string, change: (field: PlanField) => void) =>
  spoil(at, ({ fields }) => {
    change(fields.find(({ to }) => 'fieldKey' in to && to.fieldKey === key) as PlanField);
  });

const WRONG: Record<PlanIssueCode, () => Spoiled> = {
  unknown_source: () => spoil(0, (o) => Object.assign(o, { source: 'nope' })),
  duplicate_source: () => spoil(1, (o) => Object.assign(o, { source: 'companies' })),
  unknown_column: () =>
    spoil(0, (o) => {
      o.sourceId = 'Nope';
      (o.fields[0] as PlanField).from = { column: '__proto__' };
    }),
  unknown_type: () => spoil(0, (o) => Object.assign(o, { target: { typeKey: 'constructor' } })),
  unknown_field: () => spoilField(0, 'name', (f) => Object.assign(f, { to: { fieldKey: 'x' } })),
  duplicate_target: () =>
    spoilField(0, 'website', (f) => Object.assign(f, { to: { fieldKey: 'name' } })),
  field_not_writable: () =>
    spoil(1, (o) => o.fields.push(field('score', { constant: '1' }, number))),
  transform_not_for_type: () =>
    spoilField(0, 'name', (f) => {
      f.transform = { kind: 'boolean', trueValues: [], falseValues: [] };
    }),
  unknown_option: () =>
    spoilField(0, 'tags', (f) => {
      f.transform = {
        kind: 'multiChoice',
        separator: ';',
        map: { partner: { optionId: 'nope' } },
        other: 'error',
      };
    }),
  bad_format: () =>
    spoilField(1, 'birthday', (f) => {
      f.transform = { kind: 'date', format: "qqq'" };
    }),
  bad_zone: () =>
    spoil(2, (o) => {
      (o.fields[6] as PlanField).transform = {
        kind: 'dateTime',
        format: 'dd/MM/yyyy HH:mm',
        zone: 'Mars/Olympus',
      };
    }),
  unknown_currency: () =>
    spoilField(0, 'turnover', (f) => {
      f.transform = { kind: 'money', decimal: '.', currency: { fixed: 'constructor' } };
    }),
  unknown_reference_object: () =>
    spoilField(1, 'organisation', (f) => {
      f.transform = { kind: 'reference', object: '__proto__', by: { column: 'Nope' } };
    }),
  reference_cycle: () =>
    spoil(0, (o) =>
      o.fields.push(
        field('contact', column('Name'), { kind: 'reference', object: 'people', by: 'sourceId' }),
      ),
    ),
  match_field_unknown: () =>
    spoil(0, (o) => Object.assign(o, { match: { by: 'field', fieldKey: 'toString' } })),
  match_field_not_indexed: () =>
    spoil(0, (o) => Object.assign(o, { match: { by: 'field', fieldKey: 'employees' } })),
  // Of a plan built in code: `planSchema` refuses every size itself.
  too_large: () =>
    spoilField(0, 'tags', (f) => {
      const map = { a: { newOption: 'x'.repeat(201) } };
      f.transform = { kind: 'multiChoice', separator: ';', map, other: 'new' };
    }),
  required_not_mapped: () => spoil(1, (o) => o.fields.splice(1, 1)),
  column_not_used: () => {
    const tables = goodTables();
    tables[0]?.columns.push('Extra');
    return { plan: goodPlan(), at: 0, tables };
  },
};

describe('A7 total', () => {
  it.each(Object.keys(WRONG) as PlanIssueCode[])('A7: a plan with %s is applied', (code) => {
    const { plan, at, tables = goodTables() } = WRONG[code]();
    expect(planSchema.safeParse(plan).success).toBe(code !== 'too_large');
    const codes = planIssues(plan, { tables, targets: goodTargets() }).map((issue) => issue.code);
    expect(codes).toContain(code);
    const spoiled = plan.objects[at] as PlanObject;
    const columns = goodTables()[at]?.columns ?? [];
    const hostile = [...HOSTILE_TEXTS, ...LONG_TEXTS].map((value) => columns.map(() => value));
    const rows = [GOOD_ROWS[at] ?? [], [], columns.map(() => null), ...hostile];
    for (const row of rows) {
      expect(isAppliedRow(applyPlan(spoiled, columns, row), spoiled)).toBe(true);
    }
  });

  it('A7: a value of the key __proto__ that is no option counts as none', () => {
    for (const value of ['5', 'null', '"x"', '[]', '{"optionId":1}']) {
      const map = JSON.parse(`{"__proto__":${value},"proto":{"optionId":"p"}}`);
      const fields = [
        field('a', column('A'), { kind: 'choice', map, other: 'empty' }),
        field('b', column('B'), { kind: 'multiChoice', separator: ';', map, other: 'new' }),
      ];
      // Only of a plan built in code: the schema judges this key like any other.
      expect(planSchema.safeParse({ version: 1, objects: [object(fields)] }).success).toBe(false);
      const applied = apply(fields, { A: '__proto__', B: 'PROTO;__proto__' });
      expect(applied.values).toEqual({
        a: { option: { optionId: 'p' } },
        b: { options: [{ optionId: 'p' }] },
      });
    }
  });

  it('A7: columns and countries the plan never heard of are taken as they are', () => {
    const plan = goodPlan().objects[2] as PlanObject;
    const columns = ['__proto__', 'constructor', '', ''];
    const applied = applyPlan(plan, columns, ['a', 'b'], {
      defaultCountry: 'constructor',
      defaultCurrency: '__proto__',
    });
    expect(applied).toEqual({ sourceId: null, values: {}, issues: [], skip: false });
    expect(applyPlan(plan, [], []).issues).toEqual([]);
  });

  it('A7: an unknown default country or currency is an issue of the cells it is asked for', () => {
    const fields = [field('p', column('P'), { kind: 'phone' }), field('m', column('M'), money)];
    for (const wrong of ['constructor', '__proto__', 'ZZ', '']) {
      const options = { defaultCountry: wrong, defaultCurrency: wrong };
      const applied = apply(fields, { P: '08-123 456 78', M: '5' }, {}, options);
      expect(applied.values).toEqual({});
      expect(applied.issues.map(({ code }) => code)).toEqual(['invalid_phone', 'unknown_currency']);
    }
  });
});

// ---- A8

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const part of Object.values(value)) frozen(part);
    Object.freeze(value);
  }
  return value;
}

describe('A8 cost', () => {
  it('A8: no input is changed', () => {
    for (const at of [0, 1, 2]) {
      const plan = frozen(goodPlan().objects[at] as PlanObject);
      const columns = frozen(goodTables()[at]?.columns ?? []);
      const row = frozen([...(GOOD_ROWS[at] ?? [])]);
      const options = frozen({ defaultCountry: 'SE', defaultCurrency: 'SEK' });
      expect(applyPlan(plan, columns, row, options).issues).toEqual([]);
    }
  });

  it('A8: nothing of the plan is shared with the answer', () => {
    const plan = goodPlan().objects[0] as PlanObject;
    const columns = goodTables()[0]?.columns ?? [];
    const row = GOOD_ROWS[0] ?? [];
    const first = applyPlan(plan, columns, row);
    const tags = first.values.tags as { options: { optionId?: string }[] };
    (tags.options[0] as { optionId?: string }).optionId = 'changed';
    tags.options.length = 1;
    expect(applyPlan(plan, columns, row).values.tags).toEqual({
      options: [{ optionId: 'partner' }, { newOption: 'VIP' }],
    });
    expect(plan).toEqual(goodPlan().objects[0]);
  });

  it('A8: the object is prepared once for a columns array', () => {
    let reads = 0;
    const counted = new Proxy(object([field('a', column('A'))]), {
      get(target, name, receiver) {
        if (name === 'fields') reads++;
        return Reflect.get(target, name, receiver);
      },
    });
    const columns = ['A'];
    for (const value of ['1', '2', '3']) {
      expect(applyPlan(counted, columns, [value]).values).toEqual({ a: value });
    }
    expect(reads).toBe(1);
  });

  it('A8: the words of a boolean are prepared once', () => {
    let reads = 0;
    const words = { kind: 'boolean' as const, trueValues: [' Yes '], falseValues: ['no'] };
    const transform = new Proxy(words, {
      get(target, name, receiver) {
        if (name === 'trueValues' || name === 'falseValues') reads++;
        return Reflect.get(target, name, receiver);
      },
    });
    const plan = object([field('b', column('B'), transform)]);
    const read = (cell: string) => applyPlan(plan, ['B'], [cell]);
    expect(['YES', 'no', ' yes'].map((cell) => read(cell).values.b)).toEqual([true, false, true]);
    expect(read('maybe').issues[0]?.code).toBe('invalid_boolean');
    expect(reads).toBe(2);
  });

  it('A8: another columns array has its own positions', () => {
    const plan = object([field('a', column('A'))], { sourceId: 'ID' });
    const one = applyPlan(plan, ['A', 'ID'], ['a', 'i']);
    const two = applyPlan(plan, ['ID', 'A'], ['a', 'i']);
    expect([one.values.a, one.sourceId]).toEqual(['a', 'i']);
    expect([two.values.a, two.sourceId]).toEqual(['i', 'a']);
  });

  it('A8: an object and its columns are read as fixed once passed', () => {
    const plan = object([field('a', column('A'))]);
    const columns = ['A', 'B'];
    applyPlan(plan, columns, ['a', 'b']);
    columns.reverse();
    expect(applyPlan(plan, columns, ['a', 'b']).values).toEqual({ a: 'a' });
    expect(applyPlan(plan, [...columns], ['a', 'b']).values).toEqual({ a: 'b' });
  });
});
