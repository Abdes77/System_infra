// T11FS01: the batch deletion of part 11 (docs/design/part-11.md 2.10; docs/contracts/tenancy.md
// §1.7, §2.5) on the first tenant database, with this file's own tenants. `purge_order` lists
// every table of schema `tenant` once, no part, a table that holds a foreign key before the
// table it references; `purge_tenant_batch` refuses every name that is not such a table and every
// limit outside 1 to 10,000 before deleting anything, deletes at most the limit, answers the rows
// it deleted, and leaves `app.tenant_id` as the caller had it, after a call and after an error.
// The isolation cases (another tenant untouched, erp_client refused) are in
// packages/server/test/isolation/lifecycle.test.ts; every tenant database, in
// purge-all.slow.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { closeTenantToChanges, purgeOrder, purgeTenantBatch } from '../../src/purge.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '../../src/testing.ts';
import {
  fingerprint,
  plantEveryTable,
  rowCounts,
  type TenantTable,
  tenantForeignKeys,
  tenantTables,
} from './support.ts';

const DB = tenantDatabases()[0];
if (!DB) throw new Error('no tenant database is configured');
const TARGET = DB.target;
const BATCH = 'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n';
const CLOSE = 'select tenant_fn.close_tenant_writes($1::uuid)';
const SETTING = `select coalesce(current_setting('app.tenant_id', true), '') as value`;
const SET = `select set_config('app.tenant_id', $1, true)`;

/** The SQLSTATE and message a statement failed with, or `accepted`. */
async function refusal(c: SqlRunner, text: string, params: readonly unknown[]): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (error) {
    await c.query('rollback to savepoint attempt');
    const e = error as { code?: string; message?: string };
    return `${e.code} ${e.message}`;
  }
}

let a: TestTenant;
let b: TestTenant;
let tables: TenantTable[] = [];

beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
  tables = await tenantTables(TARGET);
  // Three rows of each table for A, so a limit of 2 leaves one; one row of each for B.
  await Promise.all([plantEveryTable(TARGET, a.tenantId, 3), plantEveryTable(TARGET, b.tenantId)]);
});

afterAll(async () => {
  for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
});

describe('tenant_fn.purge_order (design 2.10, tenancy §2.5)', () => {
  it('lists every table of schema tenant once, no part, a foreign-key holder before the table it references, otherwise by name', async () => {
    const order = await purgeOrder(DB.id);
    expect([...order].sort()).toEqual(tables.map((t) => t.name).sort());
    expect(new Set(order).size).toBe(order.length);
    const keys = await tenantForeignKeys(TARGET);
    // Today the portal's codes and sessions reference its users.
    expect(keys).toEqual(
      expect.arrayContaining([
        ['portal_codes', 'portal_users'],
        ['portal_sessions', 'portal_users'],
      ]),
    );
    for (const [holder, target] of keys) {
      expect(order.indexOf(holder), `${holder} before ${target}`).toBeLessThan(
        order.indexOf(target),
      );
    }
    // With no foreign key between them, tables follow by name (the byte order of `name`).
    const free = order.filter((t) => !keys.some(([h, r]) => h === t || r === t));
    expect(free).toEqual([...free].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    // The same list as the admin role reads it by SQL; no partition among them.
    const parts = await withConn('migrator', TARGET, (c) =>
      c.query<{ name: string }>(
        `select c.relname::text as name from pg_class c where c.relispartition`,
      ),
    );
    expect(order.filter((t) => parts.some((p) => p.name === t))).toEqual([]);
  });

  it('puts a holder before its target whatever their names, along a chain, and ignores a reference to the table itself', async () => {
    // Probe tables exist only inside the migrator's transaction, which is rolled back.
    const order = await withConn('migrator', TARGET, async (c) => {
      await c.query('begin');
      try {
        const cols = 'tenant_id uuid not null, id int not null, parent int';
        const key = 'primary key (tenant_id, id)';
        const ref = (t: string) =>
          `foreign key (tenant_id, parent) references tenant.${t} (tenant_id, id)`;
        await c.query(`create table tenant.t11f_probe_a (${cols}, ${key})`);
        await c.query(`create table tenant.t11f_probe_z (${cols}, ${key}, ${ref('t11f_probe_a')})`);
        await c.query(`create table tenant.t11f_probe_m (${cols}, ${key}, ${ref('t11f_probe_z')})`);
        await c.query(
          `create table tenant.t11f_probe_tree (${cols}, ${key}, ${ref('t11f_probe_tree')})`,
        );
        const rows = await c.query<{ name: string }>(
          'select t as name from tenant_fn.purge_order() t',
        );
        return rows.map((r) => r.name);
      } finally {
        await c.query('rollback');
      }
    });
    const at = (t: string) => order.indexOf(t);
    expect(at('t11f_probe_m')).toBeGreaterThanOrEqual(0);
    expect(at('t11f_probe_m')).toBeLessThan(at('t11f_probe_z'));
    expect(at('t11f_probe_z')).toBeLessThan(at('t11f_probe_a'));
    expect(at('t11f_probe_tree')).toBeGreaterThanOrEqual(0);
    expect(order.length).toBe(tables.length + 4);
  });
});

describe('tenant_fn.purge_tenant_batch (design 2.10, tenancy §2.5)', () => {
  it('refuses, as erp_admin, every name that is not a table of schema tenant with invalid_table, every limit outside 1 to 10,000 with invalid_limit, and deletes nothing', async () => {
    const before = await fingerprint(TARGET, a.tenantId, tables);
    expect(before.length).toBeGreaterThan(tables.length);
    const seen = await withConn('admin', TARGET, async (c) => {
      await c.query('begin');
      // Other relations of the database whose names a caller could know: a part of a dated
      // table, a sequence and an index of schema tenant.
      const [other] = await c.query<{ part: string; seq: string | null; idx: string }>(
        `select (select c.relname::text from pg_class c where c.relispartition
                  and c.relnamespace = 'tenant_time'::regnamespace limit 1) as part,
                (select c.relname::text from pg_class c where c.relkind = 'S'
                  and c.relnamespace = 'tenant'::regnamespace limit 1) as seq,
                (select c.relname::text from pg_class c where c.relkind in ('i', 'I')
                  and c.relnamespace = 'tenant'::regnamespace limit 1) as idx`,
      );
      const names = [
        'platform.tenants',
        'tenants',
        'pg_class',
        'pg_catalog.pg_class',
        '"records"',
        'tenant.records',
        'Records',
        'RECORDS',
        'a;b',
        'records; delete from tenant.files',
        'a.b',
        `rec'ords`,
        'records"',
        ' records',
        'records ',
        '',
        'restore_stage_missing',
        other?.part,
        other?.seq,
        other?.idx,
        null,
      ].filter((n) => n !== undefined);
      const tables: Record<string, string> = {};
      for (const name of names) {
        tables[String(name)] = await refusal(c, BATCH, [a.tenantId, name, 10]);
      }
      const limits: Record<string, string> = {};
      for (const limit of [0, -1, 10_001, 2_147_483_647, null]) {
        limits[String(limit)] = await refusal(c, BATCH, [a.tenantId, 'files', limit]);
      }
      const tenant = await refusal(c, BATCH, [null, 'files', 1]);
      await c.query('rollback');
      return { tables, limits, tenant };
    });
    for (const [name, outcome] of Object.entries(seen.tables)) {
      expect(outcome, name).toBe('P0001 invalid_table');
    }
    for (const [limit, outcome] of Object.entries(seen.limits)) {
      expect(outcome, `limit ${limit}`).toBe('P0001 invalid_limit');
    }
    expect(seen.tenant).toBe('P0001 invalid_argument');
    await expect(purgeTenantBatch(a.tenantId, 'tenant.files', 1)).rejects.toMatchObject({
      code: 'P0001',
      message: 'invalid_table',
    });
    await expect(purgeTenantBatch(a.tenantId, 'files', 0)).rejects.toMatchObject({
      message: 'invalid_limit',
    });
    expect(await fingerprint(TARGET, a.tenantId, tables)).toEqual(before);
  });

  it('refuses a malformed tenant id, table or limit before it reaches the database', async () => {
    await expect(purgeTenantBatch('nope', 'files', 1)).rejects.toBeInstanceOf(TypeError);
    await expect(purgeTenantBatch(a.tenantId, 1 as never, 1)).rejects.toBeInstanceOf(TypeError);
    await expect(purgeTenantBatch(a.tenantId, 'files', 1.5)).rejects.toBeInstanceOf(TypeError);
    await expect(purgeOrder('')).rejects.toBeInstanceOf(TypeError);
  });

  it('deletes at most the limit, answers the rows it deleted, empties the tenant through purge_order and leaves the other tenant as it was', async () => {
    const names = tables.map((t) => t.name);
    const theirs = await fingerprint(TARGET, b.tenantId, tables);
    const [files] = Object.values(await rowCounts(TARGET, a.tenantId, ['files']));
    expect(files).toBe(3);
    await closeTenantToChanges(a.tenantId);
    expect(await purgeTenantBatch(a.tenantId, 'files', 2)).toBe(2);
    expect(await rowCounts(TARGET, a.tenantId, ['files'])).toEqual({ files: 1 });
    // A partitioned table through its parent: one row at a time.
    expect(await purgeTenantBatch(a.tenantId, 'audit_log_v2', 1)).toBe(1);
    expect(await rowCounts(TARGET, a.tenantId, ['audit_log_v2'])).toEqual({ audit_log_v2: 2 });

    const before = await rowCounts(TARGET, a.tenantId, names);
    const deleted: Record<string, number> = {};
    for (const table of await purgeOrder(DB.id)) {
      deleted[table] = await purgeTenantBatch(a.tenantId, table, 10_000);
      expect(await purgeTenantBatch(a.tenantId, table, 10_000), table).toBe(0);
    }
    const after = await rowCounts(TARGET, a.tenantId, names);
    expect(Object.entries(after).filter(([, n]) => n !== 0)).toEqual([]);
    expect(deleted).toEqual(before);
    expect(await fingerprint(TARGET, b.tenantId, tables)).toEqual(theirs);
  });

  it('puts app.tenant_id back after a call, after a refusal and after an error past the setting', async () => {
    const other = newTenantId();
    const admin = await withConn('admin', TARGET, async (c) => {
      await c.query('begin');
      await c.query(CLOSE, [other]);
      await c.query(SET, [b.tenantId]);
      const [n] = await c.query<{ n: number }>(BATCH, [other, 'user_roles', 5]);
      const afterCall = (await c.query<{ value: string }>(SETTING))[0]?.value;
      const refused = await refusal(c, BATCH, [other, 'pg_class', 5]);
      const afterRefusal = (await c.query<{ value: string }>(SETTING))[0]?.value;
      // B's rows are still the ones this transaction reaches.
      const [mine] = await c.query<{ n: number }>(
        'select count(*)::int as n from tenant.user_roles',
      );
      await c.query('rollback');
      return { n: n?.n, afterCall, refused, afterRefusal, mine: Number(mine?.n) };
    });
    expect(admin).toMatchObject({
      n: 0,
      afterCall: b.tenantId,
      refused: 'P0001 invalid_table',
      afterRefusal: b.tenantId,
    });
    expect(admin.mine).toBeGreaterThan(0);
    // With no tenant set the setting is empty again after the call.
    const unset = await withConn('admin', TARGET, async (c) => {
      await c.query('begin');
      await c.query(CLOSE, [other]);
      await c.query(BATCH, [other, 'files', 1]);
      const [row] = await c.query<{ value: string }>(SETTING);
      await c.query('rollback');
      return row?.value;
    });
    expect(unset).toBe('');

    // An error after the function set the tenant: a row still referenced by a foreign key
    // without a cascade, on probe tables of the migrator's transaction, which is rolled back.
    const owner = await withConn('migrator', TARGET, async (c) => {
      await c.query('begin');
      try {
        const cols = 'tenant_id uuid not null, id int not null, parent int';
        const key = 'primary key (tenant_id, id)';
        await c.query(`create table tenant.t11f_probe_p (${cols}, ${key})`);
        await c.query(
          `create table tenant.t11f_probe_c (${cols}, ${key},
             foreign key (tenant_id, parent) references tenant.t11f_probe_p (tenant_id, id))`,
        );
        await c.query(SET, [other]);
        await c.query('insert into tenant.t11f_probe_p values ($1::uuid, 1, null)', [other]);
        await c.query('insert into tenant.t11f_probe_c values ($1::uuid, 1, 1)', [other]);
        await c.query(SET, [b.tenantId]);
        const failed = await refusal(c, BATCH, [other, 't11f_probe_p', 5]);
        const afterError = (await c.query<{ value: string }>(SETTING))[0]?.value;
        const child = await c.query<{ n: number }>(BATCH, [other, 't11f_probe_c', 5]);
        const parent = await c.query<{ n: number }>(BATCH, [other, 't11f_probe_p', 5]);
        const afterAll = (await c.query<{ value: string }>(SETTING))[0]?.value;
        return {
          failed: failed.split(' ')[0],
          afterError,
          child: child[0]?.n,
          parent: parent[0]?.n,
          afterAll,
        };
      } finally {
        await c.query('rollback');
      }
    });
    expect(owner).toEqual({
      failed: '23503',
      afterError: b.tenantId,
      child: 1,
      parent: 1,
      afterAll: b.tenantId,
    });
  });
});
