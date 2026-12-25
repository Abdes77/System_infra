// `tenants.reopen` (track TUI08, closed workspace): a closed workspace opens again until its data is
// deleted, for its members too (the client app, their old sessions); a trial without a card with its
// new end in the same act; only what the person saw is opened, never beside a deletion or a restore.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { type SeededTenant, seedTenant, signInAs, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  addSubscription,
  DAY,
  issuesOf,
  setTrialEnd,
  sql,
  staffAuditRows,
  unique,
} from '../trials/support.ts';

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
const close = async (tenantId: string) =>
  expect((await call('tenants.close', { tenantId })).status).toBe(200);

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

  it('a role that may not close may not open, and nothing is written', async () => {
    const t = await workspace();
    await close(t.tenantId);
    expect((await reopen(t.tenantId, {}, support)).status).toBe(403);
    expect((await rowOf(t.tenantId)).status).toBe('closed');
    expect(await staffAuditRows(support.staffId, `tenant:${t.tenantId}`)).toEqual([]);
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

describe('tenants.reopen and tenants.delete', () => {
  /** A Stripe that knows no subscription (that counts as cancelled) and runs `during` when asked. */
  let stripe: Server;
  let during: () => Promise<void> = async () => {};
  beforeAll(async () => {
    stripe = createServer((_req, res) => {
      void during().then(() => {
        res.writeHead(404, { 'content-type': 'application/json' });
        const error = { type: 'invalid_request_error', code: 'resource_missing', message: 'none' };
        res.end(JSON.stringify({ error }));
      });
    });
    await new Promise<void>((done) => stripe.listen(0, '127.0.0.1', done));
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', `http://127.0.0.1:${(stripe.address() as AddressInfo).port}`);
    vi.stubEnv('FILES_S3_BUCKET', '');
    vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-reopen-')));
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await new Promise((done) => stripe.close(done));
  });
  const del = (t: Seeded) =>
    call('tenants.delete', { tenantId: t.tenantId, confirmSubdomain: t.subdomain });

  it('opened while the deletion still cancels at Stripe: nothing is removed', async () => {
    const t = await workspace();
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1::uuid, 'standard', $2::uuid, $3, 'active')`,
      [crypto.randomUUID(), t.tenantId, unique('sub_')],
    );
    await close(t.tenantId);
    let opened: number | undefined;
    during = async () => {
      opened ??= (await reopen(t.tenantId)).status;
    };
    const res = await del(t);
    during = async () => {};
    expect(opened).toBe(200);
    expect(reasonOf(res)).toBe('reopened');
    expect((await rowOf(t.tenantId)).status).toBe('active');
    const session = await signInAs(t.email, t.host);
    expect((await testApp().as(session, t.host).call('me.get')).status).toBe(200);
  });

  /** A closed tenant with one subscription; `at` runs while its deletion cancels that at Stripe. */
  async function deletedWhile(at: (t: Seeded) => Promise<unknown>) {
    const t = await workspace();
    await sql(
      `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
       values ($1::uuid, 'standard', $2::uuid, $3, 'active')`,
      [crypto.randomUUID(), t.tenantId, unique('sub_')],
    );
    await close(t.tenantId);
    let ran: Promise<unknown> | undefined;
    during = async () => {
      ran ??= at(t);
      await ran;
    };
    const res = await del(t);
    during = async () => {};
    expect(ran).toBeDefined();
    return { t, res };
  }
  const markOf = async (tenantId: string) =>
    (
      await sql<{ removal_started_at: Date | null }>(
        'select removal_started_at from platform.tenants where id = $1::uuid',
        [tenantId],
      )
    )[0]?.removal_started_at;

  it('opened and closed anew while the deletion cancels: that closing nobody confirmed, nothing is removed', async () => {
    const { t, res } = await deletedWhile(async (x) => {
      expect((await reopen(x.tenantId)).status).toBe(200);
      await close(x.tenantId);
    });
    expect(reasonOf(res)).toBe('reopened');
    expect(await markOf(t.tenantId)).toBeNull();
    // Confirmed anew it is deleted.
    expect((await del(t)).status).toBe(200);
    expect(await markOf(t.tenantId)).toBeUndefined();
  });

  it('a restore that began while the deletion cancels stops it, and leaves no mark', async () => {
    const { t, res } = await deletedWhile((x) =>
      sql(
        `insert into platform.tenant_restore_runs (id, tenant_id, at, dry_run, reason, requested_by, via)
         values ($1::uuid, $2::uuid, now(), true, 'reopen test', $3::uuid, 'api')`,
        [crypto.randomUUID(), x.tenantId, owner.staffId],
      ),
    );
    expect(reasonOf(res)).toBe('restore_open');
    expect(await markOf(t.tenantId)).toBeNull();
    await sql(
      `update platform.tenant_restore_runs set state = 'cancelled', finished_at = now() where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    // Neither the deletion nor the opening is held for ever.
    expect((await reopen(t.tenantId)).status).toBe(200);
    await close(t.tenantId);
    expect((await del(t)).status).toBe(200);
  });

  it('a deletion that comes while staff are opening the tenant waits for them, and removes nothing', async () => {
    const t = await workspace();
    await close(t.tenantId);
    const res = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
          [t.tenantId],
        );
        const deleting = del(t);
        await vi.waitFor(
          async () => {
            const waiting = await c.query(
              'select pid from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))',
            );
            expect(waiting.length).toBeGreaterThan(0);
          },
          { timeout: 10_000, interval: 20 },
        );
        await c.query('commit');
        return await deleting;
      } finally {
        await c.query('rollback');
      }
    });
    expect(reasonOf(res)).toBe('reopened');
    expect((await rowOf(t.tenantId)).status).toBe('active');
    expect(await markOf(t.tenantId)).toBeNull();
  });

  it('of two deletions the slower one finds nothing, and does not say that it was opened', async () => {
    const { t, res } = await deletedWhile(async (x) => {
      await sql(`update auth.subscription set status = 'canceled' where reference_id = $1::uuid`, [
        x.tenantId,
      ]);
      expect((await del(x)).status).toBe(200);
    });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    const rows = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
    expect(rows.filter((r) => r.action === 'tenants.delete')).toHaveLength(1);
  });

  it('that begins while a deletion marks the tenant waits, and then refuses', async () => {
    const t = await workspace();
    await close(t.tenantId);
    const res = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          'update platform.tenants set removal_started_at = now() where id = $1::uuid',
          [t.tenantId],
        );
        const opening = reopen(t.tenantId);
        await vi.waitFor(
          async () => {
            const waiting = await c.query(
              'select pid from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))',
            );
            expect(waiting.length).toBeGreaterThan(0);
          },
          { timeout: 10_000, interval: 20 },
        );
        await c.query('commit');
        return await opening;
      } finally {
        await c.query('rollback');
      }
    });
    expect(reasonOf(res)).toBe('deletion_started');
    expect((await rowOf(t.tenantId)).status).toBe('closed');
  });

  it('once a deletion has begun to remove data it is never opened, also when that failed', async () => {
    const t = await workspace();
    await close(t.tenantId);
    const dir = process.env.FILES_DIR as string;
    const file = join(dir, 'a-file');
    writeFileSync(file, 'x');
    // The files cannot be reached: the first thing that is removed fails.
    vi.stubEnv('FILES_DIR', file);
    expect((await del(t)).status).toBe(500);
    vi.stubEnv('FILES_DIR', dir);
    expect(await detail(t.tenantId)).toMatchObject({
      status: 'closed',
      reopen: { deletionStarted: true },
    });
    expect(reasonOf(await reopen(t.tenantId))).toBe('deletion_started');
    expect((await rowOf(t.tenantId)).status).toBe('closed');
    // The deletion itself goes on.
    expect((await del(t)).status).toBe(200);
    expect((await call('tenants.get', { tenantId: t.tenantId })).status).toBe(404);
  });
});
