// `audit.list` and `usage.daily` of the staff API (step S094): keyset paging and filters over one
// tenant's audit log, both identities of a support session's change, the permissions, record values
// kept out, per-day usage, and the tenant API with no way to read the audit log.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const staff = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

interface Item {
  id: string;
  at: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: Record<string, unknown>;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

let owner: StaffTestSession;
let support: StaffTestSession;
let tenantId: string;
const userA = newId();
const staffId = newId();
const OBJECT = 'widget';

async function write(
  action: string,
  actor: { userId: string | null; staffId: string | null },
  detail: Record<string, unknown>,
  kind = OBJECT,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: { ...actor, requestId: unique('req') },
    action,
    object: { kind, id: unique('obj') },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'ok',
    audit: () => detail as never,
    events: () => [{ topic: action, payload: {} }],
  });
}

const list = async (input: Record<string, unknown>, cookie = owner.cookie) =>
  staff.call('audit.list', { tenantId, ...input }, cookie);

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
  for (let i = 0; i < 5; i++)
    await write('widget.create', { userId: userA, staffId: null }, { n: i });
  await write('widget.remove', { userId: null, staffId }, { version: 2 });
  // A change made in a support session carries the user and the staff member.
  await write('widget.update', { userId: userA, staffId }, { widgetId: 'w1' });
  await write('gadget.create', { userId: userA, staffId: null }, { version: 1 }, 'gadget');
});

describe('audit.list', () => {
  it('pages newest first without repeating or skipping a row', async () => {
    const seen: Item[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await list({ limit: 3, cursor });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as Page;
      expect(page.items.length).toBeLessThanOrEqual(3);
      seen.push(...page.items);
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 10);
    const all = (await list({ limit: 200 })).data as Page;
    expect(all.nextCursor).toBeNull();
    expect(all.items.length).toBeGreaterThanOrEqual(8);
    expect(pages).toBeGreaterThan(2);
    // Each call logs itself in the tenant's log first (T12GS02, `staff_access.audit_read`): a
    // page's own row is newer than the cursor, so only the first page shows one. Every call left
    // exactly one, by the staff member and no user; the other rows are paged exactly.
    const READ = 'staff_access.audit_read';
    const reads = all.items.filter((i) => i.action === READ);
    expect(reads).toHaveLength(pages + 1);
    for (const r of reads)
      expect(r).toMatchObject({ actorStaffId: owner.staffId, actorUserId: null });
    expect(seen.filter((i) => i.action === READ)).toHaveLength(1);
    const others = (items: Item[]) => items.filter((i) => i.action !== READ).map((i) => i.id);
    expect(others(seen)).toEqual(others(all.items));
    expect(new Set(seen.map((i) => i.id)).size).toBe(seen.length);
    const times = seen.map((i) => Date.parse(i.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('filters by action, object kind, actor and time', async () => {
    const byAction = (await list({ filter: { action: 'widget.create' } })).data as Page;
    expect(byAction.items).toHaveLength(5);
    const byKind = (await list({ filter: { objectKind: 'gadget' } })).data as Page;
    expect(byKind.items.map((i) => i.action)).toEqual(['gadget.create']);
    const byStaff = (await list({ filter: { actor: staffId } })).data as Page;
    expect(byStaff.items.map((i) => i.action).sort()).toEqual(['widget.remove', 'widget.update']);
    const byUser = (await list({ filter: { actor: userA } })).data as Page;
    expect(byUser.items).toHaveLength(7);
    const future = new Date(Date.now() + 3_600_000).toISOString();
    expect(((await list({ filter: { from: future } })).data as Page).items).toHaveLength(0);
    const everything = ((await list({ limit: 200 })).data as Page).items.length;
    // One row more: the `staff_access.audit_read` row of this second call (T12GS02).
    expect(((await list({ filter: { to: future } })).data as Page).items).toHaveLength(
      everything + 1,
    );
    const past = new Date(Date.now() - 3_600_000).toISOString();
    expect(((await list({ filter: { to: past } })).data as Page).items).toHaveLength(0);
  });

  it('shows both identities of a support session change', async () => {
    const res = (await list({ filter: { action: 'widget.update' } })).data as Page;
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({ actorUserId: userA, actorStaffId: staffId });
  });

  it('keeps ids and counters of the detail, hides other values', async () => {
    const res = (await list({ filter: { action: 'widget.update' } })).data as Page;
    expect(res.items[0]?.detail).toEqual({ widgetId: 'w1' });
    const other = (await list({ filter: { action: 'widget.create' } })).data as Page;
    expect(JSON.stringify(other.items[0]?.detail)).toContain('[hidden]');
  });

  it('lets support read and refuses a role without audit.read', async () => {
    expect((await list({}, support.cookie)).status).toBe(200);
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

  it('refuses a bad tenant id, cursor or date, and an unknown tenant', async () => {
    expect((await staff.call('audit.list', { tenantId: 'x' }, owner.cookie)).status).toBe(422);
    expect((await list({ cursor: 'nope' })).status).toBe(422);
    expect((await list({ filter: { from: 'yesterday-ish' } })).status).toBe(422);
    // A character PostgreSQL refuses in a text is an answer, not a failed statement.
    const nul = await list({ filter: { action: '\0', objectKind: 'a\0', actor: '\0a' } });
    expect([nul.status, nul.data]).toMatchObject([
      422,
      {
        data: {
          issues: ['action', 'objectKind', 'actor'].map((key) => ({
            path: `filter.${key}`,
            code: 'invalid_value',
          })),
        },
      },
    ]);
    expect((await staff.call('audit.list', { tenantId: newId() }, owner.cookie)).status).toBe(404);
  });

  it('leaves no audit row for a read', async () => {
    await list({});
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where staff_id = $1 and action = $2', [
        owner.staffId,
        'audit.list',
      ]),
    );
    expect(rows).toHaveLength(0);
  });

  it('is not a procedure of the tenant API', async () => {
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
