// `listView` and `oneView` (autobuild/SPEC.md Q60.23, Q60.25, ../../src/module-views/{list,one}.ts) on
// rows of this test: every number of rows around a page and around the 500, sort and filter by each
// type, the order of texts beside the one PostgreSQL gives, what happens to a page when rows go
// between two, and what is wrong in the code of a view.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ForbiddenError } from '@erp/db';
import { withConn } from '@erp/db/testing';
import {
  defineModuleParts,
  defineOperation,
  defineView,
  type ViewColumn,
} from '@erp/module-registry';
import type { FieldTypeKey } from '@erp/records';
import { encodeCursor } from '@erp/records/query';
import { f } from '@erp/settings-registry';
import { ORPCError } from '@orpc/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemberError } from '../../src/auth/index.ts';
import {
  listView,
  type OrderKey,
  oneView,
  type ViewHandler,
  type ViewRow,
} from '../../src/module-views/index.ts';
import { compareText, TEXT_COLLATOR } from '../../src/module-views/text-order.ts';
import { callView, decoded, type Input, prng, refusalOf } from './support.ts';

const SEED = 6024;
const ME = '0190a5e0-0000-7000-8000-000000000001';
const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const INVALID_CURSOR = [{ path: 'cursor', code: 'invalid_cursor' }];
const UNKNOWN_SORT = [{ path: 'sort', code: 'unknown_column' }];
const UNKNOWN_FILTER = [{ path: 'filter', code: 'unknown_column' }];

const col = <const T extends FieldTypeKey, const M extends Partial<ViewColumn>>(
  type: T,
  marks: M,
) => ({ type, labelKey: 'demo:columns.any', ...marks });
const both = { sort: true, filter: true } as const;
const options = ['open', 'done', 'old'].map((value) => ({ value, labelKey: 'demo:states.any' }));
const base = { module: 'demo', kind: 'rows', labelKey: 'demo:views.any' } as const;

const columns = {
  name: col('text', both),
  mail: col('email', both),
  phone: col('phone', both),
  url: col('url', both),
  count: col('number', both),
  price: col('money', both),
  day: col('date', both),
  at: col('dateTime', both),
  active: col('boolean', both),
  state: col('choice', { ...both, options }),
  note: col('longText', { filter: true }),
  tags: col('multiChoice', { filter: true, options }),
  owner: col('user', { filter: true }),
  // A name a record has too, of another type there.
  version: col('text', both),
} as const;
type Name = keyof typeof columns;
const SORTABLE = (Object.keys(columns) as Name[]).filter((name) => 'sort' in columns[name]);
const things = defineView({
  ...base,
  name: 'things',
  columns,
  title: 'name',
  defaultSort: { column: 'count', dir: 'asc' },
});
const keyed = defineView({
  ...base,
  name: 'keyed',
  columns: { name: col('text', both), place: col('number', {}) },
  title: 'name',
});
const plain = defineView({
  ...base,
  name: 'plain',
  columns: { name: col('text', {}) },
  title: 'name',
});

type Row = ViewRow & { values: Record<string, unknown> };
interface Page {
  rows: Row[];
  nextCursor: string | null;
  hidden: string[];
  truncated?: true;
}
const ask = (handler: ViewHandler<never>, input: Input = {}) =>
  callView(handler as never, {
    read: () => Promise.reject(new Error('a list reads nothing itself')),
    userId: ME,
    input,
  }) as unknown as Promise<Page>;
const idsOf = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

/** A view of `things` over these rows, which a test may change between two calls. */
const over = (rows: readonly Row[], more: object = {}) =>
  listView(things, async () => rows, more) as ViewHandler<never>;

/** Every page to the end; `between` runs after each. */
async function walk(
  handler: ViewHandler<never>,
  input: Input,
  between: (page: Page) => void = () => {},
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await ask(handler, { ...input, ...(cursor !== null && { cursor }) });
    if (page.nextCursor !== null) expect(page.rows).toHaveLength(input.limit as number);
    rows.push(...page.rows);
    cursor = page.nextCursor;
    between(page);
  } while (cursor !== null);
  return rows;
}

/** Values of each type in the order the type has; `null` is none. */
const ORDERED: Record<Exclude<Name, 'note' | 'tags' | 'owner'>, unknown[]> = {
  name: ['', '_a', '1', 'a', 'A', 'å', 'b', 'B', 'z'],
  mail: ['a@x.test', 'A@x.test', 'b@x.test'],
  phone: ['+1 2', '+1 3', '+2'],
  url: ['https://a.test', 'https://b.test'],
  count: [-3, -0.5, 0, 2, 10, 1e9],
  price: [
    { amount: 5, currency: 'EUR' },
    { amount: 40, currency: 'EUR' },
    { amount: -2, currency: 'SEK' },
    { amount: 3, currency: 'SEK' },
  ],
  day: ['0999-12-31', '2026-01-09', '2026-01-10'],
  at: ['2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.001Z', '2026-01-02T00:00:00.000Z'],
  active: [false, true],
  state: ['open', 'done', 'old'],
  version: ['1', '10', '2'],
};

/** `n` random rows, about one value in six missing. */
function randomRows(n: number, seed: number): Row[] {
  const rnd = prng(seed);
  const maybe = (from: readonly unknown[]) => (rnd.next() < 0.16 ? null : rnd.pick(from));
  const ids = Array.from({ length: n }, (_, i) => uuid(1000 + i));
  return ids
    .map((id) => ({ id, by: rnd.next() }))
    .sort((a, b) => a.by - b.by)
    .map(({ id }) => ({
      id,
      values: {
        ...Object.fromEntries(Object.entries(ORDERED).map(([name, from]) => [name, maybe(from)])),
        note: maybe(['some text', 'other']),
        tags: maybe([[], ['open'], ['open', 'old']]),
        owner: maybe([ME, uuid(2)]),
      },
    }));
}

/** The order worked out here: by the place in `ORDERED`, none last, then by id. */
function expected(rows: readonly Row[], sort: { column: string; dir: 'asc' | 'desc' }[]) {
  const place = (row: Row, column: string): number | null => {
    const value = row.values[column];
    if (value === null || value === undefined) return null;
    const from = ORDERED[column as keyof typeof ORDERED];
    return from.findIndex((each) => JSON.stringify(each) === JSON.stringify(value));
  };
  return [...rows].sort((a, b) => {
    for (const { column, dir } of sort) {
      const [x, y] = [place(a, column), place(b, column)];
      if (x === y) continue;
      if (x === null || y === null) return x === null ? 1 : -1;
      return dir === 'asc' ? x - y : y - x;
    }
    return a.id < b.id ? -1 : 1;
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the number of rows', () => {
  it.each([0, 1, 25, 26, 499, 500, 501])('%i rows', async (n) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = randomRows(n, n).map((row, i) => ({
      ...row,
      values: { ...row.values, count: i },
    }));
    const first = await ask(over(rows));
    expect(first.rows).toHaveLength(Math.min(n, 25));
    expect(first.nextCursor === null).toBe(n <= 25);
    expect('truncated' in first).toBe(n > 500);
    expect(first.hidden).toEqual([]);

    // The first 500 as `load` gives them, whatever the order they are asked in.
    const looked = rows.slice(0, 500);
    const flags = new Set<unknown>();
    const all = await walk(over(rows), { limit: 100 }, (page) => flags.add(page.truncated));
    expect(idsOf(all)).toEqual(idsOf(looked));
    const down = await walk(over(rows), { limit: 77, sort: [{ column: 'count', dir: 'desc' }] });
    expect(idsOf(down)).toEqual(idsOf(looked).reverse());
    expect([...flags]).toEqual([n > 500 ? true : undefined]);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(n > 500 ? 1 : 0);
  });

  it('tells the log once an hour for each view, with the view and the number alone', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-03-01T10:00:00Z') });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = randomRows(501, 1);
    const viewNamed = (name: string) =>
      listView(defineView({ ...things, name, params: {} }), async () => rows as never);
    const [one, two] = [viewNamed('loud'), viewNamed('louder')] as ViewHandler<never>[];
    for (let i = 0; i < 3; i++) await ask(one as never);
    await ask(two as never);
    const lines = () => warn.mock.calls.map((args) => args.map((arg) => JSON.parse(String(arg))));
    const loud = [{ msg: 'view.truncated', view: 'demo.loud', rows: 501 }];
    expect(lines()).toEqual([loud, [{ ...loud[0], view: 'demo.louder' }]]);
    vi.setSystemTime(Date.parse('2027-03-01T10:59:59Z'));
    await ask(one as never);
    expect(lines()).toHaveLength(2);
    vi.setSystemTime(Date.parse('2027-03-01T11:00:00Z'));
    await ask(one as never);
    expect(lines().slice(2)).toEqual([loud]);
  });
});

describe(`sort, seed ${SEED}`, () => {
  const rows = randomRows(120, SEED);
  it.each(SORTABLE)('by %s, both ways, page by page', async (column) => {
    for (const dir of ['asc', 'desc'] as const) {
      const sort = [{ column, dir }];
      const seen = await walk(over(rows), { sort, limit: 7 });
      expect(idsOf(seen), dir).toEqual(idsOf(expected(rows, sort)));
    }
  });

  it('by two columns, 60 random pairs', async () => {
    const rnd = prng(SEED);
    for (let round = 0; round < 60; round++) {
      const column = rnd.pick(SORTABLE);
      const other = rnd.pick(SORTABLE.filter((name) => name !== column));
      const sort = [column, other].map((name) => ({
        column: name,
        dir: rnd.pick(['asc', 'desc'] as const),
      }));
      const seen = await walk(over(rows), { sort, limit: 1 + rnd.int(40) });
      expect(idsOf(seen), JSON.stringify(sort)).toEqual(idsOf(expected(rows, sort)));
    }
  });

  it('takes a date for a time, and what is no option for no value', async () => {
    const at = new Date('2026-01-01T00:00:00.000Z');
    const odd = [
      { id: 'a', values: { state: 'gone', at } },
      { id: 'b', values: { state: 'old', at: '2025-12-31T00:00:00.000Z' } },
      { id: 'c', values: {} },
    ];
    const by = async (column: string) =>
      walk(over(odd), { sort: [{ column, dir: 'desc' }], limit: 1 });
    expect(idsOf(await by('state'))).toEqual(['b', 'a', 'c']);
    const times = await by('at');
    expect(times.map(({ values }) => values.at)).toEqual([
      at.toISOString(),
      '2025-12-31T00:00:00.000Z',
      null,
    ]);
  });

  it('a value of another type is a fault, and is not told', async () => {
    const call = ask(over([{ id: 'a', values: { count: 'forty' } }]));
    await expect(call).rejects.toThrow('view demo.things: a value of "count" is no number');
  });
});

describe('filter', () => {
  const rows = randomRows(200, SEED + 1);
  const field = (name: string) => ({ field: name });
  const holds = (test: (values: Record<string, unknown>) => boolean) =>
    idsOf(expected(rows, [{ column: 'count', dir: 'asc' }]).filter(({ values }) => test(values)));
  const cases: [Name, object, (value: unknown) => boolean][] = [
    ['name', { op: 'contains', right: { value: 'A' } }, (v) => /a/i.test(String(v ?? ''))],
    ['mail', { op: 'eq', right: { value: 'b@x.test' } }, (v) => v === 'b@x.test'],
    ['phone', { op: 'startsWith', right: { value: '+1' } }, (v) => /^\+1/.test(String(v))],
    ['url', { op: 'in', right: [{ value: 'https://a.test' }] }, (v) => v === 'https://a.test'],
    ['count', { op: 'gte', right: { value: 2 } }, (v) => v !== null && Number(v) >= 2],
    [
      'price',
      { op: 'gt', right: { value: { amount: 5, currency: 'EUR' } } },
      (v) => (v as { amount?: number } | null)?.amount === 40,
    ],
    [
      'day',
      { op: 'lt', right: { value: '2026-01-10' } },
      (v) => v !== null && String(v) < '2026-01-10',
    ],
    ['at', { op: 'eq', right: { value: ORDERED.at[1] } }, (v) => v === ORDERED.at[1]],
    ['active', { op: 'eq', right: { value: false } }, (v) => v === false],
    ['state', { op: 'eq', right: { value: 'done' } }, (v) => v === 'done'],
    ['note', { op: 'contains', right: { value: 'text' } }, (v) => v === 'some text'],
    [
      'tags',
      { op: 'hasAny', right: [{ value: 'old' }] },
      (v) => (v as string[] | null)?.length === 2,
    ],
    ['owner', { op: 'eq', right: { var: 'user.id' } }, (v) => v === ME],
    ['version', { op: 'eq', right: { value: '10' } }, (v) => v === '10'],
  ];
  it('has a case for each column', () => {
    expect(cases.map(([name]) => name)).toEqual(Object.keys(columns));
  });
  it.each(cases)('by %s', async (name, condition, test) => {
    const root = { left: field(name), ...condition };
    const found = await walk(over(rows), { filter: { v: 1, root }, limit: 9 });
    const wanted = holds((values) => test(values[name]));
    expect(wanted.length).toBeGreaterThan(5);
    expect(idsOf(found)).toEqual(wanted);
  });
  it('by a column without a value, together with another', async () => {
    const args = [
      { op: 'empty', arg: field('name') },
      { op: 'not', arg: { op: 'empty', arg: field('state') } },
    ];
    const found = await walk(over(rows), { filter: { v: 1, root: { op: 'and', args } }, limit: 3 });
    expect(idsOf(found)).toEqual(holds(({ name, state }) => name === null && state !== null));
  });
});

describe('the order of texts', () => {
  const NAMES = [
    ...[
      'Åsa',
      'Asa',
      'asa',
      'Ärla',
      'Arla',
      'Örjan',
      'Orjan',
      'Zlatan',
      'zeta',
      'Z',
      'å',
      'ä',
      'ö',
    ],
    ...['Müller', 'Mueller', 'Muller', 'Straße', 'Strasse', 'STRASSE', 'Öztürk', 'Ute', 'Überall'],
    ...['محمد', 'مُحَمَّد', 'أحمد', 'احمد', 'إبراهيم', 'فاطمة', 'يوسف', 'آدم'],
    ...['Αλέξανδρος', 'Αλεξανδρος', 'Άννα', 'Ωμέγα', 'Γιώργος', 'γιώργος', 'Σοφία', 'Ελένη'],
    ...['', ' a', 'a b', 'ab', 'a-b', "O'Neil", 'ONeil', '10', '9', 'é', 'e\u0301', 'É', 'e'],
    // Two pairs that are the same to the collator; the second has another order by code units.
    ...['a\u0001', 'a\u0002', 'a', 'x\u{E0100}', 'x\uFE00', 'x', '\u{1F600}', '\uFFFD', '\uE000'],
  ];

  it('is the one PostgreSQL gives with und-x-icu', async () => {
    const [given] = await withConn('migrator', 'tenant', (c) =>
      c.query<{ names: string[] }>(
        `select array_agg(n order by n collate "und-x-icu") as names from unnest($1::text[]) n`,
        [NAMES],
      ),
    );
    const rnd = prng(SEED);
    const mixed = NAMES.map((name) => ({ name, by: rnd.next() }))
      .sort((a, b) => a.by - b.by)
      .map(({ name }, i) => ({ id: uuid(i), values: { name } }));
    const sort = [{ column: 'name', dir: 'asc' }];
    const seen = await walk(over(mixed), { sort, limit: 6 });
    expect(seen.map(({ values }) => values.name)).toEqual(given?.names);
    expect(new Set(NAMES).size).toBe(NAMES.length);
    expect(TEXT_COLLATOR.compare('x\u{E0100}', 'x\uFE00')).toBe(0);
    expect('x\u{E0100}' < 'x\uFE00').toBe(true);
  });

  it('does not depend on the language of the process', async () => {
    const letters = ['ö', 'z', 'å', 'a'];
    const here = {
      locale: TEXT_COLLATOR.resolvedOptions().locale,
      sorted: [...letters].sort(compareText),
    };
    expect(here).toEqual({ locale: 'en', sorted: ['a', 'å', 'ö', 'z'] });

    const child = fileURLToPath(new URL('./text-order.child.ts', import.meta.url));
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', child, ...letters],
      { env: { ...process.env, LC_ALL: 'sv_SE.UTF-8' } },
    );
    const there = JSON.parse(stdout);
    // The process does speak Swedish.
    expect([there.process, there.own]).toEqual(['sv-SE', ['a', 'z', 'å', 'ö']]);
    expect({ locale: there.locale, sorted: there.sorted }).toEqual(here);
  }, 30_000);
});

describe('rows that go between two pages', () => {
  type Kept = Row & { rank: number };
  const byRank = (row: Kept): OrderKey[] => [
    { value: row.rank, dir: 'desc' },
    { value: String(row.values.name), dir: 'asc' },
  ];
  const kept = (): Kept[] => {
    const rnd = prng(SEED + 2);
    return Array.from({ length: 40 }, (_, i) => ({
      id: uuid((i * 7) % 40),
      rank: rnd.int(4),
      values: { name: rnd.pick(['a', 'B', 'Å', 'b']), place: i },
    }));
  };
  const lists: [string, (rows: Kept[]) => ViewHandler<never>, Input][] = [
    [
      'the default sort',
      (rows) =>
        listView(
          defineView({ ...keyed, params: {}, defaultSort: { column: 'name', dir: 'desc' } }),
          async () => rows,
        ) as never,
      {},
    ],
    [
      'a sort that was asked for',
      (rows) => listView(keyed, async () => rows, { order: byRank as never }) as never,
      { sort: [{ column: 'name', dir: 'asc' }] },
    ],
    [
      'an order of its own',
      (rows) => listView(keyed, async () => rows, { order: byRank as never }) as never,
      {},
    ],
    [
      'the id alone',
      (rows) =>
        listView(
          defineView({ ...keyed, params: {}, defaultSort: { column: 'name', dir: 'desc' } }),
          async () => rows,
          { hidden: () => ['name'] },
        ) as never,
      {},
    ],
  ];
  it.each(lists)('%s: none twice, none of the others missing', async (_, make, input) => {
    const whole = idsOf(await walk(make(kept()), { ...input, limit: 100 }));
    expect(whole).toHaveLength(40);
    expect(idsOf(await walk(make(kept()), { ...input, limit: 6 }))).toEqual(whole);

    const rows = kept();
    const gone = new Set<string>();
    const seen = await walk(make(rows), { ...input, limit: 6 }, (page) => {
      if (page.nextCursor === null) return;
      // The row the cursor stands on, and one of those before it.
      const { id } = decoded(page.nextCursor);
      expect(id).toBe(page.rows.at(-1)?.id);
      for (const each of [id, page.rows[1]?.id as string]) {
        gone.add(each);
        rows.splice(
          rows.findIndex((row) => row.id === each),
          1,
        );
      }
    });
    expect(gone.size).toBeGreaterThan(8);
    expect(idsOf(seen)).toEqual(whole);
  });

  it('an order of its own: by its values, texts by code units, then the id', async () => {
    const rows = kept();
    const handler = lists[2]?.[1](rows) as ViewHandler<never>;
    const own = [...rows].sort((a, b) => {
      const [x, y] = [String(a.values.name), String(b.values.name)];
      if (a.rank !== b.rank) return b.rank - a.rank;
      if (x !== y) return x < y ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    });
    expect(idsOf(await walk(handler, { limit: 11 }))).toEqual(idsOf(own));
    // What is there for the order alone is not answered.
    const page = await ask(handler, { limit: 3 });
    expect(Object.keys(page.rows[0] as object).sort()).toEqual(['id', 'values']);
    expect(decoded(page.nextCursor as string).k).toEqual([own[2]?.rank, own[2]?.values.name]);
  });
});

describe('the cursor', () => {
  const rows = randomRows(30, 3);
  const own = () =>
    listView(
      keyed,
      async () => rows.map(({ id }, i) => ({ id, values: { name: `n${i}`, place: i } })),
      { order: ({ values }) => [{ value: Number(values.place), dir: 'asc' }] },
    ) as ViewHandler<never>;

  it('is refused for another question, and when it was changed', async () => {
    for (const handler of [over(rows), own()]) {
      const { nextCursor } = await ask(handler, { limit: 5 });
      const cursor = nextCursor as string;
      const { q, k, id } = decoded(cursor);
      expect((await ask(handler, { limit: 9, cursor })).rows).toHaveLength(9);
      const wrong = [
        '',
        'x',
        Buffer.from('null').toString('base64url'),
        `${cursor}=`,
        encodeCursor(q, { k: [], id }),
        encodeCursor(q, { k: [...k, 1], id }),
        encodeCursor(q, { k: ['1'], id }),
        encodeCursor(q, { k: [{}], id }),
        encodeCursor(q, { k, id: 'a\nb' }),
      ];
      for (const each of wrong) {
        expect(await refusalOf(ask(handler, { cursor: each })), each).toEqual(INVALID_CURSOR);
      }
      const other = { cursor, sort: [{ column: 'name', dir: 'asc' }] };
      expect(await refusalOf(ask(handler, other))).toEqual(INVALID_CURSOR);
    }
    const { q, id } = decoded((await ask(own(), { limit: 5 })).nextCursor as string);
    for (const k of [[null], ['a\0'], [1, 2]]) {
      const cursor = encodeCursor(q, { k, id });
      expect(await refusalOf(ask(own(), { cursor })), String(k)).toEqual(INVALID_CURSOR);
    }
  });

  it('after which no row is left gives an empty page', async () => {
    const { nextCursor: cursor } = await ask(own(), { limit: 5 });
    const empty = listView(keyed, async () => [], { order: () => [] }) as ViewHandler<never>;
    expect(await ask(empty, { cursor })).toEqual({ rows: [], nextCursor: null, hidden: [] });
  });
});

describe('a hidden column', () => {
  const rows = randomRows(30, 4);
  const hidden = () => ['count'];
  it('that is the default sort: the order and the cursor are the id alone', async () => {
    const page = await ask(over(rows, { hidden }), { limit: 4 });
    expect(page.hidden).toEqual(['count']);
    expect(decoded(page.nextCursor as string)).toMatchObject({ k: [], id: page.rows[3]?.id });
    for (const row of page.rows) expect(row.values).not.toHaveProperty('count');
    const seen = await walk(over(rows, { hidden }), { limit: 4 });
    expect(idsOf(seen)).toEqual(idsOf(rows).sort());
  });
  it('is refused like an unknown one', async () => {
    for (const column of ['count', 'nothing']) {
      const root = { op: 'eq', left: { field: column }, right: { value: 1 } };
      const view = over(rows, { hidden });
      expect(await refusalOf(ask(view, { sort: [{ column, dir: 'asc' }] }))).toEqual(UNKNOWN_SORT);
      expect(await refusalOf(ask(view, { filter: { v: 1, root } }))).toEqual(UNKNOWN_FILTER);
    }
  });
  it('is not given to `order`, nor to `can`', async () => {
    const got: object[] = [];
    const view = listView(keyed, async () => [{ id: 'a', values: { name: 'x', place: 7 } }], {
      hidden: () => ['place'],
      order: ({ id, values }) => {
        got.push(values);
        return [{ value: id, dir: 'asc' }];
      },
    }) as ViewHandler<never>;
    await ask(view);
    expect(got).toEqual([{ name: 'x' }]);

    const remove = defineOperation({
      module: 'demo',
      name: 'remove',
      procedure: 'demo.remove',
      labelKey: 'demo:operations.any',
      doneKey: 'demo:operations.any',
      args: { id: { field: f.text(), labelKey: 'demo:columns.any' } },
      row: { idArg: 'id' },
      refresh: [],
    });
    const asked: object[] = [];
    const judged = listView(
      keyed,
      async () => [{ id: 'a', values: { name: 'x', place: 7 } }],
      {
        hidden: () => ['place'],
        order: ({ id }) => [{ value: id, dir: 'asc' }],
        can: {
          'demo.remove': (_ctx, { values }) => {
            asked.push(values);
            return true;
          },
        },
      },
      [defineModuleParts('demo', { views: [keyed], operations: [remove] })],
    ) as ViewHandler<never>;
    await ask(judged);
    expect(asked).toEqual([{ name: 'x' }]);
  });
});

describe('whole', () => {
  const rows = ['c', 'a', 'b'].map((id) => ({ id, values: { name: id } }));
  it('gives the rows as they are, once, and says which limit was named', async () => {
    const limits: unknown[] = [];
    const view = listView(
      plain,
      async (_ctx, _params, { limit }) => {
        limits.push(limit);
        return rows;
      },
      { whole: true },
    ) as ViewHandler<never>;
    expect(await ask(view)).toEqual({ rows, nextCursor: null, hidden: [] });
    expect((await ask(view, { limit: 1 })).rows).toEqual(rows);
    expect(limits).toEqual([undefined, 1]);
    const root = { op: 'eq', left: { field: 'name' }, right: { value: 'a' } };
    expect(await refusalOf(ask(view, { filter: { v: 1, root } }))).toEqual(UNKNOWN_FILTER);
    const sort = [{ column: 'name', dir: 'asc' }];
    expect(await refusalOf(ask(view, { sort }))).toEqual(UNKNOWN_SORT);
  });
  it('a filter that names no column holds for all rows or for none', async () => {
    const view = listView(plain, async () => rows, { whole: true }) as ViewHandler<never>;
    const by = async (op: string) =>
      (await ask(view, { filter: { v: 1, root: { op, args: [] } } })).rows;
    expect(await by('and')).toEqual(rows);
    expect(await by('or')).toEqual([]);
  });
  it('takes no cursor, also one that is made for the very question', async () => {
    const byName = listView(plain, async () => rows, {
      order: ({ id }) => [{ value: id, dir: 'asc' }],
    }) as ViewHandler<never>;
    const { q } = decoded((await ask(byName, { limit: 1 })).nextCursor as string);
    const view = listView(plain, async () => rows, { whole: true }) as ViewHandler<never>;
    const cursor = encodeCursor(q, { k: [], id: 'a' });
    expect(await refusalOf(ask(view, { cursor }))).toEqual(INVALID_CURSOR);
  });
  it('over 500 rows: the first 500, and truncated', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const many = Array.from({ length: 501 }, (_, i) => ({ id: uuid(i), values: { name: 'x' } }));
    const view = listView(plain, async () => many, { whole: true }) as ViewHandler<never>;
    const page = await ask(view);
    expect([page.rows.length, page.truncated]).toEqual([500, true]);
  });
});

describe('wrong in the code of a view: an error at start', () => {
  const none = async () => [];
  const order = () => [{ value: 1, dir: 'asc' as const }];
  it('without an order a page could go on from', () => {
    expect(() => listView(keyed, none)).toThrow('demo.keyed: it has no order');
    expect(() => listView(keyed, none, { hidden: () => [] })).toThrow('it has no order');
  });
  it('with two of them', () => {
    expect(() => listView(things, none, { order })).toThrow('more than one of');
    expect(() => listView(plain, none, { order, whole: true })).toThrow('more than one of');
  });
  it('whole, and with a column to sort or filter by', () => {
    for (const marks of [{ sort: true }, { filter: true }] as const) {
      const spec = defineView({ ...plain, params: {}, columns: { name: col('text', marks) } });
      expect(() => listView(spec, none, { whole: true })).toThrow('nobody can sort or filter');
    }
  });
  it('a sort by a type without an order', () => {
    const spec = defineView({
      ...plain,
      params: {},
      columns: { name: col('user', { sort: true }) },
    });
    expect(() => listView(spec, none, { order })).toThrow('"name" is a user: it has no order');
  });
  it('the other kind of view', () => {
    const one = defineView({ ...plain, params: {}, kind: 'one' });
    expect(() => listView(one, none, { order })).toThrow('is no list of rows');
    expect(() => oneView(plain, async () => null)).toThrow('is a list of rows');
  });
  it('an order whose values differ from row to row is one when it is read', async () => {
    const rows = [1, 'x'].map((value, i) => ({ id: `${i}`, value, values: { name: 'x' } }));
    const mixed = listView(plain, async () => rows, {
      order: ({ value }) => [{ value, dir: 'asc' }],
    }) as ViewHandler<never>;
    await expect(ask(mixed)).rejects.toThrow('different kinds of values');
    const empty = listView(plain, async () => rows, { order: () => [] }) as ViewHandler<never>;
    await expect(ask(empty)).rejects.toThrow('different kinds of values');
  });

  const operation = (name: string, retired?: true) =>
    defineOperation({
      module: 'demo',
      name,
      procedure: `demo.${name}`,
      labelKey: 'demo:operations.any',
      doneKey: 'demo:operations.any',
      args: { id: { field: f.text(), labelKey: 'demo:columns.any' } },
      row: { idArg: 'id' },
      refresh: [],
      ...(retired && { retired }),
    });
  const one = defineView({ ...plain, name: 'one', params: {}, kind: 'one' });
  const parts = [
    defineModuleParts('demo', {
      views: [plain, one],
      operations: [operation('remove'), operation('old', true)],
    }),
  ];
  it.each(['demo.nothing', 'other.remove', 'remove', 'demo.old'])('"%s" in can', (name) => {
    const can = { [name]: () => true };
    expect(() => listView(plain, none, { can, whole: true }, parts)).toThrow(`"${name}" in can`);
    expect(() => oneView(one, async () => null, { can }, parts)).toThrow(`"${name}" in can`);
  });
  it('can: a name of the module, told row by row', async () => {
    const rows = ['a', 'b'].map((id) => ({ id, values: { name: id } }));
    const can = { 'demo.remove': (_: unknown, row: { id: string }) => row.id === 'a' };
    const view = listView(plain, async () => rows, { can, whole: true }, parts);
    const page = await ask(view as ViewHandler<never>);
    expect(page.rows.map((row) => (row as { can?: string[] }).can)).toEqual([['demo.remove'], []]);
    const single = oneView(one, async () => rows[0] ?? null, { can }, parts);
    const { row } = (await ask(single as ViewHandler<never>)) as unknown as { row: object };
    expect(row).toEqual({ ...rows[0], can: ['demo.remove'] });
  });
});

describe('oneView', () => {
  const spec = defineView({
    ...base,
    kind: 'one',
    name: 'state',
    columns: { used: col('number', {}), limit: col('number', {}), at: col('dateTime', {}) },
    title: 'used',
    params: { id: { field: f.text(), labelKey: 'demo:columns.any' } },
  });
  const read = (id: string, options = {}) =>
    ask(
      oneView(
        spec,
        async (_ctx, params) =>
          params.id === 'here' ? { id: 'here', version: 3, values: { used: 4 } } : null,
        options,
      ) as ViewHandler<never>,
      { params: { id } },
    );
  it('gives the row, a column without a value as null, and no hidden one', async () => {
    const row = { id: 'here', version: 3, values: { used: 4, limit: null, at: null } };
    expect(await read('here')).toEqual({ row, hidden: [] });
    expect(await read('here', { hidden: () => ['at', 'used'] })).toEqual({
      row: { ...row, values: { limit: null } },
      hidden: ['used', 'at'],
    });
  });
  it('row: null for what is not there or not theirs', async () => {
    expect(await read('elsewhere')).toEqual({ row: null, hidden: [] });
  });
  it('a value of another type, and a hidden column it does not have, are faults', async () => {
    const wrong = oneView(spec, async () => ({ id: 'a', values: { used: 'x' } }));
    await expect(ask(wrong as ViewHandler<never>)).rejects.toThrow(
      'a value of "used" is no number',
    );
    await expect(read('here', { hidden: () => ['nothing'] })).rejects.toThrow('no columns of it');
  });
});

describe('what the sign-in library refuses', () => {
  const one = defineView({ ...plain, name: 'one', params: {}, kind: 'one' });
  const errors = Object.fromEntries(
    ['FORBIDDEN', 'NOT_FOUND', 'VALIDATION'].map((code) => [
      code,
      (more?: object) => new ORPCError(code, { defined: true, ...more }),
    ]),
  );
  const some = {};
  const context = {
    ...Object.fromEntries(
      ['tenant', 'db', 'session', 'runtime', 'config', 'schema', 'policy', 'store'].map((key) => [
        key,
        some,
      ]),
    ),
    user: { id: ME },
  };
  it.each([
    [new MemberError('forbidden', 'x', 'userId'), 'FORBIDDEN', undefined],
    [new MemberError('not_found', 'x', 'userId'), 'NOT_FOUND', undefined],
    [
      new MemberError('invalid', 'bad_email', 'email'),
      'VALIDATION',
      { issues: [{ path: 'email', code: 'bad_email' }] },
    ],
    [new ForbiddenError(), 'FORBIDDEN', undefined],
  ])('%s', async (thrown, code, data) => {
    const load = async () => {
      throw thrown;
    };
    for (const handler of [listView(plain, load, { whole: true }), oneView(one, load)]) {
      const call = (handler as ViewHandler<never>)({
        input: { params: {} } as never,
        context: context as never,
        errors,
      });
      const error = await call.then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toMatchObject({ code });
      expect((error as { data?: unknown }).data).toEqual(data);
    }
  });
});
