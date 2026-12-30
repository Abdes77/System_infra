// `proposeField` and `newFieldKey` (TIMPSCS02; autobuild/SPEC.md Q40.729): one column for the field a
// person gives it. What the rules propose themselves comes back the same (every fixture); the rest are
// the questions, what an answer does, and what the cells do not let pass.
import { describe, expect, it } from 'vitest';
import {
  detectColumns,
  type FieldAnswers,
  type IntakePlan,
  loadDictionary,
  newFieldKey,
  type PlanField,
  type ProposeHints,
  planIssues,
  planSchema,
  proposeField,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
} from '../src/index.ts';
import { FIXTURES, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';

const dictionary = loadDictionary(['en', 'sv']);
const HINTS: ProposeHints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
  allowNewFields: true,
};

type Columns = Record<string, (string | null)[]>;
function table(name: string, columns: Columns): SourceTable {
  const cells = Object.values(columns);
  const length = Math.max(0, ...cells.map((column) => column.length));
  return {
    name,
    columns: Object.keys(columns),
    rows: Array.from({ length }, (_, r) => cells.map((column) => column[r] ?? null)),
  };
}
const profiled = (one: SourceTable) => ({ table: one, profiles: detectColumns(one) });
const field = (key: string, type: TargetField['type'], extra: Partial<TargetField> = {}) => ({
  key,
  labels: [],
  type,
  required: false,
  writable: true,
  indexed: false,
  ...extra,
});
const target = (key: string, fields: TargetField[]): TargetType => ({ key, labels: [], fields });
const many = (count: number, text = (n: number) => `value ${n}`) =>
  Array.from({ length: count }, (_, n) => text(n));

type Input = Parameters<typeof proposeField>[0];
/** The column `Gizmo` of these cells for a field of `type`. */
function ask(
  type: TargetField['type'],
  cells: (string | null)[],
  answers?: FieldAnswers,
  {
    header = 'Gizmo',
    beside = {},
    extra = {},
    ...more
  }: Partial<Input> & { header?: string; beside?: Columns; extra?: Partial<TargetField> } = {},
) {
  const things = table('things', { [header]: cells, ...beside });
  const answer = proposeField({
    tables: [profiled(things)],
    table: 'things',
    column: header,
    target: target('thing', [field('gizmo', type, extra)]),
    to: { fieldKey: 'gizmo' },
    types: { things: 'thing' },
    dictionary,
    hints: HINTS,
    references: [],
    isWhole: true,
    answers,
    ...more,
  });
  if (!('field' in answer)) return answer;
  expect(answer.field).toMatchObject({ from: { column: header }, onError: 'skip_value' });
  return answer.field.transform;
}

describe('what the rules propose', () => {
  it('comes back the same for every field of every fixture', () => {
    let asked = 0;
    for (const fixture of FIXTURES) {
      const one = profiled(toTable(fixture));
      const { plan, open } = proposePlan({
        tables: [one],
        targets: TARGETS,
        dictionary,
        hints: HINTS,
      });
      for (const { source, target: to, fields } of plan.objects) {
        const type = TARGETS.find(({ key }) => 'typeKey' in to && key === to.typeKey) as TargetType;
        for (const own of fields) {
          const column = 'column' in own.from ? own.from.column : '';
          const isOpen = open.some((item) => item.kind === 'date_order' && item.column === column);
          const at = {
            tables: [one],
            table: source,
            column,
            target: type,
            to: own.to,
            types: { [source]: type.key },
            dictionary,
            hints: HINTS,
            references: [],
            isWhole: true,
          };
          const format = 'format' in own.transform ? own.transform.format : '';
          const answers = isOpen ? { dateFormat: format } : undefined;
          expect(proposeField({ ...at, answers }), `${fixture.id} ${column}`).toEqual({
            field: own,
          });
          if (isOpen) expect(proposeField(at)).toEqual({ ask: 'date_order' });
          asked += 1;
        }
      }
    }
    expect(asked).toBeGreaterThan(300);
  });
});

describe('dates', () => {
  const OPEN = ['03/04/2024', '05/06/2024', '07/08/2024'];

  it('with two readings are a question until the order is said, and any allowed one is taken', () => {
    expect(ask('date', OPEN)).toEqual({ ask: 'date_order' });
    for (const dateFormat of ['dd/MM/yyyy', 'MM/dd/yyyy']) {
      expect(ask('date', OPEN, { dateFormat })).toEqual({ kind: 'date', format: dateFormat });
    }
  });

  it('an order the cells rule out is asked again, as is a pattern that is none', () => {
    const proven = [...OPEN, '25/12/2024'];
    expect(ask('date', proven)).toEqual({ kind: 'date', format: 'dd/MM/yyyy' });
    for (const dateFormat of ['MM/dd/yyyy', 'yyyy-MM-dd', 'dd.MM.yyyy', 'nonsense', '']) {
      expect(ask('date', proven, { dateFormat })).toEqual({ ask: 'date_order' });
    }
    // Also where one cell in a thousand says so: the others then mean the other day.
    const late = [...many(999, () => '03/04/2024'), '25/12/2024'];
    expect(ask('date', late, { dateFormat: 'MM/dd/yyyy' })).toEqual({ ask: 'date_order' });
    expect(ask('date', late, { dateFormat: 'dd/MM/yyyy' })).toMatchObject({ kind: 'date' });
  });

  it('are found among other texts when only one order reads them, and are not made of names', () => {
    const cells = ['2024-01-31', 'unknown', '2024-02-29', 'later'];
    expect(ask('date', cells)).toEqual({ kind: 'date', format: 'yyyy-MM-dd' });
    expect(ask('date', ['03/04/2024', 'unknown', 'later'])).toEqual({ ask: 'date_order' });
    expect(ask('date', ['Ada', 'Bo'])).toEqual({ cannot: 'not_readable' });
    expect(ask('date', ['Ada', 'Bo'], { dateFormat: 'dd/MM/yyyy' })).toEqual({
      cannot: 'not_readable',
    });
  });

  it('with a time take the zone that was said, else that of the import', () => {
    const cells = ['2024-01-31 10:00', '2024-02-29 11:30'];
    const format = 'yyyy-MM-dd HH:mm';
    expect(ask('dateTime', cells)).toEqual({ kind: 'dateTime', format, zone: 'Europe/Stockholm' });
    expect(ask('dateTime', cells, { zone: 'Asia/Tokyo' })).toMatchObject({ zone: 'Asia/Tokyo' });
  });

  it('a day of birth with a year of two digits is never read: 31 would be 2031', () => {
    const cells = ['25/12/31', '24/11/62'];
    expect(ask('date', cells)).toMatchObject({ format: 'dd/MM/yy' });
    const extra = { concepts: ['person.birthday'] };
    expect(ask('date', cells, undefined, { extra })).toEqual({ cannot: 'not_readable' });
    expect(ask('date', cells, undefined, { header: 'Birthday' })).toEqual({
      cannot: 'not_readable',
    });
  });
});

describe('numbers', () => {
  const OPEN = ['1.234', '2.345', '3.456'];

  it('that leave the signs open are a question, and each reading of them can be said', () => {
    expect(ask('number', OPEN)).toEqual({ ask: 'signs' });
    expect(ask('number', OPEN, { decimal: '.' })).toEqual({ kind: 'number', decimal: '.' });
    const german = { decimal: ',', thousands: '.' } as const;
    expect(ask('number', OPEN, german)).toEqual({ kind: 'number', ...german });
    // The sample cannot see a dot between groups further down; a person may still say it is none.
    const late = [...many(1200, (n) => `${n + 1}`), '1.234'];
    const signs = ask('number', late, undefined, {
      tables: [{ table: table('things', { Gizmo: late }), profiles: NUMBERS }],
    });
    expect(signs).toEqual({ ask: 'signs' });
  });
  const NUMBERS = detectColumns(table('things', { Gizmo: ['1', '2', '2'] }));

  it('signs the cells rule out are asked again, and so are two that are the same', () => {
    const cells = ['1.234,50', '2,75', '10,00'];
    expect(ask('number', cells)).toEqual({ kind: 'number', decimal: ',', thousands: '.' });
    // The decimal sign alone says enough where the cells show the other one.
    expect(ask('number', cells, { decimal: ',' })).toMatchObject({ thousands: '.' });
    for (const answers of [
      { decimal: '.' },
      { decimal: '.', thousands: ',' },
      { decimal: ',', thousands: ' ' },
      { decimal: ',', thousands: ',' },
    ] as const) {
      expect(ask('number', cells, answers), JSON.stringify(answers)).toEqual({ ask: 'signs' });
    }
  });

  it('are found among other texts, and are not made of names', () => {
    expect(ask('number', ['1,50', 'none', '2,75', '-'])).toEqual({ kind: 'number', decimal: ',' });
    expect(ask('number', ['1,234', 'none', '-'])).toEqual({ ask: 'signs' });
    expect(ask('number', ['Ada', 'Bo'])).toEqual({ cannot: 'not_readable' });
    expect(ask('number', ['Ada', 'Bo'], { decimal: '.' })).toEqual({ cannot: 'not_readable' });
  });
});

describe('amounts', () => {
  const PLAIN = ['1.50', '2.75', '30.00'];
  const NO_CURRENCY = { hints: { zone: 'UTC' } };

  it('without a currency are a question; the one said is taken', () => {
    expect(ask('money', PLAIN, undefined, NO_CURRENCY)).toEqual({ ask: 'currency' });
    expect(ask('money', PLAIN, { currency: { fixed: 'EUR' } }, NO_CURRENCY)).toEqual({
      kind: 'money',
      decimal: '.',
      currency: { fixed: 'EUR' },
    });
    expect(ask('money', ['1.234', '2.345'], { currency: { fixed: 'EUR' } })).toEqual({
      ask: 'signs',
    });
  });

  it('one the marks of the cells rule out, or that is none, is asked again', () => {
    const euros = ['€1.50', '€2.75', '30.00'];
    expect(ask('money', euros)).toMatchObject({ currency: { fixed: 'EUR' } });
    expect(ask('money', euros, { currency: { fixed: 'EUR' } })).toMatchObject({ kind: 'money' });
    for (const fixed of ['SEK', 'XXY', '']) {
      expect(ask('money', euros, { currency: { fixed } })).toEqual({ ask: 'currency' });
    }
    // Half and half: no single one reads them.
    const mixed = ['€1.50', '$2.75'];
    for (const fixed of ['EUR', 'USD']) {
      expect(ask('money', mixed, { currency: { fixed } })).toEqual({ ask: 'currency' });
    }
  });

  it('take it from another column of the table, by the profile of that one or as said', () => {
    const beside = { Currency: ['SEK', 'EUR', 'SEK'], Note: ['a', 'b', 'c'] };
    const byColumn = { kind: 'money', decimal: '.', currency: { column: 'Currency' } };
    expect(ask('money', PLAIN, undefined, { beside })).toEqual(byColumn);
    const said = (column: string) => ask('money', PLAIN, { currency: { column } }, { beside });
    expect(said('Currency')).toEqual(byColumn);
    for (const column of ['Note', 'Gizmo', 'Gone', '']) {
      expect(said(column), column).toEqual({ ask: 'currency' });
    }
  });

  it('in thousands are none: no plan can say a scale, and they would be too small', () => {
    const more = { header: 'Revenue (kEUR)' };
    expect(ask('money', PLAIN, { currency: { fixed: 'EUR' } }, more)).toEqual({
      cannot: 'not_readable',
    });
  });
});

describe('the other types', () => {
  it('telephone numbers without a country are a question', () => {
    const cells = ['070-123 45 67', '08-123 456 78'];
    const none = { hints: {} };
    expect(ask('phone', cells, undefined, none)).toEqual({ ask: 'country' });
    expect(ask('phone', cells, { country: 'ZZ' })).toEqual({ ask: 'country' });
    expect(ask('phone', cells, { country: 'NO' })).toEqual({ kind: 'phone', defaultCountry: 'NO' });
    expect(ask('phone', ['+46 8 123 456 78'], undefined, none)).toEqual({ kind: 'phone' });
    expect(ask('phone', ['Ada', 'Bo'])).toEqual({ cannot: 'not_readable' });
  });

  it('yes and no: the words nobody knows are a question, one that means both too', () => {
    const cells = ['on', 'off', 'on'];
    expect(ask('boolean', cells)).toEqual({ ask: 'words' });
    const words = { trueValues: ['on'], falseValues: ['off'] };
    expect(ask('boolean', cells, words)).toEqual({ kind: 'boolean', ...words });
    expect(ask('boolean', ['x', null], { trueValues: ['x'], falseValues: [] })).toMatchObject({
      trueValues: ['x'],
    });
    for (const answers of [
      { trueValues: ['on'] },
      { trueValues: ['on'], falseValues: ['ON '] },
      { trueValues: ['ja'], falseValues: ['nej'] },
      { trueValues: [], falseValues: [] },
    ]) {
      expect(ask('boolean', cells, answers), JSON.stringify(answers)).toEqual({ ask: 'words' });
    }
    expect(ask('boolean', ['yes', 'no'], { trueValues: ['no'], falseValues: ['yes'] })).toEqual({
      kind: 'boolean',
      trueValues: ['no'],
      falseValues: ['yes'],
    });
  });

  it('choices: each text against the options, and too many of them are none', () => {
    const extra = { options: [{ id: 'won', labels: ['Won', 'Vunnen'] }] };
    expect(ask('choice', ['won', 'New'], undefined, { extra })).toEqual({
      kind: 'choice',
      map: { won: { optionId: 'won' }, New: { newOption: 'New' } },
      other: 'new',
    });
    expect(ask('choice', many(2001))).toEqual({ cannot: 'too_many_values' });
    expect(ask('choice', ['x'.repeat(201)])).toEqual({ cannot: 'not_readable' });
    // Fewer than a map may have, but alone larger than a whole plan.
    expect(
      ask(
        'choice',
        many(1900, (n) => `${n} ${'é'.repeat(190)}`),
      ),
    ).toEqual({
      cannot: 'too_many_values',
    });
  });

  it('several choices in a cell: what stands between them is asked when the usual sign fails', () => {
    const cells = many(2001, (n) => `red / ${n % 7} / ${n % 11} / ${n % 13} / ${n % 17}`);
    expect(ask('multiChoice', cells)).toEqual({ ask: 'options' });
    const read = ask('multiChoice', cells, { separator: ' / ' });
    expect(read).toMatchObject({ kind: 'multiChoice', separator: ' / ', other: 'new' });
    expect(Object.keys('map' in read ? read.map : {})).toHaveLength(18);
    expect(ask('multiChoice', cells, { separator: ';' })).toEqual({ cannot: 'too_many_values' });
    expect(ask('multiChoice', cells, { separator: '' })).toEqual({ ask: 'options' });
  });

  it('an address, a person and a link have to be one in some cell', () => {
    expect(ask('email', ['ada@example.com', 'none'])).toEqual({ kind: 'email' });
    expect(ask('user', ['ada@example.com'])).toEqual({ kind: 'user', by: 'email' });
    for (const type of ['email', 'user'] as const) {
      expect(ask(type, ['Ada Ek', 'Bo Lund'])).toEqual({ cannot: 'not_readable' });
    }
    const owner = { to: { system: 'ownerId' } } as const;
    expect(ask('text', ['ada@example.com'], undefined, owner)).toMatchObject({ kind: 'user' });
    expect(ask('text', ['Ada Ek'], undefined, owner)).toEqual({ cannot: 'not_readable' });
  });

  it('a type no plan fills, a field that cannot be written and a column that is not there', () => {
    for (const type of ['multiReference', 'attachment', 'orgUnit'] as const) {
      expect(ask(type, ['a'])).toEqual({ cannot: 'type_not_supported' });
    }
    const locked = { extra: { writable: false } };
    expect(ask('text', ['a'], undefined, locked)).toEqual({ cannot: 'type_not_supported' });
    const to = { newField: { key: 'to_firm', type: 'reference' as const, label: 'Firm' } };
    expect(ask('text', ['a'], undefined, { to })).toEqual({ cannot: 'type_not_supported' });
    expect(ask('text', ['a'], undefined, { column: 'Gone' })).toEqual({ cannot: 'not_readable' });
  });
});

describe('a new field', () => {
  it('is written as given, its key above all', () => {
    const to = {
      newField: { key: 'not_by_its_label', type: 'number' as const, label: 'Shoe size' },
    };
    const things = profiled(table('things', { Shoes: ['41.5', '42.5'] }));
    const answer = proposeField({
      tables: [things],
      table: 'things',
      column: 'Shoes',
      target: target('thing', []),
      to,
      types: {},
      dictionary,
      references: [],
      isWhole: true,
    });
    expect(answer).toEqual({
      field: {
        to,
        from: { column: 'Shoes' },
        transform: { kind: 'number', decimal: '.' },
        onError: 'skip_value',
      },
    });
  });
});

describe('references', () => {
  const NAMES = ['Acme', 'Bolt', 'Cog'];
  const people = profiled(table('people', { Name: ['Ada', 'Bo', 'Cy'], Firm: NAMES }));
  const firms = profiled(table('firms', { Id: ['f1', 'f2', 'f3'], Title: NAMES }));
  const person = target('person', [field('firm', 'reference', { referenceTo: 'firm' })]);
  const byTitle = { table: 'firms', by: { column: 'Title' } };
  const refer = (more: Partial<Input> = {}) =>
    proposeField({
      tables: [people, firms],
      table: 'people',
      column: 'Firm',
      target: person,
      to: { fieldKey: 'firm' },
      types: { people: 'person', firms: 'firm' },
      dictionary,
      hints: HINTS,
      references: [],
      isWhole: true,
      ...more,
    });
  const found = (by: object | string = { column: 'Title' }) => ({
    field: {
      to: { fieldKey: 'firm' },
      from: { column: 'Firm' },
      transform: { kind: 'reference', object: 'firms', by },
      onError: 'skip_value',
    },
  });
  const ASK = { ask: 'reference' };

  it('one way to find every value is taken; none and several are a question', () => {
    expect(refer()).toEqual(found());
    expect(refer({ tables: [people] })).toEqual(ASK);
    const twice = { ...firms, table: { ...firms.table, name: 'more' } };
    const types = { people: 'person', firms: 'firm', more: 'firm' };
    expect(refer({ tables: [people, firms, twice], types })).toEqual(ASK);
    expect(
      refer({ tables: [people, firms, twice], types, answers: { reference: byTitle } }),
    ).toEqual(found());
  });

  it('by the own id only where the plan has one', () => {
    const ids = profiled(table('people', { Name: ['Ada', 'Bo', 'Cy'], Firm: ['f1', 'f2', 'f3'] }));
    expect(refer({ tables: [ids, firms] })).toEqual(found('sourceId'));
    const none = { ...firms, sourceId: null };
    expect(refer({ tables: [ids, none] })).toEqual(found({ column: 'Id' }));
    const said = { answers: { reference: { table: 'firms', by: 'sourceId' as const } } };
    expect(refer({ tables: [ids, none], ...said })).toEqual(ASK);
    expect(refer({ tables: [ids, { ...firms, sourceId: 'Id' }], ...said })).toEqual(
      found('sourceId'),
    );
  });

  it('one that would close a circle is asked, found or said', () => {
    const circle = [
      { from: 'firms', to: 'places' },
      { from: 'places', to: 'people' },
    ];
    expect(refer({ references: circle })).toEqual(ASK);
    expect(refer({ references: circle, answers: { reference: byTitle } })).toEqual(ASK);
    expect(refer({ references: circle.slice(0, 1) })).toEqual(found());
  });

  it('a table that is unknown, not among those given or of another type is asked, never named', () => {
    for (const reference of [
      { table: 'gone', by: { column: 'Title' } },
      { table: 'constructor', by: { column: 'Title' } },
      { table: 'people', by: { column: 'Name' } },
      { table: 'firms', by: { column: 'Gone' } },
    ]) {
      expect(refer({ answers: { reference } })).toEqual(ASK);
    }
    const types = { people: 'person', firms: 'place' };
    expect(refer({ types, answers: { reference: byTitle } })).toEqual(ASK);
    expect(refer({ types: { people: 'person' }, answers: { reference: byTitle } })).toEqual(ASK);
  });

  it('is not judged by a part of the rows: none is found, and the one said is taken', () => {
    expect(refer({ isWhole: false })).toEqual(ASK);
    const others = { ...firms, table: { ...firms.table, rows: [['f9', 'Zed']] } };
    const said = { tables: [people, others], answers: { reference: byTitle } };
    expect(refer({ ...said, isWhole: false })).toEqual(found());
    // With every row there it is plain that nothing would be found.
    expect(refer(said)).toEqual(ASK);
  });

  it('may lead to its own table, but not by the column itself', () => {
    const staff = profiled(
      table('people', { Name: ['Ada', 'Bo', 'Cy'], Boss: ['Bo', 'Cy', 'Ada'] }),
    );
    const self = target('person', [field('boss', 'reference', { referenceTo: 'person' })]);
    const at = {
      tables: [staff],
      target: self,
      column: 'Boss',
      to: { fieldKey: 'boss' },
      types: { people: 'person' },
    };
    const own = (column: string) => ({
      answers: { reference: { table: 'people', by: { column } } },
    });
    expect(refer(at)).toMatchObject({
      field: { transform: { object: 'people', by: { column: 'Name' } } },
    });
    expect(refer({ ...at, ...own('Name') })).toHaveProperty('field');
    expect(refer({ ...at, ...own('Boss') })).toEqual(ASK);
  });
});

describe('proposePlan with `sourceIds`', () => {
  const things = profiled(table('things', { Id: ['a1', 'a2', 'a3'], Code: ['c1', 'c2', 'c3'] }));
  const propose = (sourceIds?: Record<string, string | null>) =>
    proposePlan({
      tables: [things],
      targets: [target('thing', [])],
      types: { things: 'thing' },
      dictionary,
      hints: HINTS,
      ...(sourceIds && { sourceIds }),
    }).plan.objects[0];
  const columns = (object: ReturnType<typeof propose>) =>
    object?.fields.map(({ from }) => ('column' in from ? from.column : ''));

  it('the own id is the one said or none, and the column then becomes a field', () => {
    expect(propose()?.sourceId).toBe('Id');
    expect(propose({ other: null })).toEqual(propose());
    expect(propose({ things: null })?.sourceId).toBeUndefined();
    expect(columns(propose({ things: null }))).toEqual(['Id', 'Code']);
    expect(propose({ things: 'Code' })?.sourceId).toBe('Code');
    expect(columns(propose({ things: 'Code' }))).toEqual(['Id']);
  });
});

describe('newFieldKey', () => {
  const size: PlanField = {
    to: { newField: { key: 'shoe_size', type: 'number', label: 'Shoe size' } },
    from: { column: 'Shoe size' },
    transform: { kind: 'number', decimal: '.' },
    onError: 'skip_value',
  };
  const planOf = (...objects: [source: string, target: object, ...fields: PlanField[]][]) =>
    ({
      version: 1,
      objects: objects.map(([source, to, ...fields]) => ({
        source,
        target: to,
        match: { by: 'link' },
        fields,
      })),
    }) as IntakePlan;
  const thing = target('thing', [field('name', 'text')]);
  const THING = { typeKey: 'thing' };
  const key = (more: Partial<Parameters<typeof newFieldKey>[0]> = {}) =>
    newFieldKey({
      label: 'Shoe size',
      type: 'number',
      position: 3,
      target: thing,
      plan: null,
      ...more,
    });

  it('is made of the label, of the column without one, and never one the type has', () => {
    expect(key()).toBe('shoe_size');
    expect(key({ label: ' Shoe size ' })).toBe('shoe_size');
    expect(key({ label: 'Size: £' })).toBe('size');
    expect(key({ label: '尺寸' })).toBe('field_4');
    expect(key({ label: 'Name' })).toBe('name_2');
  });

  it('is shared with the same field of another table of the type, and else is the next free one', () => {
    const plan = planOf(['b', THING, size]);
    expect(key({ plan })).toBe('shoe_size');
    expect(key({ plan, table: 'a' })).toBe('shoe_size');
    expect(key({ plan, type: 'text' })).toBe('shoe_size_2');
    expect(key({ plan, label: 'Shoe Size' })).toBe('shoe_size_2');
    // Another type has keys of its own, also one that is new itself.
    expect(key({ plan: planOf(['b', { typeKey: 'other' }, size]), type: 'text' })).toBe(
      'shoe_size',
    );
    const isNew = { newType: { key: 'thing', label: 'Thing' } };
    expect(key({ plan: planOf(['b', isNew, size]), type: 'text' })).toBe('shoe_size_2');
  });

  it('is not given twice in one table', () => {
    const plan = planOf(['a', THING, size]);
    expect(key({ plan, table: 'a' })).toBe('shoe_size_2');
  });

  it('is the one a proposal gives, for each new field of two tables', () => {
    const columns = {
      'Shoe size': ['41.5', '42.5'],
      'shoe-size': ['big', 'small'],
      尺寸: ['a', 'b'],
    };
    const tables = ['a', 'b'].map((name) => profiled(table(name, columns)));
    const { plan } = proposePlan({
      tables,
      targets: [thing],
      types: { a: 'thing', b: 'thing' },
      dictionary,
      hints: HINTS,
    });
    expect(planSchema.safeParse(plan).success).toBe(true);
    const issues = planIssues(plan, { tables: tables.map((one) => one.table), targets: [thing] });
    expect(issues.filter(({ level }) => level === 'error')).toEqual([]);
    const made: IntakePlan = { version: 1, objects: [] };
    let asked = 0;
    for (const object of plan.objects) {
      const own = { ...object, fields: [] as PlanField[] };
      made.objects.push(own);
      for (const one of object.fields) {
        if (!('newField' in one.to) || !('column' in one.from)) continue;
        const { type, label } = one.to.newField;
        const position = Object.keys(columns).indexOf(one.from.column);
        const at = { label, type, position, plan: made, table: object.source };
        expect(key(at)).toBe(one.to.newField.key);
        own.fields.push(one);
        asked += 1;
      }
    }
    expect(asked).toBe(6);
  });
});
