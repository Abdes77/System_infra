// The limits of AI intake mapping at their edges, and calls that do not disturb each other (TIMPAS08,
// Q40.61 to Q40.64): each limit one below, at and one above; two calls at once; what a call leaves
// behind; the work of each part for the largest file. On a model that says what the test tells it.
//
// The work of the largest inputs is counted, not timed (`tools/test/work.ts`: the packages' own code
// that ran, steps of matching, what built-in methods ran over, memory), so a busy machine does not
// decide. Each count has room for twice today's figure, which stands
// beside it; the time limits of these cases leave room for the counting and decide nothing.
import { getEventListeners } from 'node:events';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  type ColumnProfile,
  detectColumns,
  type IntakePlan,
  loadDictionary,
  type OpenItem,
  type PlanField,
  type PlanObject,
  planSchema,
  type TargetField,
  type TargetType,
} from '@erp/intake';
import { APICallError } from 'ai';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { overTwice, type Room, WorkCounter } from '../../../../tools/test/work.ts';
import type { AskModelInput, ModelTurn } from '../../src/adapters/model.ts';
import {
  DATABASE_GRACE_MS,
  intakeAiHooks,
  MAX_COLUMNS_LATER,
  MIN_TURN_MS,
  type ProposeInput,
  type ProposeResult,
  proposeWithModel,
  RULES_RESERVE_MS,
  TIME_LIMIT_MS,
} from '../../src/intake/ai-map.ts';
import { type MapAnswer, mergeProposal } from '../../src/intake/ai-map-answer.ts';
import { datesDone, MAX_DATES_DONE, openOf, readToAsk } from '../../src/intake/ai-map-open.ts';
import {
  type AskedTable,
  buildMapRequest,
  MAX_COLUMNS_ASKED,
  MAX_EXAMPLES,
  MAX_NAME_CHARS,
  MAX_REQUEST_CHARS,
  MAX_ROWS,
  MAX_VALUE_CHARS,
  type MapRequestInput,
  type MapTable,
} from '../../src/intake/ai-map-request.ts';
import { settleTypes } from '../../src/intake/ai-map-types.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { seedTenant } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { grant } from '../ai/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// ---- the workspace and the file

const dictionary = loadDictionary(['en', 'sv']);
const HINTS = { defaultCurrency: 'SEK', defaultCountry: 'SE', zone: 'Europe/Stockholm' };
const NEW_FIELDS = { ...HINTS, allowNewFields: true };
const field = (
  key: string,
  type: TargetField['type'] = 'text',
  extra: Partial<TargetField> = {},
): TargetField => ({
  ...{ key, labels: [key], type, required: false, writable: true, indexed: false },
  ...extra,
});
const typeOf = (key: string, ...fields: TargetField[]): TargetType => ({
  key,
  labels: [key],
  fields,
});
/** No header of a test is like one of these, so every column is left to the model. */
const THING = typeOf(
  'thing',
  field('alpha'),
  field('beta'),
  field('mail', 'email'),
  field('site', 'url'),
  field('call', 'phone'),
  field('due', 'date'),
  field('level', 'choice', { options: [{ id: 'o_go', labels: ['Go'] }] }),
);
const TARGETS = [THING];

type Row = (string | null)[];
function file(name: string, columns: string[], rows: Row[]): MapTable {
  const table = { name, columns, rows };
  return { table, profiles: detectColumns(table) };
}
/** A table of `count` columns that nobody knows. */
const wide = (name: string, count: number, prefix = 'zq') =>
  file(
    name,
    Array.from({ length: count }, (_, c) => `${prefix}${c}`),
    [0, 1].map((r) => Array.from({ length: count }, (_, c) => `cell ${r} ${c}`)),
  );
/** A table of one column. */
const column = (name: string, cells: Row, table = 'T') =>
  file(
    table,
    [name],
    cells.map((cell) => [cell]),
  );

const object = (
  source: string,
  fields: PlanField[] = [],
  target: PlanObject['target'] = { typeKey: 'thing' },
): PlanObject => ({ source, target, match: { by: 'link' }, fields });
const planOf = (...objects: PlanObject[]): IntakePlan => ({ version: 1, objects });
const maps = (
  name: string,
  to: PlanField['to'],
  transform: PlanField['transform'] = { kind: 'text' },
): PlanField => ({ to, from: { column: name }, transform, onError: 'skip_value' });
const makes = (name: string): PlanField =>
  maps(name, { newField: { key: name.toLowerCase(), type: 'text', label: name } });
const unmatched = ({ table }: MapTable): OpenItem[] =>
  table.columns.map((name) => ({ kind: 'column_unmatched', table: table.name, column: name }));
const typeOpen = ({ table }: MapTable): OpenItem => ({ kind: 'type_unknown', table: table.name });

/** A request about tables of things whose columns are all open. */
const build = (tables: MapTable[], over: Partial<MapRequestInput> = {}) =>
  buildMapRequest({
    tables,
    targets: TARGETS,
    plan: planOf(...tables.map(({ table }) => object(table.name))),
    open: tables.flatMap(unmatched),
    dictionary,
    samples: 'examples',
    allowNewFields: false,
    ...over,
  });
const sentTable = ({ user }: { user: string }) => {
  const [, json = ''] = /<file>\n(.*)\n<\/file>/.exec(user) ?? [];
  return JSON.parse(json).tables[0] as { ask: { examples: string[] }[]; rows?: Row[] };
};

// ---- the answer

type Item = MapAnswer['tables'][number]['fields'][number];
type AnswerTable = MapAnswer['tables'][number];
const into = (
  name: string | string[],
  fieldKey: string | null,
  over: Partial<Item> = {},
): Item => ({
  columns: [name].flat(),
  join: null,
  to: 'field',
  fieldKey,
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
  ...over,
});
const about = (
  source: string,
  fields: Item[] = [],
  over: Partial<AnswerTable> = {},
): AnswerTable => ({ source, typeKey: null, newType: null, fields, ...over });
const answer = (...tables: AnswerTable[]): MapAnswer => ({ tables, unsure: [] });

/** What the merge makes of items for one table of things, every column of which is asked. */
function merged(
  one: MapTable,
  items: Item[],
  hints: ProposeInput['hints'] = HINTS,
  plan?: IntakePlan,
) {
  const { name, columns } = one.table;
  const before = plan ?? planOf(object(name));
  const asked = [askedAll(one)];
  const options = { asked, dictionary, ...(hints && { hints }) };
  const said = answer(about(name, items));
  const targets = [...TARGETS, typeOf('other', field('gamma'))];
  const result = mergeProposal(before, unmatched(one), said, targets, [one], options);
  expect(columns.length).toBeGreaterThan(0);
  expect(planSchema.safeParse(result.plan).success).toBe(true);
  return result;
}
const askedAll = ({ table, profiles }: MapTable, isTypeOpen = false): AskedTable => ({
  source: table.name,
  typeOpen: isTypeOpen,
  columns: table.columns,
  values: new Map(profiles.map(({ name, examples }) => [name, new Set(examples)])),
});
const codesOf = ({ dropped }: Pick<ProposeResult, 'dropped'>) => dropped.map(({ code }) => code);

// ---- the world: the seams of the call, each as if all were well

const defaults = { ...intakeAiHooks };
const ACTIVE = {
  status: 'active',
  features: ['intake.ai'],
  limits: {},
  billing: { stage: 'ok' },
} as unknown as TenantState;
const usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
const turnOf = (object: unknown, spent = usage): ModelTurn => ({
  ...{ text: '', toolCalls: [], model: 'told', stop: 'end', object },
  usage: spent,
  tokens: spent.input + spent.output,
});
let say: (input: AskModelInput) => unknown;
let sent: AskModelInput[] = [];
let written: { tenantId: string; metric: string; value: number }[] = [];

beforeEach(() => {
  say = () => answer();
  sent = [];
  written = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(intakeAiHooks, {
    ask: async (input: AskModelInput) => {
      sent.push(input);
      return turnOf(await say(input));
    },
    ready: () => true,
    runtime: { get: async () => ACTIVE },
    quota: async () => null,
    countDaily: async () => true,
    writeUsage: async (batch: typeof written) => {
      written.push(...batch);
    },
  });
});
afterEach(() => {
  Object.assign(intakeAiHooks, defaults);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const propose = (over: Partial<ProposeInput> & Pick<ProposeInput, 'tables'>) =>
  proposeWithModel({
    tenantId: 'tenant-one',
    userId: 'user-one',
    targets: TARGETS,
    hints: HINTS,
    dictionary,
    samples: 'examples',
    ...over,
  });
/** Every table a thing, nothing asked yet. */
const things = (tables: MapTable[]) => ({
  tables,
  goOn: { plan: planOf(...tables.map(({ table }) => object(table.name))) },
});
const written_ = (metric: string, tenantId = 'tenant-one') =>
  written.filter((one) => one.metric === metric && one.tenantId === tenantId);

/** One below, at and one above. */
const around = (limit: number) => [limit - 1, limit, limit + 1] as const;

// ---- the request

describe('the limits of a request', () => {
  it.each(around(MAX_COLUMNS_ASKED))('limit: %i open columns, 12 of them asked', (count) => {
    const { asked, next } = build([wide('T', count)]);
    expect(asked[0]?.columns).toHaveLength(Math.min(count, 12));
    expect(next).toEqual(count > 12 ? [{ table: 'T', from: 12 }] : []);
  });

  it('limit: 60,000 characters are filled and never passed', () => {
    // The last name grows sign by sign, until the first name has to go.
    const requestOf = (signs: number) => {
      const names = Array.from({ length: Math.ceil(signs / 200) }, (_, n) =>
        `${n}`.padEnd(Math.min(200, signs - n * 200), 'n'),
      );
      const one = file('T', ['zq', ...names], [['a b', ...names.map(() => 'x')]]);
      const open = unmatched(one).slice(0, 1);
      const { system, user } = build([one], { open });
      return { size: system.length + user.length, isWhole: user.includes('Nothing was left out.') };
    };
    let [low, high] = [30_000, 60_000];
    expect(requestOf(low).isWhole).toBe(true);
    expect(requestOf(high).isWhole).toBe(false);
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (requestOf(middle).isWhole) low = middle;
      else high = middle;
    }
    for (const signs of [low - 1, low, high, high + 1]) {
      const { size } = requestOf(signs);
      expect(size).toBeLessThanOrEqual(MAX_REQUEST_CHARS);
      // What is kept free for the line that says what was cut, and at most one name.
      expect(size).toBeGreaterThan(MAX_REQUEST_CHARS - 1000);
    }
  });

  it.each(around(MAX_NAME_CHARS))('limit: a name of %i signs, asked up to 200', (length) => {
    const long = 'z'.repeat(length);
    const isAsked = length <= 200;
    const byColumn = build([column(long, ['a b', 'c d'])]);
    expect(byColumn.asked).toHaveLength(isAsked ? 1 : 0);
    expect(byColumn.never).toEqual(
      isAsked ? [] : [{ table: 'T', column: long, code: 'name_too_long' }],
    );
    const byTable = build([column('zq', ['a b', 'c d'], long)]);
    expect(byTable.asked).toHaveLength(isAsked ? 1 : 0);
    expect(byTable.never).toEqual(isAsked ? [] : [{ table: long, code: 'name_too_long' }]);
    // The store's list takes the same names.
    const entry = { table: long, from: 0 };
    expect(readToAsk([entry], [column('zq', ['a b'], long)])).toEqual(isAsked ? [entry] : []);
  });

  it.each(around(MAX_ROWS))('limit: %i rows, 20 of them sent', (count) => {
    const cells = Array.from({ length: count }, (_, r) => `row ${r}`);
    const { rows } = sentTable(build([column('zq', cells)], { samples: 'rows' }));
    expect(rows).toEqual(cells.slice(0, 20).map((cell) => [cell]));
  });

  it.each(around(MAX_EXAMPLES))('limit: %i examples, 5 of them sent', (count) => {
    const one = column('zq', ['a b']);
    const examples = Array.from({ length: count }, (_, n) => `example ${n}`);
    const profiles = one.profiles.map((profile): ColumnProfile => ({ ...profile, examples }));
    const built = build([{ ...one, profiles }]);
    expect(sentTable(built).ask[0]?.examples).toEqual(examples.slice(0, 5));
    // The merge is told what was shown, and no more.
    expect([...(built.asked[0]?.values.get('zq') ?? [])]).toEqual(examples.slice(0, 5));
  });

  it.each(around(MAX_VALUE_CHARS))('limit: an example of %i signs, 80 of them sent', (length) => {
    const text = `${'a'.repeat(length - 2)}\u{1f600}`;
    const [example = ''] = sentTable(build([column('zq', [text, 'b'])])).ask[0]?.examples ?? [];
    // At 81 the limit falls inside the last sign, which then goes as a whole.
    expect(example).toBe(length <= 80 ? text : 'a'.repeat(79));
  });
});

// ---- the plan

describe('the limits of a plan', () => {
  const filler = (count: number) =>
    Array.from({ length: count }, (_, n) => object(`F${n}`, [], { typeKey: 'other' }));
  const others = (count: number) => filler(count).map(({ source }) => wide(source, 1));

  it.each(around(50))(
    'limit: a table without a type beside a plan of %i objects',
    async (count) => {
      // A plan of 51 objects is none: what a store holds is not made worse, and nothing is thrown.
      const tables = [...others(count), wide('T', 2)];
      say = () => answer(about('T', [], { typeKey: 'thing' }));
      const targets = [THING, typeOf('other', field('gamma'))];
      const goOn = {
        plan: planOf(...filler(count)),
        stillToAsk: [{ table: 'T', from: 0, type: true }],
      };
      const result = await propose({ tables, targets, goOn });
      expect(sent).toHaveLength(count < 50 ? 1 : 0);
      expect(result.plan.objects).toHaveLength(Math.max(count, 50));
      expect(result.stillToAsk).toEqual([]);
    },
  );

  it('limit: of three types answered beside 48 objects the third does not get in', () => {
    const asked = ['A', 'B', 'C'].map((name) => wide(name, 1));
    const tables = [...others(48), ...asked];
    const result = settleTypes(
      planOf(...filler(48)),
      asked.map(typeOpen),
      answer(...asked.map(({ table }) => about(table.name, [], { typeKey: 'thing' }))),
      [THING, typeOf('other', field('gamma'))],
      tables,
      { asked: asked.map((one) => askedAll(one, true)), dictionary },
    );
    expect(result.plan.objects).toHaveLength(50);
    expect(result.taken.map(({ table }) => table)).toEqual(['A', 'B']);
    expect(result.dropped).toEqual([{ table: 'C', column: null, code: 'too_large' }]);
    expect(result.open.filter(({ kind }) => kind === 'type_unknown')).toEqual([
      { kind: 'type_unknown', table: 'C' },
    ]);
  });

  it.each(around(200))('limit: a column beside an object of %i fields', (count) => {
    const names = Array.from({ length: count }, (_, n) => `old${n}`);
    const one = file('T', [...names, 'Zorg'], [[...names.map(() => 'x y'), 'a b']]);
    const plan = planOf(object('T', names.map(makes)));
    const open = unmatched(one).slice(-1);
    const { never } = build([one], { plan, open });
    expect(never.map(({ code }) => code)).toEqual(count < 200 ? [] : ['plan_full']);
    if (count > 200) return; // no plan
    // An answer that comes all the same gets no further.
    const { plan: after, dropped } = merged(one, [into('Zorg', 'alpha')], HINTS, plan);
    expect(after.objects[0]?.fields).toHaveLength(200);
    expect(dropped.map(({ code }) => code)).toEqual(count < 200 ? [] : ['too_large']);
  });

  it.each(around(2000))('limit: a choice of %i values, 2,000 of them in a map', (count) => {
    const one = column(
      'Zorg',
      Array.from({ length: count }, (_, n) => `word ${n}`),
    );
    const { plan, dropped } = merged(
      one,
      [into('Zorg', 'level', { transform: 'choice' })],
      NEW_FIELDS,
    );
    const [made] = plan.objects[0]?.fields ?? [];
    if (count > 2000) {
      expect(made).toBeUndefined();
      expect(dropped).toEqual([{ table: 'T', column: 'Zorg', code: 'too_large' }]);
    } else {
      expect(made?.transform.kind === 'choice' && Object.keys(made.transform.map)).toHaveLength(
        count,
      );
    }
  });

  it.each(around(200))('limit: a value of a choice of %i signs, 200 in a map', (length) => {
    const one = column('Zorg', ['x'.repeat(length), 'Go']);
    const items = [into('Zorg', 'level', { transform: 'choice' })];
    expect(codesOf(merged(one, items, NEW_FIELDS))).toEqual(length > 200 ? ['too_large'] : []);
  });

  it('limit: the plan takes an item up to its last byte, and none past it', () => {
    const LIMIT = 524_288;
    const one = file('T', ['Old', 'Zorg'], [['x', 'a b']]);
    /** A plan whose one field has so many signs that the item makes it `bytes` long. */
    const planWith = (signs: number) => {
      const map = { x: { optionId: 'o'.repeat(signs) } };
      const old = maps('Old', { fieldKey: 'level' }, { kind: 'choice', map, other: 'error' });
      return planOf(object('T', [old]));
    };
    const sizeOf = (plan: IntakePlan) => new TextEncoder().encode(JSON.stringify(plan)).length;
    const items = [into('Zorg', 'alpha')];
    const base = sizeOf(merged(one, items, HINTS, planWith(1)).plan);
    for (const bytes of around(LIMIT)) {
      const plan = planWith(1 + bytes - base);
      const result = merged(one, items, HINTS, plan);
      expect(codesOf(result)).toEqual(bytes > LIMIT ? ['too_large'] : []);
      expect(sizeOf(result.plan)).toBe(bytes > LIMIT ? sizeOf(plan) : bytes);
    }
  });
});

// ---- the list and its notes

describe('the limits of what is still to ask', () => {
  it.each(around(50))(
    'limit: a list of %i entries comes back whole, for it has no limit',
    (count) => {
      const tables = Array.from({ length: count }, (_, n) => wide(`T${n}`, 2));
      const list = tables.map(({ table }) => ({ table: table.name, from: 1 }));
      expect(readToAsk(JSON.parse(JSON.stringify(list)), tables)).toEqual(list);
    },
  );

  it.each(around(MAX_COLUMNS_LATER))(
    'limit: of %i open columns the tables within 1,200 are kept for later',
    async (count) => {
      const tables = [wide('A', 500), wide('B', 500), wide('C', count - 1000), wide('D', 1)];
      for (const fails of [false, true]) {
        say = () => (fails ? 'no answer' : answer());
        const result = await propose(things(tables));
        // `D` is one column more: it stays only where there is room for it.
        const kept = [
          ['A', 'B', 'C', 'D'],
          ['A', 'B', 'C'],
          ['A', 'B', 'D'],
        ][count - 1199];
        expect(result.stillToAsk.map(({ table }) => table)).toEqual(kept);
        const gone = ['A', 'B', 'C', 'D'].filter((name) => !kept?.includes(name));
        expect(result.dropped).toEqual([
          ...(fails ? [{ table: 'A', column: null, code: 'not_finished' }] : []),
          ...gone.map((table) => ({ table, column: null, code: 'not_asked' })),
        ]);
        // What nobody asked stays open.
        expect(result.open).toHaveLength(count + 1);
      }
    },
  );

  it('limit: a file of 200 tables of 500 columns ends within 100 calls', async () => {
    const tables = Array.from({ length: 200 }, (_, n) => wide(`T${n}`, 500));
    const over = things(tables.slice(0, 50));
    let last = await propose({ ...over, tables });
    expect(last.stillToAsk.map(({ table }) => table)).toEqual(['T0', 'T1']);
    for (let calls = 1; last.stillToAsk.length > 0; calls++) {
      expect(calls).toBeLessThan(100);
      const { plan, stillToAsk } = last;
      last = await propose({ tables, goOn: { plan, stillToAsk } });
    }
    expect(sent).toHaveLength(Math.ceil(500 / 12) * 2);
  }, 60_000);

  it('limit: a table past 1,200 columns is asked when it is the only one', async () => {
    const { stillToAsk } = await propose(things([wide('T', MAX_COLUMNS_LATER + 1)]));
    expect(stillToAsk).toEqual([{ table: 'T', from: 12 }]);
  });

  /** Dates whose day and month could be swapped, taken as they stand. */
  const dated = (count: number) => {
    const names = Array.from({ length: count }, (_, n) => `d${n}`);
    const one = file('T', names, [names.map(() => '03/04/2024'), names.map(() => '05/06/2023')]);
    const format = one.profiles[0]?.format?.dateAlternatives?.[0] ?? '';
    expect(one.profiles[0]?.format?.dateAlternatives?.length).toBeGreaterThan(1);
    const fields = names.map((name) => maps(name, { fieldKey: name }, { kind: 'date', format }));
    return { one, plan: planOf(object('T', fields)), names };
  };

  it.each(around(MAX_DATES_DONE))('limit: %i date questions answered, 500 noted', (count) => {
    const { one, plan, names } = dated(count);
    const before = [{ table: 'T', columns: names.slice(0, -1).map((_, n) => n) }];
    const taken = names.slice(-1).map((name) => ({ table: 'T', column: name }));
    const dates = datesDone(before, { tables: [one], plan, open: [], taken });
    expect(dates.flatMap(({ columns }) => columns)).toEqual(
      names.slice(0, MAX_DATES_DONE).map((_, n) => n),
    );
    // What is noted comes back from the store, and is no question any more.
    const [entry] = readToAsk([{ table: 'T', from: 0, done: { dates } }], [one]);
    expect(entry?.done).toEqual({ dates });
    const open = openOf({ tables: [one], targets: TARGETS, plan, dictionary, done: { dates } });
    expect(open.map(({ kind }) => kind)).toEqual(count > MAX_DATES_DONE ? ['date_order'] : []);
  });

  it.each(around(MAX_DATES_DONE))('limit: notes of %i dates, read up to 500', (count) => {
    const tables = [wide('T', count), wide('U', 1)];
    const columns = Array.from({ length: count }, (_, n) => n);
    // Together, and shared between two tables.
    for (const dates of [
      [{ table: 'T', columns }],
      [
        { table: 'T', columns: columns.slice(1) },
        { table: 'U', columns: [0] },
      ],
    ]) {
      const [entry] = readToAsk([{ table: 'T', from: 0, done: { ai: true, dates } }], tables);
      expect(entry).toEqual({
        ...{ table: 'T', from: 0 },
        ...(count <= MAX_DATES_DONE && { done: { ai: true, dates } }),
      });
    }
  });
});

// ---- the time

describe('the limits of time', () => {
  /** A clock that stands still, so that every millisecond of a limit counts. */
  const stopClock = () => vi.spyOn(performance, 'now').mockReturnValue(1000);

  it.each([
    [0, 20_000],
    [-1, 20_000],
    [Number.NaN, 20_000],
    [1, 1],
    [19_999, 19_999],
    [20_000, 20_000],
    [20_001, 20_000],
  ])('limit: a time of %d gives the turn %i ms, less the reserve for a type', async (ms, left) => {
    expect(TIME_LIMIT_MS).toBe(20_000);
    stopClock();
    const tables = [wide('T', 2)];
    await propose({ ...things(tables), timeLimitMs: ms });
    await propose({ tables, goOn: { plan: planOf() }, timeLimitMs: ms });
    // With a plan to go on from the turn is always made, or a caller that repeats would never end.
    expect(sent.map(({ timeoutMs }) => timeoutMs)).toEqual([
      left,
      Math.max(1, left - RULES_RESERVE_MS),
    ]);
  });

  it.each([
    ['a known type', 'column', MIN_TURN_MS],
    ['an open type', 'type', MIN_TURN_MS + RULES_RESERVE_MS],
  ])('limit: after the rules the turn needs 5 s, for %s', async (_, asks, least) => {
    stopClock();
    // Enough headers the rules know for a type, or none.
    const people = typeOf(
      'people',
      field('name'),
      field('email', 'email'),
      field('phone', 'phone'),
    );
    const cells = ['Anna Alm', 'anna@example.com', '+46701234567', 'a b'];
    const known = file('T', ['Name', 'Email', 'Phone', 'Zorg'], [cells]);
    const tables = [asks === 'type' ? wide('T', 2) : known];
    for (const ms of around(least)) {
      sent = [];
      const result = await propose({ tables, targets: [people], timeLimitMs: ms });
      const later = { table: 'T', from: 0, ...(asks === 'type' && { type: true }) };
      expect(result.stillToAsk).toEqual(ms < least ? [later] : []);
      const given = ms - least + MIN_TURN_MS;
      expect(sent.map(({ timeoutMs }) => timeoutMs)).toEqual(ms < least ? [] : [given]);
      expect(result.dropped).toEqual([]);
    }
  });

  it.each([RULES_RESERVE_MS - 1, RULES_RESERVE_MS, RULES_RESERVE_MS + 1, RULES_RESERVE_MS + 2])(
    'limit: going on with %i ms and an open type, the turn has 1 ms at least',
    async (ms) => {
      stopClock();
      await propose({ tables: [wide('T', 2)], goOn: { plan: planOf() }, timeLimitMs: ms });
      expect(sent[0]?.timeoutMs).toBe(Math.max(1, ms - RULES_RESERVE_MS));
    },
  );
});

// ---- what TIMPAS07 left

describe('what an answer costs and says', () => {
  it('limit: an item about nothing that was asked takes no place from a good one', () => {
    const one = wide('T', 2);
    const astray = [into('Gone', 'alpha'), into([], 'alpha'), into(['zq0', 'Gone'], 'alpha')];
    const good = [into('zq0', 'alpha'), into('zq1', 'beta')];
    const { taken, dropped } = merged(one, [...astray, ...good, into('zq1', 'alpha')]);
    expect(taken.map(({ column: name }) => name)).toEqual(['zq0', 'zq1']);
    // Two columns were asked, so two such items are told and the rest is not read.
    expect(dropped.map(({ code }) => code)).toEqual([
      'unknown_column',
      'unknown_column',
      'too_many',
      'too_many',
    ]);
  });

  it('limit: a field whose cells give no value is marked, one with a single value is not', () => {
    const cases: [string, Item['transform'], string, string[], string][] = [
      ['mail', 'email', 'unread', ['ask Anna', 'none'], 'anna@example.com'],
      ['site', 'url', 'unread', ['our shop', 'none yet'], 'https://alma.example'],
      ['call', 'phone', 'unread', ['(212) 555-0142', 'ring us'], '08-465 004 01'],
      ['level', 'choice', 'unread', ['Red', 'Blue'], 'Go'],
      ['alpha', 'text', 'none', ['Red', 'Blue'], 'Go'],
    ];
    for (const [key, transform, check, cells, good] of cases) {
      const item = [into('Zorg', key, { transform })];
      const mark = check === 'unread' ? { check } : {};
      const bad = merged(column('Zorg', cells), item);
      expect(bad.taken).toEqual([{ table: 'T', column: 'Zorg', ...mark }]);
      expect(bad.dropped).toEqual([]);
      const fine = merged(column('Zorg', [...cells, good]), item);
      expect(fine.taken).toEqual([{ table: 'T', column: 'Zorg' }]);
      // A column without a cell says nothing against the field.
      expect(merged(column('Zorg', [null]), item).taken).toEqual([{ table: 'T', column: 'Zorg' }]);
    }
  });

  it.each(around(10_000))(
    'limit: the signs of %i different cells, 10,000 of them read',
    (count) => {
      // `1,234` is one number or another; only the last cell says which.
      const cells = Array.from(
        { length: count },
        (_, n) => `${1 + (n % 900)},${100 + Math.floor(n / 900)}`,
      );
      cells[count - 1] = '1,234,567.5';
      const one = column('Zorg', cells);
      const number = into('Zorg', 'size', { transform: 'number', decimal: '.', thousands: ',' });
      const options = { asked: [askedAll(one)], dictionary, hints: HINTS };
      const targets = [typeOf('thing', field('size', 'number'))];
      const said = answer(about('T', [number]));
      const { taken } = mergeProposal(
        planOf(object('T')),
        unmatched(one),
        said,
        targets,
        [one],
        options,
      );
      // Without that cell the signs are the model's word, and marked.
      const mark = count > 10_000 ? { check: 'signs' } : {};
      expect(taken).toEqual([{ table: 'T', column: 'Zorg', ...mark }]);
    },
  );

  /** What the merge says of `size`, a number or an amount with a currency column, `.` before `,`. */
  const signsTaken = (cells: string[], codes?: string[], defaultCurrency?: string) => {
    const type = codes === undefined ? 'number' : 'money';
    const one =
      codes === undefined
        ? column('Zorg', cells)
        : file(
            'T',
            ['Zorg', 'Blip'],
            cells.map((cell, n) => [cell, codes[n % codes.length] ?? null]),
          );
    const item = into('Zorg', 'size', {
      ...{ transform: type, decimal: '.', thousands: ',' },
      currencyColumn: codes === undefined ? null : 'Blip',
    });
    const hints = defaultCurrency === undefined ? {} : { defaultCurrency };
    const { taken, dropped } = mergeProposal(
      planOf(object('T')),
      unmatched(one),
      answer(about('T', [item])),
      [typeOf('thing', field('size', type))],
      [one],
      { asked: [askedAll(one)], dictionary, hints },
    );
    expect(dropped).toEqual([]);
    return taken;
  };
  const CLEAN = [{ table: 'T', column: 'Zorg' }];
  const MARKED = [{ table: 'T', column: 'Zorg', check: 'signs' }];

  it.each([
    ['the same amount twice', ['1.234', '1.234'], ['EUR'], undefined, MARKED],
    ['one of them without a code', ['1.234', '1.234'], ['EUR', ''], undefined, MARKED],
    ['two amounts of one code', ['1.5', '1.234'], ['EUR'], 'EUR', CLEAN],
    ['the telling one without a code', ['1.234', '1.5'], ['EUR', ''], 'EUR', CLEAN],
  ])('signs beside a currency column: %s', (_, cells, codes, usual, taken) => {
    expect(signsTaken(cells, codes, usual)).toEqual(taken);
  });

  it.each([
    ['alone', undefined],
    ['beside a currency column', ['EUR']],
  ])('limit: which of more than 10,000 different cells are read, %s', (_, codes) => {
    /** 20,000 cells of two readings, but for the one that tells. */
    const telling = (at: number) => {
      const cells = Array.from(
        { length: 20_000 },
        (_, n) => `${1 + (n % 900)},${100 + Math.floor(n / 900)}`,
      );
      cells[at] = '1,234,567.5';
      return signsTaken(cells, codes, 'EUR');
    };
    // Every second one is read, to the end of the column.
    expect(telling(1)).toEqual(MARKED);
    expect(telling(10_000)).toEqual(CLEAN);
    // Cells without a sign read alike and count for nothing.
    const whole = Array.from({ length: 10_001 }, (_, n) => String(n + 1));
    expect(signsTaken(whole, codes, 'EUR')).toEqual(CLEAN);
    // What was not read is counted: only the cell that is passed over is a number.
    const words = Array.from({ length: 20_000 }, (_, n) => (n === 1 ? '1,234' : `v1.${n}.x`));
    expect(signsTaken(words, codes, 'EUR')).toEqual(MARKED);
    // Cells that no signs read lean no way: they prove the signs only when every one was read. The
    // `5` holds no sign and is not counted; it makes the column one that can be read.
    for (const count of around(10_000)) {
      const unread = ['5', ...Array.from({ length: count }, (_, n) => `v1.${n}.x`)];
      expect(signsTaken(unread, codes, 'EUR'), `${count}`).toEqual(count > 10_000 ? MARKED : CLEAN);
    }
  });

  it('limit: cells that were not read leave the signs and the order of dates open', () => {
    // Every second cell is read, and none of those is a number or a date.
    const cellsOf = (count: number, cell: string) =>
      Array.from({ length: count }, (_, n) => (n === 1 ? cell : `v1.${n}.x`));
    const targets = [typeOf('thing', field('size', 'number'), field('due', 'date'))];
    const mergeOne = (cells: string[], item: Item) => {
      const one = column('Zorg', cells);
      const options = { asked: [askedAll(one)], dictionary, hints: HINTS };
      const said = answer(about('T', [item]));
      return mergeProposal(planOf(object('T')), unmatched(one), said, targets, [one], options);
    };
    const size = into('Zorg', 'size', { transform: 'number', decimal: '.', thousands: ',' });
    expect(mergeOne(cellsOf(20_000, '1,234'), size).taken).toEqual([
      { table: 'T', column: 'Zorg', check: 'signs' },
    ]);
    const due = into('Zorg', 'due', { transform: 'date', format: 'dd/MM/yyyy' });
    const dated = mergeOne(cellsOf(2000, '03/04/2024'), due);
    expect(dated.taken).toEqual([]);
    expect(codesOf(dated)).toEqual(['order_unproven']);
  });

  /** The provider: the first model declines, the second fails in the way given. */
  const declinesThen = (second: () => Response) => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        urls.push(String(url));
        if (urls.length > 1) return second();
        const message = {
          ...{ id: 'm', type: 'message', role: 'assistant', model: 'one', content: [] },
          ...{ stop_reason: 'refusal', stop_sequence: null },
          usage: { input_tokens: 300, output_tokens: 40 },
        };
        return new Response(JSON.stringify(message), {
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
    return urls;
  };

  it.each(['default', 'eu'] as const)(
    'limit: a declined turn whose second model refuses the request is counted, route %s',
    async (route) => {
      const settings = {
        ANTHROPIC_API_KEY: 'sk-test',
        AI_MODEL: 'claude-opus-5-5',
        AI_FALLBACK_MODEL: 'claude-sonnet-5-5',
        AI_TASK_OVERRIDES: '',
        AI_BEDROCK_REGION: 'eu-north-1',
        AI_BEDROCK_MODEL: 'eu.anthropic.claude-one-v1:0',
        AI_BEDROCK_FALLBACK_MODEL: 'eu.anthropic.claude-two-v1:0',
        AI_BEDROCK_ACCESS_KEY_ID: 'id',
        AI_BEDROCK_SECRET_ACCESS_KEY: 'secret',
      };
      for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
      const { ask, ready } = defaults;
      Object.assign(intakeAiHooks, { ask, ready });
      const error = { type: 'error', error: { type: 'invalid_request_error', message: 'no' } };
      const refused = () => new Response(JSON.stringify(error), { status: 400 });
      const over = { ...things([wide('T', 2)]), route };

      const urls = declinesThen(refused);
      const once = await propose(over);
      expect(urls).toHaveLength(2);
      expect(codesOf(once)).toEqual(['not_asked']);
      expect(once.usage.input).toBeGreaterThan(1000);
      expect(written_('ai_tokens.intake.map')).toMatchObject([{ value: once.usage.input }]);

      // An answer nobody could read is paid for as well as the one before it.
      declinesThen(() => new Response('<html></html>', { status: 200 }));
      expect((await propose(over)).usage.input).toBe(2 * once.usage.input);

      // With one model for both asks the error cannot say which it was: it is the first's.
      const first = route === 'eu' ? settings.AI_BEDROCK_MODEL : 'claude-haiku-5-5';
      vi.stubEnv('AI_TASK_OVERRIDES', '{"intake.map":{"model":"claude-haiku-5-5"}}');
      vi.stubEnv(route === 'eu' ? 'AI_BEDROCK_FALLBACK_MODEL' : 'AI_FALLBACK_MODEL', first);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => refused()),
      );
      expect((await propose(over)).usage.input).toBe(0);

      // Alone, a request that was refused costs nothing.
      vi.stubEnv(route === 'eu' ? 'AI_BEDROCK_FALLBACK_MODEL' : 'AI_FALLBACK_MODEL', '');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => refused()),
      );
      expect((await propose(over)).usage.input).toBe(0);
    },
  );
});

// ---- two calls at once

describe('calls that do not disturb each other', () => {
  /** What the model is asked about, by the name of the table. */
  const tableOf = ({ messages: [message] }: AskModelInput) => {
    const user = message?.role === 'user' ? message.content : '';
    return /"tables":\[\{"name":"([^"]*)"/.exec(user)?.[1] ?? '';
  };
  /** Answers held back until every one of `count` turns is under way, then given last first. */
  const together = (count: number, answerOf: (table: string) => unknown) => {
    const waiting: (() => void)[] = [];
    say = (input) =>
      new Promise((resolve) => {
        waiting.push(() => resolve(answerOf(tableOf(input))));
        if (waiting.length === count) for (const give of waiting.reverse()) setImmediate(give);
      });
  };
  const good = (table: string) =>
    answer(about(table, [into('zq0', table === 'A' ? 'alpha' : 'beta')]));

  it('reliable: two calls at once for one tenant end as they do alone, and both are counted', async () => {
    say = (input) => good(tableOf(input));
    const files = [things([wide('A', 30)]), things([wide('B', 3)])];
    const alone = [];
    for (const one of files) alone.push(await propose(one));
    expect(alone.map(({ taken }) => taken.length)).toEqual([1, 1]);
    written = [];

    together(2, good);
    expect(await Promise.all(files.map(propose))).toEqual(alone);
    expect(written_('ai_requests').map(({ value }) => value)).toEqual([1, 1]);
    expect(written_('ai_tokens.intake.map').map(({ value }) => value)).toEqual([15, 15]);
  });

  it('reliable: two calls at once on one file and one plan leave both as they were', async () => {
    const one = things([wide('A', 30)]);
    const before = JSON.stringify(one);
    let turn = 0;
    together(2, (table) => answer(about(table, [into('zq0', turn++ === 0 ? 'alpha' : 'beta')])));
    const results = await Promise.all([propose(one), propose(one)]);
    const filled = results.map(({ plan }) => plan.objects[0]?.fields.map(({ to }) => to));
    expect(filled).toEqual(
      expect.arrayContaining([[{ fieldKey: 'alpha' }], [{ fieldKey: 'beta' }]]),
    );
    expect(JSON.stringify(one)).toBe(before);
  });

  it('reliable: the counters of one request hold both of its calls', async () => {
    const counters = new UsageCounters();
    together(2, good);
    const files = [things([wide('A', 2)]), things([wide('B', 2)])];
    await Promise.all(files.map((one) => propose({ ...one, counters })));
    expect(written).toEqual([]);
    const metrics = Object.fromEntries(
      counters.items('tenant-one', new Date()).map(({ metric, value }) => [metric, value]),
    );
    expect(metrics).toMatchObject({ ai_requests: 2, 'ai_tokens.intake.map': 30 });
  });

  it('reliable: both calls of a tenant are in the database', async () => {
    const tag = Math.random().toString(36).slice(2, 8);
    const { tenantId } = await seedTenant({
      subdomain: `imap-twice-${tag}`,
      plan: 'standard',
      users: [`imap-twice-${tag}@example.com`],
    });
    await grant(tenantId, { 'intake.ai': true }, { aiRequests: 2 });
    const { runtime, quota, countDaily, writeUsage } = defaults;
    Object.assign(intakeAiHooks, { runtime, quota, countDaily, writeUsage });
    together(2, good);
    const files = [things([wide('A', 2)]), things([wide('B', 2)])];
    const results = await Promise.all(files.map((one) => propose({ ...one, tenantId })));
    expect(results.map(({ source }) => source)).toEqual(['rules+ai', 'rules+ai']);
    // The two of the day are used, whoever came first.
    expect(codesOf(await propose({ ...things([wide('A', 2)]), tenantId }))).toEqual(['not_asked']);
    const { rows } = await withConn('migrator', 'platform', async (c) => ({
      rows: await c.query<{ metric: string; value: number }>(
        `select metric, value::int from platform.usage_daily
          where tenant_id = $1 and metric in ('ai_requests', 'ai_tokens.intake.map')
          order by metric`,
        [tenantId],
      ),
    }));
    expect(rows.map(({ metric, value }) => [metric, value])).toEqual([
      ['ai_requests', 2],
      ['ai_tokens.intake.map', 30],
    ]);
  }, 60_000);

  it('reliable: the reader of the state fails for one tenant and not for the other', async () => {
    intakeAiHooks.runtime = {
      ...defaults.runtime,
      get: async (tenantId) => {
        if (tenantId === 'tenant-two') throw new Error('the database is gone');
        return ACTIVE;
      },
    };
    say = (input) => good(tableOf(input));
    const one = things([wide('A', 2)]);
    const [fine, failed] = await Promise.all([
      propose(one),
      propose({ ...one, tenantId: 'tenant-two' }),
    ]);
    expect(fine).toMatchObject({ source: 'rules+ai', dropped: [] });
    expect(failed).toMatchObject({ source: 'rules', plan: one.goOn.plan, stillToAsk: [] });
    expect(codesOf(failed)).toEqual(['not_asked']);
    expect(written_('ai_requests')).toHaveLength(1);
    expect(written_('ai_requests', 'tenant-two')).toHaveLength(0);
    // And the next call of the tenant that failed starts anew.
    intakeAiHooks.runtime = { ...defaults.runtime, get: async () => ACTIVE };
    expect((await propose({ ...one, tenantId: 'tenant-two' })).source).toBe('rules+ai');
  });

  it('reliable: one call that is given up does not end the other', async () => {
    const stop = new AbortController();
    say = (input) => {
      const table = tableOf(input);
      if (table === 'A') return new Promise((resolve) => setTimeout(() => resolve(good('A')), 30));
      stop.abort();
      return new Promise(() => {});
    };
    const [kept, given] = await Promise.all([
      propose(things([wide('A', 2)])),
      propose({ ...things([wide('B', 2)]), signal: stop.signal }),
    ]);
    expect(kept.source).toBe('rules+ai');
    expect(codesOf(given)).toEqual(['not_finished']);
  });

  it('reliable: 100 calls leave no timer and no listener behind, however they end', async () => {
    const { setTimeout: set, clearTimeout: clear } = globalThis;
    const running = new Set<unknown>();
    let started = 0;
    vi.stubGlobal('setTimeout', (work: (...args: unknown[]) => void, ms?: number) => {
      const timer = set(() => {
        running.delete(timer);
        work();
      }, ms);
      started += 1;
      running.add(timer);
      return timer;
    });
    vi.stubGlobal('clearTimeout', (timer: Parameters<typeof clear>[0]) => {
      running.delete(timer);
      clear(timer);
    });
    const { signal } = new AbortController();
    const one = things([wide('A', 2)]);
    const never = () => new Promise<never>(() => {});
    const refused = () =>
      new APICallError({
        ...{ message: 'no', url: 'https://provider.test', requestBodyValues: {} },
        statusCode: 400,
      });
    const endings: (() => Promise<ProposeResult>)[] = [
      () => propose({ ...one, signal }),
      () => propose({ ...one, signal, tenantId: 'model-refuses' }),
      () => propose({ ...one, signal, tenantId: 'model-hangs', timeLimitMs: 5 }),
      () => propose({ ...one, signal, tenantId: 'reader-fails' }),
      () => {
        const own = new AbortController();
        set(() => own.abort(), 2);
        const call = propose({ ...one, signal: own.signal, tenantId: 'model-hangs' });
        return call.finally(() => expect(getEventListeners(own.signal, 'abort')).toEqual([]));
      },
    ];
    // The tenant's name says how the call ends; the request itself never holds it.
    let ending = '';
    intakeAiHooks.runtime = {
      ...defaults.runtime,
      get: async (tenantId) => {
        if (tenantId === 'reader-fails') throw new Error('gone');
        ending = tenantId;
        return ACTIVE;
      },
    };
    say = () => {
      if (ending === 'model-refuses') throw refused();
      return ending === 'model-hangs' ? never() : good('A');
    };
    const codes: string[] = [];
    for (let n = 0; n < 100; n++) {
      const result = await (endings[n % endings.length] as (typeof endings)[number])();
      codes.push(codesOf(result)[0] ?? result.source);
    }
    expect(codes.slice(0, 5)).toEqual([
      ...['rules+ai', 'not_asked', 'not_finished', 'not_asked', 'not_finished'],
    ]);
    expect(new Set(codes.filter((_, n) => n % 5 === 0))).toEqual(new Set(['rules+ai']));
    expect(started).toBeGreaterThan(300);
    expect(running.size).toBe(0);
    expect(getEventListeners(signal, 'abort')).toEqual([]);
  });

  it('reliable: a database that hangs after the turn holds the call by its grace alone', async () => {
    intakeAiHooks.writeUsage = () => new Promise(() => {});
    const started = performance.now();
    const result = await propose({ ...things([wide('A', 2)]), timeLimitMs: 50 });
    expect(result.usage).toEqual(usage);
    const took = performance.now() - started;
    expect(took).toBeGreaterThan(DATABASE_GRACE_MS - 50);
    expect(took).toBeLessThan(DATABASE_GRACE_MS + 3000);
  });
});

// ---- the largest file

describe('the work of the largest file', () => {
  const counter = new WorkCounter();
  const plain = { openOf, buildMapRequest, mergeProposal, settleTypes };
  let counted: typeof plain;
  beforeAll(async () => {
    counter.start();
    vi.resetModules();
    const { openOf } = await import('../../src/intake/ai-map-open.ts');
    const { buildMapRequest } = await import('../../src/intake/ai-map-request.ts');
    const { mergeProposal } = await import('../../src/intake/ai-map-answer.ts');
    const { settleTypes } = await import('../../src/intake/ai-map-types.ts');
    counted = { openOf, buildMapRequest, mergeProposal, settleTypes };
  }, 60_000);
  afterAll(() => counter.stop());
  /** Runs `run` with at most twice the work of `today` (in millions, all four counts). */
  const work = <T>(name: string, today: Room, run: (parts: typeof plain) => T): T => {
    const { result, ...done } = counter.countLarge(
      () => run(counted),
      () => run(plain),
      1e9,
    );
    process.stdout.write(`work, largest file: ${name} ${JSON.stringify(done)}\n`);
    expect(overTwice(done, today), name).toEqual({});
    return result;
  };

  it('limit: 12 columns of 100,000 different amounts are merged in little work', () => {
    const names = Array.from({ length: 12 }, (_, c) => `zq${c}`);
    const rows = Array.from({ length: 100_000 }, (_, r) =>
      names.map((_, c) => `${1 + c},${String(r % 1000).padStart(3, '0')}.${r}`),
    );
    const one = file('T', names, rows);
    const targets = [typeOf('thing', ...names.map((name) => field(`f_${name}`, 'number')))];
    const items = names.map((name) =>
      into(name, `f_${name}`, { transform: 'number', decimal: '.', thousands: ',' }),
    );
    const options = { asked: [askedAll(one)], dictionary, hints: HINTS };
    const said = answer(about('T', items));
    const [plan, open] = [planOf(object('T')), unmatched(one)];
    const merged = work(
      '12 columns of 100,000 amounts',
      { code: 798, matching: 13.3, builtIn: 25, memory: 491 },
      (parts) => parts.mergeProposal(plan, open, said, targets, [one], options),
    );
    expect(merged.taken).toEqual(names.map((name) => ({ table: 'T', column: name })));
  }, 60_000);

  const TABLES = 50;
  const COLUMNS = 500;
  const FIELDS = 200;
  const ROWS = 40;
  /** So many filled fields a table that the plan stays under its 524,288 bytes. */
  const FILLED = 60;
  const labels = (name: string) => ['en', 'sv', 'de'].map((l) => `${name} in ${l}`);
  // One reference nothing fills: only then are the headers of a table matched again.
  const targets = Array.from({ length: TABLES }, (_, t) => ({
    key: `type_${t}`,
    labels: labels(`Type ${t}`),
    fields: Array.from({ length: FIELDS }, (_, f) =>
      f === FIELDS - 1
        ? field('link', 'reference', { labels: ['Belongs to'], referenceTo: 'type_0' })
        : field(`field_${f}`, 'text', { labels: labels(`Field ${f} of ${t}`) }),
    ),
  }));
  const tables = Array.from({ length: TABLES }, (_, t) =>
    file(
      `Table ${t}`,
      Array.from({ length: COLUMNS }, (_, c) => `Column ${c} of ${t}`),
      Array.from({ length: ROWS }, (_, r) =>
        Array.from({ length: COLUMNS }, (_, c) => `cell ${r % 7} of ${c}`),
      ),
    ),
  );
  /** Every table with its type and some columns that fill a field; `without` has no type yet. */
  const planFor = (without?: string) =>
    planOf(
      ...tables.flatMap(({ table }, t) =>
        table.name === without
          ? []
          : [
              object(
                table.name,
                table.columns
                  .slice(0, FILLED)
                  .map((name, f) => maps(name, { fieldKey: `field_${f}` })),
                { typeKey: `type_${t}` },
              ),
            ],
      ),
    );
  it('work: openOf, buildMapRequest, settleTypes and mergeProposal take little each', () => {
    const plan = planFor();
    const bytes = new TextEncoder().encode(JSON.stringify(plan)).length;
    expect(bytes).toBeGreaterThan(300_000);
    const open = work('openOf', { code: 344, matching: 5.5, builtIn: 12.8, memory: 296 }, (parts) =>
      parts.openOf({ tables, targets, plan, dictionary }),
    );
    expect(open).toHaveLength(TABLES * (COLUMNS - FILLED));
    const input = { tables, targets, dictionary, samples: 'rows', allowNewFields: true } as const;
    const request = work(
      'buildMapRequest',
      { code: 50, matching: 0.53, builtIn: 0.81, memory: 29.1 },
      (parts) => parts.buildMapRequest({ ...input, plan, open }),
    );
    const [asked] = request.asked;
    expect(asked?.columns).toHaveLength(MAX_COLUMNS_ASKED);

    // One half fills fields of the type, the other makes new ones with a map of every value.
    const items = (asked?.columns ?? []).map((name, n) =>
      n % 2 === 0
        ? into(name, `field_${FILLED + n}`)
        : into(name, null, { to: 'newField', newFieldType: 'choice', transform: 'choice' }),
    );
    const said = answer(about(asked?.source ?? '', items));
    const options = { asked: request.asked, dictionary, hints: NEW_FIELDS };
    const after = work(
      'mergeProposal',
      { code: 229, matching: 0.006, builtIn: 2.8, memory: 312 },
      (parts) => parts.mergeProposal(plan, open, said, targets, tables, options),
    );
    expect(after.taken).toHaveLength(MAX_COLUMNS_ASKED);

    const last = `Table ${TABLES - 1}`;
    const partly = planFor(last);
    const unknown = openOf({ tables, targets, plan: partly, dictionary });
    const byType = work(
      'buildMapRequest, a type open',
      { code: 324, matching: 12.5, builtIn: 17.7, memory: 326 },
      (parts) => parts.buildMapRequest({ ...input, plan: partly, open: unknown }),
    );
    expect(byType.asked.map(({ source, typeOpen: is }) => [source, is])).toEqual([[last, true]]);
    const typeSaid = answer(about(last, [], { typeKey: `type_${TABLES - 1}` }));
    const typed = work(
      'settleTypes',
      { code: 49, matching: 0.61, builtIn: 1.7, memory: 57.6 },
      (parts) =>
        parts.settleTypes(partly, unknown, typeSaid, targets, tables, {
          ...options,
          asked: byType.asked,
        }),
    );
    expect(typed.taken).toEqual([{ table: last, column: null }]);
    expect(typed.plan.objects).toHaveLength(TABLES);
  }, 60_000);
});
