// `payments.refunds.open` and `.cancel` (track TWS9-F1, autobuild/archive/TWS9F1/SPEC.md Q45.917,
// Q45.919): staff end a refund of a closed tenant that nobody can settle. What the provider has is
// settled and not cancelled; money that leaves at the same moment is found; nobody else can do it.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/index.ts';
import {
  paymentProvider,
  setPaymentProviderForTests,
} from '../../server/src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../server/src/tenant-payments/refunds.ts';
import { dropDeletions, LINE, plantDeletion } from '../../server/test/tenant-payments/closing.ts';
import {
  type AppRig,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runOnce,
  runRefundJob,
  startPaymentsRig,
  storedPayment,
  toldOf,
} from '../../server/test/tenant-payments/payments-rig.ts';
import type { PayingTenant } from '../../server/test/tenant-payments/support.ts';
import { createDeleteRunner } from '../src/lifecycle/delete.ts';
import { type AdminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import {
  inTenant,
  operationRow,
  quietly,
  runToEnd,
  setStatus,
} from './lifecycle/delete-support.ts';
import { deletionToldOf, endedSince, standing } from './lifecycle/ended-support.ts';
import { adminTestApp, useOwnDatabase } from './staff-tasks/beside.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
useOwnDatabase();
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const HALF = 12_475;
const MINUTE = 60_000;
const staffId = newId();
const CANCELLED = { outcome: 'cancelled', state: 'failed', code: 'cancelled_by_staff' };

let rig: AppRig;
let owner: StaffTestSession;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  rig = await startPaymentsRig();
  owner = await signInStaff('owner');
}, 60_000);
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
});
beforeEach(() => rig.use());
afterEach(() => {
  vi.restoreAllMocks();
  rig.connect.clearFaults();
});

/** The staff API for a session of the role that was signed in `minutes` ago. */
const signedIn = (minutes: number | null, roleKey = 'owner'): AdminTestApp =>
  adminTestApp({
    session: {
      ...{ staffId, roleKey, secondFactor: true },
      ...(minutes === null ? {} : { signedInAt: new Date(Date.now() - minutes * MINUTE) }),
    },
  });
const cancel = (t: PayingTenant, refundId: string, more: Record<string, unknown> = {}) =>
  signedIn(1).call('payments.refunds.cancel', {
    ...{ tenantId: t.tenantId, refundId, reason: 'The customer was paid by transfer' },
    ...more,
  });

/** A payment of the tenant with a refund that was asked for; `made`: Stripe has it, and nobody knows. */
async function asked(t: PayingTenant, made = false): Promise<{ p: Paid; refundId: string }> {
  const p = await rig.paid(t);
  rig.connect.fail('refunds.create', 503, { times: 5 });
  // The limits of a job: Stripe's client asks once. With those of a request it asks three times with
  // half a second between, and the refund is `asked` all the same; the 100 rounds slept 100 s so.
  setPaymentProviderForTests(paymentProvider({ budgetMs: 20_000 }));
  await quietly(() =>
    refundPayment(
      t.db,
      { userId: newId(), staffId: null, requestId: 'cancel-test' },
      { paymentId: p.paymentId, amountMinor: HALF, commandId: newId() },
    ),
  ).finally(() => setPaymentProviderForTests(undefined));
  rig.connect.clearFaults();
  const [row] = await refundRowsOf(p);
  expect(row).toMatchObject({ state: 'asked' });
  if (made) {
    // The sender died with Stripe's answer: the money left, and our row says `asked`.
    const stop = rig.connect.onRequest(({ op, phase }) => {
      if (op === 'refunds.create' && phase === 'done') rig.connect.fail('sessions.read', 503);
    });
    await quietly(() => runRefundJob(t, row?.id as string).catch(() => {}));
    stop();
    rig.connect.clearFaults();
    expect(rig.refundsAt(p.intentId)).toHaveLength(1);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
  }
  return { p, refundId: row?.id as string };
}
/** The closed tenant of one refund. */
async function closedWith(made = false) {
  const t = await plannedTenant(rig);
  const one = await asked(t, made);
  await setStatus(t.tenantId, 'closed');
  return { t, ...one };
}
const atStripe = (p: Paid) => rig.refundsAt(p.intentId).map((r) => r.amount);
/** The run that the cancel planned, now: the youngest of the refund. */
async function runLook(t: PayingTenant, refundId: string): Promise<void> {
  const rows = await inTenant(t.tenantId, (q) =>
    q(
      `select id from (select tenant_id, id, topic, payload from tenant.outbox
                       union all select tenant_id, id, topic, payload from tenant.outbox_v2) o
        where tenant_id = $1 and topic = 'job.payments.refund.send' and payload->>'refundId' = $2
        order by id desc limit 1`,
      [t.tenantId, refundId],
    ),
  );
  expect(await runOnce(t, 'payments.refund.send', String(rows[0]?.id))).toBe('done');
}
const staffRows = (refundId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query<{ target: string; detail: Record<string, unknown> }>(
      `select target, detail from platform.staff_audit
        where action = 'payments.refunds.cancel' and detail->>'refundId' = $1`,
      [refundId],
    ),
  );

describe('of a workspace that is not closed (track TUI26)', () => {
  const setDebt = (tenantId: string, days: number | null) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - make_interval(days => $2::int))
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [tenantId, days],
      ),
    );
  const refused = async (t: PayingTenant, refundId: string) => {
    for (const res of [
      await cancel(t, refundId),
      await signedIn(1).call('payments.refunds.open', { tenantId: t.tenantId }),
    ]) {
      expect(res).toMatchObject({ status: 409, data: { data: { reason: 'not_closed' } } });
    }
  };

  it('shut because its subscription ended, its deletion waiting for them: listed and cancelled', async () => {
    const t = await plannedTenant(rig);
    const { p, refundId } = await asked(t);
    // Open still: nobody but the provider decides of its refunds.
    await refused(t, refundId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.subscription where reference_id = $1::uuid', [t.tenantId]),
    );
    await endedSince(t.tenantId, 100);
    const opId = await deletionToldOf(t.tenantId);
    await quietly(() =>
      runToEnd(opId, { runner: createDeleteRunner({ cancelSubscriptions: false }) }),
    );
    expect(await operationRow(opId)).toMatchObject({
      state: 'queued',
      progress: { waitingFor: 'refunds', refunds: 1 },
    });
    expect(await standing(t.tenantId)).toMatchObject({ status: 'active', state: 'shut' });
    expect(
      await signedIn(null).call('payments.refunds.open', { tenantId: t.tenantId }),
    ).toMatchObject({ status: 200, data: { refunds: [{ id: refundId }], total: 1 } });
    expect(await cancel(t, refundId)).toEqual({ status: 200, data: CANCELLED });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'failed' }]);
  });

  it('shut for a debt: refused, for it can pay and go on', async () => {
    const t = await plannedTenant(rig);
    const { p, refundId } = await asked(t);
    await setDebt(t.tenantId, 200);
    expect(await standing(t.tenantId)).toMatchObject({ status: 'active', state: 'shut' });
    await refused(t, refundId);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
  });
});

describe('payments.refunds.open', () => {
  it('shows the open refunds with amount, age and code, and no person', async () => {
    const { t, p, refundId } = await closedWith();
    const res = await signedIn(null).call('payments.refunds.open', { tenantId: t.tenantId });
    expect(res).toEqual({
      status: 200,
      data: {
        refunds: [
          {
            ...{ id: refundId, amountMinor: HALF, currency: p.input.currency },
            ...{ askedAt: expect.any(String), code: null },
          },
        ],
        total: 1,
      },
    });
    const text = JSON.stringify(res.data);
    expect(text).not.toContain(p.paymentId);
    expect(text).not.toContain('@');
    await cancel(t, refundId);
    expect(
      (await signedIn(null).call('payments.refunds.open', { tenantId: t.tenantId })).data,
    ).toEqual({ refunds: [], total: 0 });
  });
});

describe('payments.refunds.cancel', () => {
  it('the provider does not have it: failed, with the reason in both logs, and the admins are told', async () => {
    const { t, p, refundId } = await closedWith();
    const reason = `The customer was paid by transfer ${'x'.repeat(300)}`;
    expect(await cancel(t, refundId, { reason })).toEqual({ status: 200, data: CANCELLED });
    expect(await refundRowsOf(p)).toMatchObject([
      { state: 'failed', error_code: 'cancelled_by_staff', provider_refund_id: null },
    ]);
    expect(atStripe(p)).toEqual([]);
    const log = await inTenant(t.tenantId, (q) =>
      q(
        `select a.action, a.actor_staff_id::text as staff, a.detail
           from (select tenant_id, action, actor_staff_id, detail from tenant.audit_log
                 union all
                 select tenant_id, action, actor_staff_id, detail from tenant.audit_log_v2) a
          where a.tenant_id = $1 and a.action in ('payments.refund_cancelled', 'staff_access.payments_write')
          order by a.action`,
        [t.tenantId],
      ),
    );
    expect(log).toMatchObject([
      { action: 'payments.refund_cancelled', staff: staffId, detail: { refundId, reason } },
      { action: 'staff_access.payments_write', staff: staffId },
    ]);
    expect(await staffRows(refundId)).toMatchObject([
      { target: `tenant:${t.tenantId}`, detail: { reason, ...CANCELLED } },
    ]);
    expect((await toldOf(p)).map(([code]) => code)).toContain('refund_failed');
    // The job of the refund finds nothing to do, and a second cancel changes nothing.
    await runLook(t, refundId);
    expect(atStripe(p)).toEqual([]);
    expect(await cancel(t, refundId)).toEqual({
      status: 200,
      data: { ...CANCELLED, outcome: 'settled' },
    });
  });

  it('the provider already has it: settled, not cancelled', async () => {
    const { t, p, refundId } = await closedWith(true);
    expect(await cancel(t, refundId)).toEqual({
      status: 200,
      data: { outcome: 'settled', state: 'done', code: null },
    });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: HALF });
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    expect(atStripe(p)).toEqual([HALF]);
  });

  it('the provider has it and this process does not know its purpose: a job settles it', async () => {
    const { t, p, refundId } = await closedWith(true);
    const purpose = (to: string) =>
      inTenant(t.tenantId, (q) =>
        q('update tenant.payments set purpose = $2 where tenant_id = $1', [t.tenantId, to]),
      );
    await purpose('test.elsewhere');
    expect(await cancel(t, refundId)).toEqual({
      status: 200,
      data: { outcome: 'settling', state: 'asked', code: null },
    });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
    await purpose('test.effect');
    await runLook(t, refundId);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done' }]);
    expect(atStripe(p)).toEqual([HALF]);
  });

  /** What the hosted staff app is: a process that does not know what the payment is for. */
  const purposeOf = (t: PayingTenant, to: string) =>
    inTenant(t.tenantId, (q) =>
      q('update tenant.payments set purpose = $2 where tenant_id = $1', [t.tenantId, to]),
    );

  it('the account was gone and answers again: the job settles what the provider has', async () => {
    const { t, p, refundId } = await closedWith(true);
    await inTenant(t.tenantId, (q) =>
      q(`update tenant.payment_refunds set error_code = 'account_closed' where tenant_id = $1`, [
        t.tenantId,
      ]),
    );
    await purposeOf(t, 'test.elsewhere');
    expect((await cancel(t, refundId)).data).toMatchObject({ outcome: 'settling' });
    await purposeOf(t, 'test.effect');
    await runLook(t, refundId);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
    expect(atStripe(p)).toEqual([HALF]);
  });

  it('an earlier deletion keeps every job from settling: it says so, and staff can end it', async () => {
    const { t, p, refundId } = await closedWith(true);
    // It failed in the purge, and the owner opened the database again (docs/RUNBOOK.md).
    await plantDeletion(t.tenantId, 'failed', { ...LINE, phase: 'purge' });
    try {
      await purposeOf(t, 'test.elsewhere');
      expect(await cancel(t, refundId)).toMatchObject({
        status: 409,
        data: { data: { reason: 'provider_unasked', fields: ['cannot_settle'] } },
      });
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
      expect((await cancel(t, refundId, { withoutProvider: true })).data).toEqual(CANCELLED);
      expect(atStripe(p)).toEqual([HALF]);
    } finally {
      await dropDeletions(t.tenantId);
    }
  });

  it('opened again while the provider is asked: refused, and the refund stands', async () => {
    const { t, p, refundId } = await closedWith();
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op === 'sessions.read' && phase === 'done') await setStatus(t.tenantId, 'active');
    });
    expect(await cancel(t, refundId)).toMatchObject({
      status: 409,
      data: { data: { reason: 'not_closed' } },
    });
    stop();
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
  });

  it('the provider cannot be asked: it says so, and only a second, explicit word cancels', async () => {
    const { t, p, refundId } = await closedWith();
    rig.connect.fail('sessions.read', 503, { times: 50 });
    const first = await cancel(t, refundId);
    expect(first).toMatchObject({
      status: 409,
      data: { data: { reason: 'provider_unasked', fields: [expect.any(String)] } },
    });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked' }]);
    expect(await staffRows(refundId)).toEqual([]);
    expect(await cancel(t, refundId, { withoutProvider: true })).toEqual({
      status: 200,
      data: CANCELLED,
    });
    expect((await toldOf(p)).map(([code]) => code)).toContain('refund_unclear');
    expect(await staffRows(refundId)).toMatchObject([{ detail: { withoutProvider: true } }]);
  });

  it('an account that is gone: the same, and no look is planned', async () => {
    const { t, p, refundId } = await closedWith();
    await rig.during(async () => rig.connect.revokeAccess(t.accountId));
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.payment_accounts set state = 'closed' where tenant_id = $1::uuid`, [
        t.tenantId,
      ]),
    );
    expect(await cancel(t, refundId)).toMatchObject({
      status: 409,
      data: { data: { reason: 'provider_unasked', fields: ['account_revoked'] } },
    });
    expect((await cancel(t, refundId, { withoutProvider: true })).data).toEqual(CANCELLED);
    expect(await refundRowsOf(p)).toMatchObject([{ error_code: 'cancelled_by_staff' }]);
  });

  it('cancelled while the job sends: the money that left is found and the state is done', async () => {
    const { t, p, refundId } = await closedWith();
    // The sender read `asked` and stands before Stripe with its call.
    let arrived = () => {};
    const standing = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    let letGo = () => {};
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'refunds.create' || phase !== 'received') return;
      arrived();
      await gate;
    });
    const sending = runRefundJob(t, refundId);
    await standing;
    expect((await cancel(t, refundId)).data).toEqual(CANCELLED);
    letGo();
    expect(await sending).toBe('done');
    stop();
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('100 rounds against the job, every third one dies with its answer: never lost, never twice', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await plannedTenant(rig);
    const rounds: Awaited<ReturnType<typeof asked>>[] = [];
    for (let i = 0; i < 100; i += 1) rounds.push(await asked(t));
    await setStatus(t.tenantId, 'closed');
    const seen = { cancelled: 0, sent: 0, both: 0 };
    for (const [i, { p, refundId }] of rounds.entries()) {
      const dies = i % 3 === 2;
      const stop = rig.connect.onRequest(({ op, phase }) => {
        // As a process that is killed with Stripe's answer: nothing after it is stored.
        if (dies && op === 'refunds.create' && phase === 'done') {
          rig.connect.fail('sessions.read', 503);
        }
      });
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const [, answer] = await Promise.all([
        runRefundJob(t, refundId).catch(() => {}),
        pause((i * 7) % 60).then(() => cancel(t, refundId, { withoutProvider: false })),
      ]);
      stop();
      rig.connect.clearFaults();
      const outcome = (answer.data as { outcome?: string }).outcome;
      if (outcome === 'cancelled') await runLook(t, refundId);
      const sent = atStripe(p);
      const [row] = await refundRowsOf(p);
      expect(sent.length, `round ${i}`).toBeLessThanOrEqual(1);
      if (sent.length === 1 && row?.state === 'asked') {
        // The sender died and the cancel could not ask: still open, and the next one settles it.
        expect((await cancel(t, refundId)).data).toMatchObject({ outcome: 'settled' });
      }
      const [now] = await refundRowsOf(p);
      expect(now?.state, `round ${i}`).toBe(sent.length === 1 ? 'done' : 'failed');
      expect(await refundEffectsOf(p), `round ${i}`).toEqual(sent);
      if (sent.length === 0) seen.cancelled += 1;
      else if (outcome === 'cancelled') seen.both += 1;
      else seen.sent += 1;
    }
    // Both orders were met.
    expect(seen.sent + seen.both).toBeGreaterThan(0);
    expect(seen.cancelled + seen.both).toBeGreaterThan(0);
  }, 400_000);
});

describe('who may, and of what', () => {
  let one: Awaited<ReturnType<typeof closedWith>>;
  beforeAll(async () => {
    rig.use();
    one = await closedWith();
  }, 60_000);
  afterAll(async () => {
    expect(await refundRowsOf(one.p)).toMatchObject([{ state: 'asked', error_code: null }]);
    expect(await staffRows(one.refundId)).toEqual([]);
  });
  const input = () => ({
    ...{ tenantId: one.t.tenantId, refundId: one.refundId, reason: 'why', withoutProvider: true },
  });

  it('of another tenant: not found', async () => {
    const other = await closedWith();
    const mixed = { ...input(), refundId: other.refundId };
    expect((await signedIn(1).call('payments.refunds.cancel', mixed)).status).toBe(404);
    expect(await refundRowsOf(other.p)).toMatchObject([{ state: 'asked' }]);
    expect(
      (await signedIn(1).call('payments.refunds.cancel', { ...input(), tenantId: newId() })).status,
    ).toBe(404);
  });

  it('of an open workspace: refused, the list too', async () => {
    await setStatus(one.t.tenantId, 'active');
    try {
      for (const procedure of ['payments.refunds.cancel', 'payments.refunds.open']) {
        expect(await signedIn(1).call(procedure, input()), procedure).toMatchObject({
          status: 409,
          data: { data: { reason: 'not_closed' } },
        });
      }
    } finally {
      await setStatus(one.t.tenantId, 'closed');
    }
  });

  it('without a reason, or with one that is too long: refused', async () => {
    for (const reason of ['', '   ', 'x'.repeat(501)]) {
      const res = await signedIn(1).call('payments.refunds.cancel', { ...input(), reason });
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({ data: { issues: [{ path: 'reason' }] } });
    }
    const bad = { ...input(), refundId: 'x' };
    expect((await signedIn(1).call('payments.refunds.cancel', bad)).status).toBe(422);
  });

  it('without the permission: refused', async () => {
    for (const role of ['support', 'nobody']) {
      for (const procedure of ['payments.refunds.cancel', 'payments.refunds.open']) {
        expect((await signedIn(1, role).call(procedure, input())).status).toBe(403);
      }
    }
  });

  it('with an old sign-in, or one that does not say its time: refused', async () => {
    for (const minutes of [16, null, Number.NaN]) {
      const res = await signedIn(minutes).call('payments.refunds.cancel', input());
      expect(res.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
    }
    // The real session says when it began.
    const app = staffApp();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update staff.session set created_at = now() - interval '16 minutes' where user_id = $1::uuid`,
        [owner.staffId],
      ),
    );
    const late = await app.call('payments.refunds.cancel', input(), owner.cookie);
    expect(late.data).toMatchObject({ code: 'SIGNIN_REQUIRED' });
    const again = await signInStaff('owner');
    const wrong = { ...input(), refundId: newId() };
    expect((await app.call('payments.refunds.cancel', wrong, again.cookie)).status).toBe(404);
  });

  it("from a tenant's member, or without a session: refused", async () => {
    const app = staffApp();
    for (const cookie of ['', 'erp.session_token=member']) {
      expect((await app.call('payments.refunds.cancel', input(), cookie)).status).toBe(401);
    }
    const client = await rig.app.fetch(
      new Request('https://app.erp.test/api/rpc/payments/refunds/cancel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ json: input() }),
      }),
    );
    expect([401, 403, 404]).toContain(client.status);
  });
});
