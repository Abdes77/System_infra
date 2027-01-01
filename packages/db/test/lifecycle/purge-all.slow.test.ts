// T11FS01, slow (suite `lifecycle:slow`): the batch deletion of part 11 (docs/design/part-11.md
// 2.10) on every tenant database of the run. Per database, tenant A gets three rows of every
// table that has a row factory and tenant B one; A is emptied in batches of 2 over every table of
// `purge_order`; each batch deletes at most 2 rows, the batches of a table add up to A's rows of
// it, no row of A is left, and every row of B is unchanged (primary key, `xmin`,
// `md5(row::text)`). The same on the first database alone, faster, is purge.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { fingerprint, plantEveryTable, rowCounts, tenantTables } from './support.ts';

const DBS = tenantDatabases();
const BATCH = 'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n';
const a = newTenantId();
const b = newTenantId();

beforeAll(async () => {
  for (const { target } of DBS) {
    await Promise.all([plantEveryTable(target, a, 3), plantEveryTable(target, b)]);
  }
}, 120_000);

afterAll(async () => {
  for (const t of [a, b]) await purgeTenant(t);
}, 120_000);

describe('the batch deletion on every tenant database (T11FS01)', () => {
  for (const { id, target } of DBS) {
    it(`empties tenant A in batches of 2 on ${id} and leaves tenant B unchanged`, async () => {
      const all = await tenantTables(target);
      const names = all.map((t) => t.name);
      const theirs = await fingerprint(target, b, all);
      expect(theirs.length).toBeGreaterThan(0);
      const before = await rowCounts(target, a, names);
      const deleted = await withConn('admin', target, async (conn) => {
        const order = await conn.query<{ name: string }>(
          'select t as name from tenant_fn.purge_order() t',
        );
        await conn.query('select tenant_fn.close_tenant_writes($1::uuid)', [a]);
        const out: Record<string, number> = {};
        for (const { name } of order) {
          out[name] = 0;
          for (;;) {
            const [row] = await conn.query<{ n: number }>(BATCH, [a, name, 2]);
            const n = Number(row?.n);
            expect(n, name).toBeLessThanOrEqual(2);
            if (n === 0) break;
            out[name] += n;
          }
        }
        return out;
      });
      expect(deleted).toEqual(before);
      expect(Object.values(before).some((n) => n > 2)).toBe(true);
      const left = await rowCounts(target, a, names);
      expect(Object.entries(left).filter(([, n]) => n !== 0)).toEqual([]);
      expect(await fingerprint(target, b, all)).toEqual(theirs);
    }, 120_000);
  }
});
