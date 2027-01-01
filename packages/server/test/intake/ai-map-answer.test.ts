// What of a model's answer reaches the plan (TIMPAS03A, Q40.62 and Q40.63): the schema of the
// answer, every item that is taken or dropped, that no text of the model gets in, and the limits.
import {
  applyPlan,
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  type ProposeHints,
  planIssues,
  planSchema,
  proposePlan,
  type SourceTable,
  type TargetField,
  type TargetType,
  type Transform,
} from '@erp/intake';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ENGLISH } from '../../../intake/test/fixtures/tables/english.ts';
import { MIXED } from '../../../intake/test/fixtures/tables/mixed.ts';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import type { FixtureTable } from '../../../intake/test/fixtures/types.ts';
import {
  type DropCode,
  type MapAnswer,
  type MergeResult,
  mapAnswerSchema,
  mergeProposal,
  readMapAnswer,
} from '../../src/intake/ai-map-answer.ts';
import {
  type AskedTable,
  askableColumns,
  buildMapRequest,
  type MapTable,
} from '../../src/intake/ai-map-request.ts';

// ---- building the input

const dictionary = loadDictionary(['en', 'sv']);
type Item = MapAnswer['tables'][number]['fields'][number];

const field = (
  key: string,
  type: TargetField['type'] = 'text',
  extra: Partial<TargetField> = {},
): TargetField => ({
  key,
  labels: [key],
  type,
  required: false,
  writable: true,
  indexed: false,
  ...extra,
});
const type = (key: string, fields: TargetField[]): TargetType => ({ key, labels: [key], fields });

const item = (columns: string | string[], members: Partial<Item> = {}): Item => ({
  columns: typeof columns === 'string' ? [columns] : columns,
  join: null,
  to: 'field',
  fieldKey: null,
  newFieldType: null,
  values: [],
  format: null,
  decimal: null,
  thousands: null,
  currency: null,
  currencyColumn: null,
  part: null,
  separator: null,
  reference: null,
  transform: 'text',
  ...members,
});
const into = (column: string | string[], fieldKey: string, members: Partial<Item> = {}) =>
  item(column, { fieldKey, ...members });
const intoNew = (column: string, newFieldType: Item['newFieldType'], members: Partial<Item> = {}) =>
  item(column, { to: 'newField', newFieldType, ...members });
const answerOf = (byTable: Record<string, Item[]>): MapAnswer => ({
  tables: Object.entries(byTable).map(([source, fields]) => ({
    source,
    typeKey: null,
    newType: null,
    fields,
  })),
  unsure: [],
});

/** A table from its columns, each with its cells; `profiles` overrides what the package reads. */
function mapTable(
  name: string,
  cells: Record<string, (string | null)[]>,
  profiles: Record<string, Partial<ColumnProfile>> = {},
): MapTable {
  const columns = Object.keys(cells);
  const size = Math.max(0, ...Object.values(cells).map((list) => list.length));
  const rows = Array.from({ length: size }, (_, r) =>
    columns.map((column) => cells[column]?.[r] ?? null),
  );
  const table: SourceTable = { name, columns, rows };
  const read = detectColumns(table).map((p) => ({ ...p, ...profiles[p.name] }));
  return { table, profiles: read };
}

const maps = (
  column: string,
  fieldKey: string,
  transform: Transform = { kind: 'text' },
): PlanField => ({
  to: { fieldKey },
  from: { column },
  transform,
  onError: 'skip_value',
});
const makes = (
  column: string,
  key: string,
  fieldType: TargetField['type'] = 'text',
  transform: Transform = { kind: 'text' },
): PlanField => ({
  to: { newField: { key, type: fieldType, label: column } },
  from: { column },
  transform,
  onError: 'skip_value',
});
const object = (
  source: string,
  typeKey: string,
  fields: PlanField[] = [],
  extra: Partial<PlanObject> = {},
): PlanObject => ({ source, target: { typeKey }, match: { by: 'link' }, fields, ...extra });
const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });
const unmatched = (table: string, ...columns: string[]): OpenItem[] =>
  columns.map((column) => ({ kind: 'column_unmatched', table, column }));

// ---- merging and what holds for every merge

interface Input {
  tables: MapTable[];
  targets: TargetType[];
  plan: IntakePlan;
  open?: OpenItem[];
  answer: MapAnswer;
  hints?: ProposeHints;
  /** Absent: every column that may be asked, with every value of it shown. */
  asked?: AskedTable[];
}

const askAll = ({ tables, plan, open = [] }: Omit<Input, 'answer'>, shown = true): AskedTable[] => {
  const askable = askableColumns({ tables, plan, open });
  return tables.map(({ table }) => {
    const columns = askable.get(table.name) ?? [];
    const valuesOf = (column: string) =>
      table.rows.flatMap((row) => row[table.columns.indexOf(column)]?.trim().slice(0, 80) ?? []);
    const values = new Map(
      shown ? columns.map((column) => [column, new Set(valuesOf(column))]) : [],
    );
    return { source: table.name, typeOpen: false, columns, values };
  });
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const member of Object.values(value)) deepFreeze(member);
  }
  return value;
}

const errorsOf = (plan: IntakePlan, { tables, targets }: Pick<Input, 'tables' | 'targets'>) =>
  planIssues(plan, { tables: tables.map(({ table }) => table), targets })
    .filter(({ level }) => level === 'error')
    .map(({ path, code }) => `${path} ${code}`);

/** Merges frozen input; the plan always has its shape and no error it did not have before. */
function merge(input: Input): MergeResult {
  const { tables, targets, plan, open = [], answer, hints = { allowNewFields: true } } = input;
  const asked = input.asked ?? askAll(input);
  deepFreeze({ tables, targets, plan, open, answer, hints });
  const result = mergeProposal(plan, open, answer, targets, tables, { asked, dictionary, hints });
  expect(planSchema.safeParse(result.plan).success).toBe(true);
  const before = errorsOf(plan, input);
  expect(errorsOf(result.plan, input).filter((error) => !before.includes(error))).toEqual([]);
  return result;
}

const fieldsIn = ({ plan }: Pick<MergeResult, 'plan'>, at = 0) => plan.objects[at]?.fields ?? [];
const codesOf = ({ dropped }: MergeResult) => dropped.map(({ code }) => code);

// ---- one table with a column for every purpose

const COLUMNS = {
  Ref: ['a-1', 'b-2', 'c-3', 'd-4'],
  Alias: ['Anna Berg', 'Bo von Ek', 'Cia Dahl', 'Dan Falk'],
  Size: ['1.234,50', '2.000,00', '12,5', '7'],
  Level: ['Hot', 'Cold', 'hot', 'Warm'],
  Since: ['03/04/2024', '05/06/2024', '07/08/2024', '01/02/2024'],
  Late: ['31/12/2024', '30/11/2024', '29/10/2024', '01/02/2024'],
  Boss: ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com'],
  Vice: ['e@x.com', 'f@x.com', 'g@x.com', 'h@x.com'],
  Firm: ['f1', 'f2', 'f1', 'f3'],
  Done: ['settled', 'settled', 'settled too', 'settled'],
};
type ColumnName = keyof typeof COLUMNS;
const FIRMS = mapTable('Firms', { Code: ['f1', 'f2', 'f3'], Town: ['Umeå', 'Kiruna', 'Umeå'] });

const thing = type('thing', [
  field('title'),
  field('first'),
  field('last'),
  field('amount', 'number'),
  field('price', 'money'),
  field('level', 'choice', {
    options: [
      { id: 'o_hot', labels: ['Hot'] },
      { id: 'o_low', labels: ['Low', 'Icy'] },
    ],
  }),
  field('tags', 'multiChoice', { options: [{ id: 't_red', labels: ['Red'] }] }),
  field('due', 'date'),
  field('seen', 'dateTime'),
  field('born', 'date', { concepts: ['person.birthday'] }),
  field('active', 'boolean'),
  field('mail', 'email'),
  field('call', 'phone'),
  field('page', 'url'),
  field('firm', 'reference', { referenceTo: 'firm' }),
  field('parent', 'reference', { referenceTo: 'thing' }),
  field('person', 'user'),
  field('number', 'text', { writable: false }),
  field('done'),
]);
const firm = type('firm', [
  field('town'),
  field('top', 'reference', { referenceTo: 'thing' }),
  field('code'),
]);
const targets = [thing, firm];

/** The table `Things` whose columns are all open but `Done`, beside `Firms`. */
function scene(
  items: Item[],
  more: Partial<Input> & {
    cells?: Record<string, (string | null)[]>;
    profiles?: Record<string, Partial<ColumnProfile>>;
    fields?: PlanField[];
  } = {},
): MergeResult {
  const { cells, profiles, fields = [], ...input } = more;
  const things = mapTable('Things', { ...COLUMNS, ...cells }, profiles);
  const plan = planOf(
    object('Things', 'thing', [maps('Done', 'done'), ...fields], { sourceId: 'Ref' }),
    object('Firms', 'firm', [maps('Town', 'town')], { sourceId: 'Code' }),
  );
  const settled = new Set(['Ref', 'Done']);
  const names = things.table.columns.filter((name) => !settled.has(name));
  return merge({
    tables: [things, FIRMS],
    targets,
    plan,
    open: unmatched('Things', ...names),
    answer: answerOf({ Things: items }),
    ...input,
  });
}

/** The one field an item became, beside the settled one. */
const madeOf = (items: Item[], more?: Parameters<typeof scene>[1]) => {
  const result = scene(items, more);
  expect(result.dropped).toEqual([]);
  return fieldsIn(result)[1];
};

/** The item is dropped alone with this code: a good one beside it is taken, the plan is else as it was. */
function dropsAlone(
  bad: Item,
  code: DropCode,
  more: Parameters<typeof scene>[1] = {},
  column: string | null = bad.columns[0] ?? null,
) {
  const good = into('Alias', 'title');
  const result = scene([bad, good], more);
  expect(result.dropped).toEqual([{ table: 'Things', column, code }]);
  expect(result.taken).toEqual([{ table: 'Things', column: 'Alias' }]);
  expect(result.plan).toEqual(scene([good], more).plan);
  expect(result.open).toEqual(scene([good], more).open);
}

// ---- the schema

describe('the schema of the answer', () => {
  const json = z.toJSONSchema(mapAnswerSchema) as Record<string, unknown>;
  /** Every object of a JSON schema, depth first. */
  function* nodes(value: unknown): Iterable<Record<string, unknown>> {
    if (typeof value !== 'object' || value === null) return;
    if (!Array.isArray(value)) yield value as Record<string, unknown>;
    for (const member of Object.values(value)) yield* nodes(member);
  }
  const all = [...nodes(json)];

  it('schema: every object is closed and every member required', () => {
    const objects = all.filter((node) => node.type === 'object');
    expect(objects).toHaveLength(6);
    for (const node of objects) {
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(Object.keys(node.properties as object));
    }
  });

  it('schema: at most 16 members may be null, 14 are', () => {
    // The two ways a schema says it: a list of types, or a choice of which one is null.
    const nullable = all.filter(({ type: types, anyOf }) =>
      Array.isArray(anyOf)
        ? anyOf.some((one: { type?: string }) => one.type === 'null')
        : Array.isArray(types) && types.includes('null'),
    );
    expect(nullable).toHaveLength(14);
    // No other way of writing it stands in the schema.
    expect(JSON.stringify(json).split('"null"').length - 1).toBe(14);
  });

  it('schema: it has no limit, pattern, record, oneOf, recursion or description', () => {
    const refused = [
      ...['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum', 'pattern'],
      ...['format', 'oneOf', 'allOf', '$ref', '$defs', 'propertyNames', 'patternProperties'],
      ...['title', 'description', 'default', 'examples'],
    ];
    for (const node of all) {
      // Of an object of members the names are ours, not words of the schema.
      const isMembers = all.some((other) => other.properties === node);
      if (!isMembers) for (const word of refused) expect(Object.keys(node)).not.toContain(word);
    }
  });

  it('schema: the last member of an item is short and required', () => {
    const items = all.flatMap((node) => {
      const inner = node.type === 'array' ? (node.items as Record<string, unknown>) : null;
      return inner?.type === 'object' ? [Object.entries(inner.properties as object).at(-1)] : [];
    });
    expect(items.map((entry) => entry?.[0]).sort()).toEqual([
      'column',
      'fields',
      'option',
      'transform',
    ]);
  });

  it('schema: an answer of the right shape is read as it is', () => {
    const answer: MapAnswer = {
      ...answerOf({ Things: [into('Alias', 'title'), item('Firm', { transform: 'reference' })] }),
      unsure: [{ table: 'Things', why: 'it could be both', column: 'Size' }],
    };
    expect(readMapAnswer(JSON.parse(JSON.stringify(answer)))).toEqual(answer);
    expect(readMapAnswer({ tables: [], unsure: [] })).toEqual({ tables: [], unsure: [] });
  });

  it('schema: everything else is an empty answer', () => {
    const good = answerOf({ Things: [into('Alias', 'title')] });
    const { transform: _, ...cut } = into('Alias', 'title');
    const wrong = [
      undefined,
      null,
      'text',
      [],
      {},
      { tables: [] },
      { ...good, more: 1 },
      { ...good, tables: [{ ...good.tables[0], newType: false }] },
      { ...good, tables: [{ ...good.tables[0], fields: [cut] }] },
      { ...good, tables: [{ ...good.tables[0], fields: [into('A', 'b', { more: 1 } as object)] }] },
      {
        ...good,
        tables: [{ ...good.tables[0], fields: [{ ...into('A', 'b'), transform: 'eval' }] }],
      },
    ];
    for (const answer of wrong) expect(readMapAnswer(answer)).toBeNull();
  });
});

// ---- what is taken

describe('what is taken', () => {
  it('take: an open column fills a field of its type and is open no more', () => {
    const result = scene([into('Alias', 'title')]);
    expect(fieldsIn(result)).toEqual([maps('Done', 'done'), maps('Alias', 'title')]);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Alias' }]);
    expect(result.dropped).toEqual([]);
    expect(result.open).not.toContainEqual(unmatched('Things', 'Alias')[0]);
    expect(result.open).toHaveLength(7);
  });

  it('take: the object that changed is a new one, every other the same', () => {
    const tables = [mapTable('Things', COLUMNS), FIRMS];
    const plan = planOf(object('Things', 'thing'), object('Firms', 'firm'));
    const open = unmatched('Things', 'Alias');
    const answer = answerOf({ Things: [into('Alias', 'title')] });
    const result = merge({ tables, targets, plan, open, answer });
    expect(result.plan.objects[0]).not.toBe(plan.objects[0]);
    expect(result.plan.objects[1]).toBe(plan.objects[1]);
    expect(plan.objects[0]?.fields).toEqual([]);
  });

  it("take: a rules' new field is replaced in its place", () => {
    const fields = [makes('Alias', 'alias'), maps('Firm', 'last')];
    const open = unmatched('Things', 'Size');
    const result = scene([into('Alias', 'title')], { fields, open });
    expect(result.dropped).toEqual([]);
    expect(fieldsIn(result)).toEqual([
      maps('Done', 'done'),
      maps('Alias', 'title'),
      maps('Firm', 'last'),
    ]);
    expect(result.open).toEqual(open);
  });

  it("take: a rules' new field is kept when the item for it is dropped", () => {
    const fields = [makes('Alias', 'alias')];
    const open = unmatched('Things', 'Firm');
    const result = scene([into('Alias', 'nowhere'), into('Firm', 'title')], { fields, open });
    expect(codesOf(result)).toEqual(['unknown_field']);
    expect(fieldsIn(result).slice(1)).toEqual([makes('Alias', 'alias'), maps('Firm', 'title')]);
  });

  it('take: a full name goes into two text fields, whichever part comes first', () => {
    const last = into('Alias', 'last', { transform: 'name_part', part: 'last' });
    const first = into('Alias', 'first', { transform: 'name_part', part: 'first' });
    const asked = [
      { source: 'Things', typeOpen: false, columns: ['Alias'], values: new Map() },
    ] satisfies AskedTable[];
    const result = scene([last, first], { asked });
    // Only one column was asked: the second part counts for nothing.
    expect(result.dropped).toEqual([]);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Alias' }]);
    const [, one, two] = fieldsIn(result);
    expect(one).toEqual(maps('Alias', 'last', { kind: 'name_part', part: 'last' }));
    expect(two).toEqual(maps('Alias', 'first', { kind: 'name_part', part: 'first' }));
    const replaced = scene([first, last], {
      fields: [makes('Alias', 'alias'), maps('Firm', 'title')],
    });
    expect(fieldsIn(replaced).map(({ to }) => Object.values(to)[0])).toEqual([
      'done',
      'first',
      'title',
      'last',
    ]);
  });

  it('take: 20 values of a choice of which 5 were shown', () => {
    const cells = Array.from({ length: 20 }, (_, i) => `value ${i}`);
    const options = [
      { id: 'o_a', labels: ['A'] },
      { id: 'o_b', labels: ['Value 7'] },
    ];
    const own = [type('t', [field('pick', 'choice', { options })])];
    const values = [0, 1, 2, 3, 4].map((n) => ({ value: `value ${n}`, option: 'o_a' }));
    const run = (hints: ProposeHints) => {
      const tables = [mapTable('T', { Sort: cells })];
      const asked: AskedTable[] = [
        {
          source: 'T',
          typeOpen: false,
          columns: ['Sort'],
          values: new Map([['Sort', new Set(cells.slice(0, 5))]]),
        },
      ];
      const answer = answerOf({ T: [into('Sort', 'pick', { transform: 'choice', values })] });
      const plan = planOf(object('T', 't'));
      const open = unmatched('T', 'Sort');
      const result = merge({ tables, targets: own, plan, open, answer, asked, hints });
      expect(result.dropped).toEqual([]);
      return fieldsIn(result)[0]?.transform;
    };
    const known = Object.fromEntries([
      ...cells.slice(0, 5).map((cell) => [cell, { optionId: 'o_a' }]),
      ['value 7', { optionId: 'o_b' }],
    ]);
    const added = Object.fromEntries(
      cells.filter((cell) => !(cell in known)).map((cell) => [cell, { newOption: cell }]),
    );
    expect(run({ allowNewFields: true })).toEqual({
      kind: 'choice',
      map: { ...known, ...added },
      other: 'new',
    });
    expect(run({})).toEqual({ kind: 'choice', map: known, other: 'error' });
  });

  it('take: a value is not an option that differs by a sign', () => {
    const options = [
      { id: 'o_c', labels: ['C'] },
      { id: 'o_5', labels: ['5'] },
      { id: 'o_twin1', labels: ['Twin'] },
      { id: 'o_twin2', labels: ['twin '] },
    ];
    const own = [type('t', [field('pick', 'choice', { options })])];
    const cells = ['C#', ' c ', '-5', '5', 'Twin', 'New', 'NEW', '__proto__'];
    const result = merge({
      tables: [mapTable('T', { Sort: cells })],
      targets: own,
      plan: planOf(object('T', 't')),
      open: unmatched('T', 'Sort'),
      answer: answerOf({ T: [into('Sort', 'pick', { transform: 'choice' })] }),
    });
    const [made] = fieldsIn(result);
    const map = made?.transform.kind === 'choice' ? made.transform.map : {};
    expect(Object.entries(map).sort()).toEqual([
      ['-5', { newOption: '-5' }],
      ['5', { optionId: 'o_5' }],
      ['C#', { newOption: 'C#' }],
      ['New', { newOption: 'New' }],
      ['Twin', { newOption: 'Twin' }],
      ['c', { optionId: 'o_c' }],
    ]);
  });

  it('take: a value of the request that was cut stands for its cell, unless two cells share it', () => {
    const long = (end: string) => `${'x'.repeat(80)}${end}`;
    const alone = `${'y'.repeat(79)}😀 and more`;
    const cells = [long('1'), long('2'), `  ${alone}`, 'Hot'];
    const tables = [mapTable('Things', { Level: cells })];
    const plan = planOf(object('Things', 'thing'));
    const open = unmatched('Things', 'Level');
    const { asked } = buildMapRequest({
      ...{ tables, targets, plan, open, dictionary },
      samples: 'rows',
      allowNewFields: true,
    });
    const shown = [...(asked[0]?.values.get('Level') ?? [])];
    expect(shown.length).toBeGreaterThanOrEqual(3);
    const values = shown.map((value) => ({ value, option: 'o_low' }));
    const answer = answerOf({ Things: [into('Level', 'level', { transform: 'choice', values })] });
    const result = merge({ tables, targets, plan, open, answer, asked });
    expect(fieldsIn(result)[0]?.transform).toMatchObject({
      map: {
        [long('1')]: { newOption: long('1') },
        [long('2')]: { newOption: long('2') },
        [alone]: { optionId: 'o_low' },
        Hot: { optionId: 'o_hot' },
      },
    });
    expect(codesOf(result)).toEqual(['value_not_shown']);
  });

  it('take: a list is split, and each whole piece of a shown cell may be paired', () => {
    const tail = 'z'.repeat(80);
    const cells = { Level: ['Red; Blue', 'blue;Green', `Pink;${tail}`, 'Hidden'] };
    const values = ['Blue', 'Pink', tail.slice(0, 75), 'Hidden'].map((value) => ({
      value,
      option: 't_red',
    }));
    const shown = new Set(['Red; Blue', `Pink;${tail}`.slice(0, 80)]);
    const asked: AskedTable[] = [
      {
        source: 'Things',
        typeOpen: false,
        columns: ['Level'],
        values: new Map([['Level', shown]]),
      },
    ];
    const pick = into('Level', 'tags', { transform: 'multiChoice', values, separator: '; ' });
    const result = scene([pick], { cells, asked });
    expect(codesOf(result)).toEqual(['value_not_shown']);
    expect(fieldsIn(result)[1]?.transform).toEqual({
      kind: 'multiChoice',
      separator: ';',
      map: {
        Red: { optionId: 't_red' },
        Blue: { optionId: 't_red' },
        Green: { newOption: 'Green' },
        Pink: { optionId: 't_red' },
        [tail]: { newOption: tail },
        Hidden: { newOption: 'Hidden' },
      },
      other: 'new',
    });
  });

  it('take: an old error elsewhere in the plan is in nobody’s way and stays', () => {
    const tables = [mapTable('Things', COLUMNS), FIRMS];
    const old = [makes('Level', 'level'), maps('Boss', 'gone'), maps('Vice', 'title')];
    const plan = planOf(
      object('Things', 'thing', [makes('Alias', 'alias'), makes('Firm', 'firm_2'), ...old]),
      object('Firms', 'firm', [maps('Town', 'nothing')]),
    );
    const before = errorsOf(plan, { tables, targets });
    expect(before.length).toBeGreaterThan(1);
    // Two new fields become one, so every field behind them moves up by one.
    const answer = answerOf({ Things: [into(['Alias', 'Firm'], 'first', { join: ', ' })] });
    const things = mapTable('Things', COLUMNS);
    const input = { tables: [things, FIRMS], targets, plan, answer };
    const result = mergeProposal(plan, [], answer, targets, input.tables, {
      asked: askAll(input),
      dictionary,
      hints: { allowNewFields: true },
    });
    expect(result.dropped).toEqual([]);
    expect(fieldsIn(result)).toEqual([
      { ...maps('', 'first'), from: { columns: ['Alias', 'Firm'], join: ', ' } },
      ...old,
    ]);
    expect(errorsOf(result.plan, input)).toHaveLength(before.length);
  });

  it('take: the pattern of a settled date, and nothing else of its field', () => {
    const fields = [maps('Since', 'due', { kind: 'date', format: 'dd/MM/yyyy' })];
    const open: OpenItem[] = [
      { kind: 'date_order', table: 'Things', column: 'Since' },
      ...unmatched('Things', 'Size'),
    ];
    const said = into('Since', 'title', { transform: 'date', format: 'MM/dd/yyyy' });
    const result = scene([said], { fields, open });
    expect(fieldsIn(result)[1]).toEqual(
      maps('Since', 'due', { kind: 'date', format: 'MM/dd/yyyy' }),
    );
    expect(result.taken).toEqual([{ table: 'Things', column: 'Since' }]);
    expect(result.open).toEqual(open.slice(1));
  });

  it("take: the date pattern of a rules' new field, by an item for a new field", () => {
    const date = { kind: 'date', format: 'dd/MM/yyyy' } as const;
    const fields = [makes('Since', 'since', 'date', date)];
    const open: OpenItem[] = [{ kind: 'date_order', table: 'Things', column: 'Since' }];
    const say = (format: string | null) =>
      scene([intoNew('Since', 'date', { transform: 'date', format })], { fields, open });
    const swapped = say('MM/dd/yyyy');
    expect(fieldsIn(swapped)[1]).toEqual(
      makes('Since', 'since', 'date', { kind: 'date', format: 'MM/dd/yyyy' }),
    );
    expect(swapped.open).toEqual([]);
    // Without a pattern nothing is said: the field and its question stay.
    const silent = say(null);
    expect(fieldsIn(silent)[1]).toEqual(fields[0]);
    expect(silent.open).toEqual(open);
    expect(codesOf(silent)).toEqual(['missing_part']);
  });

  it('take: a date without a pattern in the answer keeps its order open', () => {
    const due = into('Since', 'due', { transform: 'date' });
    const order: OpenItem = { kind: 'date_order', table: 'Things', column: 'Since' };
    const result = scene([due]);
    expect(fieldsIn(result)[1]?.transform).toEqual({ kind: 'date', format: 'dd/MM/yyyy' });
    expect(result.open).toContainEqual(order);
    expect(result.open).not.toContainEqual(unmatched('Things', 'Since')[0]);
    // In place of a rules' new field, whose order was open before.
    const date = { kind: 'date', format: 'dd/MM/yyyy' } as const;
    const fields = [makes('Since', 'since', 'date', date)];
    expect(scene([due], { fields, open: [order] }).open).toEqual([order]);
    const named = into('Since', 'due', { transform: 'date', format: 'MM/dd/yyyy' });
    expect(scene([named], { fields, open: [order] }).open).toEqual([]);
    expect(scene([into('Late', 'due', { transform: 'date' })]).open).not.toContainEqual({
      ...order,
      column: 'Late',
    });
  });

  it('take: a date order the model could not see stays open, whatever pattern it names', () => {
    const order: OpenItem = { kind: 'date_order', table: 'Things', column: 'Since' };
    const date = { kind: 'date', format: 'dd/MM/yyyy' } as const;
    const said = { transform: 'date', format: 'MM/dd/yyyy' } as const;
    const tables = [mapTable('Things', COLUMNS), FIRMS];
    const run = (
      fields: PlanField[],
      open: OpenItem[],
      one: Item,
      samples: 'none' | 'examples',
    ) => {
      const plan = planOf(object('Things', 'thing', fields));
      const input = { tables, targets, plan, open, dictionary };
      const { asked } = buildMapRequest({ ...input, samples, allowNewFields: true });
      const result = merge({ ...input, answer: answerOf({ Things: [one] }), asked });
      const [made] = fieldsIn(result);
      const format = made?.transform.kind === 'date' ? made.transform.format : null;
      return { format, open: result.open, codes: codesOf(result) };
    };
    const added = [makes('Since', 'since', 'date', date)];
    const free = unmatched('Things', 'Since');
    const kept = { format: 'dd/MM/yyyy', open: [order] };
    const turned = { format: 'MM/dd/yyyy', open: [], codes: [] };
    const due = into('Since', 'due', said);
    const fresh = intoNew('Since', 'date', said);
    expect(run(added, [order], due, 'none')).toEqual({ ...kept, codes: [] });
    expect(run([], free, due, 'none')).toEqual({ ...kept, codes: [] });
    expect(run([], free, fresh, 'none')).toEqual({ ...kept, codes: [] });
    expect(run(added, [order], fresh, 'none')).toEqual({ ...kept, codes: ['missing_part'] });
    expect(run(added, [order], due, 'examples')).toEqual(turned);
    expect(run([], free, due, 'examples')).toEqual(turned);
    expect(run(added, [order], fresh, 'examples')).toEqual(turned);
  });

  it("take: a rules' new field keeps the date order somebody chose when a field replaces it", () => {
    const chosen = { kind: 'date', format: 'MM/dd/yyyy' } as const;
    const fields = [makes('Since', 'since', 'date', chosen)];
    const due = into('Since', 'due', { transform: 'date', format: 'dd/MM/yyyy' });
    const result = scene([due], { fields, open: unmatched('Things', 'Alias') });
    expect(result.dropped).toEqual([]);
    expect(fieldsIn(result)[1]).toEqual(maps('Since', 'due', chosen));
  });

  it('take: every spelling of a value gets its option, also beside one that differs by a sign', () => {
    const own = [
      type('t', [
        field('pick', 'choice', { options: [{ id: 'o_won', labels: ['Won'] }] }),
        field('picks', 'multiChoice', { options: [{ id: 'o_won', labels: ['Won'] }] }),
      ]),
    ];
    const cells = ['Won', 'won', 'WON', 'Won!', 'Lost', 'LOST'];
    const lost = { newOption: 'Lost' };
    const won = { optionId: 'o_won' };
    const meant = [won, won, won, { newOption: 'Won!' }, lost, lost];
    for (const [key, kind] of [
      ['pick', 'choice'],
      ['picks', 'multiChoice'],
    ] as const) {
      const table = mapTable('T', { Sort: cells });
      const { plan } = merge({
        tables: [table],
        targets: own,
        plan: planOf(object('T', 't')),
        open: unmatched('T', 'Sort'),
        answer: answerOf({ T: [into('Sort', key, { transform: kind })] }),
      });
      const rows = cells.map((cell) => applyPlan(plan.objects[0] as PlanObject, ['Sort'], [cell]));
      expect(rows.map(({ values }) => values[key])).toEqual(
        meant.map((ref) => (kind === 'choice' ? { option: ref } : { options: [ref] })),
      );
      // Spellings that are found without it get no entry.
      const transform = fieldsIn({ plan })[0]?.transform;
      expect(Object.keys(transform && 'map' in transform ? transform.map : {})).toEqual([
        'Won',
        'Won!',
        'Lost',
        'won',
        'WON',
      ]);
    }
  });

  it("take: check: 'signs' marks a number no cell proves, when the model names what it saw", () => {
    const cells = { Size: ['1,200', '850', '2,350'] };
    const number = { decimal: '.', thousands: ',', transform: 'number' } as const;
    const result = scene([into('Size', 'amount', number)], { cells });
    expect(result.taken).toEqual([{ table: 'Things', column: 'Size', check: 'signs' }]);
    expect(fieldsIn(result)[1]?.transform).toEqual({
      kind: 'number',
      decimal: '.',
      thousands: ',',
    });
    // A cell that proves the signs takes the check away.
    const proven = scene([into('Size', 'amount', number)], {
      cells: { Size: ['1,200', '850', '2,350.75'] },
    });
    expect(proven.taken).toEqual([{ table: 'Things', column: 'Size' }]);
    // Whole numbers without a sign read alike.
    const whole = scene([into('Size', 'amount', { transform: 'number' })], {
      cells: { Size: ['850', '850', '9'] },
    });
    expect(whole.taken).toEqual([{ table: 'Things', column: 'Size' }]);
  });

  it("take: check: 'signs' on the two fixture tables with such a column", () => {
    const amounts = { 'en-08': 'Amount', 'mx-10': 'Belopp' };
    for (const [id, column] of Object.entries(amounts)) {
      const fixture = [...ENGLISH, ...MIXED].find((one) => one.id === id) as FixtureTable;
      const table: SourceTable = {
        name: fixture.name,
        columns: fixture.columns,
        rows: fixture.rows.split('\n').map((line) => line.split('¦').map((cell) => cell || null)),
      };
      const tables = [{ table, profiles: detectColumns(table) }];
      const types = { [table.name]: 'sale' };
      const { plan, open } = proposePlan({ tables, targets: TARGETS, dictionary, types });
      const request = buildMapRequest({
        ...{ tables, targets: TARGETS, plan, open, dictionary },
        samples: 'examples',
        allowNewFields: false,
      });
      const said = { transform: 'money', thousands: ',', decimal: '.', currency: 'USD' } as const;
      const answer = answerOf({ [table.name]: [into(column, 'amount', said)] });
      const input = { tables, targets: TARGETS, plan, open, answer };
      const result = merge({ ...input, asked: request.asked });
      expect(result.taken).toEqual([{ table: table.name, column, check: 'signs' }]);
      expect(result.dropped).toEqual([]);
    }
  });

  it('take: signs come from the answer, what it leaves out from the profile', () => {
    const number = (members: Partial<Item>) =>
      madeOf([into('Size', 'amount', { transform: 'number', ...members })])?.transform;
    const european = { kind: 'number', decimal: ',', thousands: '.' };
    expect(number({})).toEqual(european);
    expect(number({ decimal: ',' })).toEqual(european);
    expect(number({ thousands: '.' })).toEqual(european);
    expect(number({ decimal: ',', thousands: '' })).toEqual(european);
  });

  it('take: an amount has the currency of the answer, of a column, of the cells or the default', () => {
    const price = (members: Partial<Item>, more?: Parameters<typeof scene>[1]) => {
      const made = madeOf([into('Size', 'price', { transform: 'money', ...members })], more);
      return made?.transform.kind === 'money' ? made.transform.currency : null;
    };
    expect(price({ currency: 'SEK' })).toEqual({ fixed: 'SEK' });
    expect(price({}, { cells: { Size: ['€5.00', '€6.50'] } })).toEqual({ fixed: 'EUR' });
    const hints = { defaultCurrency: 'NOK' };
    expect(price({}, { hints })).toEqual({ fixed: 'NOK' });
    expect(price({}, { hints, cells: { Size: ['5,00 kr', '6,50 kr'] } })).toEqual({ fixed: 'NOK' });
    const coded = { cells: { Level: ['SEK', 'eur', 'SEK', null] } };
    expect(price({ currencyColumn: 'Level' }, coded)).toEqual({ column: 'Level' });
    // A column the dictionary knows outdoes the default.
    const named = { cells: { Currency: ['SEK', 'EUR', 'SEK', 'SEK'] } };
    expect(price({}, { ...named, hints })).toEqual({ column: 'Currency' });
    const taken = scene([into('Size', 'price', { transform: 'money' })], named);
    expect(taken.open).not.toContainEqual(unmatched('Things', 'Currency')[0]);
  });

  it('take: country and zone come from the hints, words and patterns from the profile', () => {
    const hints = { defaultCountry: 'SE', zone: 'Europe/Stockholm' };
    const cells = {
      Size: ['070-123 45 67', '08-123 456 78'],
      Late: ['2024-05-06T07:08', '2024-06-07T08:09'],
      Level: ['ja', 'nej', 'ja', 'ja'],
    };
    const items = [
      into('Size', 'call', { transform: 'phone' }),
      into('Late', 'seen', { transform: 'dateTime' }),
      into('Level', 'active', { transform: 'boolean' }),
      into('Boss', 'mail', { transform: 'email' }),
      into('Vice', 'person', { transform: 'user' }),
    ];
    const result = scene(items, { hints, cells });
    expect(result.dropped).toEqual([]);
    expect(
      fieldsIn(result)
        .slice(1)
        .map(({ transform }) => transform),
    ).toEqual([
      { kind: 'phone', defaultCountry: 'SE' },
      { kind: 'dateTime', format: "yyyy-MM-dd'T'HH:mm", zone: 'Europe/Stockholm' },
      { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] },
      { kind: 'email' },
      { kind: 'user', by: 'email' },
    ]);
  });

  it('take: yes and no in words the profile has not, paired with true and false', () => {
    const active = (values: Item['values'], more: Parameters<typeof scene>[1] = {}) =>
      scene([into('Level', 'active', { transform: 'boolean', values })], more);
    const cells = { Level: ['Ja tack', 'NEJ TACK', 'ja tack', 'kanske'] };
    const both = active(
      [
        { value: 'ja tack', option: 'true' },
        { value: 'NEJ TACK', option: 'false' },
      ],
      { cells },
    );
    expect(both.dropped).toEqual([]);
    // As the file writes them first; what nobody paired is an issue of its row.
    const words = { trueValues: ['Ja tack'], falseValues: ['NEJ TACK'] };
    expect(fieldsIn(both)[1]?.transform).toEqual({ kind: 'boolean', ...words });

    // A cross and blanks: only yes has a word.
    const cross = active([{ value: 'x', option: 'true' }], { cells: { Level: ['x', null, 'x'] } });
    expect(cross.dropped).toEqual([]);
    const only = { kind: 'boolean', trueValues: ['x'], falseValues: [] };
    expect(fieldsIn(cross)[1]?.transform).toEqual(only);

    // The words of the profile stand whatever the answer says.
    const known = active([{ value: 'ja', option: 'false' }], { cells: { Level: ['ja', 'nej'] } });
    expect(fieldsIn(known)[1]?.transform).toMatchObject({ trueValues: ['ja'] });
  });

  it('drop: yes and no from values nobody saw, or to anything but true and false', () => {
    const active = (value: string, option: string) =>
      scene([into('Level', 'active', { transform: 'boolean', values: [{ value, option }] })]);
    expect(codesOf(active('never', 'true'))).toEqual(['value_not_shown', 'missing_part']);
    expect(codesOf(active('Hot', 'o_hot'))).toEqual(['unknown_option', 'missing_part']);
    // Without the rows nothing says how the file writes them.
    const things = mapTable('Things', COLUMNS);
    const bare = { ...things, table: { ...things.table, rows: [] } };
    const values = [{ value: 'Hot', option: 'true' }];
    const lost = merge({
      tables: [bare],
      targets,
      plan: planOf(object('Things', 'thing')),
      open: unmatched('Things', 'Level'),
      answer: answerOf({ Things: [into('Level', 'active', { transform: 'boolean', values })] }),
    });
    expect(codesOf(lost)).toEqual(['no_rows']);
  });

  it('take: a pattern of the answer for dates the profile has none for', () => {
    // Written in several ways, so no pattern of the profile reads them all.
    const cells = { Late: ['2024-03-05', '6/4 2024', '7 maj', '2024-08-10'] };
    const date = (format: string) => into('Late', 'due', { transform: 'date', format });
    const result = scene([date('yyyy-MM-dd')], { cells });
    expect(result.dropped).toEqual([]);
    expect(fieldsIn(result)[1]?.transform).toEqual({ kind: 'date', format: 'yyyy-MM-dd' });
    // Digits alone, which the profile takes for a number.
    const digits = { cells: { Late: ['20240305', '20240416', '20240527'] } };
    expect(madeOf([date('yyyyMMdd')], digits)?.transform).toMatchObject({ format: 'yyyyMMdd' });
    // One that reads no cell would lose every value.
    dropsAlone(date('dd.MM.yyyy'), 'bad_format', { cells });
    dropsAlone(date('yyMMdd'), 'bad_format', digits);
  });

  it('take: the owner is one column of addresses', () => {
    expect(madeOf([item('Boss', { to: 'owner', transform: 'user' })])).toEqual({
      to: { system: 'ownerId' },
      from: { column: 'Boss' },
      transform: { kind: 'user', by: 'email' },
      onError: 'skip_value',
    });
  });

  it('take: columns are joined by a sign of ours', () => {
    const join = (sign: string | null) =>
      madeOf([into(['Alias', 'Level'], 'title', { join: sign })])?.from;
    expect(join(null)).toEqual({ columns: ['Alias', 'Level'], join: ' ' });
    expect(join(', ')).toEqual({ columns: ['Alias', 'Level'], join: ', ' });
    const both = scene([into(['Alias', 'Level'], 'title')]);
    expect(both.taken.map(({ column }) => column)).toEqual(['Alias', 'Level']);
    expect(both.open).toHaveLength(6);
  });

  it('take: a reference by the id of the other table, else by a column that has every value', () => {
    const refer = (column: string | null, firms = FIRMS, sourceId?: string) =>
      merge({
        tables: [mapTable('Things', COLUMNS), firms],
        targets,
        plan: planOf(
          object('Things', 'thing'),
          object('Firms', 'firm', [], sourceId === undefined ? {} : { sourceId }),
        ),
        open: [{ kind: 'reference_unresolved', table: 'Things', column: 'Firm' }],
        answer: answerOf({
          Things: [
            into('Firm', 'firm', {
              transform: 'reference',
              reference: { object: 'Firms', column },
            }),
          ],
        }),
      });
    const by = (result: MergeResult) => {
      expect(result.dropped).toEqual([]);
      expect(result.open).toEqual([]);
      const transform = fieldsIn(result)[0]?.transform;
      return transform?.kind === 'reference' ? transform.by : null;
    };
    expect(by(refer(null, FIRMS, 'Code'))).toBe('sourceId');
    expect(by(refer('Town', FIRMS, 'Code'))).toBe('sourceId');
    expect(by(refer('Code'))).toEqual({ column: 'Code' });
    const twoIds = mapTable('Firms', { No: ['1', '2', '3'], Code: ['f3', 'f1', 'f2'] });
    expect(by(refer('Code', twoIds, 'No'))).toEqual({ column: 'Code' });
  });

  it('take: a new field is named by its header, and shared only when it is the same', () => {
    const tables = [
      mapTable('A', { 'Shoe size': ['x', 'y'], 'E-post!': ['a@x.com'], 日本: ['q'] }),
      mapTable('B', { 'Shoe size': ['z', 'w'], 'e post': ['b'] }),
      mapTable('C', { 'Shoe size': ['1', '2'] }),
    ];
    const own = [type('t', [field('title')]), type('u', [field('shoe_size')])];
    const plan = planOf(object('A', 't'), object('B', 't'), object('C', 'u'));
    const open = [
      ...unmatched('A', 'Shoe size', 'E-post!', '日本'),
      ...unmatched('B', 'Shoe size', 'e post'),
      ...unmatched('C', 'Shoe size'),
    ];
    const answer = answerOf({
      A: [
        intoNew('Shoe size', 'text'),
        intoNew('E-post!', 'email', { transform: 'email' }),
        intoNew('日本', 'text'),
      ],
      B: [intoNew('Shoe size', 'text'), intoNew('e post', 'text')],
      C: [intoNew('Shoe size', 'longText')],
    });
    const result = merge({ tables, targets: own, plan, open, answer });
    expect(result.dropped).toEqual([]);
    const added = (at: number) =>
      fieldsIn(result, at).map(({ to }) => ('newField' in to ? to.newField : null));
    expect(added(0)).toEqual([
      { key: 'shoe_size', type: 'text', label: 'Shoe size' },
      { key: 'e_post', type: 'email', label: 'E-post!' },
      { key: 'field_3', type: 'text', label: '日本' },
    ]);
    expect(added(1)).toEqual([
      { key: 'shoe_size', type: 'text', label: 'Shoe size' },
      { key: 'e_post_2', type: 'text', label: 'e post' },
    ]);
    expect(added(2)).toEqual([{ key: 'shoe_size_2', type: 'longText', label: 'Shoe size' }]);
  });
});

// ---- what is dropped

describe('what is dropped', () => {
  const nothing = { table: null, column: null };

  it('drop: an unknown table is named by nobody', () => {
    const result = scene([into('Alias', 'title')], {
      answer: answerOf({ Elsewhere: [into('Alias', 'title')], Things: [into('Firm', 'title')] }),
    });
    expect(result.dropped).toEqual([{ ...nothing, code: 'unknown_table' }]);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Firm' }]);
  });

  it('drop: an unknown column, or no column at all', () => {
    dropsAlone(into('Elsewhere', 'first'), 'unknown_column', {}, null);
    dropsAlone(into(['Firm', 'Elsewhere'], 'first'), 'unknown_column', {}, null);
    dropsAlone(into([], 'first'), 'unknown_column', {}, null);
  });

  it('drop: a table or column the request did not ask', () => {
    const asked: AskedTable[] = [
      { source: 'Things', typeOpen: false, columns: ['Alias', 'Level'], values: new Map() },
    ];
    dropsAlone(into('Firm', 'first'), 'not_asked', { asked });
    const answer = answerOf({ Firms: [into('Code', 'code')], Things: [into('Alias', 'title')] });
    expect(scene([], { asked, answer }).dropped).toEqual([
      { table: 'Firms', column: 'Code', code: 'not_asked' },
    ]);
  });

  it('drop: a settled column, also when the caller says it was asked', () => {
    const asked: AskedTable[] = [
      { source: 'Things', typeOpen: false, columns: Object.keys(COLUMNS), values: new Map() },
    ];
    dropsAlone(into('Done', 'first'), 'settled', { asked });
    dropsAlone(into('Ref', 'first'), 'settled', { asked });
    dropsAlone(into(['Firm', 'Done'], 'first'), 'settled', { asked }, 'Done');
  });

  it('drop: a settled date gives no part of itself to a joined field', () => {
    const fields = [maps('Since', 'due', { kind: 'date', format: 'dd/MM/yyyy' })];
    const open: OpenItem[] = [
      { kind: 'date_order', table: 'Things', column: 'Since' },
      ...unmatched('Things', 'Firm', 'Alias'),
    ];
    dropsAlone(into(['Firm', 'Since'], 'first'), 'settled', { fields, open });
  });

  it('drop: a new field that somebody renamed is settled', () => {
    const renamed: PlanField = {
      ...makes('Firm', 'firm_name'),
      to: { newField: { key: 'firm_name', type: 'choice', label: 'The firm' } },
      transform: { kind: 'choice', map: {}, other: 'new' },
    };
    const asked: AskedTable[] = [
      { source: 'Things', typeOpen: false, columns: ['Firm', 'Alias'], values: new Map() },
    ];
    dropsAlone(into('Firm', 'first'), 'settled', { fields: [renamed], asked });
  });

  it('drop: an unknown field and a hidden one give equal results', () => {
    const run = (fieldKey: string) => scene([into('Alias', fieldKey), into('Firm', 'title')]);
    // The workspace has a field `salary`; the caller left it out of the targets.
    expect(run('salary')).toEqual(run('nonsense'));
    expect(run('constructor')).toEqual(run('nonsense'));
    expect(codesOf(run('salary'))).toEqual(['unknown_field']);
    dropsAlone(item('Firm'), 'unknown_field');
  });

  it('drop: a read-only field', () => {
    dropsAlone(into('Firm', 'number'), 'read_only');
  });

  it('drop: a table without a type gets no field, whatever type the answer names', () => {
    const tables = [mapTable('Loose', { A: ['x'], B: ['y'] }), mapTable('Things', COLUMNS)];
    const plan = planOf(object('Things', 'thing'));
    const open: OpenItem[] = [
      { kind: 'type_unknown', table: 'Loose' },
      ...unmatched('Things', 'Alias'),
    ];
    const answer = answerOf({
      Loose: [into('A', 'title'), intoNew('B', 'text')],
      Things: [into('Alias', 'title')],
    });
    for (const table of answer.tables) table.typeKey = 'firm';
    const result = merge({ tables, targets, plan, open, answer });
    expect(result.dropped).toEqual([
      { table: 'Loose', column: 'A', code: 'no_type' },
      { table: 'Loose', column: 'B', code: 'no_type' },
    ]);
    expect(result.plan.objects.map(({ target }) => target)).toEqual([{ typeKey: 'thing' }]);
    expect(result.open).toEqual(open.slice(0, 1));
  });

  it('drop: a table whose type the caller does not offer', () => {
    const tables = [mapTable('Things', COLUMNS)];
    const plan = planOf(object('Things', 'secret'));
    const result = merge({
      ...{ tables, targets, plan },
      open: unmatched('Things', 'Alias'),
      answer: answerOf({ Things: [intoNew('Alias', 'text')] }),
    });
    expect(codesOf(result)).toEqual(['no_type']);
    expect(result.plan).toEqual(plan);
  });

  it('drop: a new field when none is allowed', () => {
    dropsAlone(intoNew('Firm', 'text'), 'new_field_not_allowed', { hints: {} });
  });

  it("drop: another new field for a column the rules' new field has", () => {
    const fields = [makes('Firm', 'firm_2')];
    const more = { fields, open: unmatched('Things', 'Alias') };
    dropsAlone(intoNew('Firm', 'longText'), 'new_field_stands', more);
    dropsAlone(intoNew('Firm', 'text'), 'new_field_stands', more);
  });

  it('drop: a new field without a header to name it', () => {
    const cells = { column_7: ['some', 'words'] };
    dropsAlone(intoNew('column_7', 'text'), 'no_header', { cells });
  });

  it('drop: a transform that does not suit the field', () => {
    dropsAlone(into('Firm', 'title', { transform: 'number', decimal: '.' }), 'wrong_transform');
    dropsAlone(into('Size', 'amount'), 'wrong_transform');
    dropsAlone(intoNew('Firm', 'date'), 'wrong_transform');
    dropsAlone(item('Boss', { to: 'owner', transform: 'email' }), 'wrong_transform');
    const fields = [maps('Since', 'due', { kind: 'date', format: 'dd/MM/yyyy' })];
    const open: OpenItem[] = [
      { kind: 'date_order', table: 'Things', column: 'Since' },
      ...unmatched('Things', 'Alias'),
    ];
    dropsAlone(into('Since', 'due'), 'wrong_transform', { fields, open });
  });

  it('drop: a pattern that is none, or that puts day and month where no cell has them', () => {
    const date = (format: string) => into('Late', 'due', { transform: 'date', format });
    for (const format of ['yyyy', 'dd/MM/yyyy HH:mm q', 'Pp', '', 'YYYY-MM-DD', 'dd/MM/yyyy dd']) {
      dropsAlone(date(format), 'bad_format');
    }
    // The cells hold 31/12/2024: month first cannot be.
    dropsAlone(date('MM/dd/yyyy'), 'bad_format');
    expect(madeOf([date('d/M/yyyy')])?.transform).toEqual({ kind: 'date', format: 'd/M/yyyy' });
    // The right order with signs or a year that no cell has reads none of them.
    for (const format of ['dd-MM-yyyy', 'dd/MM/yy', 'dd/MM/yyyy HH:mm']) {
      dropsAlone(date(format), 'bad_format');
    }
  });

  it('drop: a pattern with quoted text', () => {
    const date = (format: string) => into('Alias', 'due', { transform: 'date', format });
    for (const format of ["yyyy-MM-dd 'secret'", "yyyy-MM-dd'T'HH:mm", "yyyy''-MM-dd"]) {
      const result = scene([date(format), into('Firm', 'title')]);
      expect(codesOf(result)).toEqual(['bad_format']);
      expect(JSON.stringify(result)).not.toContain("'");
    }
  });

  it('drop: a pattern that is no alternative of a settled date', () => {
    const fields = [maps('Since', 'due', { kind: 'date', format: 'dd/MM/yyyy' })];
    const open: OpenItem[] = [
      { kind: 'date_order', table: 'Things', column: 'Since' },
      ...unmatched('Things', 'Alias'),
    ];
    const say = (format: string | null) => into('Since', 'due', { transform: 'date', format });
    dropsAlone(say('yyyy/MM/dd'), 'bad_format', { fields, open });
    dropsAlone(say(null), 'missing_part', { fields, open });
  });

  it('drop: a joiner, separator or sign that is not on our lists', () => {
    dropsAlone(into(['Firm', 'Level'], 'first', { join: ' (said the model) ' }), 'bad_format');
    dropsAlone(
      into('Level', 'tags', { transform: 'multiChoice', separator: ' and ' }),
      'bad_format',
    );
    const signs = { transform: 'number', decimal: ',' } as const;
    dropsAlone(into('Size', 'amount', { ...signs, thousands: 'x' }), 'bad_format');
    dropsAlone(into('Size', 'amount', { ...signs, thousands: ',' }), 'bad_format');
  });

  it('drop: a value that was never shown is passed over, the choice stands', () => {
    const asked: AskedTable[] = [
      {
        source: 'Things',
        typeOpen: false,
        columns: ['Level'],
        values: new Map([['Level', new Set(['Hot'])]]),
      },
    ];
    const values = ['Cold', 'Warm', 'Invented'].map((value) => ({ value, option: 'o_low' }));
    const pick = into('Level', 'level', { transform: 'choice', values });
    const result = scene([pick], { asked });
    expect(result.dropped).toEqual([{ table: 'Things', column: 'Level', code: 'value_not_shown' }]);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Level' }]);
    expect(fieldsIn(result)[1]?.transform).toMatchObject({
      map: { Hot: { optionId: 'o_hot' }, Cold: { newOption: 'Cold' }, Warm: { newOption: 'Warm' } },
    });
    expect(JSON.stringify(result)).not.toContain('Invented');
  });

  it('a text no answer can carry is an issue of its rows, or the item is dropped: never another option', () => {
    const cells = { Level: ['Hot', '__proto__', '__proto__', 'Hot'] };
    const pick = into('Level', 'level', {
      transform: 'choice',
      values: [{ value: '__proto__', option: 'o_low' }],
    });
    const made = madeOf([pick], { cells, hints: {} });
    const map = { Hot: { optionId: 'o_hot' } };
    expect(made?.transform).toEqual({ kind: 'choice', map, other: 'error' });
    dropsAlone(pick, 'too_large', { cells, hints: { allowNewFields: true } });
    // `proto` is the same word to a map without an entry for this one.
    dropsAlone(
      into('Level', 'level', {
        transform: 'choice',
        values: [...pick.values, { value: 'proto', option: 'o_hot' }],
      }),
      'too_large',
      { cells: { Level: ['proto', '__proto__', 'Hot', 'Hot'] }, hints: {} },
    );
    // The same where the file has another spelling of it first.
    dropsAlone(
      into('Level', 'level', {
        transform: 'choice',
        values: [
          { value: '__PROTO__', option: 'o_low' },
          { value: 'proto', option: 'o_hot' },
        ],
      }),
      'too_large',
      {
        cells: { Level: ['proto', '__PROTO__', '__proto__', 'Hot'] },
        hints: { allowNewFields: true },
      },
    );
  });

  it('drop: an unknown option is passed over, the choice stands', () => {
    const values = [
      { value: 'Cold', option: 'o_none' },
      { value: 'Warm', option: 'o_low' },
    ];
    const result = scene([into('Level', 'level', { transform: 'choice', values })], { hints: {} });
    expect(codesOf(result)).toEqual(['unknown_option']);
    // What nobody mapped has no entry, and no new option is allowed.
    expect(fieldsIn(result)[1]?.transform).toEqual({
      kind: 'choice',
      map: { Hot: { optionId: 'o_hot' }, Warm: { optionId: 'o_low' } },
      other: 'error',
    });
  });

  it('drop: a second owner, and an owner that is no address', () => {
    const owner = (column: ColumnName) => item(column, { to: 'owner', transform: 'user' });
    const result = scene([owner('Firm'), owner('Boss'), owner('Vice')]);
    expect(result.dropped).toEqual([
      { table: 'Things', column: 'Firm', code: 'owner_not_email' },
      { table: 'Things', column: 'Vice', code: 'target_filled' },
    ]);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Boss' }]);
  });

  it('drop: a reference to an unknown object, of another type or without every value', () => {
    const refer = (object: string, column: string | null, from = 'Firm', key = 'firm') =>
      into(from, key, { transform: 'reference', reference: { object, column } });
    dropsAlone(refer('Elsewhere', null), 'bad_reference');
    dropsAlone(refer('Things', 'Ref'), 'bad_reference');
    dropsAlone(refer('Firms', 'Elsewhere', 'Level'), 'bad_reference');
    dropsAlone(refer('Firms', null, 'Level'), 'bad_reference');
    // `Town` holds a text twice.
    dropsAlone(refer('Firms', 'Town', 'Level'), 'bad_reference', {
      cells: { Level: ['Umeå', 'Umeå', 'Kiruna', 'Umeå'] },
    });
    // A column does not refer to itself.
    dropsAlone(refer('Things', 'Vice', 'Vice', 'parent'), 'bad_reference');
    dropsAlone(into('Firm', 'firm', { transform: 'reference' }), 'missing_part');
  });

  it('drop: a reference that closes a cycle, also one through a third object', () => {
    const tables = ['A', 'B', 'C'].map((name) =>
      mapTable(name, { Id: ['1', '2'], Next: ['2', '1'], Note: ['x', 'y'] }),
    );
    const own = ['a', 'b', 'c'].map((key, i) =>
      type(key, [
        field('next', 'reference', { referenceTo: ['b', 'c', 'a'][i] as string }),
        field('note'),
      ]),
    );
    const plan = planOf(
      ...['A', 'B', 'C'].map((n) => object(n, n.toLowerCase(), [], { sourceId: 'Id' })),
    );
    const open = ['A', 'B', 'C'].flatMap((name) => unmatched(name, 'Next', 'Note'));
    const next = (name: string) =>
      into('Next', 'next', { transform: 'reference', reference: { object: name, column: null } });
    const answer = answerOf({
      A: [next('B')],
      B: [next('C')],
      C: [next('A'), into('Note', 'note')],
    });
    const result = merge({ tables, targets: own, plan, open, answer });
    expect(result.dropped).toEqual([{ table: 'C', column: 'Next', code: 'reference_cycle' }]);
    expect(result.taken).toHaveLength(3);
  });

  it('drop: a target that is filled twice, by the rules or in the answer', () => {
    dropsAlone(into('Firm', 'done'), 'target_filled');
    const result = scene([into('Alias', 'title'), into('Firm', 'title')]);
    expect(result.dropped).toEqual([{ table: 'Things', column: 'Firm', code: 'target_filled' }]);
    expect(fieldsIn(result)).toHaveLength(2);
  });

  it('drop: a column used again, the first item stands even when it was dropped', () => {
    const twice = scene([into('Alias', 'title'), into('Alias', 'first')]);
    expect(twice.dropped).toEqual([{ table: 'Things', column: 'Alias', code: 'reused_column' }]);
    expect(fieldsIn(twice)[1]).toEqual(maps('Alias', 'title'));
    expect(codesOf(scene([into('Alias', 'nowhere'), into('Alias', 'first')]))).toEqual([
      'reused_column',
      'unknown_field',
    ]);
    expect(codesOf(scene([into('Alias', 'title'), into(['Firm', 'Alias'], 'first')]))).toEqual([
      'reused_column',
    ]);
    expect(codesOf(scene([into(['Firm', 'Firm'], 'first')]))).toEqual(['reused_column']);
  });

  it('drop: half a name takes the other half with it', () => {
    const part = (which: 'first' | 'last', members: Partial<Item> = {}) =>
      into('Alias', which, { transform: 'name_part', part: which, ...members });
    const both = (...items: Item[]) => {
      const result = scene([...items, into('Firm', 'title')], {
        fields: [makes('Alias', 'alias')],
        open: unmatched('Things', 'Firm'),
      });
      expect(new Set(codesOf(result))).toEqual(new Set(['half_name']));
      expect(result.dropped).toHaveLength(items.length);
      expect(fieldsIn(result).slice(1)).toEqual([makes('Alias', 'alias'), maps('Firm', 'title')]);
    };
    both(part('first'));
    both(part('first'), part('last', { fieldKey: 'nowhere' }));
    both(part('first', { fieldKey: 'mail' }), part('last'));
    both(part('first'), part('last', { fieldKey: 'first' }));
    both(part('first'), part('last', { to: 'newField', newFieldType: 'text' }));
    // Two first parts are a column used twice.
    expect(codesOf(scene([part('first'), part('first', { fieldKey: 'last' })])).sort()).toEqual([
      'half_name',
      'reused_column',
    ]);
  });

  it('drop: several columns where one is read', () => {
    dropsAlone(into(['Level', 'Firm'], 'level', { transform: 'choice' }), 'one_column');
    dropsAlone(item(['Boss', 'Vice'], { to: 'owner', transform: 'user' }), 'one_column');
    dropsAlone({ ...intoNew('Level', 'text'), columns: ['Level', 'Firm'] }, 'one_column');
  });

  it('drop: choices, references and numbers of a table without its rows', () => {
    const things = mapTable('Things', COLUMNS);
    const empty = { ...things, table: { ...things.table, rows: [] } };
    const refer = { transform: 'reference', reference: { object: 'Firms', column: null } } as const;
    const answer = answerOf({
      Things: [
        into('Level', 'level', { transform: 'choice' }),
        into('Size', 'amount', { transform: 'number', decimal: ',' }),
        into('Alias', 'title'),
        into('Firm', 'firm', refer),
      ],
    });
    const result = scene([], { tables: [empty, FIRMS], answer });
    expect(codesOf(result)).toEqual(['no_rows', 'no_rows', 'no_rows']);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Alias' }]);
  });

  it('drop: a birthday with a year of two digits, by its field, its header or as a new field', () => {
    const cells = {
      Late: ['31-12-24', '49-11-30', '60-10-29'],
      'Date of birth': ['31-12-24', '49-11-30', '60-10-29'],
    };
    const profile: Partial<ColumnProfile> = { kind: 'date', format: { date: 'yy-MM-dd' } };
    const more = { cells, profiles: { Late: profile, 'Date of birth': profile } };
    const date = { transform: 'date' } as const;
    dropsAlone(into('Late', 'born', { ...date, format: 'yy-MM-dd' }), 'short_year', more);
    dropsAlone(into('Late', 'born', date), 'short_year', more);
    dropsAlone(into('Date of birth', 'due', date), 'short_year', more);
    dropsAlone(intoNew('Date of birth', 'date', date), 'short_year', more);
    // A due date may be written so.
    expect(madeOf([into('Late', 'due', date)], more)?.transform).toMatchObject({
      format: 'yy-MM-dd',
    });
  });

  it('drop: signs that the cells contradict', () => {
    const number = { transform: 'number', decimal: '.', thousands: ',' } as const;
    dropsAlone(into('Size', 'amount', number), 'signs_unproven');
    // Groups kept apart by a space do not hide a wrong decimal sign.
    const cells = { Size: ['1 234.50', '2 000.25'] };
    const spaced = { transform: 'number', decimal: ',', thousands: ' ' } as const;
    dropsAlone(into('Size', 'amount', spaced), 'signs_unproven', { cells });
  });

  it('drop: signs nobody named, or named by a model that saw no cell', () => {
    const cells = { Size: ['1,200', '850', '2,350'] };
    dropsAlone(into('Size', 'amount', { transform: 'number' }), 'signs_unproven', { cells });
    // The profile's signs are not the model's word.
    const profiles = { Size: { format: { decimal: '.', thousands: ',' } } } as const;
    const silent = into('Size', 'amount', { transform: 'number' });
    dropsAlone(silent, 'signs_unproven', { cells, profiles });
    const named = into('Size', 'amount', { transform: 'number', decimal: '.', thousands: ',' });
    const asked: AskedTable[] = [
      { source: 'Things', typeOpen: false, columns: ['Size', 'Alias'], values: new Map() },
    ];
    dropsAlone(named, 'signs_unproven', { cells, asked });
  });

  it('drop: a currency that is none, or that the cells contradict', () => {
    const price = (members: Partial<Item>) =>
      into('Size', 'price', { transform: 'money', ...members });
    dropsAlone(price({ currency: 'kronor' }), 'bad_currency');
    dropsAlone(price({ currencyColumn: 'Level' }), 'bad_currency');
    dropsAlone(price({ currencyColumn: 'Elsewhere' }), 'unknown_column');
    const euros = { cells: { Size: ['€5.00', '€6.50'] } };
    dropsAlone(price({ currency: 'USD' }), 'bad_currency', euros);
    const named = { cells: { Currency: ['SEK', 'EUR', 'SEK', 'SEK'] } };
    dropsAlone(price({ currency: 'SEK' }), 'bad_currency', named);
  });

  it('drop: an item that lacks what its transform needs', () => {
    dropsAlone(into('Size', 'price', { transform: 'money' }), 'missing_part');
    dropsAlone(into('Late', 'seen', { transform: 'dateTime' }), 'missing_part');
    dropsAlone(into('Firm', 'active', { transform: 'boolean' }), 'missing_part');
    dropsAlone(into('Firm', 'call', { transform: 'phone' }), 'missing_part');
    dropsAlone(into('Firm', 'due', { transform: 'date' }), 'missing_part');
    dropsAlone(intoNew('Firm', null), 'missing_part');
    // Marks of several currencies have none for all, whatever the default.
    const mixed = { cells: { Size: ['€5.00', '£6.50'] }, hints: { defaultCurrency: 'EUR' } };
    dropsAlone(into('Size', 'price', { transform: 'money' }), 'missing_part', mixed);
  });

  it('drop: an item that would leave the plan with a new error', () => {
    // The plan matches by the new field that the item would take away.
    const tables = [mapTable('Things', COLUMNS)];
    const plan = planOf(
      object('Things', 'thing', [makes('Alias', 'alias')], {
        match: { by: 'field', fieldKey: 'alias' },
      }),
    );
    const open = unmatched('Things', 'Firm');
    const answer = answerOf({ Things: [into('Alias', 'title'), into('Firm', 'first')] });
    const result = merge({ tables, targets, plan, open, answer });
    expect(result.dropped).toEqual([{ table: 'Things', column: 'Alias', code: 'invalid_plan' }]);
    expect(fieldsIn(result)).toEqual([makes('Alias', 'alias'), maps('Firm', 'first')]);
    expect(result.plan.objects[0]?.match).toEqual({ by: 'field', fieldKey: 'alias' });
  });
});

// ---- no text of the model

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function randomOf(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('no text of the model', () => {
  const MARK = 'zqMARK';
  const fields = [
    makes('Alias', 'alias'),
    maps('Since', 'due', { kind: 'date', format: 'dd/MM/yyyy' }),
  ];
  const open: OpenItem[] = [
    ...unmatched('Things', 'Size', 'Level', 'Late', 'Boss', 'Vice', 'Firm'),
    { kind: 'date_order', table: 'Things', column: 'Since' },
  ];
  const { shape } = mapAnswerSchema.shape.tables.element.shape.fields.element;

  const suited = [
    ['title', 'text'],
    ['first', 'text'],
    ['last', 'name_part'],
    ['first', 'name_part'],
    ['level', 'choice'],
    ['tags', 'multiChoice'],
    ['due', 'date'],
    ['amount', 'number'],
    ['price', 'money'],
    ['mail', 'email'],
    ['firm', 'reference'],
  ] as const;

  /** An answer of random choices; `real` is how often a name is one of ours and not a marker. */
  function generated(seed: number, real: number): MapAnswer {
    const random = randomOf(seed);
    const oneOf = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const mark = () => `${MARK}${Math.floor(random() * 1e6)}'<>"`;
    const name = (list: readonly string[]) => (random() < real ? oneOf(list) : mark());
    const maybe = <T>(value: T) => (random() < 0.4 ? null : value);
    const count = (most: number) => Math.floor(random() * (most + 1));
    const columns = [...Object.keys(COLUMNS), 'Town'];
    const keys = [...thing.fields, ...firm.fields].map(({ key }) => key);
    const makeItem = (): Item => {
      const column = name(columns);
      const several = random() < 0.15;
      const [key, transform] = oneOf(suited);
      return {
        columns: several ? [column, name(columns)] : [column],
        join: maybe(mark()),
        to: oneOf(shape.to.options),
        fieldKey: maybe(name(keys)),
        newFieldType: maybe(oneOf(shape.newFieldType.unwrap().options)),
        values: Array.from({ length: count(3) }, () => ({
          value: name(['Hot', 'Cold', 'Warm', 'f1']),
          option: name(['o_hot', 'o_low', 't_red']),
        })),
        format: maybe(name(['dd/MM/yyyy', 'MM/dd/yyyy', 'yy-MM-dd'])),
        decimal: maybe(oneOf(['.', ',']) as '.' | ','),
        thousands: maybe(name(['.', ',', ' '])),
        currency: maybe(name(['SEK', 'EUR'])),
        currencyColumn: random() < 0.2 ? name(columns) : null,
        part: maybe(oneOf(['first', 'last']) as 'first' | 'last'),
        separator: maybe(name([';', ','])),
        reference: maybe({ object: name(['Firms', 'Things']), column: maybe(name(columns)) }),
        transform: oneOf(shape.transform.options),
        // Most of them suit their field, or hardly one would get far.
        ...(random() < 0.7 && { to: 'field', fieldKey: name([key]), transform }),
      };
    };
    return {
      tables: Array.from({ length: 1 + count(2) }, () => ({
        source: name(['Things', 'Things', 'Things', 'Firms']),
        typeKey: maybe(mark()),
        newType: maybe(true as const),
        fields: Array.from({ length: count(12) }, makeItem),
      })),
      unsure: [{ table: mark(), why: mark(), column: mark() }],
    };
  }

  /** Merges 500 answers; `merge` holds each plan against both checks. */
  function run500(seed: number, real: number) {
    let taken = 0;
    const codes = new Set<DropCode>();
    for (let n = 0; n < 500; n++) {
      const answer = readMapAnswer(generated(seed + n, real));
      if (answer === null) throw new Error('the generated answer has not the shape');
      const result = scene([], {
        ...{ fields, open, answer },
        hints: n % 2 ? { allowNewFields: true, defaultCurrency: 'SEK', zone: 'UTC' } : {},
      });
      expect(JSON.stringify(result)).not.toContain(MARK);
      taken += result.taken.length;
      for (const code of codesOf(result)) codes.add(code);
    }
    return { taken, codes };
  }

  it('text: 500 answers whose every free string is a marker leave none and change nothing', () => {
    const { taken, codes } = run500(1, 0);
    expect(taken).toBe(0);
    expect([...codes].sort()).toEqual(['too_many', 'unknown_table']);
  });

  it('text: 500 answers with names of ours and markers among them leave no marker', () => {
    const { taken, codes } = run500(10_000, 0.93);
    // Enough gets through for the claim to say something.
    expect(taken).toBeGreaterThan(300);
    expect(codes.size).toBeGreaterThan(12);
  });

  it('text: every string of a changed plan is of the file, the targets, the hints or our lists', () => {
    const items = [
      into('Alias', 'title'),
      intoNew('Size', 'money', { transform: 'money', currency: 'SEK', decimal: ',' }),
      into('Level', 'level', {
        transform: 'choice',
        values: [{ value: 'Cold', option: 'o_low' }],
      }),
      into('Late', 'due', { transform: 'date', format: 'd/M/yyyy' }),
    ];
    const { plan } = scene(items);
    const strings: string[] = [];
    const collect = (value: unknown): void => {
      if (typeof value === 'string') strings.push(value);
      else if (typeof value === 'object' && value !== null) {
        for (const [key, member] of Object.entries(value)) {
          if (key !== 'kind' && key !== 'onError' && key !== 'by' && key !== 'other')
            collect(member);
        }
      }
    };
    collect(plan);
    const ours = new Set([
      ...['Things', 'Firms', 'Code', 'Town', ...Object.keys(COLUMNS)],
      ...targets.flatMap(({ key, fields: list }) => [key, ...list.map((one) => one.key)]),
      ...['o_hot', 'o_low', 'size', 'money', ...COLUMNS.Level],
      ...['.', ',', 'SEK', 'd/M/yyyy'],
    ]);
    expect(strings.filter((text) => !ours.has(text))).toEqual([]);
  });

  it('text: `why`, `typeKey` and `newType` are not read, match and id are not changed', () => {
    const plain = answerOf({ Things: [into('Alias', 'title')] });
    const loud: MapAnswer = {
      tables: plain.tables.map((table) => ({ ...table, typeKey: 'firm', newType: true })),
      unsure: [{ table: 'Things', why: `${MARK} because`, column: 'Alias' }],
    };
    const result = scene([], { answer: loud });
    expect(result).toEqual(scene([], { answer: plain }));
    expect(
      result.plan.objects.map(({ target, match, sourceId }) => [target, match, sourceId]),
    ).toEqual([
      [{ typeKey: 'thing' }, { by: 'link' }, 'Ref'],
      [{ typeKey: 'firm' }, { by: 'link' }, 'Code'],
    ]);
  });
});

// ---- the limits

describe('the limits', () => {
  it('limits: an object has at most 200 fields', () => {
    const names = Array.from({ length: 201 }, (_, i) => `c${i}`);
    const own = [
      type(
        't',
        names.map((name) => field(name)),
      ),
    ];
    const cells = Object.fromEntries(names.map((name) => [name, ['x', 'y']]));
    const plan = planOf(
      object(
        'T',
        't',
        names.slice(0, 199).map((name) => maps(name, name)),
      ),
    );
    const result = merge({
      ...{ tables: [mapTable('T', cells)], targets: own, plan },
      open: unmatched('T', 'c199', 'c200'),
      answer: answerOf({ T: [into('c199', 'c199'), into('c200', 'c200')] }),
    });
    expect(fieldsIn(result)).toHaveLength(200);
    expect(result.dropped).toEqual([{ table: 'T', column: 'c200', code: 'too_large' }]);
    expect(result.open).toEqual(unmatched('T', 'c200'));
  });

  it('limits: a plan of 50 objects takes items for each, and gets no 51st', () => {
    const names = Array.from({ length: 51 }, (_, i) => `T${i}`);
    const tables = names.map((name) => mapTable(name, { A: ['x', 'y'], B: ['z', 'w'] }));
    const plan = planOf(...names.slice(0, 50).map((name) => object(name, 'thing')));
    const open: OpenItem[] = [
      ...names.slice(0, 50).flatMap((name) => unmatched(name, 'A', 'B')),
      { kind: 'type_unknown', table: 'T50' },
    ];
    const answer = answerOf(
      Object.fromEntries(names.map((name) => [name, [into('A', 'title'), intoNew('B', 'text')]])),
    );
    const result = merge({ tables, targets, plan, open, answer });
    expect(result.plan.objects).toHaveLength(50);
    expect(result.taken).toHaveLength(100);
    expect(codesOf(result)).toEqual(['no_type', 'no_type']);
    expect(result.open).toEqual(open.slice(-1));
  });

  it('limits: a choice has at most 2,000 values, none over 200 characters', () => {
    const cells = (count: number) => ({ Level: Array.from({ length: count }, (_, i) => `v${i}`) });
    const pick = into('Level', 'level', { transform: 'choice' });
    const full = madeOf([pick], { cells: cells(2000) })?.transform;
    expect(full?.kind === 'choice' && Object.keys(full.map)).toHaveLength(2000);
    dropsAlone(pick, 'too_large', { cells: cells(2001) });
    expect(codesOf(scene([pick], { cells: cells(2001), hints: {} }))).toEqual(['too_large']);
    dropsAlone(pick, 'too_large', { cells: { Level: ['x'.repeat(201)] } });
    // Spellings in other cases are one value.
    const upper = { Level: [...cells(2000).Level, 'V1', 'V2'] };
    expect(madeOf([pick], { cells: upper })?.transform).toEqual(full);
  });

  it('limits: the plan never grows over its bytes, and smaller items still fit', () => {
    const long = Array.from(
      { length: 1000 },
      (_, i) => `${String(i).padStart(4, '0')}${'å'.repeat(90)}`,
    );
    const names = ['A', 'B', 'C', 'D', 'E'];
    const own = [type('t', [...names.map((name) => field(name, 'choice')), field('note')])];
    const cells = Object.fromEntries([...names, 'Note'].map((name) => [name, long]));
    const answer = answerOf({
      T: [...names.map((name) => into(name, name, { transform: 'choice' })), into('Note', 'note')],
    });
    const result = merge({
      tables: [mapTable('T', cells)],
      targets: own,
      plan: planOf(object('T', 't')),
      open: unmatched('T', ...names, 'Note'),
      answer,
    });
    const bytes = new TextEncoder().encode(JSON.stringify(result.plan)).length;
    expect(bytes).toBeLessThanOrEqual(524_288);
    expect(fieldsIn(result).map(({ from }) => 'column' in from && from.column)).toEqual([
      'A',
      'Note',
    ]);
    expect(new Set(codesOf(result))).toEqual(new Set(['too_large']));
  });

  it('limits: 10,000 items are read no further than columns were asked, in under 2 s', () => {
    const items = Array.from({ length: 10_000 }, () => into('Alias', 'title'));
    const started = performance.now();
    const result = scene(items);
    expect(performance.now() - started).toBeLessThan(2000);
    // Eight columns were asked.
    expect(result.taken).toHaveLength(1);
    expect(codesOf(result).filter((code) => code === 'reused_column')).toHaveLength(7);
    expect(result.dropped.filter(({ code }) => code === 'too_many')).toHaveLength(9992);
    expect(result.dropped.at(-1)).toEqual({ table: null, column: null, code: 'too_many' });
  });

  it('limits: the signs of 50,000 different cells are proven in under 2 s', () => {
    const cells = Array.from(
      { length: 50_000 },
      (_, i) => `${1 + (i % 900)},${String(i % 1000).padStart(3, '0')}.${i}`,
    );
    const number = { transform: 'number', decimal: '.', thousands: ',' } as const;
    const things = mapTable('Things', { Size: cells });
    const input: Input = {
      tables: [things],
      targets,
      plan: planOf(object('Things', 'thing')),
      open: unmatched('Things', 'Size'),
      answer: answerOf({ Things: [into('Size', 'amount', number)] }),
    };
    const asked = askAll(input);
    const started = performance.now();
    const result = merge({ ...input, asked });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.taken).toEqual([{ table: 'Things', column: 'Size' }]);
  });

  it('limits: an empty answer gives the plan and the open items back', () => {
    const tables = [mapTable('Things', COLUMNS)];
    const plan = planOf(object('Things', 'thing', [maps('Done', 'done')]));
    const open = unmatched('Things', 'Alias');
    for (const answer of [answerOf({}), answerOf({ Things: [] })]) {
      const result = merge({ tables, targets, plan, open, answer });
      expect(result).toEqual({ plan, open, taken: [], dropped: [] });
    }
  });
});

describe('the merged plan applied', () => {
  it('take: a row gives the values the answer meant', () => {
    const items = [
      into('Alias', 'first', { transform: 'name_part', part: 'first' }),
      into('Alias', 'last', { transform: 'name_part', part: 'last' }),
      into('Size', 'price', { transform: 'money', currency: 'SEK', decimal: ',', thousands: '.' }),
      into('Level', 'level', { transform: 'choice' }),
      into('Since', 'due', { transform: 'date', format: 'MM/dd/yyyy' }),
    ];
    const { plan } = scene(items);
    const { table } = mapTable('Things', COLUMNS);
    const row = applyPlan(plan.objects[0] as PlanObject, table.columns, table.rows[0] ?? []);
    expect(row.issues).toEqual([]);
    expect({ ...row.values }).toEqual({
      done: 'settled',
      first: 'Anna',
      last: 'Berg',
      price: { amount: 123450, currency: 'SEK' },
      level: { option: { optionId: 'o_hot' } },
      due: '2024-03-04',
    });
  });
});
