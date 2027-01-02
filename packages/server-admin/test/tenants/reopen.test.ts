// `tenants.reopen` (track TUI08, closed workspace): a closed workspace opens again until its data is
// deleted, for its members too (the client app, their old sessions); a trial without a card with its
// new end in the same act; only what the person saw is opened, never beside a deletion or a restore.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { commitChange, getTenantDb, platformApi, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { type SeededTenant, seedTenant, signInAs, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner, type DeletePhase } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick, runOperationInline } from '../../src/lifecycle/tick.ts';
import { runStaffTasks } from '../../src/staff-tasks/runner.ts';
import { passesEnded, passHere, startPassesBy } from '../../src/staff-tasks/start.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  operationRow,
  setAutoDelete,
  stubStores,
  useFakeInbox,
} from '../lifecycle/delete-support.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  addSubscription,
  DAY,
  issuesOf,
  setTrialEnd,
  sql,
  staffAuditRows,
  unique,
} from '../trials/support.ts';

useOwnDatabase();

// The hourly part deletes nothing without a way to send mail.
useFakeInbox();

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const future = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const REASON = 'They asked us to go on';

interface Seeded extends SeededTenant {
  email: string;
}
async function workspace(trialEnd: number | null = null): Promise<Seeded> {
  const subdomain = unique('ro');
  const email = `${subdomain}@example.test`;
  const t = await seedTenant({ subdomain, plan: 'standard', users: [email] });
  if (trialEnd !== null) await setTrialEnd(t.tenantId, trialEnd);
  return { ...t, email };
}
/**
 * The sweep of this one tenant: the stored state follows the computed one, and a trial without a card
 * whose read-only days are over is closed. The rows of other files' tenants are held meanwhile.
 */
const sweep = (tenantId: string) =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(
        `select 1 from platform.tenant_billing b join platform.tenants t on t.id = b.tenant_id
          where b.tenant_id <> $1::uuid for no key update of b, t skip locked`,
        [tenantId],
      );
      await platformApi('admin').billing_advance(1000);
    } finally {
      await c.query('rollback');
    }
  });
const endedTrial = async (): Promise<Seeded> => {
  const t = await workspace(-31);
  await sweep(t.tenantId);
  return t;
};
const rowOf = async (tenantId: string) => {
  const [row] = await sql<{ status: string; closed_at: Date | null; state: string | null }>(
    `select t.status, t.closed_at, b.state from platform.tenants t
       left join platform.tenant_billing b on b.tenant_id = t.id where t.id = $1::uuid`,
    [tenantId],
  );
  return row as NonNullable<typeof row>;
};
interface Detail {
  status: string;
  closedAt: string | null;
  reopen: { needsUntil: boolean; deletionStarted: boolean } | null;
}
const detail = async (tenantId: string) => (await call('tenants.get', { tenantId })).data as Detail;
/** The call as the page makes it: with the closing it shows. */
async function reopen(tenantId: string, over: Record<string, unknown> = {}, as = owner) {
  const { closed_at } = await rowOf(tenantId);
  const expectedClosedAt = closed_at?.toISOString() ?? null;
  return call('tenants.reopen', { tenantId, reason: REASON, expectedClosedAt, ...over }, as);
}
const reasonOf = (res: { status: number; data: unknown }) => {
  expect(res.status, JSON.stringify(res.data)).toBe(409);
  return (res.data as { data: { reason: string } }).data.reason;
};
/** Resolves once `n` connections wait for a lock that `c` holds, one behind the other counted too. */
const blocked = (c: SqlRunner, n = 1, forRow = false) =>
  vi.waitFor(
    async () => {
      const waiting = await c.query(
        `with recursive w as (
           select a.pid from pg_stat_activity a where pg_backend_pid() = any(pg_blocking_pids(a.pid))
           union
           select a.pid from pg_stat_activity a join w on w.pid = any(pg_blocking_pids(a.pid)))
         select w.pid, exists (select 1 from pg_locks l where l.pid = w.pid and not l.granted
                                    and l.locktype in ('transactionid', 'tuple')) as for_row from w`,
      );
      expect(waiting.length).toBeGreaterThanOrEqual(n);
      // One of them for a row: who only writes the same table waits for the table.
      if (forRow) expect(waiting.some((w) => w.for_row === true)).toBe(true);
    },
    { timeout: 10_000, interval: 20 },
  );
/**
 * Waits until another session holds the tenant's row. `blocked` counts every session that waits, also one of a
 * test file that runs beside this one and writes the same table; this is about this tenant alone.
 */
const rowHeld = (tenantId: string) =>
  vi.waitFor(
    async () =>
      expect(
        await sql(
          'select 1 as one from platform.tenants where id = $1::uuid for update skip locked',
          [tenantId],
        ),
      ).toEqual([]),
    { timeout: 10_000, interval: 20 },
  );
const close = async (tenantId: string) =>
  expect(await call('tenants.close', { tenantId })).toMatchObject({ status: 200 });

describe('tenants.reopen of a workspace whose subscription ended', () => {
  const floorOf = async (tenantId: string) =>
    (
      await sql<{ floor: string | null; closed: string | null }>(
        `select o.gone_floor::text as floor, t.closed_at::text as closed from platform.tenants t
           left join platform.tenant_overrides o on o.tenant_id = t.id where t.id = $1::uuid`,
        [tenantId],
      )
    )[0];
  const closedAt = (tenantId: string, time: string) =>
    sql(`update platform.tenants set status = 'closed', closed_at = ${time} where id = $1::uuid`, [
      tenantId,
    ]);

  it('is open and still shut, and says so; one that is used again does not', async () => {
    const t = await workspace();
    await sql(
      `insert into auth.subscription (id, plan, reference_id, status, period_end, ended_at)
       values (gen_random_uuid(), 'standard', $1::uuid, 'canceled', now() - interval '9 days',
               now() - interval '9 days')`,
      [t.tenantId],
    );
    await close(t.tenantId);
    const res = await reopen(t.tenantId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ status: 'active', shut: true });
    expect((await call('overrides.get', { tenantId: t.tenantId })).data).toMatchObject({
      billing: { billingState: 'shut', stage: 'shut' },
    });

    // It bought again before it was opened again.
    await close(t.tenantId);
    await addSubscription(t.tenantId, 'active');
    const paid = await reopen(t.tenantId);
    expect(paid.status, JSON.stringify(paid.data)).toBe(200);
    expect(paid.data).not.toHaveProperty('shut');
  });

  it('does not say so of one that is shut for a debt', async () => {
    const t = await workspace();
    await sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now() - interval '80 days')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [t.tenantId],
    );
    await close(t.tenantId);
    const res = await reopen(t.tenantId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).not.toHaveProperty('shut');
    expect(await rowOf(t.tenantId)).toMatchObject({ state: 'shut' });
  });

  it('keeps the old closing as the floor of its days: to the microsecond, never lower, never to come', async () => {
    const t = await workspace();
    await closedAt(t.tenantId, `'2026-05-04 10:11:12.345678+00'`);
    const { closed } = (await floorOf(t.tenantId)) ?? {};
    expect((await reopen(t.tenantId)).status).toBe(200);
    expect(await floorOf(t.tenantId)).toEqual({ floor: closed, closed: null });

    await closedAt(t.tenantId, `'2026-01-02 03:04:05+00'`);
    expect((await reopen(t.tenantId)).status).toBe(200);
    expect((await floorOf(t.tenantId))?.floor).toBe(closed);

    await closedAt(t.tenantId, `null`);
    expect((await reopen(t.tenantId)).status).toBe(200);
    expect((await floorOf(t.tenantId))?.floor).toBe(closed);

    await closedAt(t.tenantId, `date_trunc('milliseconds', now()) + interval '30 days'`);
    expect((await reopen(t.tenantId)).status).toBe(200);
    const floor = Date.parse((await floorOf(t.tenantId))?.floor as string);
    expect(floor).toBeGreaterThan(Date.now() - DAY);
    expect(floor).toBeLessThan(Date.now() + DAY);
  });
});

describe('tenants.reopen of an ended trial', () => {
  it('opens it until the new end: for its member with the old session, in the list and in the log', async () => {
    const t = await workspace(-31);
    const session = await signInAs(t.email, t.host);
    await sweep(t.tenantId);
    expect(await rowOf(t.tenantId)).toMatchObject({ status: 'closed', state: 'closed' });
    expect((await testApp().as(session, t.host).call('me.get')).status).toBe(404);
    const seen = await detail(t.tenantId);
    expect(seen.reopen).toEqual({ needsUntil: true, deletionStarted: false });

    const until = future(20);
    const res = await reopen(t.tenantId, { until, reason: `  ${REASON} ` });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ id: t.tenantId, subdomain: t.subdomain, status: 'active' });
    // The stored state at once, not with the next sweep.
    expect(await rowOf(t.tenantId)).toEqual({
      status: 'active',
      closed_at: null,
      state: 'trialing',
    });
    expect(await detail(t.tenantId)).toMatchObject({
      status: 'active',
      closedAt: null,
      reopen: null,
    });
    expect((await call('overrides.get', { tenantId: t.tenantId })).data).toMatchObject({
      billing: {
        billingState: 'trialing',
        trialEndsAt: until,
        override: { reason: REASON, by: owner.staffId },
      },
    });
    expect((await testApp().as(session, t.host).call('me.get')).status).toBe(200);
    const [audit] = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
    expect(audit?.action).toBe('tenants.reopen');
    expect(JSON.parse(audit?.detail as string)).toMatchObject({
      reason: REASON,
      until,
      closedAt: seen.closedAt,
    });

    // The sweep leaves it alone, and closes it as any trial once the new one is over.
    await sweep(t.tenantId);
    expect((await rowOf(t.tenantId)).status).toBe('active');
    await setTrialEnd(t.tenantId, -31);
    await sweep(t.tenantId);
    expect(await rowOf(t.tenantId)).toMatchObject({ status: 'closed', state: 'closed' });
  });

  it('is refused without a new end, or with one that is over or no time, and stays closed', async () => {
    const t = await endedTrial();
    for (const [over, code] of [
      [{}, 'required'],
      [{ until: future(-1) }, 'not_future'],
      [{ until: 'soon' }, 'invalid_date'],
      [{ until: new Date(Date.now() + 365 * 86_400_000 + 60_000).toISOString() }, 'too_far'],
      [{ until: '9999-12-31T00:00:00.000Z' }, 'too_far'],
    ] as const) {
      expect(issuesOf(await reopen(t.tenantId, over))).toEqual([{ path: 'until', code }]);
    }
    const until = future(5);
    for (const [reason, code] of [
      ['  ', 'required'],
      ['x'.repeat(501), 'too_long'],
    ]) {
      expect(issuesOf(await reopen(t.tenantId, { until, reason }))).toEqual([
        { path: 'reason', code },
      ]);
    }
    expect(await rowOf(t.tenantId)).toMatchObject({ status: 'closed', state: 'closed' });
    expect(await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`)).toEqual([]);
  });

  it('a fixed shut date up to the new end is cleared and told, a later one stays', async () => {
    const until = future(20);
    for (const [shut, stays] of [
      [until, false],
      [future(40), true],
    ] as const) {
      const t = await endedTrial();
      // Taken by the server on a closed workspace, and opens nothing.
      const set = await call('overrides.setStage', {
        tenantId: t.tenantId,
        shutUntil: shut,
        reason: 'x',
      });
      expect(set.status).toBe(200);
      expect((await rowOf(t.tenantId)).status).toBe('closed');
      expect((await reopen(t.tenantId, { until })).status).toBe(200);
      expect((await call('overrides.get', { tenantId: t.tenantId })).data).toMatchObject({
        billing: { shutUntil: stays ? shut : null },
      });
      const rows = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
      const audit = rows.find((r) => r.action === 'tenants.reopen');
      expect(JSON.parse(audit?.detail as string).clearedShutUntil).toBe(stays ? undefined : shut);
    }
  });

  it('that owes a payment too keeps the fixed shut date of that debt, and opens as the debt allows', async () => {
    const t = await endedTrial();
    await sql(
      `update platform.tenant_billing set past_due_since = now() - interval '20 days' where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    const shutUntil = future(5);
    const set = { tenantId: t.tenantId, shutUntil, reason: 'x' };
    expect((await call('overrides.setStage', set)).status).toBe(200);
    expect((await reopen(t.tenantId, { until: future(20) })).status).toBe(200);
    expect((await call('overrides.get', { tenantId: t.tenantId })).data).toMatchObject({
      billing: { shutUntil, billingState: 'restricted' },
    });
  });

  it('that staff closed while it ran asks for its end too; a checkout that never paid changes nothing', async () => {
    const t = await workspace(5);
    await addSubscription(t.tenantId, 'incomplete_expired');
    await close(t.tenantId);
    expect((await detail(t.tenantId)).reopen?.needsUntil).toBe(true);
    expect(issuesOf(await reopen(t.tenantId))).toEqual([{ path: 'until', code: 'required' }]);
    expect((await reopen(t.tenantId, { until: future(5) })).status).toBe(200);
  });

  it('an end that is over for the database, without read-only days after it, is refused', async () => {
    const t = await endedTrial();
    const key = unique('nodays').toLowerCase();
    await sql(
      `insert into platform.billing_policy (key, name, trial_readonly_days) values ($1, 'No days', 0)`,
      [key],
    );
    const { closed_at } = await rowOf(t.tenantId);
    try {
      await sql(
        `insert into platform.tenant_overrides (tenant_id, billing_policy) values ($1::uuid, $2)
         on conflict (tenant_id) do update set billing_policy = excluded.billing_policy`,
        [t.tenantId, key],
      );
      // This server's clock is behind by ten minutes: stored, the workspace would be open in the table
      // and closed for every call, and no sweep would close it again.
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 600_000 });
      const res = await reopen(t.tenantId, { until: new Date(Date.now() + 60_000).toISOString() });
      expect(issuesOf(res)).toEqual([{ path: 'until', code: 'not_future' }]);
    } finally {
      vi.useRealTimers();
      await sql(
        'update platform.tenant_overrides set billing_policy = null where tenant_id = $1::uuid',
        [t.tenantId],
      );
      await sql('delete from platform.billing_policy where key = $1', [key]);
    }
    expect(await rowOf(t.tenantId)).toEqual({ status: 'closed', closed_at, state: 'closed' });
  });
});

describe('tenants.reopen of a workspace that staff closed', () => {
  it('needs no end and takes none; what is owed counts as before', async () => {
    const never = await workspace();
    const paid = await workspace(-60);
    await addSubscription(paid.tenantId, 'active');
    // It paid once and does not any more: what it was before the closing, no trial.
    const left = await workspace(-60);
    await addSubscription(left.tenantId, 'canceled');
    const owes = await workspace();
    await sql(
      `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now() - interval '20 days')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
      [owes.tenantId],
    );
    for (const [t, state] of [
      [never, 'active'],
      [paid, 'active'],
      [left, 'active'],
      [owes, 'restricted'],
    ] as const) {
      await close(t.tenantId);
      await sweep(t.tenantId);
      expect((await detail(t.tenantId)).reopen).toEqual({
        needsUntil: false,
        deletionStarted: false,
      });
      expect(issuesOf(await reopen(t.tenantId, { until: future(5) }))).toEqual([
        { path: 'until', code: 'not_allowed' },
      ]);
      expect((await reopen(t.tenantId)).status).toBe(200);
      expect((await platformApi('admin').billing_state(t.tenantId)).state).toBe(state);
      const row = await rowOf(t.tenantId);
      expect(row.status).toBe('active');
      if (row.state !== null) expect(row.state).toBe(state);
    }
  });

  it.each([
    ['client', 'test.waits'],
    ['admin', 'job.staff.waits'],
  ] as const)('sends the events again that waited when it was closed: %s', async (role, topic) => {
    const t = await workspace();
    await commitChange(getTenantDb(t.tenantId, role), {
      actor: { userId: null, staffId: null, requestId: 'reopen-test' },
      action: 'test.waits',
      object: { kind: 'tenant', id: t.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [{ topic, payload: {} }],
    });
    await close(t.tenantId);
    const pointers = () =>
      withConn('dispatch', 'tenant', (c) =>
        c.query('select topic from jobs.due where tenant_id = $1::uuid and topic = $2', [
          t.tenantId,
          topic,
        ]),
      );
    // The queue took the pointer and skipped the job of a closed workspace.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
    );
    expect(await pointers()).toEqual([]);
    expect((await reopen(t.tenantId)).status).toBe(200);
    await passesEnded();
    expect(await pointers()).toHaveLength(1);
  });
});

describe('tenants.reopen opens only what the person saw', () => {
  it('an open workspace, and one closed anew since, are stale; an unknown one is not found', async () => {
    const t = await workspace();
    expect(reasonOf(await reopen(t.tenantId))).toBe('stale');
    await close(t.tenantId);
    const { closedAt } = await detail(t.tenantId);
    expect((await reopen(t.tenantId)).status).toBe(200);
    await close(t.tenantId);
    expect(reasonOf(await reopen(t.tenantId, { expectedClosedAt: closedAt }))).toBe('stale');
    expect(reasonOf(await reopen(t.tenantId, { expectedClosedAt: null }))).toBe('stale');
    expect((await rowOf(t.tenantId)).status).toBe('closed');
    const input = { reason: REASON, expectedClosedAt: null };
    const unknown = await call('tenants.reopen', { ...input, tenantId: crypto.randomUUID() });
    expect(unknown.status).toBe(404);
    expect(issuesOf(await call('tenants.reopen', { ...input, tenantId: 'x' }))).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
    ]);
  });

  it('of two at the same moment one opens it, with one row in the log', async () => {
    const t = await endedTrial();
    const both = await Promise.all([
      reopen(t.tenantId, { until: future(5) }),
      reopen(t.tenantId, { until: future(90) }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
    expect(rows.filter((r) => r.action === 'tenants.reopen')).toHaveLength(1);
  });

  it('waits for the tenant without holding a row that names it', async () => {
    const t = await workspace();
    await close(t.tenantId);
    const res = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query('select 1 from platform.tenants where id = $1::uuid for update', [
          t.tenantId,
        ]);
        const opening = reopen(t.tenantId);
        await blocked(c);
        // What every staff change of a tenant does after that lock: a row held by the other one would
        // make the two wait for each other.
        await c.query(`set local lock_timeout = '2s'`);
        await c.query(
          `insert into platform.tenant_overrides (tenant_id) values ($1::uuid)
           on conflict (tenant_id) do update set features = '{}'`,
          [t.tenantId],
        );
        await c.query('commit');
        return await opening;
      } finally {
        await c.query('rollback');
      }
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it('a role that may not close may not open, and nothing is written', async () => {
    const t = await workspace();
    await close(t.tenantId);
    expect((await reopen(t.tenantId, {}, support)).status).toBe(403);
    expect((await rowOf(t.tenantId)).status).toBe('closed');
    expect(await staffAuditRows(support.staffId, `tenant:${t.tenantId}`)).toEqual([]);
  });

  it('a role without `billing.override` opens a workspace, but sets no end of a trial', async () => {
    const key = unique('reopener');
    await sql(
      `insert into staff.roles (key, permissions) values ($1, '{tenants.read,tenants.write}')`,
      [key],
    );
    try {
      const writer = adminTestApp({
        session: { staffId: owner.staffId, roleKey: key, secondFactor: true },
      });
      const ask = async (tenantId: string, over: Record<string, unknown>) => {
        const expectedClosedAt = (await rowOf(tenantId)).closed_at?.toISOString() ?? null;
        return writer.call('tenants.reopen', {
          tenantId,
          reason: REASON,
          expectedClosedAt,
          ...over,
        });
      };
      const trial = await endedTrial();
      const before = await rowOf(trial.tenantId);
      const log = await staffAuditRows(owner.staffId, `tenant:${trial.tenantId}`);
      expect((await ask(trial.tenantId, { until: future(14) })).status).toBe(403);
      expect(await rowOf(trial.tenantId)).toEqual(before);
      expect(await staffAuditRows(owner.staffId, `tenant:${trial.tenantId}`)).toEqual(log);
      // Nor does leaving the end out open it.
      expect((await ask(trial.tenantId, {})).status).toBe(422);
      expect(await rowOf(trial.tenantId)).toEqual(before);

      const other = await workspace();
      await close(other.tenantId);
      expect((await ask(other.tenantId, { until: future(14) })).status).toBe(403);
      expect((await rowOf(other.tenantId)).status).toBe('closed');
      expect((await ask(other.tenantId, {})).status).toBe(200);
      expect((await rowOf(other.tenantId)).status).toBe('active');
    } finally {
      await sql('delete from staff.roles where key = $1', [key]);
    }
  });

  it('refuses while a restore runs, and opens once it is over', async () => {
    const t = await workspace();
    await close(t.tenantId);
    await sql(
      `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via)
       values ($1::uuid, $2::uuid, now(), true, 'reopen test', $3::uuid, 'api')`,
      [crypto.randomUUID(), t.tenantId, owner.staffId],
    );
    expect(reasonOf(await reopen(t.tenantId))).toBe('restore_open');
    await sql(
      `update platform.tenant_restore_runs set state = 'cancelled', finished_at = now() where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect((await reopen(t.tenantId)).status).toBe(200);
  });
});

describe('tenants.reopen and the deletion', () => {
  /** A Stripe that knows every customer and no subscription (cancelled, so) and runs `during` when asked. */
  let stripe: Server;
  let during: () => Promise<void> = async () => {};
  let files: string;
  beforeAll(async () => {
    stripe = createServer((req, res) => {
      void during().then(() => {
        if (req.url?.startsWith('/v1/customers/')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: 'cus_known', object: 'customer' }));
          return;
        }
        res.writeHead(404, { 'content-type': 'application/json' });
        const error = { type: 'invalid_request_error', code: 'resource_missing', message: 'none' };
        res.end(JSON.stringify({ error }));
      });
    });
    await new Promise<void>((done) => stripe.listen(0, '127.0.0.1', done));
    files = stubStores().objectsDir;
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    stripe.closeAllConnections();
    await new Promise((done) => stripe.close(done));
  });
  const del = (t: Seeded) =>
    call('tenants.delete', { tenantId: t.tenantId, confirmSubdomain: t.subdomain });
  const closed = async (): Promise<Seeded> => {
    const t = await workspace();
    await close(t.tenantId);
    return t;
  };
  const started = async (tenantId: string) =>
    (await detail(tenantId)).reopen?.deletionStarted ?? null;
  /** One uploaded file of the tenant, as the object store keeps it. */
  function upload(tenantId: string): string {
    const dir = join(files, 't', tenantId);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'a-file');
    writeFileSync(file, 'x');
    return file;
  }
  /** Runs the deletion `id`; `then` is called when `phase` begins. */
  function runDeletion(id: string, phase: DeletePhase, then: () => Promise<unknown>) {
    let called = false;
    const runner = createDeleteRunner({
      async afterPhase(next) {
        if (next !== phase || called) return;
        called = true;
        await then();
      },
    });
    return runOperationInline(id, 60_000, { seams: { runners: { delete: runner } } });
  }
  /** The hourly part of the automatic deletions for this one tenant, `days` from now. */
  const hourly = (tenantId: string, days: number, sent: string[] = []) => {
    const now = new Date(Date.now() + days * DAY);
    return createAutoDeletions({
      send: async (message) => {
        sent.push(JSON.stringify(message));
        return { id: 'test' } as never;
      },
    })({
      now,
      // The same time for both clocks: the part does nothing when they are apart.
      databaseNow: async () => now,
      left: () => 60_000,
      cursorPrefix: 'reopen-test',
      tenantIds: [tenantId],
    });
  };
  const deletions = (tenantId: string) =>
    sql<{ id: string; state: string; error_code: string | null; noticed: boolean }>(
      `select id::text as id, state, error_code, notice_sent_at is not null as noticed
         from platform.tenant_operations
        where tenant_id = $1::uuid and kind = 'delete' order by created_at`,
      [tenantId],
    );
  const ended = { state: 'cancelled', error_code: 'not_closed' };

  it('ends the automatic deletion that waits, without a hold: a later closing gets its own, with its own notice', async () => {
    const t = await workspace();
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [t.tenantId, t.users[t.email]],
    );
    // Off for everybody else: staff switch it on for one account.
    await setAutoDelete(t.tenantId);
    await close(t.tenantId);
    const retention = { tenantId: t.tenantId, closedKeepDays: 100, reason: 'x' };
    expect((await call('lifecycle.setRetention', retention)).status).toBe(200);
    const sent: string[] = [];
    await hourly(t.tenantId, 94, sent);
    expect(sent).toHaveLength(1);
    const [waiting] = await deletions(t.tenantId);
    expect(waiting).toMatchObject({ state: 'queued', noticed: true });
    expect(await started(t.tenantId)).toBe(false);

    expect((await reopen(t.tenantId)).status).toBe(200);
    // At once, not with the next hour: a restore is refused while it waits.
    expect(await deletions(t.tenantId)).toMatchObject([ended]);
    const rows = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
    const audit = rows.find((r) => r.action === 'tenants.reopen');
    expect(JSON.parse(audit?.detail as string).endedDeletion).toBe(waiting?.id);
    // The days staff set stay for the next closing.
    const kept = (await call('lifecycle.retention', { tenantId: t.tenantId })).data;
    expect(kept).toMatchObject({ closedKeepDays: 100, pending: null });

    await close(t.tenantId);
    await hourly(t.tenantId, 92, sent);
    expect(await deletions(t.tenantId)).toHaveLength(1);
    await hourly(t.tenantId, 94, sent);
    expect(await deletions(t.tenantId)).toMatchObject([ended, { state: 'queued', noticed: true }]);
    expect(sent).toHaveLength(2);
  });

  it('ends one that staff asked for and that waits for an export; the export stays', async () => {
    const t = await closed();
    const copy = await createOperation(t.tenantId, 'export', {});
    await sql(
      `update platform.tenant_operations set state = 'running', lease_until = now() + interval '1 hour'
        where id = $1::uuid`,
      [copy.id],
    );
    const res = await del(t);
    expect(res.data).toMatchObject({ deleted: false });
    const { operationId } = res.data as { operationId: string };
    expect(await operationRow(operationId)).toMatchObject({
      state: 'queued',
      requested_by: owner.staffId,
    });
    expect((await reopen(t.tenantId)).status).toBe(200);
    expect(await operationRow(operationId)).toMatchObject(ended);
    expect((await operationRow(copy.id))?.state).toBe('running');
    // Left waiting it would delete the next closing, which nobody confirmed.
    await close(t.tenantId);
    await sql('delete from platform.tenant_operations where id = $1::uuid', [copy.id]);
    await runOperationInline(operationId, 20_000, { now: new Date(Date.now() + DAY) });
    expect((await rowOf(t.tenantId)).status).toBe('closed');
  });

  it.each([
    ['opened', false],
    ['opened and closed anew', true],
  ] as const)('%s while the deletion cancels at Stripe: nothing is removed', async (_, again) => {
    const t = await workspace();
    await close(t.tenantId);
    // After the closing, which would end it: one that the deletion still has to cancel.
    await sql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status)
       values ($1::uuid, 'standard', $2::uuid, 'cus_known', $3, 'active')`,
      [crypto.randomUUID(), t.tenantId, unique('sub_')],
    );
    const file = upload(t.tenantId);
    let ran: Promise<unknown> | undefined;
    during = async () => {
      // Opening asks Stripe too: only the question of the deletion waits for it.
      if (ran) return;
      ran = (async () => {
        expect((await reopen(t.tenantId)).status).toBe(200);
        if (again) await close(t.tenantId);
      })();
      await ran;
    };
    const res = await del(t);
    during = async () => {};
    await ran;
    expect(reasonOf(res)).toBe('not_closed');
    expect((await rowOf(t.tenantId)).status).toBe(again ? 'closed' : 'active');
    expect(existsSync(file)).toBe(true);
    // Neither the opening nor a deletion that is confirmed anew is held.
    if (again) {
      expect((await del(t)).data).toMatchObject({ deleted: true });
    } else {
      const session = await signInAs(t.email, t.host);
      expect((await testApp().as(session, t.host).call('me.get')).status).toBe(200);
    }
  });

  it('opened while the audit log is copied: the deletion stops before it removes anything', async () => {
    const t = await closed();
    const file = upload(t.tenantId);
    const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
    let status = 0;
    const state = await runDeletion(op.id, 'retain', async () => {
      expect(await started(t.tenantId)).toBe(false);
      status = (await reopen(t.tenantId)).status;
      // Also when it is closed anew before the deletion looks again.
      await close(t.tenantId);
    });
    expect(status).toBe(200);
    expect(state).toBe('cancelled');
    expect(await operationRow(op.id)).toMatchObject(ended);
    expect(existsSync(file)).toBe(true);
    expect((await rowOf(t.tenantId)).status).toBe('closed');
  });

  it('a deletion whose holder died is ended too, and the tick cleans up after it', async () => {
    const t = await closed();
    const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
    await sql(
      `update platform.tenant_operations set state = 'running', cursor = '{"phase": "retain"}'
        where id = $1::uuid`,
      [op.id],
    );
    // Not the pass the opening starts, which would do it too: this is about the tick.
    startPassesBy(() => void runStaffTasks({ budgetMs: 20_000, asked: false }));
    try {
      expect((await reopen(t.tenantId)).status).toBe(200);
    } finally {
      startPassesBy(passHere);
    }
    const cleaned: string[] = [];
    const cleanup = async (operation: { id: string }) => void cleaned.push(operation.id);
    await runLifecycleTick({
      budgetMs: 20_000,
      now: new Date(Date.now() + 60_000),
      seams: {
        tenantIds: [t.tenantId],
        runners: { delete: { run: async () => ({ more: true }), cleanup } },
        hourly: {},
        perTick: [],
      },
    });
    expect(cleaned).toEqual([op.id]);
  });

  it('a deletion that would begin to remove waits for the opening under way, and then stops', async () => {
    const t = await closed();
    const file = upload(t.tenantId);
    const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
    const { opening, state } = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        let opening: ReturnType<typeof reopen> | undefined;
        let waits = false;
        const running = runDeletion(op.id, 'retain', async () => {
          // Holds the opening where it ends the deletion: of all it has written nothing is seen yet.
          await c.query('select 1 from platform.tenant_operations where id = $1::uuid for update', [
            op.id,
          ]);
          opening = reopen(t.tenantId);
          await blocked(c);
          waits = true;
        });
        // Seen in there first: after the commit below nobody waits any more.
        await vi.waitFor(() => expect(waits).toBe(true), { timeout: 10_000, interval: 20 });
        // The opening waits for this one, the deletion behind it.
        await blocked(c, 2);
        await c.query('commit');
        return { opening: await opening, state: await running };
      } finally {
        await c.query('rollback');
      }
    });
    expect(opening?.status, JSON.stringify(opening?.data)).toBe(200);
    expect(state).toBe('cancelled');
    expect(existsSync(file)).toBe(true);
    expect((await rowOf(t.tenantId)).status).toBe('active');
  });

  it('a deletion that staff ask for between the end of the old one and the commit waits, and removes nothing', async () => {
    const t = await closed();
    const file = upload(t.tenantId);
    await sql(
      'insert into platform.tenant_overrides (tenant_id) values ($1::uuid) on conflict do nothing',
      [t.tenantId],
    );
    const { opening, deleting } = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        // Holds the opening behind its change of the tenant's row: the tenant still reads as closed. Not at the
        // row of the log: the deletion asks for its count as a staff task first, which writes one too, so it
        // would wait for the table and never come to the tenant's row. Here nobody waits but for this tenant.
        await c.query(
          'select 1 from platform.tenant_overrides where tenant_id = $1::uuid for update',
          [t.tenantId],
        );
        const opening = reopen(t.tenantId);
        await rowHeld(t.tenantId);
        await blocked(c);
        const deleting = del(t);
        await blocked(c, 2, true);
        await c.query('commit');
        return { opening: await opening, deleting: await deleting };
      } finally {
        await c.query('rollback');
      }
    });
    expect(opening.status, JSON.stringify(opening.data)).toBe(200);
    // It waited for the tenant's row and found the workspace open: refused before a deletion was made.
    expect(deleting.status, JSON.stringify(deleting.data)).toBe(422);
    expect(issuesOf(deleting)).toEqual([{ path: 'tenantId', code: 'not_closed' }]);
    expect(await deletions(t.tenantId)).toEqual([]);
    expect(existsSync(file)).toBe(true);
    expect(await rowOf(t.tenantId)).toMatchObject({ status: 'active', closed_at: null });
  });

  it.each(['objects', 'purge', 'platform'] as const)(
    'refuses from the first removal on: phase %s, and the deletion goes to its end',
    async (phase) => {
      const t = await closed();
      const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
      let refused: unknown;
      const state = await runDeletion(op.id, phase, async () => {
        expect(await started(t.tenantId)).toBe(true);
        refused = reasonOf(await reopen(t.tenantId));
      });
      expect(refused).toBe('deletion_started');
      expect(state).toBe('done');
      expect((await call('tenants.get', { tenantId: t.tenantId })).status).toBe(404);
    },
  );

  it('refuses when a deletion began to remove while the opening waited, and leaves nothing of it', async () => {
    const t = await workspace(5);
    await close(t.tenantId);
    const op = await createOperation(t.tenantId, 'delete', { requestedBy: owner.staffId });
    const res = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          'select 1 from platform.tenant_billing where tenant_id = $1::uuid for update',
          [t.tenantId],
        );
        const opening = reopen(t.tenantId, { until: future(5) });
        await blocked(c);
        await c.query(
          `update platform.tenant_operations
              set state = 'running', cursor = '{"phase": "objects"}',
                  lease_until = now() + interval '1 minute'
            where id = $1::uuid`,
          [op.id],
        );
        await c.query('commit');
        return await opening;
      } finally {
        await c.query('rollback');
      }
    });
    expect(reasonOf(res)).toBe('deletion_started');
    expect((await rowOf(t.tenantId)).status).toBe('closed');
    expect((await operationRow(op.id))?.state).toBe('running');
  });

  it('refuses also when that deletion failed, and a newer one waits behind it', async () => {
    // A trial, opened without its new end: the deletion is what is said.
    const t = await workspace(5);
    await close(t.tenantId);
    const broken = join(files, 'no-folder');
    writeFileSync(broken, 'x');
    // The files cannot be reached: the first thing that is removed fails.
    vi.stubEnv('FILES_DIR', broken);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await del(t);
    vi.mocked(console.error).mockRestore();
    vi.stubEnv('FILES_DIR', files);
    const { operationId } = res.data as { operationId: string };
    expect(await started(t.tenantId)).toBe(true);
    expect(reasonOf(await reopen(t.tenantId))).toBe('deletion_started');
    await sql(
      `update platform.tenant_operations set state = 'failed', error_code = 'error', lease_until = null
        where id = $1::uuid`,
      [operationId],
    );
    expect(await started(t.tenantId)).toBe(true);
    await createOperation(t.tenantId, 'delete', { reason: 'automatic' });
    expect(reasonOf(await reopen(t.tenantId))).toBe('deletion_started');
    expect(await rowOf(t.tenantId)).toMatchObject({ status: 'closed' });
    expect(await deletions(t.tenantId)).toMatchObject([{ state: 'failed' }, { state: 'queued' }]);
    // The deletion itself goes on.
    expect((await del(t)).data).toMatchObject({ deleted: true });
  });

  it('opens after a deletion that failed before it removed anything, whatever its phase', async () => {
    for (const cursor of [
      { phase: 'check', stripeSubscriptionId: 'sub_x' },
      { phase: 'retain' },
      // The storage was gone when the phase began.
      { phase: 'objects', filesRemoved: null },
    ]) {
      const t = await closed();
      const op = await createOperation(t.tenantId, 'delete', {});
      await sql(
        `update platform.tenant_operations set state = 'failed', cursor = $2::text::jsonb where id = $1::uuid`,
        [op.id, JSON.stringify(cursor)],
      );
      expect(await started(t.tenantId)).toBe(false);
      expect((await reopen(t.tenantId)).status).toBe(200);
      expect((await operationRow(op.id))?.state).toBe('failed');
    }
  });

  it('refuses once the deletion marked its line, whatever became of it before its first count', async () => {
    for (const state of ['queued', 'failed']) {
      const t = await closed();
      const op = await createOperation(t.tenantId, 'delete', {});
      const cursor = { phase: 'objects', removalStartedAt: new Date().toISOString() };
      await sql(
        `update platform.tenant_operations set state = $3, cursor = $2::text::jsonb where id = $1::uuid`,
        [op.id, JSON.stringify(cursor), state],
      );
      expect(await started(t.tenantId)).toBe(true);
      expect(reasonOf(await reopen(t.tenantId))).toBe('deletion_started');
      expect(await rowOf(t.tenantId)).toMatchObject({ status: 'closed' });
      expect((await operationRow(op.id))?.state).toBe(state);
    }
  });

  it('refuses with a certificate alone, when the operation is gone', async () => {
    const t = await closed();
    await sql(
      `insert into platform.deletion_certificates
         (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
       values ($1::uuid, $2::uuid, 'x', 'x', now(), '{}', 0, '[]')`,
      [t.tenantId, crypto.randomUUID()],
    );
    expect(await started(t.tenantId)).toBe(true);
    expect(reasonOf(await reopen(t.tenantId))).toBe('deletion_started');
  });
});
