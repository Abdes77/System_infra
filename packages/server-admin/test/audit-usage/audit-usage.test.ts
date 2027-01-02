// `usage.daily` of the staff API (step S094): per-day usage, the permissions, and the tenant API with no
// way to it. A tenant's audit log is read in its workspace since T12HS11 (`tenant-audit.test.ts` here,
// `packages/server/test/procedures/audit.test.ts`); `../moved.test.ts` has what the staff API answers.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const staff = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

let owner: StaffTestSession;
let support: StaffTestSession;
let tenantId: string;

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  tenantId = (
    await seedTenant({
      subdomain: unique('au'),
      plan: 'standard',
      users: [`${unique('o')}@example.test`],
    })
  ).tenantId;
});

describe('the staff procedures of this file', () => {
  it('are refused to a role without their permissions', async () => {
    const without = adminTestApp({
      session: { staffId: 'staff-1', roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['tenants.read'],
    });
    expect((await without.call('audit.list', { tenantId })).status).toBe(403);
    expect(
      (await without.call('usage.daily', { tenantId, from: '2026-01-01', to: '2026-01-02' }))
        .status,
    ).toBe(403);
  });

  it('are no procedures of the tenant API', async () => {
    const email = `${unique('u')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('au'), plan: 'standard', users: [email] });
    const session = await signInAs(email, tenant.host);
    const client = testApp().as(session, tenant.host);
    for (const name of ['audit.list', 'audit.read', 'usage.daily']) {
      const res = await client.call(name, { tenantId: tenant.tenantId });
      expect(res.status, name).toBe(404);
    }
  });
});

describe('usage.daily', () => {
  const day = (n: number) => `2026-03-0${n}`;
  beforeAll(async () => {
    await withConn('migrator', 'platform', async (c) => {
      const rows: [string, string, number][] = [
        [day(1), 'api_calls', 120],
        [day(1), 'seats', 3],
        [day(1), 'records', 40],
        [day(2), 'api_calls', 7],
        [day(4), 'records', 41],
        ['2026-04-01', 'api_calls', 999],
      ];
      for (const [d, metric, value] of rows) {
        await c.query(
          `insert into platform.usage_daily (tenant_id, day, metric, value)
           values ($1::uuid, $2::date, $3, $4)`,
          [tenantId, d, metric, value],
        );
      }
    });
  });

  it('returns one entry per day with the three metrics, oldest first', async () => {
    const res = await staff.call(
      'usage.daily',
      { tenantId, from: day(1), to: '2026-03-31' },
      support.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      days: [
        {
          day: day(1),
          apiCalls: 120,
          seats: 3,
          records: 40,
          metrics: { api_calls: 120, seats: 3, records: 40 },
        },
        { day: day(2), apiCalls: 7, seats: 0, records: 0, metrics: { api_calls: 7 } },
        { day: day(4), apiCalls: 0, seats: 0, records: 41, metrics: { records: 41 } },
      ],
      meter: [],
    });
  });

  it('returns every metric of a day in metrics, and a day holding only other metrics', async () => {
    await withConn('migrator', 'platform', async (c) => {
      const rows: [string, string, number][] = [
        ['2026-05-01', 'api_calls', 10],
        ['2026-05-01', 'api_errors', 2],
        ['2026-05-01', 'emails_sent', 5],
        ['2026-05-03', 'api_errors', 4],
      ];
      for (const [d, metric, value] of rows) {
        await c.query(
          `insert into platform.usage_daily (tenant_id, day, metric, value)
           values ($1::uuid, $2::date, $3, $4)`,
          [tenantId, d, metric, value],
        );
      }
    });
    const res = await staff.call(
      'usage.daily',
      { tenantId, from: '2026-05-01', to: '2026-05-31' },
      support.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      days: [
        {
          day: '2026-05-01',
          apiCalls: 10,
          seats: 0,
          records: 0,
          metrics: { api_calls: 10, api_errors: 2, emails_sent: 5 },
        },
        { day: '2026-05-03', apiCalls: 0, seats: 0, records: 0, metrics: { api_errors: 4 } },
      ],
      meter: [],
    });
  });

  it('gives what was reported to Stripe for the months the range touches, of this tenant only', async () => {
    const other = await seedTenant({
      subdomain: unique('au'),
      plan: 'standard',
      users: [`${unique('o')}@example.test`],
    });
    await withConn('migrator', 'platform', async (c) => {
      const rows: [string, string, number][] = [
        [tenantId, '2025-06-01', 11],
        [tenantId, '2025-07-01', 5_000_000_000],
        [tenantId, '2025-08-01', 33],
        // Opened, nothing reported yet.
        [tenantId, '2025-09-01', 0],
        [tenantId, '2025-10-01', 44],
        [other.tenantId, '2025-07-01', 987_654],
        [other.tenantId, '2025-09-01', 987_655],
      ];
      for (const [id, month, reported] of rows) {
        await c.query(
          `insert into platform.meter_reports (tenant_id, metric, month, reported)
           values ($1::uuid, 'ai_tokens', $2::date, $3)`,
          [id, month, reported],
        );
      }
    });
    const meter = async (id: string, from: string, to: string) => {
      const res = await staff.call('usage.daily', { tenantId: id, from, to }, support.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as { meter: unknown }).meter;
    };
    const july = { metric: 'ai_tokens', month: '2025-07-01', reported: 5_000_000_000 };
    const august = { metric: 'ai_tokens', month: '2025-08-01', reported: 33 };
    // From the last day of July to the last of September: both months touched, June and October not.
    expect(await meter(tenantId, '2025-07-31', '2025-09-30')).toEqual([july, august]);
    expect(await meter(tenantId, '2025-07-10', '2025-07-20')).toEqual([july]);
    expect(await meter(tenantId, '2025-07-10', '2025-08-01')).toEqual([july, august]);
    expect(await meter(tenantId, '2025-09-01', '2025-09-30')).toEqual([]);
    expect(await meter(tenantId, '2024-01-01', '2024-12-01')).toEqual([]);
    expect(await meter(other.tenantId, '2025-07-01', '2025-08-31')).toEqual([
      { metric: 'ai_tokens', month: '2025-07-01', reported: 987_654 },
    ]);
  });

  it('refuses a bad range and an unknown tenant', async () => {
    const bad = (input: object) => staff.call('usage.daily', { tenantId, ...input }, owner.cookie);
    expect((await bad({ from: '2026-03-05', to: '2026-03-01' })).status).toBe(422);
    expect((await bad({ from: 'x', to: '2026-03-01' })).status).toBe(422);
    expect((await bad({ from: '2020-01-01', to: '2026-03-01' })).status).toBe(422);
    const none = await staff.call(
      'usage.daily',
      { tenantId: newId(), from: day(1), to: day(2) },
      owner.cookie,
    );
    expect(none.status).toBe(404);
  });
});
