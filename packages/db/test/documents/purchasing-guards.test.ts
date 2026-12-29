// T17OS01: the guard of document lines with operational columns, `tenant_fn.document_line_guard_op`
// of `1700_purchasing_line_guard.sql` (docs/design/part-17.md 3.1, D5, D6), rule by rule as the two
// app roles and as the owner. The tables are this file's own, in a scratch database: the shared
// test databases hold no table that is not in the lists `tenant-tables.test.ts` and K1 read.
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../src/id.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';

const scratch = scratchDatabases('erp_pguard_');

type Status = 'draft' | 'posted' | 'reversed';
/** `erp.document_write` in the transaction: not set at all, or set to this value. */
type Setting = 'absent' | 'off' | 'on';
type Row = Record<string, unknown>;

const DELETE = 'DOCUMENT_DELETE';
const PARENT = 'DOCUMENT_PARENT';
const POSTED = 'DOCUMENT_POSTED';
const SYSTEM = 'DOCUMENT_SYSTEM_COLUMN';
const ROW_SECURITY = '42501';

const SYSTEM_COLUMNS = `
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null default '00000000-0000-7000-8000-000000000001',
  owner_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  deleted_at timestamptz,`;
const STATUS = `status text not null default 'draft' check (status in ('draft', 'posted', 'reversed')),`;

// `open_quantity` is named as an operational column only, `received_quantity` in both lists.
const TABLES = `
  create table tenant.pg_order (${SYSTEM_COLUMNS} ${STATUS}
    primary key (tenant_id, id));
  select tenant_fn.protect('tenant.pg_order');
  create table tenant.pg_line (${SYSTEM_COLUMNS}
    order_id uuid,
    description text,
    quantity numeric(15,6) not null default 1,
    doubled numeric generated always as (quantity * 2) stored,
    line_number int,
    received_quantity numeric(15,6) not null default 0,
    open_quantity numeric(15,6),
    amount bigint,
    amount_currency text,
    share double precision default 0.1,
    ratio double precision default 0.1,
    primary key (tenant_id, id),
    check ((amount is null) = (amount_currency is null)));
  select tenant_fn.protect('tenant.pg_line');
  create trigger pg_line_guard before insert or update or delete on tenant.pg_line
    for each row execute function tenant_fn.document_line_guard_op(
      'pg_order', 'order_id', 'line_number,received_quantity,share', 'received_quantity,open_quantity');

  create table tenant."pg Order" (${SYSTEM_COLUMNS} ${STATUS}
    primary key (tenant_id, id));
  select tenant_fn.protect('tenant."pg Order"');
  create table tenant."pg Line" (${SYSTEM_COLUMNS}
    "Order ""id""" uuid,
    note text,
    "Held at" timestamptz not null default now(),
    day date not null default now(),
    share numeric(7,4) not null default 1.23456789,
    code char(4) not null default 'ab',
    data jsonb not null default '{"b": [1], "a": 2}',
    token uuid not null default gen_random_uuid(),
    "Done %s" numeric(15,6) not null default 0,
    primary key (tenant_id, id));
  select tenant_fn.protect('tenant."pg Line"');
  create trigger pg_line_guard before insert or update or delete on tenant."pg Line"
    for each row execute function tenant_fn.document_line_guard_op(
      'pg Order', 'Order "id"', 'Held at, day, share, code, data', 'Done %s');

  create table tenant.pg_random (${SYSTEM_COLUMNS}
    order_id uuid,
    token uuid not null default gen_random_uuid(),
    primary key (tenant_id, id));
  select tenant_fn.protect('tenant.pg_random');
  create trigger pg_line_guard before insert or update or delete on tenant.pg_random
    for each row execute function tenant_fn.document_line_guard_op('pg_order', 'order_id', 'token', '');

  create table tenant.pg_plain (${SYSTEM_COLUMNS}
    order_id uuid,
    note text,
    primary key (tenant_id, id));
  select tenant_fn.protect('tenant.pg_plain');`;

let db: ScratchDb;
let conns: Record<ScratchRole, postgres.Sql>;

beforeAll(async () => {
  db = await scratch.createMigrated();
  conns = {
    client: db.connect('client'),
    admin: db.connect('admin'),
    migrator: db.connect('migrator'),
  };
  await conns.migrator.unsafe(TABLES);
}, SCRATCH_TIMEOUT_MS);

interface Context {
  role: ScratchRole;
  tenant: string;
  setting?: Setting;
  conn?: postgres.Sql;
}

const params = (values: unknown[]) => values as postgres.ParameterOrJSON<never>[];

/** One transaction of a role in the context of a tenant. */
function inTx<T>(
  { role, tenant, setting = 'absent', conn = conns[role] }: Context,
  work: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return conn.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${tenant}, true)`;
    if (setting !== 'absent') await tx`select set_config('erp.document_write', ${setting}, true)`;
    return work(tx);
  }) as Promise<T>;
}

/** The rows a statement touched, or the refusal: the message of a raised one, else the SQLSTATE. */
async function outcome(work: Promise<{ count: number }>): Promise<number | string> {
  try {
    return (await work).count;
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    return code === undefined ? Promise.reject(e) : code === 'P0001' ? message : code;
  }
}

/** Runs one statement in its own transaction, committed when it is accepted. */
const attempt = (context: Context, sql: string, values: unknown[] = []) =>
  outcome(inTx(context, (tx) => tx.unsafe(sql, params(values))));

function insertSql(table: string, row: Row): [string, unknown[]] {
  const names = Object.keys(row).map((n) => `"${n.replaceAll('"', '""')}"`);
  return [
    `insert into tenant.${table} (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(row),
  ];
}
const insert = (context: Context, table: string, row: Row) =>
  attempt(context, ...insertSql(table, row));

const asOwner = (tenant: string): Context => ({ role: 'migrator', tenant });

/** An order in a status, made by the owner. */
async function order(tenant: string, status: Status = 'draft', table = 'pg_order') {
  const id = newId();
  expect(await insert(asOwner(tenant), table, { tenant_id: tenant, id, status })).toBe(1);
  return id;
}

/** A line of an order (of any status, or of none), made by the owner. */
async function line(tenant: string, orderId: string | null, row: Row = {}) {
  const id = newId();
  const values = { tenant_id: tenant, id, order_id: orderId, description: 'made', ...row };
  expect(await insert(asOwner(tenant), 'pg_line', values)).toBe(1);
  return id;
}

/** The row as the owner sees it. */
const stored = (tenant: string, id: string, table = 'pg_line') =>
  inTx(asOwner(tenant), async (tx) => {
    const [row] = await tx.unsafe(
      `select to_jsonb(t) as row from tenant.${table} t where id = $1`,
      [id],
    );
    return row?.row as Row | undefined;
  });

const SETTINGS: Setting[] = ['absent', 'off', 'on'];
const APP_ROLES: ScratchRole[] = ['client', 'admin'];
/** What a statement gives without the setting (absent and `off` alike) and with it. */
type Want = [without: number | string, withSetting: number | string];

describe('the function', () => {
  it('is a volatile trigger function of the owner, run with the rights of the caller, on a fixed path', async () => {
    const rows = await conns.migrator`
      select pg_get_userbyid(p.proowner)::text as owner, p.provolatile::text as volatility,
             p.prosecdef as definer, p.proconfig::text[] as config, l.lanname::text as language,
             p.prorettype::regtype::text as returns, p.pronargs::int as args
        from pg_proc p join pg_language l on l.oid = p.prolang
       where p.pronamespace = 'tenant_fn'::regnamespace and p.proname = 'document_line_guard_op'`;
    expect(rows.map((r) => ({ ...r }))).toEqual([
      {
        owner: 'erp_migrator',
        volatility: 'v',
        definer: false,
        config: ['search_path=pg_catalog, pg_temp', 'extra_float_digits=1'],
        language: 'plpgsql',
        returns: 'trigger',
        args: 0,
      },
    ]);
  });
});

describe.each(APP_ROLES)('as erp_%s', (role) => {
  const INSERTS: { what: string; row: Row; want: Record<Status, Want> }[] = [
    {
      what: 'user columns only',
      row: { description: 'x', quantity: '3', amount: 1050, amount_currency: 'EUR' },
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'the guarded columns written at their defaults',
      row: { line_number: null, received_quantity: '0.000000', open_quantity: null },
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a system column without a default',
      row: { line_number: 1 },
      want: { draft: [SYSTEM, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'an operational column with a default',
      row: { received_quantity: '0.000001' },
      want: { draft: [SYSTEM, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a column named as operational only, at zero where its default is null',
      row: { open_quantity: '0' },
      want: { draft: [SYSTEM, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
  ];
  const insertCases = INSERTS.flatMap(({ what, row, want }) =>
    (Object.keys(want) as Status[]).flatMap((status) =>
      SETTINGS.map((setting) => ({
        what,
        row,
        status,
        setting,
        want: want[status][setting === 'on' ? 1 : 0],
      })),
    ),
  );

  it.each(insertCases)(
    'insert of $what under a $status parent, setting $setting: $want',
    async ({ row, status, setting, want }) => {
      const tenant = newId();
      const id = newId();
      const values = { tenant_id: tenant, id, order_id: await order(tenant, status), ...row };
      expect(await insert({ role, tenant, setting }, 'pg_line', values)).toBe(want);
      expect((await stored(tenant, id)) !== undefined).toBe(want === 1);
    },
  );

  const UPDATES: { what: string; set: string; want: Record<Status, Want> }[] = [
    {
      what: 'a user column',
      set: `description = 'changed'`,
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a money pair',
      set: `amount = 1, amount_currency = 'USD'`,
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a user column to null',
      set: 'description = null',
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a column a generated one is computed from',
      set: 'quantity = 7',
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'the deletion mark',
      set: 'deleted_at = now()',
      want: { draft: [1, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a system column that is not operational',
      set: 'line_number = 9',
      want: { draft: [SYSTEM, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'an operational column',
      set: 'received_quantity = 2',
      want: { draft: [SYSTEM, 1], posted: [SYSTEM, 1], reversed: [POSTED, POSTED] },
    },
    {
      what: 'a column named as operational only, to null',
      set: 'open_quantity = null',
      want: { draft: [SYSTEM, 1], posted: [SYSTEM, 1], reversed: [POSTED, POSTED] },
    },
    {
      what: 'operational and bookkeeping columns',
      set: `received_quantity = 2, open_quantity = 3, version = version + 1, updated_at = now(),
            updated_by = id`,
      want: { draft: [SYSTEM, 1], posted: [SYSTEM, 1], reversed: [POSTED, POSTED] },
    },
    {
      what: 'an operational and a user column',
      set: `received_quantity = 2, description = 'changed'`,
      want: { draft: [SYSTEM, 1], posted: [POSTED, POSTED], reversed: [POSTED, POSTED] },
    },
    {
      what: 'bookkeeping columns only',
      set: 'version = version + 1, updated_at = now(), updated_by = id',
      want: { draft: [1, 1], posted: [1, 1], reversed: [POSTED, POSTED] },
    },
    {
      what: 'nothing (5 written over 5.000000)',
      set: 'open_quantity = 5, received_quantity = 0, description = description',
      want: { draft: [1, 1], posted: [1, 1], reversed: [1, 1] },
    },
  ];
  const updateCases = UPDATES.flatMap(({ what, set, want }) =>
    (Object.keys(want) as Status[]).flatMap((status) =>
      SETTINGS.map((setting) => ({
        what,
        set,
        status,
        setting,
        want: want[status][setting === 'on' ? 1 : 0],
      })),
    ),
  );

  it.each(updateCases)(
    'update of $what under a $status parent, setting $setting: $want',
    async ({ set, status, setting, want }) => {
      const tenant = newId();
      const id = await line(tenant, await order(tenant, status), { open_quantity: '5' });
      const before = await stored(tenant, id);
      expect(
        await attempt({ role, tenant, setting }, `update tenant.pg_line set ${set} where id = $1`, [
          id,
        ]),
      ).toBe(want);
      if (want !== 1) expect(await stored(tenant, id)).toEqual(before);
    },
  );

  it.each(SETTINGS)('delete is refused before the parent is read, setting %s', async (setting) => {
    const tenant = newId();
    const parents = [
      await order(tenant, 'draft'),
      await order(tenant, 'posted'),
      await order(tenant, 'reversed'),
      newId(),
      null,
    ];
    for (const parent of parents) {
      const id = await line(tenant, parent);
      const sql = 'delete from tenant.pg_line where id = $1';
      expect(await attempt({ role, tenant, setting }, sql, [id])).toBe(DELETE);
      expect(await stored(tenant, id)).toBeDefined();
    }
  });

  it.each(SETTINGS)('a parent that is not there is one refusal, setting %s', async (setting) => {
    const [tenant, other] = [newId(), newId()];
    const context: Context = { role, tenant, setting };
    const missing = [newId(), await order(other, 'draft'), await order(other, 'posted'), null];
    const draft = await order(tenant);
    for (const parent of missing) {
      const row = { tenant_id: tenant, id: newId(), order_id: parent };
      expect(await insert(context, 'pg_line', row)).toBe(PARENT);
      // The parent is looked at before the guarded columns.
      expect(await insert(context, 'pg_line', { ...row, line_number: 1 })).toBe(PARENT);
      // A line the owner left without its parent does not change either.
      const orphan = await line(tenant, parent);
      const sql = 'update tenant.pg_line set description = $2 where id = $1';
      expect(await attempt(context, sql, [orphan, 'x'])).toBe(PARENT);
      // A line of a draft does not move to it.
      const moved = await line(tenant, draft);
      const move = 'update tenant.pg_line set order_id = $2 where id = $1';
      expect(await attempt(context, move, [moved, parent])).toBe(PARENT);
      expect(await attempt(context, move, [orphan, draft])).toBe(PARENT);
    }
  });

  it.each(SETTINGS)('a line never moves to another parent, setting %s', async (setting) => {
    const tenant = newId();
    for (const from of ['draft', 'posted', 'reversed'] as const) {
      for (const to of ['draft', 'posted', 'reversed'] as const) {
        const id = await line(tenant, await order(tenant, from));
        const target = await order(tenant, to);
        const sql = 'update tenant.pg_line set order_id = $2 where id = $1';
        expect(await attempt({ role, tenant, setting }, sql, [id, target])).toBe(PARENT);
      }
    }
  });

  it('a soft-deleted parent is still a parent', async () => {
    const tenant = newId();
    const parent = await order(tenant);
    const sql = 'update tenant.pg_order set deleted_at = now() where id = $1';
    expect(await attempt(asOwner(tenant), sql, [parent])).toBe(1);
    const row = { tenant_id: tenant, id: newId(), order_id: parent };
    expect(await insert({ role, tenant }, 'pg_line', row)).toBe(1);
  });

  it.each(SETTINGS)('row security refuses a row of another tenant, setting %s', async (setting) => {
    const [tenant, other] = [newId(), newId()];
    const context: Context = { role, tenant, setting };
    for (const parent of [await order(tenant), await order(other, 'posted'), newId(), null]) {
      const row = { tenant_id: other, id: newId(), order_id: parent, line_number: 1 };
      expect(await insert(context, 'pg_line', row)).toBe(ROW_SECURITY);
    }
    for (const status of ['draft', 'posted', 'reversed'] as const) {
      const id = await line(tenant, await order(tenant, status));
      const give = 'update tenant.pg_line set tenant_id = $2 where id = $1';
      expect(await attempt(context, give, [id, other])).toBe(ROW_SECURITY);
      // The other tenant neither sees nor changes the line.
      for (const sql of [
        `update tenant.pg_line set description = 'x' where id = $1`,
        'delete from tenant.pg_line where id = $1',
      ]) {
        expect(await attempt({ role, tenant: other, setting }, sql, [id])).toBe(0);
      }
    }
  });

  // The attack that migration 1515 closed in the guards of posted documents (tenant-move.test.ts):
  // the statement changes the tenant as it runs, and the new tenant has an order with the same id.
  it.each(SETTINGS)('no statement moves a line to another tenant, setting %s', async (setting) => {
    const [tenant, other] = [newId(), newId()];
    const context: Context = { role, tenant, setting };
    const move = `set_config('app.tenant_id', $2, true)`;
    const draft = await order(tenant);
    const upsert = `insert into tenant.pg_line as t (tenant_id, id, order_id)
      values ('${tenant}', $1, '${draft}') on conflict (tenant_id, id) do update`;
    for (const status of ['draft', 'posted', 'reversed'] as const) {
      const parent = await order(tenant, status);
      const twin = { tenant_id: other, id: parent, status: 'draft' };
      expect(await insert(asOwner(other), 'pg_order', twin)).toBe(1);
      const id = await line(tenant, parent);
      const before = await stored(tenant, id);
      for (const sql of [
        `update tenant.pg_line set tenant_id = $2::text::uuid, description = ${move} where id = $1`,
        `${upsert} set tenant_id = $2::text::uuid, description = ${move}`,
        `${upsert} set tenant_id = $2::text::uuid where ${move} is not null`,
      ]) {
        expect(await attempt(context, sql, [id, other]), sql).toBe(ROW_SECURITY);
      }
      expect(await stored(tenant, id)).toEqual(before);
      expect(await stored(other, id)).toBeUndefined();
      // The same tenant written again is no move.
      const same = 'update tenant.pg_line set tenant_id = $2, version = version + 1 where id = $1';
      expect(await attempt(context, same, [id, tenant])).toBe(status === 'reversed' ? POSTED : 1);
    }
  });

  it('no session setting hides a change of a floating-point column', async () => {
    const tenant = newId();
    const near = 0.1000000000001;
    const few = (sql: string, values: unknown[], setting: Setting = 'absent') =>
      outcome(
        inTx({ role, tenant, setting }, async (tx) => {
          await tx.unsafe('set local extra_float_digits = -10');
          return tx.unsafe(sql, params(values));
        }),
      );
    const update = (column: string) => `update tenant.pg_line set ${column} = $2 where id = $1`;
    const parent = await order(tenant);
    const id = await line(tenant, parent);
    const row = { tenant_id: tenant, id: newId(), order_id: parent, share: near };
    expect(await few(...insertSql('pg_line', row))).toBe(SYSTEM);
    expect(await few(update('share'), [id, near])).toBe(SYSTEM);
    expect(await few(update('share'), [id, 0.1])).toBe(1);
    const post = `update tenant.pg_order set status = 'posted' where id = $1`;
    expect(await attempt(asOwner(tenant), post, [parent])).toBe(1);
    expect(await few(update('ratio'), [id, near], 'on')).toBe(POSTED);
    expect(await few(update('ratio'), [id, 0.1], 'on')).toBe(1);
  });

  it('a statement that touches several lines is refused as a whole', async () => {
    const tenant = newId();
    const context: Context = { role, tenant };
    const draft = await order(tenant);
    const posted = await order(tenant, 'posted');
    const ids = [await line(tenant, draft), await line(tenant, posted)];
    const sql = `update tenant.pg_line set description = 'x' where id = any ($1)`;
    expect(await attempt(context, sql, [ids])).toBe(POSTED);
    expect(await stored(tenant, ids[0] as string)).toMatchObject({ description: 'made' });
    const rows = `insert into tenant.pg_line (tenant_id, id, order_id)
      select $1, i, o from unnest($2::uuid[], $3::uuid[]) as t(i, o)`;
    const added = [newId(), newId()];
    expect(await attempt(context, rows, [tenant, added, [draft, posted]])).toBe(POSTED);
    expect(await stored(tenant, added[0] as string)).toBeUndefined();
    expect(await attempt(context, rows, [tenant, added, [draft, draft]])).toBe(2);
  });

  it('insert on conflict do update meets both the insert and the update rules', async () => {
    const tenant = newId();
    const draft = await order(tenant);
    const upsert = (id: string, parent: string, set: string, setting: Setting) =>
      attempt(
        { role, tenant, setting },
        `insert into tenant.pg_line (tenant_id, id, order_id) values ($1, $2, $3)
           on conflict (tenant_id, id) do update set ${set}`,
        [tenant, id, parent],
      );
    for (const status of ['posted', 'reversed'] as const) {
      const parent = await order(tenant, status);
      const id = await line(tenant, parent);
      for (const setting of SETTINGS) {
        // Named with its own parent, the insert is refused.
        expect(await upsert(id, parent, `description = 'x'`, setting)).toBe(POSTED);
        // Named with a draft parent, the insert passes and the update of the stored line is refused.
        expect(await upsert(id, draft, `description = 'x'`, setting)).toBe(POSTED);
        expect(await upsert(id, draft, 'order_id = excluded.order_id', setting)).toBe(PARENT);
      }
    }
    const own = await line(tenant, draft);
    expect(await upsert(own, draft, 'received_quantity = 4', 'absent')).toBe(SYSTEM);
    expect(await upsert(own, draft, `tenant_id = '${newId()}'`, 'on')).toBe(ROW_SECURITY);
    expect(await stored(tenant, own)).toMatchObject({ description: 'made', received_quantity: 0 });
    expect(await upsert(own, draft, `description = 'x'`, 'absent')).toBe(1);
  });

  it('reads names that need quoting and defaults that are expressions from the catalog', async () => {
    const tenant = newId();
    const parent = await order(tenant, 'draft', '"pg Order"');
    const add = (row: Row, setting?: Setting) => {
      const id = newId();
      const values = { tenant_id: tenant, id, 'Order "id"': parent, ...row };
      return insert({ role, tenant, setting }, '"pg Line"', values);
    };
    // Every guarded column at a default that PostgreSQL computed, rounded or padded.
    expect(await add({ note: 'x' })).toBe(1);
    expect(await add({ share: '1.2346', code: 'ab', data: { a: 2, b: [1] } })).toBe(1);
    // A column outside the lists is not looked at, whatever its default.
    expect(await add({ token: newId() })).toBe(1);
    for (const row of [
      { 'Held at': '2026-01-01T00:00:00Z' },
      { day: '2026-01-01' },
      { share: '1.2345' },
      { code: 'abc' },
      { data: {} },
      { 'Done %s': '1' },
    ]) {
      expect(await add(row), JSON.stringify(row)).toBe(SYSTEM);
      expect(await add(row, 'on'), JSON.stringify(row)).toBe(1);
    }
    // A default that differs at each call never matches: such a column needs the setting.
    const random = { tenant_id: tenant, order_id: await order(tenant) };
    expect(await insert({ role, tenant }, 'pg_random', { ...random, id: newId() })).toBe(SYSTEM);
    expect(
      await insert({ role, tenant, setting: 'on' }, 'pg_random', { ...random, id: newId() }),
    ).toBe(1);

    const id = newId();
    const values = { tenant_id: tenant, id, 'Order "id"': parent };
    expect(await insert({ role, tenant }, '"pg Line"', values)).toBe(1);
    const post = `update tenant."pg Order" set status = 'posted' where id = $1`;
    expect(await attempt(asOwner(tenant), post, [parent])).toBe(1);
    const update = (set: string, setting?: Setting) =>
      attempt({ role, tenant, setting }, `update tenant."pg Line" set ${set} where id = $1`, [id]);
    expect(await update('"Done %s" = 1')).toBe(SYSTEM);
    expect(await update('"Done %s" = 1', 'on')).toBe(1);
    expect(await update('"Held at" = now()', 'on')).toBe(POSTED);
  });

  it('the setting ends with the transaction that set it', async () => {
    const tenant = newId();
    const id = await line(tenant, await order(tenant, 'posted'));
    const sql = 'update tenant.pg_line set received_quantity = received_quantity + 1 where id = $1';
    const context: Context = { role, tenant };
    const written = inTx(context, async (tx) => {
      await tx.unsafe(`set local erp.document_write = 'on'`);
      return tx.unsafe(sql, params([id]));
    });
    expect(await outcome(written)).toBe(1);
    // The same connection, the next transaction.
    expect(await attempt(context, sql, [id])).toBe(SYSTEM);
    expect(await stored(tenant, id)).toMatchObject({ received_quantity: 1 });
  });

  it.each([
    ['a system column that is not there', `'pg_order', 'order_id', 'note,nope', ''`],
    ['an operational column that is not there', `'pg_order', 'order_id', 'note', 'nope'`],
    ['an empty name in a list', `'pg_order', 'order_id', 'note,,version', ''`],
    ['a null in a list', `'pg_order', 'order_id', 'note,null', ''`],
    ['a parent column that is not there', `'pg_order', 'nope', 'note', ''`],
    ['three arguments', `'pg_order', 'order_id', 'note'`],
  ])('an attachment that names %s refuses every insert and update', async (_what, argv) => {
    const tenant = newId();
    const parent = await order(tenant);
    const id = newId();
    const row = { tenant_id: tenant, id, order_id: parent };
    await conns.migrator.unsafe(`drop trigger if exists guard on tenant.pg_plain;
      create trigger guard before insert or update or delete on tenant.pg_plain
        for each row execute function tenant_fn.document_line_guard_op(${argv})`);
    expect(await insert(asOwner(tenant), 'pg_plain', row)).toBe(1);
    const context: Context = { role, tenant, setting: 'on' };
    const refusal = /^document_line_guard_op on tenant\.pg_plain: /;
    expect(await insert(context, 'pg_plain', { ...row, id: newId() })).toMatch(refusal);
    const sql = 'update tenant.pg_plain set version = 2 where id = $1';
    expect(await attempt(context, sql, [id])).toMatch(refusal);
    expect(await attempt(context, 'delete from tenant.pg_plain where id = $1', [id])).toBe(DELETE);
  });
});

describe('as the owner', () => {
  it('writes lines of placed, reversed and missing orders that the app roles may not write', async () => {
    const tenant = newId();
    const parents = [await order(tenant, 'posted'), await order(tenant, 'reversed'), newId(), null];
    for (const parent of parents) {
      const id = newId();
      const row = { tenant_id: tenant, id, order_id: parent, received_quantity: '3' };
      const statements: [string, unknown[]][] = [
        insertSql('pg_line', row),
        [`update tenant.pg_line set description = 'x', line_number = 2 where id = $1`, [id]],
        ['update tenant.pg_line set order_id = $2 where id = $1', [id, newId()]],
        ['delete from tenant.pg_line where id = $1', [id]],
      ];
      for (const [sql, values] of statements) {
        // The app roles first, on the row as it is before the owner's statement.
        for (const role of APP_ROLES) {
          for (const setting of SETTINGS) {
            expect(await attempt({ role, tenant, setting }, sql, values)).toMatch(/^DOCUMENT_/);
          }
        }
        expect(await attempt(asOwner(tenant), sql, values)).toBe(1);
      }
      expect(await stored(tenant, id)).toBeUndefined();
    }
  });

  it('is still held by row security', async () => {
    const [tenant, other] = [newId(), newId()];
    const row = { tenant_id: other, id: newId(), order_id: null };
    expect(await insert(asOwner(tenant), 'pg_line', row)).toBe(ROW_SECURITY);
  });

  it('restores and purges a tenant with placed and reversed orders', async () => {
    const tenant = newId();
    const run = newId();
    const orders = [await order(tenant, 'posted'), await order(tenant, 'reversed')];
    const lines = orders.map((parent, i) => ({
      tenant_id: tenant,
      id: newId(),
      order_id: parent,
      quantity: 5,
      line_number: i + 1,
      received_quantity: 2,
    }));
    const context: Context = { role: 'admin', tenant };
    // The lines come before their orders.
    const stages: [string, Row[]][] = [
      ['pg_line', lines],
      [
        'pg_order',
        [
          { tenant_id: tenant, id: orders[0], status: 'posted' },
          { tenant_id: tenant, id: orders[1], status: 'reversed' },
        ],
      ],
    ];
    await inTx(context, async (tx) => {
      for (const [table, rows] of stages) {
        // The columns that must have a value, as a copy of the table holds them.
        const shaped = rows.map((r) => ({
          type_id: newId(),
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          version: 1,
          ...r,
        }));
        await tx`select tenant_fn.restore_stage_put(${tenant}::uuid, ${run}::uuid, ${table}::text,
          0, ${Object.keys(shaped[0] as Row)}::text[], ${tx.json(shaped as never)}::jsonb)`;
      }
      const tables = stages.map(([table]) => table);
      await tx`select tenant_fn.restore_swap(${tenant}::uuid, ${run}::uuid, ${tables}::text[], '{}'::jsonb)`;
    });
    for (const l of lines) expect(await stored(tenant, l.id)).toMatchObject(l);
    await inTx(context, (tx) => tx`select tenant_fn.purge_tenant(${tenant}::uuid)`);
    for (const l of lines) expect(await stored(tenant, l.id)).toBeUndefined();
  });
});

describe('two connections', () => {
  const pidOf = async (conn: postgres.Sql) =>
    (await conn`select pg_backend_pid() as pid`)[0]?.pid as number;

  /** Resolves once the connection `waiting` waits for a lock that `holder` has. */
  async function blocked(waiting: number, holder: number) {
    await expect
      .poll(
        async () =>
          (await conns.admin`select pg_blocking_pids(${waiting}::int) as pids`)[0]
            ?.pids as number[],
        { timeout: 20_000, interval: 20 },
      )
      .toEqual([holder]);
  }

  /**
   * Runs `first` and leaves its transaction open until `second` waits for it, then commits.
   * Answers what each gave.
   */
  async function overlap(
    first: { context: Context; sql: string; values: unknown[] },
    second: { context: Context; sql: string; values: unknown[] },
  ) {
    const holder = await pidOf(conns[first.context.role]);
    const waiter = await pidOf(conns[second.context.role]);
    let late: Promise<number | string> | undefined;
    const early = await outcome(
      inTx(first.context, async (tx) => {
        const result = await tx.unsafe(first.sql, params(first.values));
        late = attempt(second.context, second.sql, second.values);
        await blocked(waiter, holder);
        return result;
      }),
    );
    return [early, await late];
  }

  const setStatus = (tenant: string, id: string, status: Status) => ({
    context: asOwner(tenant),
    sql: 'update tenant.pg_order set status = $2 where id = $1',
    values: [id, status],
  });

  it('a line write holds its parent, so a change of the status waits for it', async () => {
    const tenant = newId();
    const context: Context = { role: 'client', tenant };
    for (const op of ['insert', 'update'] as const) {
      const parent = await order(tenant);
      const id = op === 'update' ? await line(tenant, parent) : newId();
      const [sql, values] =
        op === 'insert'
          ? insertSql('pg_line', { tenant_id: tenant, id, order_id: parent, description: 'x' })
          : [`update tenant.pg_line set description = 'x' where id = $1`, [id]];
      const post = setStatus(tenant, parent, 'posted');
      expect(await overlap({ context, sql, values }, post)).toEqual([1, 1]);
      expect(await stored(tenant, id)).toMatchObject({ description: 'x' });
      expect(await stored(tenant, parent, 'pg_order')).toMatchObject({ status: 'posted' });
    }
  });

  it('a line write waits for a change of the status and then sees the new one', async () => {
    const tenant = newId();
    const write = (sql: string, values: unknown[], setting: Setting = 'absent') => ({
      context: { role: 'client', tenant, setting } as Context,
      sql,
      values,
    });

    const placed = await order(tenant);
    const added = insertSql('pg_line', { tenant_id: tenant, id: newId(), order_id: placed });
    expect(await overlap(setStatus(tenant, placed, 'posted'), write(...added))).toEqual([
      1,
      POSTED,
    ]);

    const next = await order(tenant);
    const id = await line(tenant, next);
    const describeIt = `update tenant.pg_line set description = 'x' where id = $1`;
    expect(await overlap(setStatus(tenant, next, 'posted'), write(describeIt, [id]))).toEqual([
      1,
      POSTED,
    ]);

    // Cancelled while a receipt waits: the counter does not move any more.
    const receive = 'update tenant.pg_line set received_quantity = 1 where id = $1';
    expect(await overlap(setStatus(tenant, next, 'reversed'), write(receive, [id], 'on'))).toEqual([
      1,
      POSTED,
    ]);
    expect(await stored(tenant, id)).toMatchObject({ description: 'made', received_quantity: 0 });

    // The new status may also be the one that lets the write through.
    const late = await order(tenant);
    const lateLine = await line(tenant, late, { line_number: 1 });
    expect(
      await overlap(setStatus(tenant, late, 'posted'), write(receive, [lateLine], 'on')),
    ).toEqual([1, 1]);
  });

  it('a move locks the old and the new parent in id order', async () => {
    const [waiter, holder] = [await pidOf(conns.client), await pidOf(conns.migrator)];
    // Moved up and moved down, while the order with the higher or the lower id is held.
    for (const up of [true, false]) {
      for (const held of ['high', 'low'] as const) {
        const tenant = newId();
        const [low, high] = [newId(), newId()].sort() as [string, string];
        // Written in the other order, so that the order of the table is not that of the ids.
        for (const id of [high, low]) {
          const row = { tenant_id: tenant, id, status: 'draft' };
          expect(await insert(asOwner(tenant), 'pg_order', row)).toBe(1);
        }
        const id = await line(tenant, up ? low : high);
        const move = 'update tenant.pg_line set order_id = $2 where id = $1';
        const [mine, other] = held === 'high' ? [high, low] : [low, high];
        let late: Promise<number | string> | undefined;
        const free = await inTx(asOwner(tenant), async (tx) => {
          await tx`update tenant.pg_order set version = 2 where id = ${mine}`;
          late = attempt({ role: 'client', tenant }, move, [id, up ? high : low]);
          await blocked(waiter, holder);
          return tx`select id from tenant.pg_order where id = ${other} for update skip locked`;
        });
        // The lower one is locked before the wait for the higher one, never the reverse.
        expect(free.length, `moved ${up ? 'up' : 'down'}, ${held} held`).toBe(
          held === 'high' ? 0 : 1,
        );
        expect(await late).toBe(PARENT);
      }
    }
  });

  it('two writers of lines of one order do not wait for each other', async () => {
    const tenant = newId();
    const parent = await order(tenant);
    const row = () => ({ tenant_id: tenant, id: newId(), order_id: parent });
    const both = await inTx({ role: 'client', tenant }, async (tx) => {
      const [sql, values] = insertSql('pg_line', row());
      const mine = await tx.unsafe(sql, params(values));
      return [mine.count, await insert({ role: 'admin', tenant }, 'pg_line', row())];
    });
    expect(both).toEqual([1, 1]);
  });
});
