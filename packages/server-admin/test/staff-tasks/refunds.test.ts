// The open refunds of a closed tenant as staff tasks (T12HS08b): `payments.refunds.open` and `.cancel` over
// the stand-in for Stripe, in a database in state B, where the runner opens the tenant as `erp_ops`. Stripe
// may take longer than a request waits; the tenant may be opened again, be deleted or go meanwhile; the
// runner may die after the change. What a cancel does at Stripe and in the tenant is in
// `../payments-cancel.test.ts`.
import { AUDIT_LOG_SOURCE, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  paymentProvider,
  setPaymentProviderForTests,
} from '../../../server/src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../../server/src/tenant-payments/refunds.ts';
import {
  dropDeletions,
  LINE,
  plantDeletion,
} from '../../../server/test/tenant-payments/closing.ts';
import {
  type AppRig,
  type Paid,
  plannedTenant,
  refundRowsOf,
  runRefundJob,
  startPaymentsRig,
} from '../../../server/test/tenant-payments/payments-rig.ts';
import type { PayingTenant } from '../../../server/test/tenant-payments/support.ts';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import { runStaffTasks } from '../../src/staff-tasks/index.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';
import { inTenant, quietly, setStatus } from '../lifecycle/delete-support.ts';
import { adminTestApp, clearTasks, useOwnDatabase } from './beside.ts';
import { type Answer, gate } from './tasks.ts';

/** Runs before the end of a task is written: a runner that hangs there is as good as dead. */
const seams = vi.hoisted(() => ({ beforeEnd: null as null | (() => Promise<void>) }));
vi.mock('../../src/staff-tasks/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/staff-tasks/store.ts')>();
  return {
    ...real,
    endTask: (async (...args) => {
      await seams.beforeEnd?.();
      return real.endTask(...args);
    }) as typeof real.endTask,
  };
});

useOwnDatabase('B');

const OPEN = 'payments.refunds.open';
const CANCEL = 'payments.refunds.cancel';
const REASON = `The customer was paid by transfer ${newId()}`;
const HALF = 12_475;
const MINUTE = 60_000;
const CASE_MS = 40_000;
const staffId = newId();
const CANCELLED = { outcome: 'cancelled', state: 'failed', code: 'cancelled_by_staff' };

let rig: AppRig;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  rig = await startPaymentsRig();
}, 60_000);
afterAll(async () => {
  await passesEnded();
  await rig?.close();
  await closeJobsHarness();
  resetJobs();
});
beforeEach(() => rig.use());
afterEach(async () => {
  seams.beforeEnd = null;
  vi.unstubAllEnvs();
  for (const stop of stops.splice(0)) stop();
  await passesEnded();
  rig.connect.clearFaults();
  await sql('delete from platform.staff_tenant_tasks');
});

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<Record<string, unknown>>(text, params));

/** Asks the staff API; the staff member signed in `minutes` ago. */
async function ask(
  procedure: string,
  input: object,
  { task, minutes = 1 }: { task?: string; minutes?: number } = {},
): Promise<Pick<Answer, 'status' | 'data'>> {
  const signedInAt = new Date(Date.now() - minutes * MINUTE);
  const app = adminTestApp({
    session: { staffId, roleKey: 'owner', secondFactor: true, signedInAt },
  });
  const res = await app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${procedure.replaceAll('.', '/')}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(task === undefined ? {} : { 'x-staff-task': task }),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const { json } = (await res.json()) as { json: Answer['data'] };
  return { status: res.status, data: json };
}
const conflict = (reason: string, fields?: string[]) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason, ...(fields ? { fields } : {}) } },
});

/** From here to the end of the case the process is a hosted one that nobody gave the payment key. */
function withoutKey(): void {
  delete process.env.STRIPE_CONNECT_SECRET_KEY;
  // A local one asks the stand-in without a key.
  vi.stubEnv('APP_ENV', 'preview');
}

interface Asked {
  t: PayingTenant;
  p: Paid;
  refundId: string;
  /** What a cancel of it is asked. */
  input: { tenantId: string; refundId: string; reason: string };
}
/** A closed tenant with a refund that was asked for; `made`: Stripe has it, and nobody knows. */
async function closedWith(made = false): Promise<Asked> {
  const t = await plannedTenant(rig);
  const p = await rig.paid(t);
  rig.connect.fail('refunds.create', 503, { times: 5 });
  setPaymentProviderForTests(paymentProvider({ budgetMs: 20_000 }));
  await quietly(() =>
    refundPayment(
      t.db,
      { userId: newId(), staffId: null, requestId: 'refund-task' },
      { paymentId: p.paymentId, amountMinor: HALF, commandId: newId() },
    ),
  ).finally(() => setPaymentProviderForTests(undefined));
  rig.connect.clearFaults();
  const refundId = (await refundRowsOf(p))[0]?.id as string;
  if (made) {
    const stop = rig.connect.onRequest(({ op, phase }) => {
      if (op === 'refunds.create' && phase === 'done') rig.connect.fail('sessions.read', 503);
    });
    await quietly(() => runRefundJob(t, refundId).catch(() => {}));
    stop();
    rig.connect.clearFaults();
    expect(rig.refundsAt(p.intentId)).toHaveLength(1);
  }
  expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
  await setStatus(t.tenantId, 'closed');
  return { t, p, refundId, input: { tenantId: t.tenantId, refundId, reason: REASON } };
}

/** What staff left in the log of the tenant, the oldest first. */
const logOf = async (t: PayingTenant) =>
  inTenant(t.tenantId, (q) =>
    q(
      `select l.action, l.detail from ${AUDIT_LOG_SOURCE} l
        where l.tenant_id = $1::uuid and l.actor_staff_id is not null order by l.id`,
      [t.tenantId],
    ),
  );
const actionsOf = async (t: PayingTenant) => (await logOf(t)).map((r) => r.action);
/** The rows of the requests about the tenant in the staff audit log. */
const audits = (t: PayingTenant) =>
  sql(
    `select action, staff_id::text as staff, detail from platform.staff_audit
      where target = $1 order by at, id`,
    [`tenant:${t.tenantId}`],
  );
const taskIds = async () =>
  (await sql('select id::text as id from platform.staff_tenant_tasks order by created_at, id')).map(
    (r) => String(r.id),
  );

/** The questions of one look at a payment that was paid, one after the other. */
const LOOK = ['sessions.read', 'refunds.list', 'disputes.list'];
const stops: (() => unknown)[] = [];
/** Counts the looks at a payment until the end of the case; Stripe begins each answer after `first`. */
function looking(first: () => Promise<unknown> = async () => {}) {
  const seen = { looks: 0 };
  stops.push(
    rig.connect.onRequest(async ({ op, phase }) => {
      if (phase !== 'received' || !LOOK.includes(op)) return;
      if (op === 'sessions.read') seen.looks += 1;
      await first();
    }),
  );
  return seen;
}
/** Each answer comes a little before the adapter would give it up (4 s): a look takes nearly 10 s. */
const SLOW_MS = 3_200;
const slowly = () => new Promise((resolve) => setTimeout(resolve, SLOW_MS));

describe('a cancel that takes longer than a request waits', () => {
  it(
    'is task_pending, and the repeat gets the one answer though its sign-in is older than 15 minutes by now',
    async () => {
      const { t, p, input } = await closedWith();
      const seen = looking(slowly);
      const from = performance.now();
      const first = await ask(CANCEL, input);
      expect(performance.now() - from).toBeGreaterThan(7_900);
      const [task = ''] = await taskIds();
      expect(first).toMatchObject(conflict('task_pending', [task]));
      expect(await audits(t)).toEqual([]);
      // Without the header the sign-in is too old; with one that names no task nothing is made.
      const old = { minutes: 16 };
      expect(await ask(CANCEL, input, old)).toMatchObject({
        data: { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } },
      });
      for (const wrong of [newId(), 'x', '']) {
        expect(await ask(CANCEL, input, { ...old, task: wrong }), wrong).toMatchObject({
          status: 404,
        });
      }
      const other = { ...input, reason: 'another reason' };
      expect(await ask(CANCEL, other, { ...old, task })).toMatchObject({ status: 404 });

      // Stripe has not answered yet, and the repeat waits on.
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
      expect(await ask(CANCEL, input, { ...old, task })).toEqual({ status: 200, data: CANCELLED });
      expect(await taskIds()).toEqual([task]);
      expect(seen.looks).toBe(1);
      expect(await actionsOf(t)).toEqual([
        'staff_access.payments_write',
        'payments.refund_cancelled',
      ]);
      const { refundId, reason } = input;
      expect(await audits(t)).toMatchObject([
        {
          action: CANCEL,
          staff: staffId,
          detail: { refundId, reason, withoutProvider: false, ...CANCELLED },
        },
      ]);
      expect(await refundRowsOf(p)).toMatchObject([
        { state: 'failed', error_code: 'cancelled_by_staff' },
      ]);
    },
    CASE_MS,
  );

  it(
    'a repeat gets its answer also when the tenant is gone or open again',
    async () => {
      const { t, input } = await closedWith();
      const asked = { tenantId: t.tenantId };
      const open = await ask(OPEN, asked);
      const done = await ask(CANCEL, input);
      expect([open.status, done.status]).toEqual([200, 200]);
      const [first = '', second = ''] = await taskIds();
      await setStatus(t.tenantId, 'active');
      expect(await ask(OPEN, asked, { task: first })).toEqual(open);
      expect(await ask(OPEN, asked)).toMatchObject(conflict('not_closed'));
      await withTickReach(() =>
        deleteTenant(t.tenantId, undefined, { cancelSubscriptions: false }),
      );
      expect(await ask(OPEN, asked, { task: first })).toEqual(open);
      expect(await ask(CANCEL, input, { task: second, minutes: 16 })).toEqual(done);
      expect(await ask(CANCEL, input)).toMatchObject({ status: 404 });
      expect(await taskIds()).toEqual([first, second]);
    },
    CASE_MS,
  );
});

describe('a tenant that is no longer closed', () => {
  it('opened again while Stripe is asked: not_closed, the refund as it was', async () => {
    const { t, p, input } = await closedWith();
    const seen = looking(() => setStatus(t.tenantId, 'active'));
    expect(await ask(CANCEL, input)).toMatchObject(conflict('not_closed'));
    expect(seen.looks).toBe(1);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
    expect(await actionsOf(t)).toEqual(['staff_access.payments_write']);
    expect(await audits(t)).toEqual([]);
  });

  it('opened again while the task waited: not_closed, nothing read and Stripe not asked', async () => {
    const { t, p, input } = await closedWith();
    // The staff member is there once somebody asked in the name.
    expect((await ask(OPEN, { tenantId: t.tenantId })).status).toBe(200);
    const seen = looking();
    for (const [kind, asked] of [
      [OPEN, { tenantId: t.tenantId }],
      [CANCEL, { ...input, withoutProvider: true }],
    ] as const) {
      const id = await queueTask(
        { kind, tenantId: t.tenantId, staffId, input: JSON.stringify(asked) },
        `req-${newId()}`,
      );
      await setStatus(t.tenantId, 'active');
      await runStaffTasks({ budgetMs: 20_000 });
      const [row] = await sql(
        'select state, error from platform.staff_tenant_tasks where id = $1::uuid',
        [id],
      );
      expect(row, kind).toMatchObject({
        state: 'failed',
        error: { data: { reason: 'not_closed' } },
      });
      await setStatus(t.tenantId, 'closed');
    }
    expect(seen.looks).toBe(0);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
  });
});

describe('a deletion of the tenant', () => {
  afterEach(async () => {
    await sql(`delete from platform.tenant_operations where kind = 'delete'`);
  });
  const both = async ({ t, input }: Asked) => ({
    open: await ask(OPEN, { tenantId: t.tenantId }),
    cancel: await ask(CANCEL, input),
  });

  it('that waits for the refund: both work', async () => {
    const one = await closedWith();
    await plantDeletion(one.t.tenantId, 'queued', {});
    const { open, cancel } = await both(one);
    expect(open).toMatchObject({
      status: 200,
      data: { refunds: [{ id: one.refundId, amountMinor: HALF }], total: 1 },
    });
    expect(cancel).toEqual({ status: 200, data: CANCELLED });
  });

  it('that runs: deletion_running, no task and no row', async () => {
    const one = await closedWith();
    await plantDeletion(one.t.tenantId, 'running', {});
    const refused = conflict('deletion_running');
    expect(await both(one)).toMatchObject({ open: refused, cancel: refused });
    expect(await taskIds()).toEqual([]);
    expect(await actionsOf(one.t)).toEqual([]);
    expect(await refundRowsOf(one.p)).toMatchObject([{ state: 'asked' }]);
  });

  it('that closed the database: deletion_begun, Stripe not asked and no row', async () => {
    const one = await closedWith();
    await plantDeletion(one.t.tenantId, 'failed', { ...LINE, phase: 'purge' });
    const setHosting = (state: string) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2, null)', [one.t.tenantId, state]),
      );
    await setHosting('read_only');
    const seen = looking();
    const refused = conflict('deletion_begun');
    expect(await both(one)).toMatchObject({ open: refused, cancel: refused });
    expect(seen.looks).toBe(0);
    await setHosting('active');
    await dropDeletions(one.t.tenantId);
    expect(await actionsOf(one.t)).toEqual([]);
    expect(await refundRowsOf(one.p)).toMatchObject([{ state: 'asked', error_code: null }]);
  });
});

describe('the one order', () => {
  it('killed between the tenant’s change and the end of the task: interrupted, and asked again it is settled', async () => {
    const { t, p, input } = await closedWith();
    const begun = gate();
    const late = gate();
    seams.beforeEnd = async () => {
      begun.open();
      await late.passed;
    };
    try {
      const first = ask(CANCEL, input);
      await begun.passed;
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'failed' }]);
      // The runner is never heard of again: its lease ends.
      await sql(
        `update platform.staff_tenant_tasks set lease_until = now() - interval '1 second'
          where state = 'running'`,
      );
      await runStaffTasks({ budgetMs: 20_000 });
      expect(await first).toMatchObject(conflict('task_interrupted'));
      expect(await audits(t)).toEqual([]);
      seams.beforeEnd = null;
      const seen = looking();
      const settled = { ...CANCELLED, outcome: 'settled' };
      expect(await ask(CANCEL, input)).toEqual({ status: 200, data: settled });
      expect(seen.looks).toBe(0);
      expect(await audits(t)).toMatchObject([{ action: CANCEL, detail: settled }]);
    } finally {
      late.open();
    }
    await passesEnded();
    expect((await actionsOf(t)).filter((a) => a === 'payments.refund_cancelled')).toHaveLength(1);
    expect(await audits(t)).toHaveLength(1);
  });

  it('Stripe has the refund: it is settled by the reach of the database, not cancelled', async () => {
    const { t, p, input } = await closedWith(true);
    expect(await ask(CANCEL, input)).toEqual({
      status: 200,
      data: { outcome: 'settled', state: 'done', code: null },
    });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
    expect(rig.refundsAt(p.intentId)).toHaveLength(1);
    expect(await actionsOf(t)).not.toContain('payments.refund_cancelled');
  });

  it('a refund of tenant B in an order for A is not found, and B is as it was', async () => {
    const a = await closedWith();
    const b = await closedWith();
    const seen = looking();
    const mixed = { ...a.input, refundId: b.refundId, withoutProvider: true };
    expect(await ask(CANCEL, mixed)).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect(seen.looks).toBe(0);
    expect(await actionsOf(a.t)).toEqual(['staff_access.payments_write']);
    expect(await logOf(b.t)).toEqual([]);
    for (const { p } of [a, b]) {
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
    }
  });

  it('a process without the payment key says so, and nothing is changed', async () => {
    const { t, p, input } = await closedWith();
    withoutKey();
    expect(await ask(CANCEL, input)).toMatchObject(
      conflict('provider_unasked', ['payments_not_configured']),
    );
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
    expect(await actionsOf(t)).toEqual(['staff_access.payments_write']);
    expect(await audits(t)).toEqual([]);
  });
});

describe('the reason', () => {
  /** The rows of the tasks that hold it, whatever the column. */
  const held = async () =>
    (
      await sql(
        `select x.state from platform.staff_tenant_tasks x where x::text like $1 order by x.state`,
        [`%${REASON}%`],
      )
    ).map((r) => r.state);

  it('stands in the two logs, and after the clearing in no row of a task', async () => {
    const { t, input } = await closedWith();
    withoutKey();
    expect(await ask(CANCEL, input)).toMatchObject({ status: 409 });
    vi.unstubAllEnvs();
    rig.use();
    // One that failed gave its input up at once, and its error does not hold it.
    expect(await held()).toEqual([]);
    expect(await ask(CANCEL, input)).toMatchObject({ status: 200 });
    expect(await held()).toEqual(['done']);
    await clearTasks();
    expect(await taskIds()).toHaveLength(2);
    expect(await held()).toEqual([]);

    const own = (await logOf(t)).filter((r) => JSON.stringify(r).includes(REASON));
    expect(own.map((r) => r.action)).toEqual(['payments.refund_cancelled']);
    const told = await sql(
      'select action from platform.staff_audit x where x::text like $1 and target = $2',
      [`%${REASON}%`, `tenant:${t.tenantId}`],
    );
    expect(told).toEqual([{ action: CANCEL }]);
    const tasks = await sql(
      `select action from platform.staff_audit x where x::text like $1 and action like 'staff_task.%'`,
      [`%${REASON}%`],
    );
    expect(tasks).toEqual([]);
  });
});
