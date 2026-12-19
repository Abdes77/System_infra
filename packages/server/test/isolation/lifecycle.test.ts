// K1, operations on one tenant (track T11F; docs/design/part-11.md 2.10 and section 5 "T11F";
// tenancy §1.7, §2.5): every way the batch deletion could let one tenant reach another's rows, or
// reach a relation outside schema tenant, on every tenant database of the run. The cases are
// named `lifecycle: …`; T11FS12 adds the rest of design section 5 to this file. Rows are planted
// by plain SQL as the migrator with the tenant set (the forced policy binds it too) from the row
// factories of packages/db/test/tenant-rows.ts; the functions are called as erp_admin, the only
// role that may execute them, and as erp_client, which may not.
import './faults.ts';
import type { SqlRunner } from '@erp/db';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DENIED } from '../../../db/test/contract/support.ts';
import {
  fingerprint,
  plantEveryTable,
  rowCounts,
  type TenantTable,
  tenantTables,
} from '../../../db/test/lifecycle/support.ts';

const DBS = tenantDatabases();
const BATCH = 'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n';
const ORDER = 'select t as name from tenant_fn.purge_order() t';

const a = newTenantId();
const b = newTenantId();
const c = newTenantId();
const tables = new Map<string, TenantTable[]>();
const planted = new Map<string, string[]>();

beforeAll(async () => {
  for (const { id, target } of DBS) {
    tables.set(id, await tenantTables(target));
    const [mine] = await Promise.all([
      plantEveryTable(target, a),
      plantEveryTable(target, b),
      plantEveryTable(target, c),
    ]);
    planted.set(id, mine);
  }
});

afterAll(async () => {
  for (const t of [a, b, c]) await purgeTenant(t);
}, 120_000);

/** The SQLSTATE and message a call failed with, or `accepted`, in a savepoint. */
async function outcome(conn: SqlRunner, text: string, params: readonly unknown[] = []) {
  await conn.query('savepoint attempt');
  try {
    await conn.query(text, params);
    await conn.query('release savepoint attempt');
    return 'accepted';
  } catch (error) {
    await conn.query('rollback to savepoint attempt');
    const e = error as { code?: string; message?: string };
    return `${e.code} ${e.message}`;
  }
}

describe('K1, the batch deletion of part 11 (T11F)', () => {
  it('lifecycle: purge_tenant_batch for tenant A, called until 0 on every table of purge_order, empties A and leaves every row of tenant B unchanged in every tenant table', async () => {
    for (const { id, target } of DBS) {
      const all = tables.get(id) ?? [];
      const names = all.map((t) => t.name);
      expect(planted.get(id)?.length, `${id}: tables planted`).toBeGreaterThan(0);
      const theirs = await fingerprint(target, b, all);
      const theirCounts = await rowCounts(target, b, names);
      // B has a row in every table a factory plants.
      expect(
        (planted.get(id) ?? []).filter((t) => (theirCounts[t] ?? 0) < 1),
        `${id}: tables without a row of B`,
      ).toEqual([]);
      const before = await rowCounts(target, a, names);
      const calls = await withConn('admin', target, async (conn) => {
        const order = (await conn.query<{ name: string }>(ORDER)).map((r) => r.name);
        const deleted: Record<string, number> = {};
        for (const table of order) {
          deleted[table] = 0;
          for (;;) {
            const [row] = await conn.query<{ n: number }>(BATCH, [a, table, 1]);
            const n = Number(row?.n);
            expect(n, `${id}: ${table}`).toBeLessThanOrEqual(1);
            if (n === 0) break;
            deleted[table] += n;
          }
        }
        return { order, deleted };
      });
      expect([...calls.order].sort(), id).toEqual([...names].sort());
      expect(calls.deleted, `${id}: rows deleted per table`).toEqual(before);
      const left = await rowCounts(target, a, names);
      expect(
        Object.entries(left).filter(([, n]) => n !== 0),
        `${id}: rows of A left`,
      ).toEqual([]);
      expect(await fingerprint(target, b, all), `${id}: rows of B`).toEqual(theirs);
    }
  });

  it('lifecycle: purge_tenant_batch refuses platform.tenants, pg_class, "records", tenant.records, a;b, a.b and a name with a quote with P0001 invalid_table before deleting anything', async () => {
    const refused = [
      'platform.tenants',
      'pg_class',
      '"records"',
      'tenant.records',
      'a;b',
      'a.b',
      `records'`,
      'records"',
    ];
    for (const { id, target } of DBS) {
      const all = tables.get(id) ?? [];
      const before = await fingerprint(target, c, all);
      expect(before.length, `${id}: rows of C`).toBeGreaterThan(0);
      const seen = await withConn('admin', target, async (conn) => {
        await conn.query('begin');
        const out: Record<string, string> = {};
        for (const name of refused) out[name] = await outcome(conn, BATCH, [c, name, 10_000]);
        await conn.query('commit');
        return out;
      });
      expect(seen, id).toEqual(Object.fromEntries(refused.map((n) => [n, 'P0001 invalid_table'])));
      expect(await fingerprint(target, c, all), `${id}: rows of C`).toEqual(before);
    }
  });

  it('lifecycle: erp_client gets 42501 for purge_order and purge_tenant_batch', async () => {
    for (const { id, target } of DBS) {
      const seen = await withConn('client', target, async (conn) => {
        await conn.query('begin');
        const order = await outcome(conn, ORDER);
        const batch = await outcome(conn, BATCH, [c, 'records', 1]);
        await conn.query('rollback');
        return [order, batch].map((o) => o.split(' ')[0]);
      });
      expect(seen, id).toEqual([DENIED, DENIED]);
    }
  });
});
