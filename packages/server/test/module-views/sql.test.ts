// `sqlView` (autobuild/SPEC.md Q60.22, ../../src/module-views/sql.ts) on a table of this test: every
// type a view can sort by, both ways, page by page, against an order worked out here; what is
// refused, what never reaches the statement, and what is wrong in the code of a view. Then the plan
// of the first view of the product, `audit.entries`, over 100,000 rows of one tenant, in a database
// of its own.
import { getTenantDb, uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import {
  type auditEntries,
  defineModuleParts,
  defineOperation,
  defineView,
  type ViewColumn,
} from '@erp/module-registry';
import type { FieldTypeKey } from '@erp/records';
import { encodeCursor } from '@erp/records/query';
import { f } from '@erp/settings-registry';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../db/test/dated/scratch.ts';
import { codeSql, sql, sqlView, type ViewHandler } from '../../src/module-views/index.ts';
import { views } from '../../src/procedures/views/index.ts';
import {
  callView,
  decoded,
  type Fixture,
  fixtureTable,
  type Input,
  keeping,
  prng,
  refusalOf,
  type Statement,
} from './support.ts';

const SEED = 6022;
const TENANT = '0190a5e0-0000-7000-8000-00000000000a';
const OTHER = '0190a5e0-0000-7000-8000-00000000000b';
const ME = '0190a5e0-0000-7000-8000-000000000001';
const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

const col = <const T extends FieldTypeKey, const M extends Partial<ViewColumn>>(
  type: T,
  marks: M,
) => ({ type, labelKey: 'demo:columns.any', ...marks });
const both = { sort: true, filter: true } as const;
const options = ['open', 'done', 'old'].map((value) => ({ value, labelKey: 'demo:states.any' }));
const base = { module: 'demo', kind: 'rows', labelKey: 'demo:views.any' } as const;

/** Every sortable type twice: `x_…` may be null, `n_…` is `not null`. */
const SORTABLE = {
  text: 'text',
  email: 'text',
  phone: 'text',
  url: 'text',
  number: 'numeric',
  money: 'bigint',
  date: 'date',
  dateTime: 'timestamptz',
  boolean: 'boolean',
  choice: 'text',
} as const satisfies Partial<Record<FieldTypeKey, string>>;
type Sortable = keyof typeof SORTABLE;
const TYPES = Object.keys(SORTABLE) as Sortable[];
const typeOf = (name: string) => name.slice(2) as Sortable;
const NAMES = TYPES.flatMap((type) => [`x_${type}`, `n_${type}`]);

const DDL = `create temporary table demo_things (
  tenant_id uuid not null, id uuid not null, label text not null, rev int not null default 1,
  owner uuid, tags jsonb, note text, nick text not null default '',
  ${NAMES.map((name) => {
    const rule = name.startsWith('n_') ? ' not null' : '';
    const type = typeOf(name);
    const more = type === 'money' ? `, "${name}_currency" text${rule}` : '';
    return `"${name}" ${SORTABLE[type]}${rule}${more}`;
  }).join(', ')},
  primary key (tenant_id, id))`;

const everyColumn = {
  ...Object.fromEntries(
    NAMES.map((name) => {
      const type = typeOf(name);
      return [name, col(type, { ...both, ...(type === 'choice' && { options }) })];
    }),
  ),
  nick: col('text', both),
  owner: col('user', { filter: true }),
  tags: col('multiChoice', { filter: true, options }),
  note: col('longText', { filter: true }),
} as Record<string, ViewColumn>;
/** Names of this file, as fragments. */
const sqlColumns = {
  ...Object.fromEntries(
    NAMES.map((name) => [
      name,
      {
        sql: codeSql(`t."${name}"`),
        ...(typeOf(name) === 'money' && { currency: codeSql(`t."${name}_currency"`) }),
        ...(name.startsWith('n_') && { notNull: true as const }),
      },
    ]),
  ),
  // The order it brings is not the one a text gets.
  nick: { sql: sql`t.nick`, notNull: true as const, order: sql`lower(t.nick) collate "C"` },
  owner: { sql: sql`t.owner` },
  tags: { sql: sql`t.tags` },
  note: { sql: sql`t.note` },
};
const from = sql`demo_things t`;
const id = sql`t.id`;
const everything = defineView({ ...base, name: 'all', columns: everyColumn, title: 'nick' });
const all = sqlView(everything, { from, id, columns: sqlColumns });

/** A small view with one text, for what does not depend on types. */
const labelColumn = { label: col('text', both) } as const;
const labels = defineView({ ...base, name: 'labels', columns: labelColumn, title: 'label' });
const label = { sql: sql`t.label`, notNull: true } as const;

let table: Fixture;
let statements: Statement[];
beforeAll(async () => {
  table = await fixtureTable(DDL);
});
afterAll(() => table.end());
beforeEach(async () => {
  await table.query('delete from demo_things');
});

type Row = Record<string, unknown>;
/** Rows of the tenant; a column not named has a value of its type where it may not be null. */
const DEFAULTS: Row = {
  tenant_id: TENANT,
  label: 'x',
  n_text: '',
  n_email: '',
  n_phone: '',
  n_url: '',
  n_number: 0,
  n_money: 0,
  n_money_currency: 'EUR',
  n_date: '2026-01-01',
  n_dateTime: '2026-01-01T00:00:00Z',
  n_boolean: false,
  n_choice: 'open',
};
async function insert(rows: readonly Row[]): Promise<void> {
  const data = rows.map((row) => ({ rev: 1, nick: '', ...DEFAULTS, ...row }));
  await table.query(
    `insert into demo_things select * from jsonb_populate_recordset(null::demo_things, $1::jsonb)`,
    [data],
  );
}

/** Asks a view as a person of the tenant; its statements are in `statements`. */
async function ask(handler: ViewHandler<never>, input: Input = {}, tenantId = TENANT) {
  const kept = keeping(table.readAs(tenantId));
  statements = kept.statements;
  const answer = await callView(handler, { read: kept.read, userId: ME, input });
  return answer as unknown as {
    rows: { id: string; version?: number; values: Row; can?: string[] }[];
    nextCursor: string | null;
    hidden: string[];
  };
}
const as = (handler: unknown) => handler as ViewHandler<never>;
const eq = (field: string, value: unknown) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});
const idsOf = (answer: { rows: { id: string }[] }) => answer.rows.map((row) => row.id);

// ---------- the order ----------

const POOL: Record<Sortable, unknown[]> = {
  text: ['', 'a', 'A', 'å', 'z', 'Ö', 'a b', "o'x", '10', '9'],
  email: ['a@x.test', 'B@x.test', 'b@x.test'],
  phone: ['+46 1', '+461', '0'],
  url: ['https://a.test', 'http://a.test/%20'],
  number: [-1.5, 0, 3, 10, 0.1, 123456789.123456],
  money: [
    { amount: 100, currency: 'EUR' },
    { amount: -5, currency: 'EUR' },
    { amount: 7, currency: 'SEK' },
    { amount: 100, currency: 'SEK' },
  ],
  date: ['2025-12-31', '2026-01-01', '1999-02-03'],
  dateTime: [
    '2026-01-01T10:00:00.000001Z',
    '2026-01-01T10:00:00.000002Z',
    '2026-01-01T10:00:00.001000Z',
    '1970-01-01T00:00:00.000000Z',
  ],
  boolean: [true, false],
  choice: ['open', 'done', 'old'],
};
const collator = new Intl.Collator('en');
const plainly = (a: unknown, b: unknown) =>
  (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;

/** The order of two values that are there, upwards, as the brief of the maker says it. */
function compare(name: string, a: unknown, b: unknown): number {
  if (name === 'nick') return plainly(String(a).toLowerCase(), String(b).toLowerCase());
  const type = typeOf(name);
  if (SORTABLE[type] === 'text' && type !== 'choice') {
    return collator.compare(a as string, b as string) || plainly(a, b);
  }
  if (type === 'choice') return POOL.choice.indexOf(a) - POOL.choice.indexOf(b);
  if (type === 'money') {
    const [x, y] = [a, b] as { amount: number; currency: string }[];
    return plainly(x?.currency, y?.currency) || (x?.amount ?? 0) - (y?.amount ?? 0);
  }
  return plainly(a, b);
}
type Sort = { column: string; dir: 'asc' | 'desc' }[];
function inOrder(rows: readonly Row[], sort: Sort): unknown[] {
  const way = (dir: 'asc' | 'desc' | undefined, n: number) => (dir === 'desc' ? -n : n);
  return [...rows]
    .sort((a, b) => {
      for (const { column, dir } of sort) {
        const [x, y] = [a[column] ?? null, b[column] ?? null];
        if (x === null || y === null) {
          // No value stands last in both directions.
          if (x !== y) return x === null ? 1 : -1;
          continue;
        }
        const n = way(dir, compare(column, x, y));
        if (n !== 0) return n;
      }
      return way(sort.at(-1)?.dir, plainly(a.id, b.id));
    })
    .map((row) => row.id);
}
/** A row as the table holds it: money in two columns. */
const stored = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).flatMap(([name, value]) => {
      const money = value as { amount: number; currency: string } | null;
      return name.endsWith('money')
        ? [
            [name, money?.amount ?? null],
            [`${name}_currency`, money?.currency ?? null],
          ]
        : [[name, value]];
    }),
  );

/** Every id of a view, page by page. */
async function walk(handler: ViewHandler<never>, input: Input, limit: number) {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 60; page++) {
    const answer = await ask(handler, { ...input, limit, ...(cursor !== null && { cursor }) });
    expect(statements).toHaveLength(1);
    ids.push(...idsOf(answer));
    cursor = answer.nextCursor;
    if (cursor === null) return ids;
    expect(answer.rows).toHaveLength(limit);
  }
  throw new Error('the pages do not end');
}

describe(`the order and the pages, seed ${SEED}`, () => {
  it('every type, both ways, with and without nulls, one column and two', async () => {
    const rnd = prng(SEED);
    const seen = { seek: 0, long: 0, nulls: 0, mixed: 0, own: 0, none: 0 };
    const types = new Set<string>();
    const cases: Sort[] = [
      [],
      ...[...NAMES, 'nick'].flatMap((column) =>
        (['asc', 'desc'] as const).map((dir) => [{ column, dir }]),
      ),
      ...Array.from({ length: 80 }, () => {
        const first = rnd.pick(NAMES);
        const second = rnd.pick([...NAMES.filter((name) => name !== first), 'nick']);
        return [first, second].map((column) => ({
          column,
          dir: rnd.pick(['asc', 'desc'] as const),
        }));
      }),
    ];
    for (const [round, sort] of cases.entries()) {
      const rows = Array.from({ length: 4 + rnd.int(9) }, (_, i): Row => {
        const row: Row = {
          id: uuid(rnd.int(1_000) * 100 + i),
          nick: rnd.pick(['b', 'B', 'a', 'Ä']),
        };
        for (const name of NAMES) {
          const empty = name.startsWith('x_') && rnd.next() < 0.35;
          row[name] = empty ? null : rnd.pick(POOL[typeOf(name)]);
        }
        return row;
      });
      await table.query('delete from demo_things');
      await insert(rows.map(stored));
      // Another tenant's rows of the same values: without row-level security here, only the
      // statement keeps them out.
      await insert(rows.map((row) => stored({ ...row, tenant_id: OTHER })));

      const what = `round ${round}: ${JSON.stringify(sort)}`;
      const expected = inOrder(rows, sort);
      // At least four rows and at most three on a page: the last statement has a cursor.
      expect(await walk(as(all), { sort }, 1 + rnd.int(3)), what).toEqual(expected);

      const text = statements.at(-1)?.text ?? '';
      expect(text, what).not.toMatch(/count\(|offset/);
      const never = sort.every(({ column }) => !column.startsWith('x_'));
      const oneWay = new Set(sort.map(({ dir }) => dir)).size === 1;
      expect(/nulls last/.test(text), what).toBe(!never);
      if (sort.length === 0) seen.none += 1;
      else if (never && oneWay) {
        expect(text, what).toMatch(/ and \(\(.*\) [<>] \(\$\d+::/);
        expect(text, what).not.toMatch(/ is null or |\) = \$/);
        seen.seek += 1;
      } else seen.long += 1;
      if (!never) seen.nulls += 1;
      if (sort.length === 2 && !oneWay) seen.mixed += 1;
      if (sort.some(({ column }) => column === 'nick')) seen.own += 1;
      for (const { column, dir } of sort) types.add(`${column} ${dir}`);
    }
    expect(types.size).toBe((NAMES.length + 1) * 2);
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0);
  }, 60_000);

  it('a hundred equal values and a limit nobody named', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: uuid(i + 1) }));
    await insert(rows);
    const sort = [{ column: 'n_text', dir: 'desc' }];
    const down = rows.map((row) => row.id).reverse();
    expect(await walk(as(all), { sort }, 7)).toEqual(down);
    const first = await ask(as(all), { sort });
    expect(idsOf(first)).toEqual(down.slice(0, 25));
    // One row more is read, to know of the next page.
    expect(statements[0]?.params.at(-1)).toBe(26);
  });

  it('a row added and one removed between two pages: no other row twice or missing', async () => {
    const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, '0')}.000000Z`;
    const rows = Array.from({ length: 9 }, (_, i) => ({ id: uuid(i + 1), n_dateTime: at(i) }));
    await insert(rows);
    const input = { sort: [{ column: 'n_dateTime', dir: 'desc' }], limit: 3 };
    const first = await ask(as(all), input);
    expect(idsOf(first)).toEqual([uuid(9), uuid(8), uuid(7)]);
    // The row the cursor stands on goes, one before it comes, and one after it.
    await table.query('delete from demo_things where id = $1::uuid', [uuid(7)]);
    await insert([
      { id: uuid(50), n_dateTime: at(30) },
      { id: uuid(51), n_dateTime: at(4) },
    ]);
    const second = await ask(as(all), { ...input, cursor: first.nextCursor });
    expect(idsOf(second)).toEqual([uuid(6), uuid(51), uuid(5)]);
    const third = await ask(as(all), { ...input, cursor: second.nextCursor });
    expect(idsOf(third)).toEqual([uuid(4), uuid(3), uuid(2)]);
  });

  it('a choice that is no option any more counts as no value', async () => {
    await insert([
      { id: uuid(1), x_choice: 'gone' },
      { id: uuid(2), x_choice: 'old' },
      { id: uuid(3), x_choice: null },
      { id: uuid(4), x_choice: 'open' },
    ]);
    const sort = (dir: string) => ({ sort: [{ column: 'x_choice', dir }] });
    expect(await walk(as(all), sort('asc'), 1)).toEqual([uuid(4), uuid(2), uuid(1), uuid(3)]);
    expect(await walk(as(all), sort('desc'), 1)).toEqual([uuid(2), uuid(4), uuid(3), uuid(1)]);
  });

  it('a number JSON cannot hold whole is an error and no page that loses rows', async () => {
    await insert([1, 2].map((n) => ({ id: uuid(n), n_number: 0 })));
    await table.query(`update demo_things set "n_number" = 12345678901234567890.5`);
    const sort = [{ column: 'n_number', dir: 'asc' }];
    await expect(ask(as(all), { sort, limit: 1 })).rejects.toThrow(/no place a cursor can hold/);
  });

  it('ids that are no UUIDs', async () => {
    await insert(['b', 'å/', 'B-', 'a c'].map((text, i) => ({ id: uuid(i), label: text })));
    const byText = sqlView(labels, {
      from,
      id: sql`t.label collate "C"`,
      idType: 'text',
      columns: { label },
    });
    expect(await walk(as(byText), {}, 1)).toEqual(['B-', 'a c', 'b', 'å/']);
    const sort = [{ column: 'label', dir: 'desc' }];
    expect(await walk(as(byText), { sort }, 3)).toEqual(['B-', 'b', 'å/', 'a c']);
  });
});

describe('an order of its own', () => {
  const rev = sql`t.rev`;
  const size = sql`length(t.nick)`;
  const sizes = sqlView(labels, {
    from,
    id,
    columns: { label },
    order: [
      { sql: rev, dir: 'desc' },
      { sql: size, dir: 'asc' },
    ],
  });
  const down = sqlView(labels, {
    from,
    id,
    columns: { label },
    order: [{ sql: rev, dir: 'desc' }],
  });
  const rows = [
    { id: uuid(1), rev: 1, nick: 'aa', label: 'b' },
    { id: uuid(2), rev: -(2 ** 31), nick: '', label: 'd' },
    { id: uuid(3), rev: 2, nick: 'aaa', label: 'a' },
    { id: uuid(4), rev: 2, nick: 'b', label: 'c' },
    { id: uuid(5), rev: 2, nick: 'z', label: 'e' },
    { id: uuid(6), rev: 2 ** 31 - 1, nick: 'z', label: 'f' },
  ];

  it('stands where nobody names a sort, with the id after it in the direction of its last', async () => {
    await insert(rows);
    for (const limit of [1, 2, 4, 9]) {
      expect(await walk(as(sizes), {}, limit)).toEqual([6, 4, 5, 3, 1, 2].map(uuid));
      expect(await walk(as(down), {}, limit)).toEqual([6, 5, 4, 3, 1, 2].map(uuid));
      const sort = [{ column: 'label', dir: 'asc' }];
      expect(await walk(as(sizes), { sort }, limit)).toEqual([3, 1, 4, 2, 5, 6].map(uuid));
    }
    // One direction: the page starts in an index over the same columns.
    await walk(as(down), {}, 3);
    expect(statements[0]?.text).toContain('((t.rev), (t.id)) < (');
  });

  it('goes on after a row that is gone', async () => {
    await insert(rows);
    const { nextCursor } = await ask(as(sizes), { limit: 3 });
    await table.query('delete from demo_things where id = $1::uuid', [uuid(5)]);
    await insert([
      { id: uuid(7), rev: 2, nick: 'zz' },
      { id: uuid(8), rev: 3 },
    ]);
    const rest = await ask(as(sizes), { cursor: nextCursor });
    expect(idsOf(rest)).toEqual([7, 3, 1, 2].map(uuid));
  });

  it('is an error at start without a value, and beside a defaultSort', () => {
    const options = { from, id, columns: { label } };
    expect(() => sqlView(labels, { ...options, order: [] })).toThrow('an order of its own');
    const sorted = defineView({
      ...base,
      name: 'sorted',
      columns: labelColumn,
      title: 'label',
      defaultSort: { column: 'label', dir: 'asc' },
    });
    expect(() => sqlView(sorted, { ...options, order: [{ sql: rev, dir: 'asc' }] })).toThrow(
      'an order of its own',
    );
  });

  it('by a value that is null is a fault of the code', async () => {
    await insert(rows);
    const order = [{ sql: sql`nullif(t.rev, 1)`, dir: 'asc' }] as const;
    const wrong = sqlView(labels, { from, id, columns: { label }, order });
    await expect(ask(as(wrong), {})).rejects.toThrow('"order" is notNull and has a row without');
  });

  it('by a value that is no int is a fault of the code, and in a cursor one of the caller', async () => {
    await insert(rows);
    for (const wrong of [sql`t.rev + 0.5`, sql`t.rev::bigint * 4`, sql`t.nick`]) {
      const order = [{ sql: wrong, dir: 'asc' }] as const;
      const view = sqlView(labels, { from, id, columns: { label }, order });
      const error = await ask(as(view)).catch((e) => e);
      expect(error).not.toBeInstanceOf(ORPCError);
      expect(error.message).toBe('view demo.labels: "order" has a row whose value is no int');
    }
    const { nextCursor } = await ask(as(down), { limit: 1 });
    const { q, id: last } = decoded(nextCursor as string);
    for (const k of [0.5, 2 ** 31, 'a']) {
      const cursor = encodeCursor(q, { k: [k], id: last });
      expect(await refusalOf(ask(as(down), { cursor })), String(k)).toEqual([
        { path: 'cursor', code: 'invalid_cursor' },
      ]);
    }
  });
});

// ---------- SQL from a constant ----------

describe('`codeSql`', () => {
  const options = { from, id, columns: { label } };
  const open = () => codeSql('true');

  it('throws in `where` and in `hidden`, a fault of the code, and is free again after it', async () => {
    await insert([{ id: uuid(1) }]);
    const hidden = () => {
      open();
      return [];
    };
    for (const wrong of [{ where: open }, { hidden }]) {
      const error = await ask(as(sqlView(labels, { ...options, ...wrong }))).catch((e) => e);
      expect(error).not.toBeInstanceOf(ORPCError);
      expect(error.message).toContain('codeSql is for constants');
      expect(statements).toEqual([]);
      expect(open).not.toThrow();
    }
    // A constant made before is used as ever.
    const constant = open();
    const right = sqlView(labels, { ...options, where: () => sql`${constant} and true` });
    expect(idsOf(await ask(as(right)))).toEqual([uuid(1)]);
  });

  it('is no matter of the other requests, nor of a module that loads while a view answers', async () => {
    await insert([{ id: uuid(1) }]);
    let arrived = () => {};
    let goOn = () => {};
    const waiting = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      goOn = resolve;
    });
    const slow = sqlView(labels, {
      ...options,
      where: () => null,
      finish: async () => {
        arrived();
        await gate;
        expect((await import('./late-constant.ts')).constant).toBeTypeOf('object');
        return new Map();
      },
    });
    const first = ask(as(slow));
    await waiting;
    try {
      // While the first waits: a constant is made, and a wrong view beside it is still refused.
      expect(open).not.toThrow();
      const none = { read: () => Promise.reject(new Error('no read')), userId: ME };
      const wrong = sqlView(labels, { ...options, hidden: () => [open() && 'label'] as const });
      await expect(callView(as(wrong), none)).rejects.toThrow('codeSql is for constants');
      expect(open).not.toThrow();
    } finally {
      // It holds the one connection of this file in a transaction.
      goOn();
      await first;
    }
    expect(idsOf(await first)).toEqual([uuid(1)]);
  });
});

// ---------- the values ----------

describe('a row', () => {
  it('has each value as the record store gives it, and null for none', async () => {
    await insert([
      {
        id: uuid(1),
        rev: 7,
        x_text: "o'x",
        x_email: 'a@x.test',
        x_phone: '+46 1',
        x_url: 'https://a.test',
        x_number: 1.5,
        x_money: 1050,
        x_money_currency: 'EUR',
        x_date: '2026-02-03',
        x_dateTime: '2026-01-01T12:00:00.123456+02:00',
        x_boolean: true,
        x_choice: 'done',
        owner: ME,
        tags: ['old', 'open'],
        note: 'a\nb',
      },
      { id: uuid(2), x_money: 5 },
    ]);
    const versioned = sqlView(everything, { from, id, columns: sqlColumns, version: sql`t.rev` });
    const { rows, hidden } = await ask(as(versioned));
    expect(hidden).toEqual([]);
    const [one, two] = rows;
    expect([one?.id, one?.version]).toEqual([uuid(1), 7]);
    expect(Object.keys(one?.values ?? {})).toEqual(Object.keys(everyColumn));
    expect(one?.values).toMatchObject({
      x_text: "o'x",
      x_email: 'a@x.test',
      x_phone: '+46 1',
      x_url: 'https://a.test',
      x_number: 1.5,
      x_money: { amount: 1050, currency: 'EUR' },
      x_date: '2026-02-03',
      x_dateTime: '2026-01-01T10:00:00.123Z',
      x_boolean: true,
      x_choice: 'done',
      owner: ME,
      tags: ['old', 'open'],
      note: 'a\nb',
    });
    // An amount without a currency is no value, and sorts as none.
    for (const name of NAMES.filter((n) => n.startsWith('x_'))) {
      expect(two?.values[name], name).toBeNull();
    }
    const sort = [{ column: 'x_money', dir: 'desc' }];
    expect(await walk(as(all), { sort }, 1)).toEqual([uuid(1), uuid(2)]);
    const none = { v: 1, root: { op: 'empty', arg: { field: 'x_money' } } };
    expect(idsOf(await ask(as(all), { filter: none }))).toEqual([uuid(2)]);
  });

  it('of a value that is not of the type is an error that does not repeat the value', async () => {
    await insert([{ id: uuid(1), label: 'not-a-link' }]);
    const wrong = defineView({
      ...base,
      name: 'wrong',
      columns: { label: col('number', {}) },
      title: 'label',
    });
    const error = await ask(as(sqlView(wrong, { from, id, columns: { label } }))).catch((e) => e);
    expect(error.message).toBe('view demo.wrong: a value of "label" is no number');
  });

  it('without a value in a notNull column is a fault of the code', async () => {
    await insert([
      { id: uuid(1), x_text: null },
      { id: uuid(2), x_text: 'a' },
    ]);
    const wrong = sqlView(labels, {
      from,
      id,
      columns: { label: { sql: sql`t.x_text`, notNull: true } },
    });
    await expect(ask(as(wrong))).rejects.toThrow('"label" is notNull and has a row without');
    // Also where only what is sorted by has none.
    const order = sqlView(labels, {
      from,
      id,
      columns: { label: { ...label, order: sql`t.x_text` } },
    });
    const sort = [{ column: 'label', dir: 'desc' }];
    await expect(ask(as(order), { sort })).rejects.toThrow('"label" is notNull');
  });
});

// ---------- what may be asked ----------

describe('a question', () => {
  it('has every value as a parameter, whatever it holds', async () => {
    const evil = `x' or 1=1; drop table demo_things; -- " $1 \\ %`;
    await insert([
      { id: uuid(1), label: evil, note: evil },
      { id: uuid(2), label: 'x', note: 'x' },
      { id: uuid(3), label: evil, tenant_id: OTHER },
    ]);
    const narrowed = defineView({
      ...base,
      name: 'narrowed',
      columns: labelColumn,
      title: 'label',
      params: {
        text: { field: f.text(), labelKey: 'demo:params.any' },
        ids: { field: f.list(f.text()), labelKey: 'demo:params.any' },
      },
    });
    const view = sqlView(narrowed, {
      from,
      id,
      columns: { label },
      where: (ctx, { text, ids }, bind) =>
        sql`t.note = ${bind(text, 'text')} and t.id = any(${bind(ids, 'uuid[]')})
          and ${bind(ctx.user.id, 'uuid')} = ${bind(ME, 'uuid')}`,
    });
    const params = { text: evil, ids: [uuid(1), uuid(2), uuid(3)] };
    const root = {
      op: 'and',
      args: [
        eq('label', evil).root,
        { op: 'contains', left: { field: 'label' }, right: { value: 'DROP table' } },
        { op: 'in', left: { field: 'label' }, right: [{ value: evil }, { value: "'" }] },
        { op: 'not', arg: eq('label', 'x').root },
      ],
    };
    const sort = [{ column: 'label', dir: 'asc' }];
    const answer = await ask(as(view), { params, filter: { v: 1, root }, sort });
    expect(idsOf(answer)).toEqual([uuid(1)]);
    const [statement] = statements;
    expect(statement?.text).not.toMatch(/drop|1=1|x'|0190a5e0/i);
    expect(statement?.params[0]).toBe(TENANT);
    // The same question without what narrows it finds more.
    expect(idsOf(await ask(as(all), { filter: eq('n_choice', 'open') }))).toHaveLength(2);

    // A cursor may be changed: its values are parameters too.
    const { q } = decoded(
      (await ask(as(all), { sort: [{ column: 'nick', dir: 'asc' }], limit: 1 }))
        .nextCursor as string,
    );
    const cursor = encodeCursor(q, { k: [evil], id: uuid(0) });
    await ask(as(all), { sort: [{ column: 'nick', dir: 'asc' }], cursor });
    expect(statements[0]?.text).not.toContain('drop');
    expect(statements[0]?.params).toContain(evil);
  });

  it('with a param PostgreSQL cannot take is refused and no failed statement', async () => {
    const spec = defineView({
      ...base,
      name: 'narrowed',
      columns: labelColumn,
      title: 'label',
      params: { text: { field: f.text(), labelKey: 'demo:params.any' } },
    });
    const by = (type: 'text' | 'uuid') =>
      as(
        sqlView(spec, {
          from,
          id,
          columns: { label },
          where: (_, { text }, bind) => sql`${bind(text, type)}::text = t.id::text`,
        }),
      );
    const refused = [{ path: 'params', code: 'invalid_value' }];
    expect(await refusalOf(ask(by('text'), { params: { text: 'a\0' } }))).toEqual(refused);
    expect(await refusalOf(ask(by('uuid'), { params: { text: "x'" } }))).toEqual(refused);
    expect(statements).toEqual([]);
    const typed = sqlView(spec, {
      from,
      id,
      columns: { label },
      where: (_, { text }, bind) => sql`t.label = ${bind('a', text as 'text')}`,
    });
    await expect(ask(as(typed), { params: { text: 'text) or (true' } })).rejects.toThrow(
      /no type of a parameter/,
    );
  });

  it('is answered for the tenant of the request alone', async () => {
    await insert([{ id: uuid(1) }, { id: uuid(2), tenant_id: OTHER }]);
    expect(idsOf(await ask(as(all)))).toEqual([uuid(1)]);
    expect(idsOf(await ask(as(all), {}, OTHER))).toEqual([uuid(2)]);
    // `or` in what narrows a view does not reach past the tenant.
    const wide = sqlView(labels, {
      from,
      id,
      tenantId: sql`t.tenant_id`,
      columns: { label },
      where: () => sql`false or true`,
    });
    expect(idsOf(await ask(as(wide)))).toEqual([uuid(1)]);
    const open = sqlView(labels, { from, id, columns: { label }, where: () => null });
    expect(idsOf(await ask(as(open)))).toEqual([uuid(1)]);
    // Without a tenant nothing is read: only a maker of the staff asks for the rows of all.
    for (const none of [null, '', 'platform']) {
      await expect(ask(as(all), {}, none as never)).rejects.toThrow(/read of no tenant/);
      expect(statements).toEqual([]);
    }
  });

  it('is refused by the checks every view has', async () => {
    const issue = (path: string, code: string) => [{ path, code }];
    const refused = (input: Input) => refusalOf(ask(as(all), input));
    expect(await refused({ filter: eq('ghost', 1) })).toEqual(issue('filter', 'unknown_column'));
    const sort = (column: string) => ({ sort: [{ column, dir: 'asc' }] });
    expect(await refused(sort('owner'))).toEqual(issue('sort', 'unknown_column'));
    expect(await refused({ cursor: 'x' })).toEqual(issue('cursor', 'invalid_cursor'));
    // A place at no value in a column that has one: only a changed cursor names it.
    await insert([{ id: uuid(1) }, { id: uuid(2) }]);
    for (const column of ['n_text', 'n_choice', 'n_money']) {
      const first = await ask(as(all), { ...sort(column), limit: 1 });
      const { q } = decoded(first.nextCursor as string);
      const cursor = encodeCursor(q, { k: [null], id: uuid(1) });
      expect(await refused({ ...sort(column), limit: 1, cursor }), column).toEqual(
        issue('cursor', 'invalid_cursor'),
      );
    }
  });
});

// ---------- what a person may not see ----------

describe('a hidden column', () => {
  const secret = defineView({
    ...base,
    name: 'secret',
    columns: { ...labelColumn, note: col('text', both), nick: col('text', {}) },
    title: 'label',
    defaultSort: { column: 'note', dir: 'desc' },
  });
  const columns = { label, note: { sql: sql`t.note` } };
  let given: Row[] = [];
  const view = sqlView(secret, {
    from,
    id,
    columns,
    hidden: ({ user }) => (user.id === ME ? ['note', 'nick'] : []),
    finish: async (_, rows) => {
      given = rows.map((row) => row.values);
      return new Map(rows.map((row) => [row.id, { nick: 'told' }]));
    },
  });

  it('is not read, stands in hidden, and its sort is not applied by default', async () => {
    await insert([
      { id: uuid(1), note: 'a' },
      { id: uuid(2), note: 'c' },
      { id: uuid(3), note: 'b' },
    ]);
    const first = await ask(as(view), { limit: 2 });
    expect(first.hidden).toEqual(['note', 'nick']);
    expect(first.rows).toEqual([
      { id: uuid(1), values: { label: 'x' } },
      { id: uuid(2), values: { label: 'x' } },
    ]);
    expect(given).toEqual([{ label: 'x' }, { label: 'x' }]);
    expect(statements[0]?.text).not.toContain('note');
    expect(decoded(first.nextCursor as string)).toEqual({
      v: 1,
      q: expect.any(String),
      k: [],
      id: uuid(2),
    });
    const second = await ask(as(view), { limit: 2, cursor: first.nextCursor });
    expect(idsOf(second)).toEqual([uuid(3)]);

    const refused = [{ path: 'sort', code: 'unknown_column' }];
    const sort = [{ column: 'note', dir: 'asc' }];
    expect(await refusalOf(ask(as(view), { sort }))).toEqual(refused);
    expect(await refusalOf(ask(as(view), { filter: eq('note', 'a') }))).toEqual([
      { path: 'filter', code: 'unknown_column' },
    ]);
    expect(statements).toEqual([]);
    // Another person sees the column, and the order is by it.
    const kept = keeping(table.readAs(TENANT));
    const seen = await callView(view, { read: kept.read, userId: uuid(9) });
    expect(idsOf(seen)).toEqual([uuid(2), uuid(3), uuid(1)]);
    expect(seen.rows[0]?.values).toEqual({ label: 'x', note: 'c', nick: 'told' });
  });

  it('that the view does not have is an error, not a column that is shown', async () => {
    const wrong = sqlView(labels, {
      from,
      id,
      columns: { label },
      hidden: () => ['lable' as never],
    });
    await expect(ask(as(wrong))).rejects.toThrow(/hidden names lable/);
  });
});

// ---------- finish and can ----------

const extra = defineView({
  ...base,
  name: 'extra',
  columns: { ...labelColumn, more: col('text', {}) },
  title: 'label',
});
const remove = defineOperation({
  module: 'demo',
  name: 'remove',
  procedure: 'demo.remove',
  labelKey: 'demo:operations.remove',
  args: { id: { field: f.text(), labelKey: 'demo:params.any' } },
  row: { idArg: 'id' },
  refresh: ['demo.extra'],
  doneKey: 'demo:operations.done',
});
const parts = [defineModuleParts('demo', { views: [extra], operations: [remove] })];

describe('what is added to a page', () => {
  it('finish reads by the ids of the page, in its transaction', async () => {
    await insert([1, 2, 3].map((n) => ({ id: uuid(n), note: `note ${n}` })));
    const view = sqlView(extra, {
      from,
      id,
      columns: { label },
      finish: async (tx, rows) => {
        const found = await tx.query<{ id: string; note: string }>(
          'select id::text, note from demo_things where tenant_id = $1::uuid and id = any($2::uuid[])',
          [tx.tenantId, rows.map((row) => row.id)],
        );
        return new Map(found.slice(0, 1).map((row) => [row.id, { more: row.note }]));
      },
    });
    const { rows } = await ask(as(view), { limit: 2 });
    expect(rows).toEqual([
      { id: uuid(1), values: { label: 'x', more: 'note 1' } },
      { id: uuid(2), values: { label: 'x', more: null } },
    ]);
    // Not the row that is read to know of the next page.
    expect(statements[1]?.params[1]).toEqual([uuid(1), uuid(2)]);
    // Nothing is asked for a page without rows.
    await ask(as(view), { filter: eq('label', 'nobody') });
    expect(statements).toHaveLength(1);
  });

  it('is filtered by where a lookup says how, and means the same in every form', async () => {
    const told = defineView({
      ...base,
      name: 'told',
      columns: { ...labelColumn, state: col('choice', { filter: true, options }) },
      title: 'label',
    });
    // The state of a row stands in the row of its owner; what is noted `off` counts for no filter.
    const states = new Map([1, 2, 3, 4].map((n) => [uuid(n), { state: 'open' }]));
    const view = sqlView(told, {
      from,
      id,
      tenantId: sql`t.tenant_id`,
      columns: { label },
      lookups: {
        state: {
          value: sql`s.x_choice`,
          from: sql`demo_things s`,
          where: sql`s.tenant_id = t.tenant_id and s.id = t.owner and s.note is distinct from 'off'`,
        },
      },
      finish: async () => states,
    });
    await insert([
      { id: uuid(1), owner: uuid(1), x_choice: 'open' },
      { id: uuid(2), owner: uuid(2), x_choice: 'done' },
      { id: uuid(3), owner: uuid(3), x_choice: 'open', note: 'off' },
      { id: uuid(4) },
      { id: uuid(5), owner: uuid(5), x_choice: 'open', tenant_id: OTHER },
    ]);
    const state = { field: 'state' };
    const open = { op: 'eq', left: state, right: { value: 'open' } };
    const cases: [unknown, number[], RegExp][] = [
      [open, [1], /and exists \(select 1 from demo_things s where .* and \(\(s\.x_choice\) = \$2/],
      [{ op: 'eq', left: { value: 'open' }, right: state }, [1], /and exists \(/],
      [
        { op: 'in', left: state, right: [{ value: 'open' }, { value: 'done' }] },
        [1, 2],
        /and exists \(/,
      ],
      [{ op: 'and', args: [open, eq('label', 'x').root] }, [1], /and exists \(/],
      // These hold for a row without a state too, so the value itself is asked for.
      [{ op: 'empty', arg: state }, [3, 4], /\(select \(s\.x_choice\) from/],
      [{ op: 'ne', left: state, right: { value: 'open' } }, [2, 3, 4], /\(select \(s\./],
      [{ op: 'not', arg: open }, [2, 3, 4], /\(select \(s\./],
      [{ op: 'or', args: [open, eq('label', 'y').root] }, [1], /\(select \(s\./],
      [{ op: 'eq', left: state, right: state }, [1, 2], /\(select \(s\./],
      // A constant that is in the list by itself: true for every row, whatever its state.
      [
        { op: 'in', left: { value: 'open' }, right: [state, { value: 'open' }] },
        [1, 2, 3, 4],
        /\(select \(s\./,
      ],
      [{ op: 'in', left: { value: 'open' }, right: [state] }, [1], /and exists \(/],
    ];
    for (const [root, expected, form] of cases) {
      const what = JSON.stringify(root);
      const answer = await ask(as(view), { filter: { v: 1, root } });
      expect(idsOf(answer), what).toEqual(expected.map(uuid));
      expect(statements[0]?.text, what).toMatch(form);
    }
  });

  it('finish gives its own columns and no other', async () => {
    await insert([{ id: uuid(1) }]);
    for (const name of ['label', 'ghost']) {
      const view = sqlView(extra, {
        from,
        id,
        columns: { label },
        finish: async () => new Map([[uuid(1), { [name]: 'y' }]]),
      });
      await expect(ask(as(view)), name).rejects.toThrow(`finish may not give "${name}"`);
    }
  });

  it('can names the operations possible on a row now', async () => {
    await insert([
      { id: uuid(1), label: 'mine' },
      { id: uuid(2), label: 'theirs' },
    ]);
    const view = sqlView(
      extra,
      {
        from,
        id,
        columns: { label },
        finish: async () => new Map([[uuid(1), { more: 'yes' }]]),
        can: { 'demo.remove': ({ user }, row) => user.id === ME && row.values.more === 'yes' },
      },
      parts,
    );
    const { rows } = await ask(as(view));
    expect(rows.map((row) => row.can)).toEqual([['demo.remove'], []]);
    expect((await ask(as(all))).rows[0]).not.toHaveProperty('can');
  });
});

// ---------- what is wrong in the code ----------

describe('a fault in the code of a view ends the start of the server', () => {
  const finish = async () => new Map();
  const two = (marks: Partial<ViewColumn>, type: FieldTypeKey = 'text') =>
    defineView({
      ...base,
      name: 'two',
      columns: { ...labelColumn, more: col(type, marks) },
      title: 'label',
    });

  it('a name in can that is no operation of the module', () => {
    const can = (name: string) => () =>
      sqlView(extra, { from, id, columns: { label }, finish, can: { [name]: () => true } }, parts);
    expect(can('demo.remove')).not.toThrow();
    for (const name of ['remove', 'demo.extra', 'demo.gone', 'other.remove', 'members.remove']) {
      expect(can(name), name).toThrow(`"${name}" in can is no operation of demo`);
    }
  });

  it('a column of finish that may be sorted or filtered by', () => {
    const made = (marks: Partial<ViewColumn>) => () =>
      sqlView(two(marks), { from, id, columns: { label }, finish });
    expect(made({})).not.toThrow();
    expect(made({ sort: true })).toThrow(/"more" is added by finish/);
    expect(made({ filter: true })).toThrow(/"more" is added by finish/);
  });

  it('a lookup of anything but a column of finish that may be filtered by', () => {
    const lookup = { value: sql`t.note`, from: sql`demo_things s`, where: sql`s.id = t.id` };
    const made =
      (marks: Partial<ViewColumn>, name = 'more', type: FieldTypeKey = 'text') =>
      () =>
        sqlView(two(marks, type), {
          from,
          id,
          columns: { label },
          finish,
          lookups: { [name]: lookup },
        });
    expect(made({ filter: true })).not.toThrow();
    expect(made({})).toThrow(/"more" has a lookup, but/);
    expect(made(both)).toThrow(/"more" is added by finish/);
    for (const name of ['label', 'ghost', 'constructor']) {
      expect(made({ filter: true }, name), name).toThrow(`"${name}" has a lookup, but`);
    }
    expect(made({ filter: true }, 'more', 'money')).toThrow(/is money: no lookup/);
  });

  it('columns without SQL, without their type, of no spec', () => {
    const more = { sql: sql`t.note` };
    const made =
      (columns: object, spec = two({})) =>
      () =>
        sqlView(spec, { from, id, columns: columns as never });
    expect(made({ label })).toThrow(/"more" has no SQL/);
    expect(made({ label, more, ghost: more })).toThrow(/"ghost" is not in the spec/);
    expect(made({ label, more }, two({}, 'money'))).toThrow(/needs its currency/);
    expect(made({ label, more: { ...more, currency: more.sql } })).toThrow(/is no money/);
    const money = { ...more, currency: more.sql, order: more.sql };
    expect(made({ label, more: money }, two({}, 'money'))).toThrow(/the order of its type/);
    expect(made({ label, more }, two({ sort: true }, 'user'))).toThrow(/has no order/);
    const one = defineView({
      ...base,
      name: 'one',
      kind: 'one',
      columns: labelColumn,
      title: 'label',
    });
    expect(made({ label }, one as never)).toThrow(/no list of rows/);
  });

  it('a string where SQL written in code belongs', () => {
    const text = 't.label' as never;
    expect(() => sql`lower(${text})`).toThrow(TypeError);
    expect(() => sql('t.label' as never)).toThrow(TypeError);
    expect(() => sqlView(labels, { from: text, id, columns: { label } })).toThrow(TypeError);
    expect(() => sqlView(labels, { from, id: text, columns: { label } })).toThrow(TypeError);
    expect(() => sqlView(labels, { from, id, columns: { label: { sql: text } } })).toThrow(
      TypeError,
    );
  });
});

// ---------- the plan of audit.entries ----------

interface PlanNode {
  'Node Type': string;
  Plans?: PlanNode[];
  Alias?: string;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  Filter?: string;
  'Actual Rows': number;
  'Actual Loops': number;
}

/**
 * The rows go into a database of this file. In the shared one the planner of every other test sees
 * them, and once they are deleted the pages they stood in, until autovacuum comes by: with those in
 * eight parts of the log, packages/db/test/logs/quiet.test.ts got another plan and failed.
 */
const scratch = scratchDatabases('erp_viewplan_');
// Registered after the drop of `scratchDatabases`, so it runs before it.
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
});

describe('the plan of audit.entries over 100,000 rows of a tenant', () => {
  const ROWS = 100_000;
  const LIMIT = 25;
  const handler = (views.audit.entries as never as { '~orpc': { handler: unknown } })['~orpc']
    .handler as ViewHandler<typeof auditEntries>;
  let tenantId: string;
  let userId: string;
  /** The newest row, a year from now: only this month and the coming ones have parts of their own. */
  const newest = (() => {
    const today = new Date();
    return Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth(), 20);
  })();
  /** The parts that hold rows of the tenant, and the indexes that are `audit_log_v2_at_idx` there. */
  let filled: Set<string>;
  let atIndexes: Set<string>;

  beforeAll(async () => {
    const db = await scratch.createMigrated();
    for (const [name, url] of Object.entries(db.env)) vi.stubEnv(name, url);
    const tenant = await createTestTenant();
    tenantId = tenant.tenantId;
    userId = newId();
    // One row every three minutes: seven months, each id made at its time. Every seventh is one a
    // tenant's reader does not get.
    await withConn('migrator', tenant.target, async (c) => {
      const [at] = await c.query<{ name: string }>('select current_database()::text as name');
      expect(at?.name).toBe(db.name);
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const size = 20_000;
      for (let start = 0; start < ROWS; start += size) {
        const times = Array.from({ length: size }, (_, i) => newest - (start + i) * 180_000);
        await c.query(
          `insert into tenant.audit_log_v2 (tenant_id, id, at, actor_user_id, action, object_kind,
             object_id, detail)
           select $1::uuid, x.id, x.at, $4::uuid,
                  case when x.n % 7 = 0 then 'personal.changed' else 'plan.' || x.n % 5 end,
                  'thing', x.n::text, '{"changes":{}}'::jsonb
             from unnest($2::uuid[], $3::timestamptz[]) with ordinality x(id, at, n)`,
          [
            tenantId,
            times.map((ms) => `${uuid7Floor(ms).slice(0, 14)}${newId().slice(14)}`),
            times.map((ms) => new Date(ms).toISOString()),
            userId,
          ],
        );
      }
      await c.query('commit');
      // So that the planner knows of the rows; only the owner may.
      await c.query('analyze tenant.audit_log_v2');
      const indexes = await c.query<{ name: string }>(
        `select inhrelid::regclass::text as name from pg_inherits
          where inhparent = 'tenant.audit_log_v2_at_idx'::regclass`,
      );
      atIndexes = new Set(indexes.map(({ name }) => name.replace(/^.*\./, '')));
      expect(atIndexes.size).toBeGreaterThan(1);
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const parts = await c.query<{ name: string }>(
        `select relname::text as name from pg_class where oid in
           (select distinct tableoid from tenant.audit_log_v2 where tenant_id = $1::uuid)`,
        [tenantId],
      );
      await c.query('commit');
      filled = new Set(parts.map(({ name }) => name));
      expect(filled.size).toBeGreaterThan(5);
    });
  }, SCRATCH_TIMEOUT_MS);

  const entries = async (input: Input) => {
    const kept = keeping((fn) => getTenantDb(tenantId).read(fn));
    const answer = await callView(handler, {
      read: kept.read,
      userId,
      input: { params: { staffOnly: null }, limit: LIMIT, ...input },
    });
    return { answer, statement: kept.statements[0] as Statement };
  };

  /** The input of page `n`, by the cursor the page before it ends with. */
  async function pageOf(n: number, input: Input): Promise<Input> {
    if (n === 1) return input;
    const { answer } = await entries(input);
    const { q } = decoded(answer.nextCursor as string);
    const dir = (input.sort as { dir: string }[])[0]?.dir;
    const [row] = await getTenantDb(tenantId).read((tx) =>
      tx.query<{ id: string; at: string }>(
        `select id::text, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
           from tenant.audit_log_v2 where tenant_id = $1::uuid and action <> 'personal.changed'
          order by at ${dir}, id ${dir} offset $2 limit 1`,
        [tenantId, (n - 1) * LIMIT - 1],
      ),
    );
    return { ...input, cursor: encodeCursor(q, { k: [row?.at], id: row?.id as string }) };
  }

  /** What is wrong in the plan of a statement; `late`: it has a cursor. */
  async function faultsOf({ text, params }: Statement, late: boolean): Promise<string[]> {
    const [explained] = await getTenantDb(tenantId).read((tx) =>
      tx.query<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>(
        `explain (analyze, format json) ${text}`,
        params,
      ),
    );
    const root = explained?.['QUERY PLAN'][0].Plan as PlanNode;
    const faults: string[] = [];
    let served = 0;
    const visit = (node: PlanNode): void => {
      const { 'Node Type': type, 'Relation Name': relation, 'Index Name': index } = node;
      const rows = node['Actual Rows'] * node['Actual Loops'];
      if (/Sort/.test(type)) {
        for (const child of node.Plans ?? []) {
          const taken = child['Actual Rows'] * child['Actual Loops'];
          if (taken > LIMIT + 1) faults.push(`${type} takes ${taken} rows`);
        }
      }
      // The alias `v` is the log itself; `o` the old table, which has no index over the time and no
      // row of this tenant; `t` looks up by its key whether a row of the old one is in the new one.
      const ours = relation && filled.has(relation);
      if (relation && /^v(_\d+)?$/.test(node.Alias ?? '')) {
        // A part without a row of the tenant is empty or nearly so in this database: the planner
        // may read it whole, and there is nothing to sort.
        if (ours) {
          served += 1;
          const place = /ROW\(at, id\) [<>] ROW\(/;
          if (!index || !atIndexes.has(index)) faults.push(`${relation}: ${type} on ${index}`);
          if (late && !place.test(node['Index Cond'] ?? '')) faults.push(`${relation}: no place`);
          if (/\bat\b|ROW\(/.test(node.Filter ?? '')) faults.push(`${relation}: filters by time`);
          if (rows > LIMIT + 1) faults.push(`${relation}: reads ${rows} rows`);
        } else if (rows > 0) faults.push(`${relation}: ${rows} rows, and none was found there`);
      } else if (relation && rows > 0) faults.push(`${relation} (${node.Alias}): ${rows} rows`);
      for (const child of node.Plans ?? []) visit(child);
    };
    visit(root);
    if (served === 0) faults.push('no scan of the log');
    return faults;
  }

  it.each(['desc', 'asc'] as const)(
    '%s: the first and the 1,000th page',
    async (dir) => {
      const input = { sort: [{ column: 'at', dir }] };
      for (const n of [1, 1_000]) {
        const { answer, statement } = await entries(await pageOf(n, input));
        expect(answer.rows).toHaveLength(LIMIT);
        expect(answer.nextCursor).not.toBeNull();
        expect(await faultsOf(statement, n > 1), `page ${n}`).toEqual([]);
      }
    },
    60_000,
  );

  it('the default order is that of the index', async () => {
    const { statement } = await entries({});
    expect(statement.text).toMatch(/order by \(a\.at\) desc, \(a\.id\) desc limit/);
    expect(await faultsOf(statement, false)).toEqual([]);
  }, 60_000);

  it('a filter by time starts in the index at its time', async () => {
    const at = new Date(newest - (ROWS / 2) * 180_000).toISOString();
    const root = { op: 'lt', left: { field: 'at' }, right: { value: at } };
    const { answer, statement } = await entries({ filter: { v: 1, root } });
    expect(answer.rows).toHaveLength(LIMIT);
    expect(await faultsOf(statement, false)).toEqual([]);
  }, 60_000);

  it('the test sees a `nulls last` put back, and a place that is no row comparison', async () => {
    const input = await pageOf(1_000, { sort: [{ column: 'at', dir: 'desc' }] });
    const { statement } = await entries(input);
    const { text, params } = statement;
    const nulls = text.replace('(a.at) desc,', '(a.at) desc nulls last,');
    expect(nulls).not.toBe(text);
    expect(await faultsOf({ text: nulls, params }, true)).toContainEqual(
      expect.stringMatching(/Sort takes \d{4,} rows/),
    );
    const [, at, id] = /\((\$\d+::timestamptz), (\$\d+::uuid)\)/.exec(text) ?? [];
    const long = text.replace(
      /\(\(a\.at\), \(a\.id\)\) < \([^)]*\)/,
      `(a.at is null or a.at < ${at} or (a.at = ${at} and a.id < ${id}))`,
    );
    expect(long).not.toBe(text);
    expect(await faultsOf({ text: long, params }, true)).toContainEqual(
      expect.stringMatching(/no place/),
    );
  }, 60_000);
});
