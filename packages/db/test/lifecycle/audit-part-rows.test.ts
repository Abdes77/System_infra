// T11FS02: `auditPartRows`, the page reader of the archive copy (docs/design/part-11.md 2.16), on
// the first tenant database with this file's own tenants and rows planted in the current month's
// part of `tenant.audit_log_v2`. It reads `lowerId <= id < upperId` only, pages with `afterId` in
// id order, at most `limit` (1 to 10,000), only rows of `audit_log_v2` (a row of the old
// `audit_log` in the range is not read) and only the transaction's tenant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { datedPartsStatus } from '../../src/dated-parts.ts';
import { auditPartRows } from '../../src/logs.ts';
import { getTenantDb } from '../../src/tenant-db.ts';
import {
  createTestTenant,
  purgeTenant,
  type TestTenant,
  tenantDatabases,
} from '../../src/testing.ts';
import { inTenant } from '../contract/support.ts';
import { idAt } from '../dated/parts-support.ts';

const DB = tenantDatabases()[0];
if (!DB) throw new Error('no tenant database is configured');
const TARGET = DB.target;
const HOUR_MS = 3_600_000;

let a: TestTenant;
let b: TestTenant;
/** The range read: one hour of the current month's part. */
let lowerId = '';
let upperId = '';
/** A's ids inside the range, sorted. */
let inside: string[] = [];
/** A's ids of the old `audit_log` inside the range. */
let oldIds: string[] = [];

/** Plants `count` audit rows of `tenantId` at `at` into `table`, as the migrator; answers the ids. */
async function plant(
  table: 'tenant.audit_log_v2' | 'tenant.audit_log',
  tenantId: string,
  at: Date,
  count: number,
): Promise<string[]> {
  const rows = await inTenant(
    'migrator',
    TARGET,
    tenantId,
    (c) =>
      c.query<{ id: string }>(
        `insert into ${table} (tenant_id, id, at, action, object_kind, object_id)
         select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text
           from generate_series(1, $3::int) g
         returning id::text as id`,
        [tenantId, at.toISOString(), count],
      ),
    true,
  );
  return rows.map((r) => r.id);
}

/** The id of the first millisecond of `at` (`tenant_fn.uuid7_floor`). */
async function floorId(at: Date): Promise<string> {
  const [row] = await inTenant('migrator', TARGET, null, (c) =>
    c.query<{ id: string }>(`select tenant_fn.uuid7_floor($1::timestamptz)::text as id`, [
      at.toISOString(),
    ]),
  );
  return row?.id ?? '';
}

const read = (tenant: TestTenant, opts: Parameters<typeof auditPartRows>[1]) =>
  getTenantDb(tenant.tenantId, 'admin').read((tx) => auditPartRows(tx, opts));

beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
  const status = await datedPartsStatus(DB.id);
  const now = Date.now();
  const month = status.find(
    (s) =>
      s.parent === 'tenant.audit_log_v2' &&
      s.lowerAt !== null &&
      s.upperAt !== null &&
      s.lowerAt.getTime() <= now &&
      now < s.upperAt.getTime(),
  );
  if (!month?.lowerAt) throw new Error('no part of the current month');
  // One hour from the month's first hour on: in the part and in the past.
  const lowerAt = new Date(month.lowerAt.getTime() + HOUR_MS);
  const upperAt = new Date(lowerAt.getTime() + HOUR_MS);
  [lowerId, upperId] = await Promise.all([floorId(lowerAt), floorId(upperAt)]);
  const before = new Date(lowerAt.getTime() - 1);
  const [early, first, second, atUpper, later, , old] = await Promise.all([
    plant('tenant.audit_log_v2', a.tenantId, before, 2),
    plant('tenant.audit_log_v2', a.tenantId, lowerAt, 3),
    plant('tenant.audit_log_v2', a.tenantId, new Date(lowerAt.getTime() + 60_000), 4),
    plant('tenant.audit_log_v2', a.tenantId, upperAt, 2),
    plant('tenant.audit_log_v2', a.tenantId, new Date(upperAt.getTime() + 60_000), 1),
    // Another tenant's rows and old-table rows inside the range are never read.
    plant('tenant.audit_log_v2', b.tenantId, lowerAt, 3),
    plant('tenant.audit_log', a.tenantId, new Date(lowerAt.getTime() + 120_000), 2),
  ]);
  expect([early, atUpper, later].flat()).toHaveLength(5);
  inside = [...(first ?? []), ...(second ?? [])].sort();
  oldIds = old ?? [];
  expect(oldIds).toHaveLength(2);
});

afterAll(async () => {
  await Promise.all([purgeTenant(a.tenantId), purgeTenant(b.tenantId)]);
});

describe('auditPartRows', () => {
  it('reads the v2 rows of the tenant with lowerId <= id < upperId, in id order, with the audit columns', async () => {
    const rows = await read(a, { lowerId, upperId, limit: 100 });
    expect(rows.map((r) => r.id)).toEqual(inside);
    expect(Object.keys(rows[0] ?? {})).toEqual([
      'tenant_id',
      'id',
      'at',
      'actor_user_id',
      'actor_staff_id',
      'action',
      'object_kind',
      'object_id',
      'detail',
      'request_id',
    ]);
    for (const r of rows) {
      expect(r.tenant_id).toBe(a.tenantId);
      expect(r.action).toBe('test.plant');
    }
    // The rows of the old audit_log in the range are not read (only v2).
    expect(rows.some((r) => oldIds.includes(String(r.id)))).toBe(false);
    expect(rows).toHaveLength(7);
  });

  it('pages with afterId and limit', async () => {
    const pages: string[][] = [];
    let afterId: string | undefined;
    for (;;) {
      const page = await read(a, { lowerId, upperId, afterId, limit: 3 });
      if (page.length === 0) break;
      expect(page.length).toBeLessThanOrEqual(3);
      pages.push(page.map((r) => String(r.id)));
      afterId = String(page.at(-1)?.id);
    }
    expect(pages.map((p) => p.length)).toEqual([3, 3, 1]);
    expect(pages.flat()).toEqual(inside);
    const one = await read(a, { lowerId, upperId, limit: 1 });
    expect(one.map((r) => r.id)).toEqual(inside.slice(0, 1));
  });

  it('reads no row of another tenant: B sees only its own three', async () => {
    const rows = await read(b, { lowerId, upperId, limit: 100 });
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.tenant_id).toBe(b.tenantId);
    expect(rows.some((r) => inside.includes(String(r.id)))).toBe(false);
  });

  it('refuses a limit outside 1 to 10,000 and an id that is not a uuid, before reading', async () => {
    for (const limit of [0, 10_001, 1.5, Number.NaN]) {
      await expect(read(a, { lowerId, upperId, limit })).rejects.toBeInstanceOf(RangeError);
    }
    await expect(read(a, { lowerId: 'x', upperId, limit: 1 })).rejects.toBeInstanceOf(TypeError);
    await expect(read(a, { lowerId, upperId: '', limit: 1 })).rejects.toBeInstanceOf(TypeError);
    await expect(read(a, { lowerId, upperId, afterId: "'; --", limit: 1 })).rejects.toBeInstanceOf(
      TypeError,
    );
    expect(await read(a, { lowerId, upperId, limit: 10_000 })).toHaveLength(7);
  });
});
