// T17OS01: the guard of document lines with operational columns, `tenant_fn.document_line_guard_op`
// of `1700_purchasing_line_guard.sql` (docs/design/part-17.md 3.1, D5, D6), rule by rule as the two
// app roles and as the owner. The tables are this file's own, in a scratch database: the shared
// test databases hold no table that is not in the lists `tenant-tables.test.ts` and K1 read.
// T17OS02, below them: the four real tables of 1701 and 1702 on the shared test databases, their
// form and checks, what their guards refuse as the client role, and what a purge and a restore do.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { TYPED_TABLES } from '../../../records/src/model/index.ts';
import type { DbRole, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir } from '../../src/migrate.ts';
import {
  rtPurchaseOrder,
  rtPurchaseOrderLine,
  rtPurchaseReceipt,
  rtPurchaseReceiptLine,
} from '../../src/schema/tenant.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { inTenant, insertSql as rowSql } from '../contract/support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  closedPurchase,
  draftPurchase,
  LINES,
  lineRow,
  PURCHASE_TABLES,
  type PurchaseDocument,
  type PurchaseIds,
  type PurchaseTable,
  postPurchase,
} from './purchasing-support.ts';
import {
  columnsOf,
  DAY,
  documentWrite,
  lockPeriod,
  must,
  newEntity,
  OK,
  otherValue,
  put,
  putOutcome,
  outcome as say,
  setTenant,
} from './support.ts';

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

// The real tables of 1701 and 1702 (T17OS02).

const CHECK = '23514';
const UNIQUE = '23505';
const DOCUMENTS = ['rt_purchase_order', 'rt_purchase_receipt'] as const;
/** Every write changes them, so they are free where an operational column is. */
const BOOKKEEPING = ['version', 'updated_at', 'updated_by'];
const DATE = { rt_purchase_order: 'order_date', rt_purchase_receipt: 'receipt_date' } as const;
const DESCRIBED: Record<PurchaseTable, PgTable> = {
  rt_purchase_order: rtPurchaseOrder,
  rt_purchase_order_line: rtPurchaseOrderLine,
  rt_purchase_receipt: rtPurchaseReceipt,
  rt_purchase_receipt_line: rtPurchaseReceiptLine,
};
/** The operational columns the registry declares, each amount with its currency. */
const operationalOf = (table: PurchaseTable): string[] =>
  Object.entries(TYPED_TABLES.find((t) => t.table === table)?.columns ?? {}).flatMap(([name, c]) =>
    c.operational ? (c.kind === 'money' ? [name, `${name}_currency`] : [name]) : [],
  );
const factory = (table: PurchaseTable, tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row as JsonObject),
  ...over,
});
const setColumn = (table: string, column: string, value: string) =>
  `update tenant.${table} set "${column}" = ${value} where id = $1::uuid`;

/** The values each check of one column takes, and some it refuses. */
const VALUES: [table: PurchaseTable, column: string, good: unknown[], bad: unknown[]][] = [
  ...DOCUMENTS.map((t): (typeof VALUES)[number] => [
    t,
    'status',
    ['draft', 'posted', 'reversed'],
    ['', 'Draft', 'placed', 'cancelled'],
  ]),
  ['rt_purchase_order', 'currency', ['SEK', null], ['', 'sek', 'SE', 'SEKR', 'SEK\n', 'S3K']],
  ['rt_purchase_order', 'receipt_state', ['none', 'partial', 'full', null], ['', 'received']],
  ['rt_purchase_order', 'invoice_state', ['none', 'partial', 'full', null], ['', 'Full']],
  ...(['rt_purchase_order_line', 'rt_purchase_receipt_line'] as const).flatMap(
    (t): typeof VALUES => [
      [t, 'quantity', [0.000001, 999_999_999, null], [0, -1, 0.0000001, 'NaN']],
      [
        t,
        'unit',
        ['C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH', null],
        ['', 'c62', 'PCE'],
      ],
    ],
  ),
  ['rt_purchase_order_line', 'discount_percent', [0, 12.5, 100, null], [-0.0001, 100.0001]],
  ['rt_purchase_order_line', 'supply', ['goods', 'services'], ['', 'Goods', 'service']],
  ...PURCHASE_TABLES.map((t): (typeof VALUES)[number] => [t, 'version', [1], [0]]),
  ...PURCHASE_TABLES.map((t): (typeof VALUES)[number] => [t, 'extra', [{}, { a: 1 }], [[], 'x']]),
];
const checkOf = (table: string, column: string) =>
  ({ version: `${table}_version_min`, extra: `${table}_extra_object` })[column] ??
  `${table}_${column}_check`;

/** The name of the constraint that refuses the row, or `ok`. */
async function refusedBy(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params: values } = rowSql(table, row);
  await c.query('savepoint checked');
  try {
    await c.query(text, values);
    await c.query('release savepoint checked');
    return OK;
  } catch (e) {
    await c.query('rollback to savepoint checked');
    const { code, constraint_name: name } = e as { code?: string; constraint_name?: string };
    return code === CHECK || code === UNIQUE ? String(name) : String(code ?? e);
  }
}

/** The ways to move row `id` of a table to tenant `to`, each with the setting changed as it runs. */
function moves(
  table: PurchaseTable,
  from: string,
  to: string,
  id: string,
  draft: string,
): [name: string, sql: string, values: unknown[]][] {
  const move = `set_config('app.tenant_id', $2, true)`;
  const own = Object.values(LINES).find((l) => l.table === table)?.column;
  const text = own === undefined || table === 'rt_purchase_receipt_line' ? 'note' : 'description';
  // The row an upsert proposes is one its insert half lets pass: only the update half is judged.
  const upsert = `insert into tenant.${table} as t (tenant_id, id, type_id${own ? `, ${own}` : ''})
      values ('${from}', $1::uuid, gen_random_uuid()${own ? `, '${draft}'` : ''})
      on conflict (tenant_id, id) do update`;
  const update = `update tenant.${table} set tenant_id = $2::text::uuid`;
  return (
    [
      ['update', `${update}, ${text} = ${move} where id = $1::uuid`],
      ['update, in the condition', `${update} where id = $1::uuid and ${move} is not null`],
      ['upsert', `${upsert} set tenant_id = $2::text::uuid, ${text} = ${move}`],
      [
        'upsert, in the condition',
        `${upsert} set tenant_id = $2::text::uuid where ${move} is not null`,
      ],
      // Without the trick, as row security refuses it by itself.
      ['plain', `${update} where id = $1::uuid`],
    ] as const
  ).map(([name, sql]) => [name, sql, [id, to]]);
}

interface MoveWorld {
  a: string;
  b: string;
  /** Of A: a row of each table by what it is, and the draft its insert halves name. */
  rows: [what: string, table: PurchaseTable, id: string][];
  drafts: Record<PurchaseDocument, string>;
}
/**
 * Two tenants. B has what made the attack work: a draft with the id of each document of A. A is the
 * current tenant afterwards.
 */
async function moveWorld(c: SqlRunner): Promise<MoveWorld> {
  // The attacks "in the condition" find their row by the key only (tenant-move.test.ts).
  await c.query('set local enable_seqscan = off');
  const [a, b] = [newTenantId(), newTenantId()];
  await setTenant(c, a);
  const entity = await newEntity(c, a);
  const rows: MoveWorld['rows'] = [];
  const documents: [PurchaseDocument, string][] = [];
  const drafts = {} as MoveWorld['drafts'];
  for (const table of DOCUMENTS) {
    drafts[table] = await draftPurchase(c, table, a);
    const line = lineRow(table, a, drafts[table]);
    await put(c, LINES[table].table, line);
    rows.push([`a draft ${table}`, table, drafts[table]]);
    rows.push([`a line of a draft ${table}`, LINES[table].table, String(line.id)]);
    documents.push([table, drafts[table]]);
    for (const state of ['posted', 'reversed'] as const) {
      const closed = await closedPurchase(c, table, a, entity, state);
      rows.push([`a ${state} ${table}`, table, closed.document]);
      rows.push([`a line of a ${state} ${table}`, LINES[table].table, closed.line]);
      documents.push([table, closed.document]);
    }
  }
  await setTenant(c, b);
  for (const [table, id] of documents) await draftPurchase(c, table, b, { id });
  await setTenant(c, a);
  return { a, b, rows, drafts };
}
const draftFor = (w: MoveWorld, table: PurchaseTable) =>
  w.drafts[table.startsWith('rt_purchase_order') ? 'rt_purchase_order' : 'rt_purchase_receipt'];
/** Every row of the four tables of both tenants, as text; A is the current tenant afterwards. */
async function rowsOfBoth(c: SqlRunner, w: MoveWorld): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const tenant of [w.b, w.a]) {
    await setTenant(c, tenant);
    for (const table of PURCHASE_TABLES) {
      const [r] = await c.query<{ r: string }>(
        `select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]')::text as r from tenant.${table} t`,
      );
      out[`${tenant} ${table}`] = String(r?.r);
    }
  }
  return out;
}

for (const real of tenantDatabases()) {
  const as = (
    role: DbRole,
    fn: (c: SqlRunner, tenant: string, entity: string) => Promise<void>,
  ): Promise<void> => {
    const tenant = newTenantId();
    return inTenant(role, real.target, tenant, async (c) =>
      fn(c, tenant, await newEntity(c, tenant)),
    );
  };

  describe(`the purchasing tables (${real.id})`, () => {
    it('purchasing tables: the defaults, as a user writes them', () =>
      as('client', async (c, tenant) => {
        const base = { tenant_id: tenant, type_id: newId() };
        const both = { version: 1, extra: {} };
        const zero = { received_quantity: 0, invoiced_quantity: 0, cancelled_quantity: 0 };
        const want: Record<PurchaseTable, JsonObject> = {
          rt_purchase_order: { ...both, status: 'draft' },
          rt_purchase_order_line: { ...both, ...zero, supply: 'goods' },
          rt_purchase_receipt: { ...both, status: 'draft' },
          rt_purchase_receipt_line: both,
        };
        for (const table of DOCUMENTS) {
          const id = newId();
          await put(c, table, { ...base, id });
          const { table: lines, column } = LINES[table];
          await put(c, lines, { ...base, id: newId(), [column]: id });
          for (const name of [table, lines]) {
            const [row] = await c.query<{ r: JsonObject; fresh: boolean }>(
              `select jsonb_strip_nulls(to_jsonb(t) - $1::text[] - 'created_at' - 'updated_at') as r,
                      t.created_at = now() and t.updated_at = now() as fresh
                 from tenant.${name} t`,
              [['tenant_id', 'id', 'type_id', column]],
            );
            expect(row, name).toEqual({ r: want[name], fresh: true });
          }
        }
      }));

    // base-tables.test.ts compares the columns and the checks with the Drizzle description.
    it('purchasing tables: the system columns are those of rt_sample, the indexes those designed', () =>
      as('migrator', async (c) => {
        const layout = (table: string) =>
          c.query(
            `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                    a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as value
               from pg_attribute a
               left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
              where a.attrelid = to_regclass('tenant.' || $1::text) and a.attnum > 0
              order by a.attnum`,
            [table],
          );
        const live = 'WHERE (deleted_at IS NULL)';
        const common = {
          pkey: 'UNIQUE (tenant_id, id)',
          type_idx: `(tenant_id, type_id, id) ${live}`,
          owner_idx: `(tenant_id, type_id, owner_id) ${live}`,
        };
        const document = {
          ...common,
          number_key: 'UNIQUE (tenant_id, legal_entity_id, number) WHERE (number IS NOT NULL)',
          posted_idx: `(tenant_id, posted_at, id) WHERE (status <> 'draft'::text)`,
        };
        const want: Record<PurchaseTable, Record<string, string>> = {
          rt_purchase_order: {
            ...document,
            supplier_idx: `(tenant_id, supplier_id, order_date) ${live}`,
            open_idx: `(tenant_id, legal_entity_id, expected_date) WHERE ((status = 'posted'::text) AND (closed_at IS NULL) AND (deleted_at IS NULL))`,
          },
          rt_purchase_order_line: {
            ...common,
            parent_idx: `(tenant_id, order_id) ${live}`,
            open_idx: `(tenant_id, product_id, warehouse_id) WHERE ((open_quantity > (0)::numeric) AND (deleted_at IS NULL))`,
          },
          rt_purchase_receipt: { ...document, order_idx: `(tenant_id, order_id) ${live}` },
          rt_purchase_receipt_line: { ...common, parent_idx: `(tenant_id, receipt_id) ${live}` },
        };
        const sample = await layout('rt_sample');
        for (const table of PURCHASE_TABLES) {
          const columns = await layout(table);
          expect(columns.slice(0, 10), table).toEqual(sample.slice(0, 10));
          expect(columns.at(-1), table).toEqual(sample.at(-1));
          const rows = await c.query<{ name: string; def: string }>(
            `select indexname::text as name, indexdef as def from pg_indexes
              where schemaname = 'tenant' and tablename = $1`,
            [table],
          );
          const found = Object.fromEntries(
            rows.map(({ name, def }) => [
              name.slice(table.length + 1),
              def.replace(/^CREATE (UNIQUE )?INDEX .* USING btree /, '$1'),
            ]),
          );
          expect(found, table).toEqual(want[table]);
          const described = getTableConfig(DESCRIBED[table]).indexes.map((i) => i.config.name);
          expect([...described, `${table}_pkey`].sort()).toEqual(rows.map((r) => r.name).sort());
        }
      }));

    it('purchasing tables: the app roles read, add and change rows and nothing more', () =>
      as('migrator', async (c) => {
        const rows = await c.query<{ role: string; name: string; held: string[] }>(
          `select r.r as role, t.t as name, array(
                    select p from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                               'REFERENCES', 'TRIGGER']) p
                     where has_table_privilege(r.r, 'tenant.' || t.t, p)) as held
             from unnest(array['erp_client', 'erp_admin']) r(r), unnest($1::text[]) t(t)`,
          [[...PURCHASE_TABLES]],
        );
        expect(rows).toHaveLength(8);
        for (const { role, name, held } of rows) {
          expect(held, `${role} on ${name}`).toEqual(['SELECT', 'INSERT', 'UPDATE']);
        }
        const guards = await c.query<{ name: string; def: string }>(
          `select t.tgrelid::regclass::text as name, pg_get_triggerdef(t.oid) as def
             from pg_trigger t
            where t.tgrelid = any ($1::regclass[]) and not t.tgisinternal and t.tgenabled = 'O'`,
          [PURCHASE_TABLES.map((t) => `tenant.${t}`)],
        );
        expect(guards).toHaveLength(4);
        for (const { name, def } of guards) {
          expect(def, name).toMatch(/ BEFORE INSERT OR DELETE OR UPDATE ON .* FOR EACH ROW /);
        }
        const linked = await c.query(
          `select conname from pg_constraint
            where contype = 'f' and (conrelid = any ($1::regclass[]) or confrelid = any ($1::regclass[]))`,
          [PURCHASE_TABLES.map((t) => `tenant.${t}`)],
        );
        expect(linked).toEqual([]);
      }));

    it.each(VALUES)(
      'purchasing checks: %s.%s takes its values and refuses others',
      (table, column, good, bad) =>
        // As the owner, whom the guards let pass, so that the checks answer.
        as('migrator', async (c, tenant) => {
          const row = (v: unknown) => factory(table, tenant, { [column]: v as JsonObject[string] });
          for (const v of good) {
            expect(await refusedBy(c, table, row(v)), JSON.stringify(v)).toBe(OK);
          }
          for (const v of bad) {
            const got = await refusedBy(c, table, row(v));
            expect(got, JSON.stringify(v)).toBe(checkOf(table, column));
          }
        }),
    );

    it.each([
      ['rt_purchase_order', 'net_total'],
      ['rt_purchase_order_line', 'unit_price'],
      ['rt_purchase_order_line', 'net_amount'],
      ['rt_purchase_order_line', 'received_value_base'],
      ['rt_purchase_order_line', 'grni_cleared_base'],
      ['rt_purchase_receipt_line', 'stock_value'],
    ] as const)('purchasing checks: %s.%s has its amount and currency together', (table, amount) =>
      as('migrator', async (c, tenant) => {
        const got = (value: number | null, currency: string | null) =>
          refusedBy(
            c,
            table,
            factory(table, tenant, { [amount]: value, [`${amount}_currency`]: currency }),
          );
        const pair = `${table}_${amount}_pair`;
        expect(await got(100, 'SEK')).toBe(OK);
        expect(await got(null, null)).toBe(OK);
        expect(await got(100, null)).toBe(pair);
        expect(await got(null, 'SEK')).toBe(pair);
        for (const form of ['', 'sek', 'SEKR']) expect(await got(100, form), form).toBe(pair);
      }),
    );

    it('purchasing checks: every check is tried above, and only those of one column are named _check', () =>
      as('migrator', async (c) => {
        for (const table of PURCHASE_TABLES) {
          const columns = (await columnsOf(c, table)).map((x) => x.name);
          const amounts = columns.filter((x) => columns.includes(`${x}_currency`));
          const tried = VALUES.filter(([t]) => t === table).map(([, x]) => checkOf(table, x));
          const checks = await c.query<{ name: string }>(
            `select conname::text as name from pg_constraint
              where conrelid = to_regclass('tenant.' || $1::text) and contype = 'c'`,
            [table],
          );
          expect(checks.map((k) => k.name).sort(), table).toEqual(
            [...tried, ...amounts.map((x) => `${table}_${x}_pair`)].sort(),
          );
        }
      }));

    it.each(DOCUMENTS)('purchasing number: a number of %s is used once per company', (table) =>
      as('client', async (c, tenant, entity) => {
        const other = await newEntity(c, tenant);
        const draft = () => draftPurchase(c, table, tenant);
        expect(await postPurchase(c, table, await draft(), entity, 'N-1')).toBe(OK);
        expect(await postPurchase(c, table, await draft(), entity, 'N-1')).toBe(UNIQUE);
        expect(await postPurchase(c, table, await draft(), other, 'N-1')).toBe(OK);
        expect(await postPurchase(c, table, await draft(), entity, 'N-2')).toBe(OK);
        await documentWrite(c, true);
        const row = factory(table, tenant, { legal_entity_id: entity, number: 'N-1' });
        expect(await refusedBy(c, table, row)).toBe(`${table}_number_key`);
      }),
    );
  });

  describe(`the guards of the purchasing tables, as erp_client (${real.id})`, () => {
    /** The columns of the row that hold a value. */
    const filledOf = async (c: SqlRunner, table: string, id: string): Promise<Set<string>> => {
      const [row] = await c.query<{ r: JsonObject }>(
        `select to_jsonb(t) as r from tenant.${table} t where t.id = $1::uuid`,
        [id],
      );
      return new Set(Object.keys(row?.r ?? {}).filter((k) => row?.r[k] !== null));
    };
    const cases = DOCUMENTS.flatMap((document) =>
      (['posted', 'reversed'] as const).flatMap((state) =>
        [document, LINES[document].table].map((table) => ({ document, state, table })),
      ),
    );

    it.each(cases)(
      'purchasing guards: no column of $table of a $state $document changes, but the operational ones',
      ({ document, state, table }) =>
        as('client', async (c, tenant, entity) => {
          const closed = await closedPurchase(c, document, tenant, entity, state);
          const id = table === document ? closed.document : closed.line;
          const operational = operationalOf(table);
          const parent = table === document ? undefined : LINES[document].column;
          const columns = await columnsOf(c, table);
          const filled = await filledOf(c, table, id);
          // Every column but the deletion mark holds a value, so each is changed and emptied.
          expect(columns.filter((x) => !filled.has(x.name)).map((x) => x.name)).toEqual([
            'deleted_at',
          ]);
          const wrong: string[] = [];
          let attacked = 0;
          for (const on of [true, false]) {
            await documentWrite(c, on);
            for (const column of columns) {
              const { name } = column;
              if (operational.includes(name) || BOOKKEEPING.includes(name)) continue;
              const due = name === 'tenant_id' ? ROW_SECURITY : name === parent ? PARENT : POSTED;
              const values = filled.has(name) ? [otherValue(column), 'null'] : [otherValue(column)];
              for (const value of values) {
                const got = await say(c, setColumn(table, name, value), [id]);
                attacked += 1;
                if (got !== due)
                  wrong.push(`${name} = ${value}, setting ${on}: ${got}, not ${due}`);
              }
            }
          }
          expect(wrong).toEqual([]);
          const fixed = columns.length - operational.length - BOOKKEEPING.length;
          expect(attacked).toBe(2 * (2 * fixed - 1));
          expect(fixed).toBeGreaterThan(15);
        }),
    );

    it.each(DOCUMENTS)('purchasing guards: an operational column of a closed %s', (document) =>
      as('client', async (c, tenant, entity) => {
        const { document: id } = await closedPurchase(c, document, tenant, entity);
        const columns = (await columnsOf(c, document)).filter((x) =>
          operationalOf(document).includes(x.name),
        );
        expect(columns.length).toBeGreaterThan(2);
        for (const column of columns) {
          const text = setColumn(document, column.name, otherValue(column));
          expect(await say(c, text, [id]), column.name).toBe(SYSTEM);
        }
        await documentWrite(c, true);
        for (const { name, type } of columns.filter((x) => x.name !== 'status')) {
          const value = type === 'text' ? `'full'` : otherValue({ name, type });
          expect(await say(c, setColumn(document, name, value), [id]), name).toBe(OK);
        }
        expect(await say(c, setColumn(document, 'status', `'draft'`), [id])).toBe(
          'DOCUMENT_TRANSITION',
        );
        expect(await say(c, setColumn(document, 'status', `'reversed'`), [id])).toBe(OK);
        expect(await say(c, setColumn(document, 'status', `'posted'`), [id])).toBe(
          'DOCUMENT_TRANSITION',
        );
      }),
    );

    it("purchasing guards: an operational column of a placed order's line changes with the setting, of a cancelled one never", () =>
      as('client', async (c, tenant, entity) => {
        const table = 'rt_purchase_order_line';
        const operational = operationalOf(table);
        expect(operational).toHaveLength(8);
        const placed = await closedPurchase(c, 'rt_purchase_order', tenant, entity);
        const cancelled = await closedPurchase(c, 'rt_purchase_order', tenant, entity, 'reversed');
        const free = (await columnsOf(c, table)).filter((x) => operational.includes(x.name));
        expect(free).toHaveLength(8);
        for (const on of [false, true]) {
          await documentWrite(c, on);
          for (const column of free) {
            const value = column.type === 'text' ? `'USD'` : otherValue(column);
            const text = setColumn(table, column.name, value);
            const what = `${column.name}, setting ${on}`;
            expect(await say(c, text, [placed.line]), what).toBe(on ? OK : SYSTEM);
            expect(await say(c, text, [cancelled.line]), what).toBe(POSTED);
          }
          for (const name of BOOKKEEPING) {
            const value = { version: 'version + 1', updated_at: `now() + '1 s'` }[name] ?? 'id';
            const text = setColumn(table, name, value);
            expect(await say(c, text, [placed.line]), name).toBe(OK);
            expect(await say(c, text, [cancelled.line]), name).toBe(POSTED);
          }
          // Together with a column that is fixed, nothing changes.
          const both = `update tenant.${table} set received_quantity = 9, note = 'x' where id = $1::uuid`;
          expect(await say(c, both.replace('note', 'description'), [placed.line])).toBe(POSTED);
        }
      }));

    it('purchasing guards: no row is deleted and no line joins a closed document', () =>
      as('client', async (c, tenant, entity) => {
        const rows: [PurchaseTable, string][] = [];
        for (const document of DOCUMENTS) {
          rows.push([document, await draftPurchase(c, document, tenant)]);
          for (const state of ['posted', 'reversed'] as const) {
            const closed = await closedPurchase(c, document, tenant, entity, state);
            rows.push([document, closed.document], [LINES[document].table, closed.line]);
            for (const on of [false, true]) {
              await documentWrite(c, on);
              const line = lineRow(document, tenant, closed.document);
              expect(await putOutcome(c, LINES[document].table, line), state).toBe(POSTED);
            }
          }
        }
        for (const on of [false, true]) {
          await documentWrite(c, on);
          for (const [table, id] of rows) {
            const one = `delete from tenant.${table} where id = $1::uuid`;
            expect(await say(c, one, [id]), table).toBe(ROW_SECURITY);
          }
          for (const table of PURCHASE_TABLES) {
            expect(await say(c, `delete from tenant.${table}`), table).toBe(ROW_SECURITY);
            expect(await say(c, `truncate tenant.${table}`), table).toBe(ROW_SECURITY);
          }
        }
        for (const [table, id] of rows) {
          expect((await filledOf(c, table, id)).size, table).toBeGreaterThan(0);
        }
      }));

    it.each(DOCUMENTS)(
      'purchasing guards: no system column of a draft %s or its line',
      (document) =>
        as('client', async (c, tenant) => {
          const id = await draftPurchase(c, document, tenant);
          const line = lineRow(document, tenant, id);
          await put(c, LINES[document].table, line);
          for (const [table, row] of [
            [document, id],
            [LINES[document].table, line.id],
          ] as const) {
            const declared = TYPED_TABLES.find((t) => t.table === table)?.columns ?? {};
            const system = (await columnsOf(c, table)).filter(
              (x) =>
                declared[x.name.replace(/(?<=.)_currency$/, '')]?.system && x.name !== 'status',
            );
            expect(system.length, table).toBeGreaterThan(4);
            for (const column of system) {
              const text = setColumn(table, column.name, otherValue(column));
              expect(await say(c, text, [row]), `${table}.${column.name}`).toBe(SYSTEM);
            }
            // What a person fills changes without the setting.
            const free = table === 'rt_purchase_order_line' ? 'description' : 'note';
            expect(await say(c, setColumn(table, free, `'x'`), [row]), table).toBe(OK);
          }
        }),
    );

    it.each([
      ['rt_purchase_order', 'purchase_orders', 'purchases'],
      ['rt_purchase_receipt', 'purchases', 'purchase_orders'],
    ] as const)(
      'purchasing periods: %s is refused in a locked period of %s and of all, not of %s',
      (document, area, foreign) =>
        as('client', async (c, tenant, entity) => {
          const post = async (company: string, day: string) =>
            postPurchase(
              c,
              document,
              await draftPurchase(c, document, tenant, { [DATE[document]]: day }),
              company,
            );
          await lockPeriod(c, tenant, entity, DAY, foreign);
          expect(await post(entity, DAY)).toBe(OK);
          for (const closed of [area, 'all']) {
            const company = await newEntity(c, tenant);
            await lockPeriod(c, tenant, company, DAY, closed);
            expect(await post(company, DAY), closed).toBe('PERIOD_LOCKED');
            expect(await post(company, '2020-01-01'), closed).toBe('PERIOD_LOCKED');
            expect(await post(company, '2026-03-16'), closed).toBe(OK);
            // A lock of one company is no lock of another.
            expect(await post(entity, DAY), closed).toBe(OK);
          }
        }),
    );

    it('purchasing guards: a bad statement on a receipt line and on an order line has one answer', () =>
      as('client', async (c, tenant, entity) => {
        const answers = async (document: PurchaseDocument) => {
          const { table, column } = LINES[document];
          const system = document === 'rt_purchase_order' ? 'warehouse_id' : 'product_id';
          const text = document === 'rt_purchase_order' ? 'description' : 'note';
          const draft = await draftPurchase(c, document, tenant);
          const posted = await closedPurchase(c, document, tenant, entity);
          const reversed = await closedPurchase(c, document, tenant, entity, 'reversed');
          const own = lineRow(document, tenant, draft);
          await put(c, table, own);
          const add = (parent: string | null, over: JsonObject = {}) =>
            putOutcome(c, table, lineRow(document, tenant, parent, over));
          const change = (id: unknown, name: string, value: string) =>
            say(c, setColumn(table, name, value), [id]);
          const out: Record<string, string> = {};
          for (const on of [false, true]) {
            await documentWrite(c, on);
            const key = (what: string) => `${what}, setting ${on}`;
            out[key('added to an unknown one')] = await add(newId());
            out[key('added to none')] = await add(null);
            out[key('added to a posted one')] = await add(posted.document);
            out[key('added to a reversed one')] = await add(reversed.document);
            out[key('added with a system column')] = await add(draft, { [system]: newId() });
            out[key('added for another tenant')] = await add(draft, { tenant_id: newTenantId() });
            out[key('a text of a posted one')] = await change(posted.line, text, `'x'`);
            out[key('a text of a reversed one')] = await change(reversed.line, text, `'x'`);
            out[key('a fixed system column of a posted one')] = await change(
              posted.line,
              system,
              `'${newId()}'`,
            );
            out[key('a system column of a draft')] = await change(own.id, system, `'${newId()}'`);
            out[key('moved to an unknown one')] = await change(own.id, column, `'${newId()}'`);
            out[key('moved to none')] = await change(own.id, column, 'null');
            out[key('given to another tenant')] = await change(
              own.id,
              'tenant_id',
              `'${newTenantId()}'`,
            );
            out[key('deleted')] = await say(c, `delete from tenant.${table} where id = $1::uuid`, [
              own.id,
            ]);
          }
          await documentWrite(c, false);
          return out;
        };
        const order = await answers('rt_purchase_order');
        const both = (what: string, code: string) => ({
          [`${what}, setting false`]: code,
          [`${what}, setting true`]: code,
        });
        expect(order).toEqual({
          ...both('added to an unknown one', PARENT),
          ...both('added to none', PARENT),
          ...both('added to a posted one', POSTED),
          ...both('added to a reversed one', POSTED),
          'added with a system column, setting false': SYSTEM,
          'added with a system column, setting true': OK,
          ...both('added for another tenant', ROW_SECURITY),
          ...both('a text of a posted one', POSTED),
          ...both('a text of a reversed one', POSTED),
          ...both('a fixed system column of a posted one', POSTED),
          'a system column of a draft, setting false': SYSTEM,
          'a system column of a draft, setting true': OK,
          ...both('moved to an unknown one', PARENT),
          ...both('moved to none', PARENT),
          ...both('given to another tenant', ROW_SECURITY),
          ...both('deleted', ROW_SECURITY),
        });
        expect(await answers('rt_purchase_receipt')).toEqual(order);
      }));

    it.each(['client', 'admin'] as const)(
      'tenant move: as erp_%s no order, receipt or line of one goes to another tenant',
      (role) =>
        inTenant(role, real.target, null, async (c) => {
          const w = await moveWorld(c);
          const before = await rowsOfBoth(c, w);
          expect(w.rows).toHaveLength(12);
          for (const [what, table, id] of w.rows) {
            for (const on of [false, true]) {
              await documentWrite(c, on);
              for (const [name, sql, values] of moves(table, w.a, w.b, id, draftFor(w, table))) {
                const got = await say(c, sql, values);
                expect(got, `${what}, ${name}, setting ${on}`).toBe(ROW_SECURITY);
              }
            }
          }
          expect(await rowsOfBoth(c, w)).toEqual(before);
          // The same tenant written again is no move.
          await documentWrite(c, false);
          for (const [what, table, id] of w.rows.filter(([name]) => name.includes('draft'))) {
            const same = `update tenant.${table} set tenant_id = $2::uuid, version = version + 1 where id = $1::uuid`;
            expect(await say(c, same, [id, w.a]), what).toBe(OK);
          }
        }),
    );
  });

  describe(`a purge and a restore of purchase orders and receipts (${real.id})`, () => {
    interface Closed {
      tenant: string;
      order: Record<'posted' | 'reversed', PurchaseIds>;
      receipt: Record<'posted' | 'reversed', PurchaseIds>;
    }
    /**
     * A committed tenant with a placed and a cancelled order, a posted and a reversed receipt, their
     * lines, a draft of each and locks over all their dates; gone after `fn`.
     */
    const closed = async (fn: (w: Closed) => Promise<void>): Promise<void> => {
      const tenant = newTenantId();
      try {
        const made = await inTenant(
          'client',
          real.target,
          tenant,
          async (c) => {
            const entity = await newEntity(c, tenant);
            const make = (
              table: PurchaseDocument,
              state: 'posted' | 'reversed',
              over?: Parameters<typeof closedPurchase>[5],
            ) => closedPurchase(c, table, tenant, entity, state, over);
            const order = {
              posted: await make('rt_purchase_order', 'posted'),
              reversed: await make('rt_purchase_order', 'reversed'),
            };
            const against = {
              document: { order_id: order.posted.document },
              line: { order_line_id: order.posted.line },
            };
            const receipt = {
              posted: await make('rt_purchase_receipt', 'posted', against),
              reversed: await make('rt_purchase_receipt', 'reversed', against),
            };
            for (const table of DOCUMENTS) await draftPurchase(c, table, tenant);
            for (const area of ['purchase_orders', 'purchases', 'all']) {
              await lockPeriod(c, tenant, entity, '2026-12-31', area);
            }
            return { tenant, order, receipt };
          },
          true,
        );
        await fn(made);
      } finally {
        await purgeTenant(tenant);
      }
    };
    /** Every row of the tenant as the database writes it. */
    const rowsOf = (tenant: string): Promise<Record<string, string>> =>
      inTenant('migrator', real.target, tenant, async (c) => {
        const out: Record<string, string> = {};
        for (const table of PURCHASE_TABLES) {
          const [r] = await c.query<{ rows: string }>(
            `select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]')::text as rows
               from tenant.${table} t`,
          );
          out[table] = String(r?.rows);
        }
        return out;
      });
    /** Stages the rows and swaps them in, the tables named in this order, as a restore does. */
    const swap = (tenant: string, tables: readonly string[], rows: Record<string, string>) =>
      withConn('admin', real.target, async (c) => {
        const run = newId();
        for (const table of tables) {
          const columns = (await columnsOf(c, table)).map((x) => x.name);
          await c.query(
            `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3, 0, $4::text[], $5::jsonb)`,
            [tenant, run, table, columns, rows[table]],
          );
        }
        const [r] = await c.query<{ r: JsonObject }>(
          `select tenant_fn.restore_swap($1::uuid, $2::uuid, $3::text[], '{}'::jsonb) as r`,
          [tenant, run, tables],
        );
        return r?.r;
      });
    /** Damages the live rows as only the owner can: changed, gone and new ones. */
    const damage = (w: Closed) =>
      inTenant(
        'migrator',
        real.target,
        w.tenant,
        async (c) => {
          await must(c, `update tenant.rt_purchase_order set note = 'damaged', status = 'draft'`);
          await must(c, 'delete from tenant.rt_purchase_order where id = $1::uuid', [
            w.order.reversed.document,
          ]);
          await must(c, 'delete from tenant.rt_purchase_order_line');
          await must(c, 'update tenant.rt_purchase_receipt_line set stock_value = 1');
          await must(c, 'delete from tenant.rt_purchase_receipt where id = $1::uuid', [
            w.receipt.posted.document,
          ]);
          await put(c, 'rt_purchase_receipt', factory('rt_purchase_receipt', w.tenant));
        },
        true,
      );
    const orders = (tables: readonly PurchaseTable[]): PurchaseTable[][] =>
      tables.length < 2
        ? [[...tables]]
        : tables.flatMap((t) => orders(tables.filter((x) => x !== t)).map((rest) => [t, ...rest]));

    it('purchasing restore: tenant_fn.purge_tenant empties a tenant with closed orders and receipts', () =>
      closed(async (w) => {
        const before = await rowsOf(w.tenant);
        expect(Object.values(before).filter((rows) => rows === '[]')).toEqual([]);
        await withConn('admin', real.target, (c) =>
          c.query('select tenant_fn.purge_tenant($1::uuid)', [w.tenant]),
        );
        const empty = Object.fromEntries(PURCHASE_TABLES.map((t) => [t, '[]']));
        expect(await rowsOf(w.tenant)).toEqual(empty);
        // Into the empty tenant, the lines before their documents.
        await swap(w.tenant, [...PURCHASE_TABLES].reverse(), before);
        expect(await rowsOf(w.tenant)).toEqual(before);
      }));

    it('purchasing restore: tenant_fn.restore_swap brings every row back, whatever the order of the tables', () =>
      closed(async (w) => {
        const before = await rowsOf(w.tenant);
        const every = orders(PURCHASE_TABLES);
        expect(every).toHaveLength(24);
        for (const tables of every) {
          await damage(w);
          expect(await rowsOf(w.tenant)).not.toEqual(before);
          expect(await swap(w.tenant, tables, before), tables.join()).toEqual({
            rt_purchase_order: { deleted: 2, inserted: 3 },
            rt_purchase_order_line: { deleted: 0, inserted: 2 },
            rt_purchase_receipt: { deleted: 3, inserted: 3 },
            rt_purchase_receipt_line: { deleted: 2, inserted: 2 },
          });
          expect(await rowsOf(w.tenant), tables.join()).toEqual(before);
        }
        // The guards hold on the rows that came back.
        await inTenant('client', real.target, w.tenant, async (c) => {
          await documentWrite(c, true);
          for (const [document, ids] of [
            ['rt_purchase_order', w.order],
            ['rt_purchase_receipt', w.receipt],
          ] as const) {
            for (const { document: id, line } of Object.values(ids)) {
              expect(await say(c, setColumn(document, 'note', `'x'`), [id])).toBe(POSTED);
              const lines = LINES[document].table;
              expect(await say(c, setColumn(lines, 'quantity', '7'), [line])).toBe(POSTED);
            }
          }
        });
      }));
  });
}

describe('the repair of 1700', () => {
  /** The rule that stands before every setting is read (1515 has the same). */
  const RULE = `  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then
    raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
  end if;
`;

  it('tenant move: without the rule of 1700 the same attacks take the lines of an order away', async () => {
    const file = join(defaultMigrationsDir, 'tenant', '1700_purchasing_line_guard.sql');
    const guard = readFileSync(file, 'utf8').replace(
      /^create function/m,
      'create or replace function',
    );
    expect(guard.split(RULE)).toHaveLength(2);
    await conns.migrator.unsafe(guard.replace(RULE, ''));
    // Not `begin` of the driver: that one fails when any statement in it was refused.
    const conn = await conns.client.reserve();
    // The driver would write the JSON text of a `jsonb` parameter as JSON once more.
    const text = (sql: string) => sql.replaceAll('$1::jsonb', '$1::text::jsonb');
    const c: SqlRunner = {
      query: async <R extends Record<string, unknown>>(
        sql: string,
        values: readonly unknown[] = [],
      ) => [...(await conn.unsafe(text(sql), params([...values])))] as unknown as R[],
    };
    try {
      const got: Record<string, string> = {};
      await c.query('begin');
      const w = await moveWorld(c);
      await documentWrite(c, true);
      for (const [what, table, id] of w.rows.filter(([, t]) => t === 'rt_purchase_order_line')) {
        for (const [name, sql, values] of moves(table, w.a, w.b, id, draftFor(w, table))) {
          await c.query('savepoint one');
          got[`${what}, ${name}`] = await say(c, sql, values);
          await c.query('rollback to savepoint one');
        }
      }
      const names = ['draft', 'posted', 'reversed'].flatMap((state) =>
        ['update', 'update, in the condition', 'upsert', 'upsert, in the condition', 'plain'].map(
          (name) => [
            `a line of a ${state} rt_purchase_order, ${name}`,
            name === 'plain' ? ROW_SECURITY : OK,
          ],
        ),
      );
      expect(got).toEqual(Object.fromEntries(names));
    } finally {
      await c.query('rollback');
      conn.release();
      await conns.migrator.unsafe(guard);
    }
  });
});
