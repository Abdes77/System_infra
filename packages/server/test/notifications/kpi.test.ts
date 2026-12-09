// The two speed readings of notifications (docs/design/part-07.md 9, KPIs KN1 and KN2), through the
// app as a signed-in member:
//   KN1: the p95 of `notifications.list` (first page) for a user with 10,000 notifications, at
//        most 50 ms;
//   KN2: the p95 of `me.get` with `notifications.inbox` on (the same 10,000 rows, 150 unread)
//        against the same tenant with the feature off, at most 5 ms more.
// `pnpm test` (and so `pnpm verify`) runs a short form on 200 notifications that proves the
// measurement works and prints its readings; with `NOTIFICATIONS_KPI=1` it seeds 10,000 rows,
// measures at least 50 calls after the warm-up calls and fails over a target.
//
// The rows are seeded in one `insert ... select generate_series` as the migrator, with ids from
// `gen_random_uuid()` (this test only: 10,000 rows that never leave it), one second apart, the
// newest 150 unread.
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  seedTenant,
  signInAs,
  type TestApp,
  type TestSession,
  testApp,
} from '../../src/testing.ts';

const FULL = process.env.NOTIFICATIONS_KPI === '1';
/** Notifications of the measured user. */
const ROWS = FULL ? 10_000 : 200;
/** The newest of them are unread. */
const UNREAD = 150;
const WARMUP = FULL ? 10 : 5;
const CALLS = FULL ? 100 : 20;
/** KN2 takes `CALLS * ROUNDS` calls with the feature on and as many with it off. */
const ROUNDS = 2;

export const KN1_TARGET_MS = 50;
export const KN2_TARGET_MS = 5;

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

const ms = (n: number) => n.toFixed(1);

/** Seeds `rows` notifications of `userId`, the newest `unread` of them unread, and analyzes. */
async function seed(tenantId: string, userId: string, rows: number, unread: number) {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.notifications (tenant_id, id, user_id, kind, created_at, read_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'system.test',
              now() - make_interval(secs => g),
              case when g <= $4 then null else now() end
         from generate_series(1, $3) as g`,
      [tenantId, userId, rows, unread],
    );
    await c.query('commit');
    await c.query('analyze tenant.notifications');
  });
}

/** Switches `notifications.inbox` on or off for the tenant by its override row. */
async function setInbox(tenantId: string, on: boolean) {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('notifications.inbox') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object('notifications.inbox', $2::boolean))
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, on],
    );
  });
}

/** The durations of `calls` calls of `fn` after `warmup` calls; each call checks its answer. */
async function timed(fn: () => Promise<void>, warmup: number, calls: number): Promise<number[]> {
  for (let i = 0; i < warmup; i += 1) await fn();
  const out: number[] = [];
  for (let i = 0; i < calls; i += 1) {
    const started = performance.now();
    await fn();
    out.push(performance.now() - started);
  }
  return out;
}

let t: { tenantId: string; ownerId: string };
let session: TestSession;
let host: string;

beforeAll(async () => {
  const subdomain = `kn${newId().replaceAll('-', '').slice(-10)}`;
  const email = `owner.${subdomain}@example.test`;
  const seeded = await seedTenant({ subdomain, plan: 'standard', users: [email] });
  t = { tenantId: seeded.tenantId, ownerId: seeded.users[email] as string };
  host = seeded.host;
  await setInbox(t.tenantId, true);
  session = await signInAs(email, host);
  await seed(t.tenantId, t.ownerId, ROWS, UNREAD);
}, 300_000);

describe(`notifications speed (${FULL ? 'KN1 and KN2' : 'short form, 200 notifications'})`, () => {
  it('KN1: notifications.list, first page, for a user with many notifications', async () => {
    const app = testApp();
    const list = async () => {
      const res = await app.as(session, host).call('notifications.list', {});
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as { items: unknown[]; nextCursor: string | null; unread: number };
      expect(page.items).toHaveLength(25);
      expect(page.nextCursor).not.toBeNull();
      expect(page.unread).toBe(100);
    };
    const samples = await timed(list, WARMUP, Math.max(CALLS, FULL ? 50 : 0));
    const reading = p95(samples);
    console.log(`KN1 p95 ${ms(reading)} ms (${samples.length} calls, ${ROWS} notifications)`);
    expect(Number.isFinite(reading)).toBe(true);
    if (FULL) expect(reading, 'KN1 over its target').toBeLessThanOrEqual(KN1_TARGET_MS);
  }, 300_000);

  it('KN2: me.get with the inbox count against the same tenant without the feature', async () => {
    const me = (app: TestApp, withInbox: boolean) => async () => {
      const res = await app.as(session, host).call('me.get');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const inbox = (res.data as { inbox?: { unread: number } }).inbox;
      if (withInbox) expect(inbox).toEqual({ unread: 100 });
      else expect(inbox).toBeUndefined();
    };
    // Two apps whose tenant-state cache never expires (its clock stands still): one has read the
    // tenant with the feature on, the other with it off. Their calls alternate, so a slow phase
    // of the machine falls on both readings alike.
    const frozen = () => 0;
    const appOn = testApp({ now: frozen });
    const appOff = testApp({ now: frozen });
    const callOn = me(appOn, true);
    const callOff = me(appOff, false);
    try {
      await setInbox(t.tenantId, true);
      for (let i = 0; i < WARMUP; i += 1) await callOn();
      await setInbox(t.tenantId, false);
      for (let i = 0; i < WARMUP; i += 1) await callOff();
    } finally {
      await setInbox(t.tenantId, true);
    }
    const on: number[] = [];
    const off: number[] = [];
    const once = async (fn: () => Promise<void>, into: number[]) => {
      const started = performance.now();
      await fn();
      into.push(performance.now() - started);
    };
    for (let i = 0; i < CALLS * ROUNDS; i += 1) {
      if (i % 2 === 0) {
        await once(callOn, on);
        await once(callOff, off);
      } else {
        await once(callOff, off);
        await once(callOn, on);
      }
    }
    const added = p95(on) - p95(off);
    console.log(
      `KN2 +${ms(Math.max(0, added))} ms (p95 on ${ms(p95(on))} ms, off ${ms(p95(off))} ms, ${on.length} calls each)`,
    );
    expect(Number.isFinite(added)).toBe(true);
    if (FULL) expect(added, 'KN2 over its target').toBeLessThanOrEqual(KN2_TARGET_MS);
  }, 300_000);
});
