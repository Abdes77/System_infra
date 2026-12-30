// T07AS08: `notifications.cleanup` (docs/design/part-07.md 4.1), run through `cleanupRun` with its
// clock `now`. A run deletes at most 1,000 rows: notifications older than 180 days, push
// subscriptions that failed 10 times or more, and the rows of former members in the four
// per-user tables. A member list that is empty or cannot be read deletes nothing by membership
// (the age and failure rules still apply). A full slice asks for `again`; other tenants are
// never touched.
import { createHash } from 'node:crypto';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanupRun, NOTIFICATIONS_CLEANUP_JOB } from '../../src/jobs/notifications-cleanup.ts';
import { type NotificationTenant, notificationTenant, rowsOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** How the member list answers: as the sign-in library does, empty, or with an error. */
const members = vi.hoisted(() => ({ mode: 'real' as 'real' | 'empty' | 'fail' }));

vi.mock('../../src/auth/members.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/auth/members.ts')>();
  return {
    ...real,
    listTenantMembers: async (...args: Parameters<typeof real.listTenantMembers>) => {
      if (members.mode === 'empty') return [];
      if (members.mode === 'fail') throw new Error('the sign-in store did not answer');
      return real.listTenantMembers(...args);
    },
  };
});

const DAY_MS = 86_400_000;
const NOW = new Date('2026-06-01T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let t: NotificationTenant;
/** Another tenant, with rows of the same kinds, never touched by `t`'s runs. */
let other: NotificationTenant;

/** The context of one run of the job, as the runner gives it; its commits through commitChange. */
function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: NOTIFICATIONS_CLEANUP_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${NOTIFICATIONS_CLEANUP_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

const run = (tenantId: string) => cleanupRun(runContext(tenantId), { now: NOW });

/** Runs `sql` in `tenantId` as the table owner (the rows a test needs, written directly). */
async function asOwner(tenantId: string, sql: string, params: unknown[]): Promise<void> {
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(sql, params);
    await c.query('commit');
  });
}

/** `count` notifications of `userId` created at `createdAt`; their ids. */
async function notifications(
  tenantId: string,
  userId: string,
  createdAt: string,
  count = 1,
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  await asOwner(
    tenantId,
    `insert into tenant.notifications (tenant_id, id, user_id, kind, created_at)
     select $1::uuid, i, $2::uuid, 'system.test', $3::timestamptz from unnest($4::uuid[]) as i`,
    [tenantId, userId, createdAt, ids],
  );
  return ids;
}

/** A push subscription of `userId` with `failures`; its id. */
async function subscription(tenantId: string, userId: string, failures: number): Promise<string> {
  const id = newId();
  const endpoint = `https://fcm.googleapis.com/fcm/send/${id}`;
  await asOwner(
    tenantId,
    `insert into tenant.push_subscriptions (tenant_id, id, user_id, endpoint, endpoint_hash, failures)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6)`,
    [tenantId, id, userId, endpoint, createHash('sha256').update(endpoint).digest('hex'), failures],
  );
  return id;
}

/** A preference row and a settings row of `userId`. */
async function settingsOf(tenantId: string, userId: string): Promise<void> {
  await asOwner(
    tenantId,
    `insert into tenant.notification_prefs (tenant_id, user_id, kind, email)
     values ($1::uuid, $2::uuid, 'system.test', 'digest')`,
    [tenantId, userId],
  );
  await asOwner(
    tenantId,
    `insert into tenant.notification_users (tenant_id, user_id, digest_hour)
     values ($1::uuid, $2::uuid, 9)`,
    [tenantId, userId],
  );
}

/** Rows of `userId` in each of the four per-user tables. */
async function rowsOfUser(tenantId: string, userId: string) {
  const count = async (table: string) =>
    (await rowsOf(tenantId, `select 1 from tenant.${table} where user_id = $1::uuid`, [userId]))
      .length;
  return {
    notifications: await count('notifications'),
    push: await count('push_subscriptions'),
    prefs: await count('notification_prefs'),
    users: await count('notification_users'),
  };
}

const existing = async (tenantId: string, table: string, ids: string[]): Promise<string[]> =>
  (
    await rowsOf<{ id: string }>(
      tenantId,
      `select id::text as id from tenant.${table} where id = any($1::uuid[]) order by id`,
      [ids],
    )
  ).map((r) => r.id);

/** Every row of a tenant in the four per-user tables, as text, to compare before and after. */
const snapshot = async (tenantId: string): Promise<string> =>
  JSON.stringify(
    await Promise.all(
      ['notifications', 'push_subscriptions', 'notification_prefs', 'notification_users'].map(
        (table) => rowsOf(tenantId, `select * from tenant.${table} order by 1, 2, 3`),
      ),
    ),
  );

/** Runs until the job asks for no more; the number of runs. */
async function runUntilDone(tenantId: string): Promise<number> {
  for (let runs = 1; runs <= 10; runs++) {
    if ((await run(tenantId)) === undefined) return runs;
  }
  throw new Error('cleanup did not finish in 10 runs');
}

beforeAll(async () => {
  t = await notificationTenant();
  other = await notificationTenant();
}, 120_000);

afterEach(() => {
  members.mode = 'real';
});

describe('notifications.cleanup', () => {
  it('deletes notifications older than 180 days and keeps younger ones', async () => {
    const old = await notifications(t.tenantId, t.ownerId, ago(180 * DAY_MS + 60_000));
    const young = await notifications(t.tenantId, t.ownerId, ago(180 * DAY_MS - 60_000));
    expect(await run(t.tenantId)).toBeUndefined();
    expect(await existing(t.tenantId, 'notifications', [...old, ...young])).toEqual(young);
    const [audit] = await rowsOf<{ detail: Record<string, number> }>(
      t.tenantId,
      `select detail from tenant.audit_log where action = 'notification.cleanup'
        order by at desc limit 1`,
    );
    // Counts only.
    expect(audit?.detail).toMatchObject({ old: 1 });
    expect(Object.values(audit?.detail ?? {}).every((v) => typeof v === 'number')).toBe(true);
  }, 60_000);

  it('deletes push subscriptions that failed 10 times or more, keeps those that failed 9 times', async () => {
    const failed = await subscription(t.tenantId, t.ownerId, 10);
    const failing = await subscription(t.tenantId, t.ownerId, 9);
    expect(await run(t.tenantId)).toBeUndefined();
    expect(await existing(t.tenantId, 'push_subscriptions', [failed, failing])).toEqual([failing]);
  }, 60_000);

  it("deletes a former member's rows in all four per-user tables and keeps a member's", async () => {
    const former = newId();
    for (const userId of [former, t.ownerId]) {
      await notifications(t.tenantId, userId, ago(DAY_MS));
      await subscription(t.tenantId, userId, 0);
    }
    await settingsOf(t.tenantId, former);
    await asOwner(
      t.tenantId,
      `insert into tenant.notification_users (tenant_id, user_id) values ($1::uuid, $2::uuid)
       on conflict do nothing`,
      [t.tenantId, t.ownerId],
    );
    expect(await rowsOfUser(t.tenantId, former)).toEqual({
      notifications: 1,
      push: 1,
      prefs: 1,
      users: 1,
    });
    const ownerBefore = await rowsOfUser(t.tenantId, t.ownerId);
    expect(await run(t.tenantId)).toBeUndefined();
    expect(await rowsOfUser(t.tenantId, former)).toEqual({
      notifications: 0,
      push: 0,
      prefs: 0,
      users: 0,
    });
    expect(await rowsOfUser(t.tenantId, t.ownerId)).toEqual(ownerBefore);
  }, 60_000);

  for (const mode of ['empty', 'fail'] as const) {
    it(`a member list that is ${mode === 'empty' ? 'empty' : 'not readable'} deletes nothing by membership; the age and failure rules still apply`, async () => {
      const former = newId();
      await notifications(t.tenantId, former, ago(DAY_MS));
      await subscription(t.tenantId, former, 0);
      await settingsOf(t.tenantId, former);
      const old = await notifications(t.tenantId, former, ago(200 * DAY_MS));
      const failed = await subscription(t.tenantId, former, 12);
      members.mode = mode;
      expect(await run(t.tenantId)).toBeUndefined();
      expect(await existing(t.tenantId, 'notifications', old)).toEqual([]);
      expect(await existing(t.tenantId, 'push_subscriptions', [failed])).toEqual([]);
      expect(await rowsOfUser(t.tenantId, former)).toEqual({
        notifications: 1,
        push: 1,
        prefs: 1,
        users: 1,
      });
      // With the member list back, the next run deletes them.
      members.mode = 'real';
      expect(await run(t.tenantId)).toBeUndefined();
      expect(await rowsOfUser(t.tenantId, former)).toEqual({
        notifications: 0,
        push: 0,
        prefs: 0,
        users: 0,
      });
    }, 60_000);
  }

  it('a tenant of more than 100 members: the rows of the members who joined last are kept', async () => {
    // The sign-in library's `findMany` returns 100 rows unless asked for more: the member list
    // must be read whole, or the newest members would be taken for former members.
    const big = await notificationTenant();
    const joined = Array.from({ length: 105 }, () => newId());
    await withConn('migrator', 'platform', async (c) => {
      for (const [i, userId] of joined.entries()) {
        await c.query(
          `insert into auth."user" (id, name, email, email_verified) values ($1::uuid, $2, $3, true)`,
          [userId, `Member ${i}`, `member${i}.${userId}@example.test`],
        );
        await c.query(
          `insert into auth.member (id, organization_id, user_id, role, created_at)
           values ($1::uuid, $2::uuid, $3::uuid, 'member', now() + make_interval(secs => $4))`,
          [newId(), big.tenantId, userId, i + 1],
        );
      }
    });
    const last = joined[joined.length - 1] as string;
    await notifications(big.tenantId, last, ago(DAY_MS));
    await subscription(big.tenantId, last, 0);
    await settingsOf(big.tenantId, last);
    const former = newId();
    await notifications(big.tenantId, former, ago(DAY_MS));
    expect(await run(big.tenantId)).toBeUndefined();
    expect(await rowsOfUser(big.tenantId, last)).toEqual({
      notifications: 1,
      push: 1,
      prefs: 1,
      users: 1,
    });
    expect((await rowsOfUser(big.tenantId, former)).notifications).toBe(0);
  }, 120_000);

  it('2,500 old notifications are deleted in three slices; another tenant is untouched', async () => {
    // The other tenant holds old rows, failed subscriptions and a former member's rows too.
    const formerElsewhere = newId();
    await notifications(other.tenantId, other.ownerId, ago(300 * DAY_MS), 5);
    await notifications(other.tenantId, formerElsewhere, ago(DAY_MS), 2);
    await subscription(other.tenantId, other.ownerId, 15);
    await settingsOf(other.tenantId, formerElsewhere);
    const otherBefore = await snapshot(other.tenantId);

    const old = await notifications(t.tenantId, t.ownerId, ago(365 * DAY_MS), 2500);
    const keep = await notifications(t.tenantId, t.ownerId, ago(DAY_MS));
    const left = async () => (await existing(t.tenantId, 'notifications', old)).length;
    expect(await run(t.tenantId)).toEqual({ again: { afterSeconds: 1 } });
    expect(await left()).toBe(1500);
    expect(await run(t.tenantId)).toEqual({ again: { afterSeconds: 1 } });
    expect(await left()).toBe(500);
    expect(await run(t.tenantId)).toBeUndefined();
    expect(await left()).toBe(0);
    expect(await existing(t.tenantId, 'notifications', keep)).toEqual(keep);
    expect(await snapshot(other.tenantId)).toBe(otherBefore);
    // The other tenant's own run does its own cleanup.
    expect(await runUntilDone(other.tenantId)).toBe(1);
    expect(await rowsOfUser(other.tenantId, formerElsewhere)).toEqual({
      notifications: 0,
      push: 0,
      prefs: 0,
      users: 0,
    });
  }, 120_000);
});
