// `limits.report` of the staff API (T06CS08): sums and last day of the `over.*` metrics over the
// last days, range, order, the 500 cap, validation, the permission and no audit row for a call.
import { withConn } from '@erp/db/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const staff = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const dayOffset = (n: number): string => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

interface Row {
  tenantId: string;
  name: string;
  planKey: string;
  key: string;
  over: number;
  lastDay: string;
}
const report = async (days: number, cookie: string) =>
  staff.call('limits.report', { days }, cookie);

let owner: StaffTestSession;
let support: StaffTestSession;
let tA: string;
let tB: string;
let tNone: string;
let tCap: string;
const BIG = 4_000_000_000_000;
/**
 * The report names the 500 largest rows of all tenants, and the shared database holds hundreds that
 * other test files left: this file's own must be larger than any of them, or they are not listed.
 */
const UNIT = 1_000_000_000;

async function put(tenantId: string, day: string, metric: string, value: number) {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.usage_daily (tenant_id, day, metric, value) values ($1::uuid, $2::date, $3, $4)`,
      [tenantId, day, metric, value],
    ),
  );
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  const seed = async () =>
    (
      await seedTenant({
        subdomain: unique('lr'),
        plan: 'standard',
        users: [`${unique('o')}@example.test`],
      })
    ).tenantId;
  tA = await seed();
  tB = await seed();
  tNone = await seed();
  tCap = await seed();
  await put(tA, dayOffset(0), 'over.seats', 2 * UNIT);
  await put(tA, dayOffset(2), 'over.seats', 5 * UNIT);
  await put(tA, dayOffset(10), 'over.seats', 100 * UNIT);
  await put(tA, dayOffset(1), 'over.records', UNIT);
  await put(tA, dayOffset(0), 'api_calls', 9999 * UNIT);
  await put(tB, dayOffset(3), 'over.seats', UNIT);
  await put(tNone, dayOffset(0), 'api_calls', 5);
  await put(tNone, dayOffset(0), 'seats', 5 * UNIT);
});

afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [
      [tA, tB, tNone, tCap],
    ]),
  );
});

describe('limits.report', () => {
  it('sums by tenant and key, with the newest day, leaving out days beyond the range', async () => {
    const res = await report(7, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const rows = (res.data as { rows: Row[] }).rows.filter((r) => r.tenantId === tA);
    const seats = rows.find((r) => r.key === 'seats');
    expect(seats).toMatchObject({ over: 7 * UNIT, lastDay: dayOffset(0), planKey: 'standard' });
    expect(typeof seats?.name).toBe('string');
    expect(rows.find((r) => r.key === 'records')).toMatchObject({
      over: UNIT,
      lastDay: dayOffset(1),
    });
    const wide = (await report(30, owner.cookie)).data as { rows: Row[] };
    expect(wide.rows.find((r) => r.tenantId === tA && r.key === 'seats')?.over).toBe(107 * UNIT);
    const one = (await report(1, owner.cookie)).data as { rows: Row[] };
    expect(one.rows.find((r) => r.tenantId === tA && r.key === 'seats')?.over).toBe(2 * UNIT);
    // Yesterday is one day beyond a range of one day.
    expect(one.rows.find((r) => r.tenantId === tA && r.key === 'records')).toBeUndefined();
    expect(one.rows.find((r) => r.tenantId === tB)).toBeUndefined();
  });

  it('never lists a metric without the over. prefix, nor a tenant without over metrics', async () => {
    const rows = ((await report(30, owner.cookie)).data as { rows: Row[] }).rows;
    expect(rows.some((r) => r.tenantId === tNone)).toBe(false);
    expect(
      rows
        .filter((r) => r.tenantId === tA)
        .map((r) => r.key)
        .sort(),
    ).toEqual(['records', 'seats']);
  });

  it('lists the most first and at most 500 rows', async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         select $1::uuid, $2::date, 'over.cap' || g, $3 from generate_series(1, 501) g`,
        [tCap, dayOffset(0), BIG],
      ),
    );
    const rows = ((await report(30, owner.cookie)).data as { rows: Row[] }).rows;
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.usage_daily where tenant_id = $1::uuid', [tCap]),
    );
    expect(rows).toHaveLength(500);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1]?.over ?? 0).toBeGreaterThanOrEqual(rows[i]?.over ?? 0);
    }
    expect(rows.every((r) => r.tenantId === tCap)).toBe(true);
  });

  it('refuses days outside 1 to 30 with an issue on days', async () => {
    for (const days of [0, 31, 1.5]) {
      const res = await report(days, owner.cookie);
      expect(res.status, String(days)).toBe(422);
      expect(JSON.stringify(res.data)).toContain('days');
    }
  });

  it('refuses a staff member without usage.read', async () => {
    const without = adminTestApp({
      session: { staffId: 'staff-1', roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['tenants.read'],
    });
    expect((await without.call('limits.report', { days: 7 })).status).toBe(403);
    expect((await report(7, support.cookie)).status).toBe(200);
    expect((await staff.call('limits.report', { days: 7 }, '')).status).toBe(401);
  });

  it('leaves no staff_audit row for a call', async () => {
    await report(7, owner.cookie);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where staff_id = $1 and action = $2', [
        owner.staffId,
        'limits.report',
      ]),
    );
    expect(rows).toHaveLength(0);
  });
});
