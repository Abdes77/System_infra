// A deletion waits for the refunds of the tenant's own payments that nobody knows the end of (track
// TWS9-F1, autobuild/archive/TWS9F1/SPEC.md Q45.915, Q45.916, Q45.919), automatic or of staff: in `check`,
// before anything is done, and once more in the transaction that ends the writes. And the rows of the
// tables it keeps are those that stand at that moment. The writes come from connections of the client
// app, the deletion has its own.
import {
  closeTenantToChanges,
  commitChange,
  getTenantDb,
  type SqlRunner,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTickReach } from '../../../db/src/reach.ts';
import {
  documentWrite,
  fullRow,
  must,
  newEntity,
  put,
} from '../../../db/test/documents/support.ts';
import '../../src/index.ts';
import { refundPayment } from '../../../server/src/tenant-payments/refunds.ts';
import {
  type AppRig,
  type Paid,
  plannedTenant,
  refundRowsOf,
  runRefundJob,
  startPaymentsRig,
  storedPayment,
} from '../../../server/test/tenant-payments/payments-rig.ts';
import type { PayingTenant } from '../../../server/test/tenant-payments/support.ts';
import { DELETION_REFUNDS_RULE, DELETION_STUCK_RULE } from '../../src/lifecycle/alert-rules.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  type DeleteRunnerOptions,
} from '../../src/lifecycle/delete.ts';
import { CANCEL_SETTLES_MINUTES } from '../../src/lifecycle/open-refunds.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import type { RetainedTable } from '../../src/lifecycle/retained.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  giveBillingUser,
  inTenant,
  operationRow,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setAutoDelete,
  setStatus,
  stubStores,
} from './delete-support.ts';
import { deletionToldOf, endedSince, expectGivenBack, standing } from './ended-support.ts';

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

const seams = vi.hoisted(() => ({
  reads: new Map<string, number>(),
  down: new Set<string>(),
  /** Tenants whose next closing fails at its commit, and nothing proves that they are open. */
  lost: new Set<string>(),
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    closeTenantUnless: (async (tenantId, keep, env) => {
      if (!seams.lost.delete(tenantId)) return real.closeTenantUnless(tenantId, keep, env);
      const failing: typeof keep = async (tx, wasOpen) => {
        if (await keep(tx, wasOpen)) return true;
        throw new Error('the answer of the commit was lost');
      };
      return real.closeTenantUnless(tenantId, failing, env).catch((error) => {
        throw error instanceof real.TenantNotClosedError ? error.cause : error;
      });
    }) as typeof real.closeTenantUnless,
    getTenantDb: ((tenantId: string, role?: never) => {
      const db = real.getTenantDb(tenantId, role);
      // Only a watched tenant: a handle that is not from `getTenantDb` itself writes nothing. The
      // deletion names no role: its tick opens the database by the reach.
      const isDeletion = role === undefined && inTickReach();
      if (!isDeletion || !(seams.reads.has(tenantId) || seams.down.has(tenantId))) return db;
      return {
        ...db,
        read: ((fn: never) => {
          seams.reads.set(tenantId, (seams.reads.get(tenantId) ?? 0) + 1);
          if (seams.down.has(tenantId)) return Promise.reject(new Error('no connection'));
          return db.read(fn);
        }) as typeof db.read,
      };
    }) as typeof real.getTenantDb,
  };
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const HALF = 12_475;
const TABLES = ['payment_events', 'payment_refunds', 'payments'];
const staffId = newId();

let rig: AppRig;
beforeAll(async () => {
  stubStores();
  resetJobs();
  registerServerJobs();
  rig = await startPaymentsRig();
}, 60_000);
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
});
beforeEach(() => rig.use());
afterEach(() => {
  seams.down.clear();
  seams.lost.clear();
  rig.connect.clearFaults();
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** A refund that was asked for and not made: Stripe gives no answer. Answers its id. */
async function askRefund(p: Paid): Promise<string> {
  rig.connect.fail('refunds.create', 503, { times: 5 });
  await quietly(() =>
    refundPayment(
      p.t.db,
      { userId: newId(), staffId: null, requestId: 'refund-waits' },
      { paymentId: p.paymentId, amountMinor: HALF, commandId: newId() },
    ),
  );
  rig.connect.clearFaults();
  const asked = (await refundRowsOf(p)).filter((r) => r.state === 'asked');
  expect(asked).toHaveLength(1);
  return asked[0]?.id as string;
}
/** A posted invoice of the tenant; answers its id. */
const postInvoice = (t: PayingTenant) =>
  inTenant(t.tenantId, async (query) => {
    const c = { query } as SqlRunner;
    await documentWrite(c, true);
    const invoice = await fullRow(c, 'rt_invoice', t.tenantId, {
      legal_entity_id: await newEntity(c, t.tenantId),
      status: 'draft',
      number: `F-${newId()}`,
      posted_at: '2026-05-02T00:00:00Z',
    });
    await put(c, 'rt_invoice', invoice);
    await must(c, `update tenant.rt_invoice set status = 'posted' where id = $1::uuid`, [
      invoice.id,
    ]);
    await documentWrite(c, false);
    return String(invoice.id);
  });
const setRefund = (t: PayingTenant, id: string, change: string) =>
  inTenant(t.tenantId, (q) =>
    q(`update tenant.payment_refunds set ${change} where tenant_id = $1 and id = $2`, [
      t.tenantId,
      id,
    ]),
  );

interface World {
  t: PayingTenant;
  opId: string;
  /** The time of both clocks of the deletion. */
  now: Date;
}
/** `ended`: automatic too, of a workspace that is not closed, only shut (track TUI26, D8). */
type Kind = 'staff' | 'automatic' | 'ended';

/** A deletion of the closed tenant that may run now; an automatic one was told 8 days ago. */
async function deletionOf(t: PayingTenant, kind: Kind): Promise<World> {
  const now = new Date();
  if (kind === 'staff') {
    await setStatus(t.tenantId, 'closed');
    return {
      t,
      opId: (await createOperation(t.tenantId, 'delete', { requestedBy: staffId })).id,
      now,
    };
  }
  if (kind === 'ended') {
    await sql('delete from auth.subscription where reference_id = $1::uuid', [t.tenantId]);
    await endedSince(t.tenantId, 100);
    return { t, opId: await deletionToldOf(t.tenantId), now };
  }
  await sql(
    `update platform.tenants set status = 'closed', closed_at = now() - interval '100 days'
      where id = $1::uuid`,
    [t.tenantId],
  );
  await setAutoDelete(t.tenantId);
  await giveBillingUser(t.tenantId);
  const { id: opId } = await createOperation(t.tenantId, 'delete', { reason: 'automatic' });
  await sql(
    `update platform.tenant_operations
        set created_at = now() - interval '10 days', notice_sent_at = now() - interval '8 days',
            not_before = now() - interval '1 day'
      where id = $1::uuid`,
    [opId],
  );
  return { t, opId, now };
}

/** Runs the deletion until it ends or waits; `hours` later than the last time. */
async function go(w: World, options: DeleteRunnerOptions = {}, hours = 2, maxRuns = 200) {
  w.now = new Date(w.now.getTime() + hours * HOUR);
  const { state } = await quietly(() =>
    runToEnd(w.opId, {
      runner: createDeleteRunner({ cancelSubscriptions: false, onlyTables: TABLES, ...options }),
      base: w.now,
      databaseNow: async () => w.now,
      maxRuns,
    }),
  );
  return state;
}
const row = async (w: World) => {
  const found = await operationRow(w.opId);
  if (!found) throw new Error('no operation');
  return found;
};
/** It waits: queued for an hour later, with the reason and the number, and nothing is removed. */
async function expectWaits(w: World, refunds: number) {
  const { state, error_code, not_before, progress, cursor } = await row(w);
  expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
  const wait = not_before.getTime() - w.now.getTime();
  expect(wait).toBeGreaterThanOrEqual(HOUR);
  expect(wait).toBeLessThan(HOUR + 10 * 60_000);
  expect(progress).toMatchObject({ waitingFor: 'refunds', refunds });
  expect(typeof progress.waitingSince).toBe('string');
  expect(progress).not.toHaveProperty('removalStartedAt');
  expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(1);
  expect(await payments(w)).toBe(1);
  expect(await hosted(w)).not.toBe('read_only');
}
const payments = async (w: World): Promise<number> =>
  inTenant(w.t.tenantId, async (q) => {
    const [found] = await q('select count(*)::int as n from tenant.payments where tenant_id = $1', [
      w.t.tenantId,
    ]);
    return Number(found?.n);
  });
const hosted = (w: World) =>
  inTenant(w.t.tenantId, async (q) => {
    const [found] = await q('select state from hosting.tenants where tenant_id = $1', [
      w.t.tenantId,
    ]);
    return found ? String(found.state) : null;
  });
async function expectGone(w: World) {
  expect(await row(w)).toMatchObject({ state: 'done', error_code: null });
  expect((await row(w)).progress).not.toHaveProperty('waitingFor');
  expect(await platformCount('platform.tenants where id = $1::uuid', w.t.tenantId)).toBe(0);
  expect(await payments(w)).toBe(0);
}

/**
 * A workspace that was given back has its waiting events pointed at once more (`sendWaitingEvents`); the queue
 * takes one of two. Here that is done by hand, for `runRefundJob` wants one.
 */
const onePointer = (t: PayingTenant) =>
  withConn('dispatch', 'tenant', (c) =>
    c.query(
      `delete from jobs.due d using jobs.due e
        where d.tenant_id = $1::uuid and e.outbox_id = d.outbox_id and e.ctid < d.ctid`,
      [t.tenantId],
    ),
  );

/** A tenant with one payment and a refund of it that is `asked`. */
async function withRefund() {
  const t = await plannedTenant(rig);
  const p = await rig.paid(t);
  return { t, p, refundId: await askRefund(p) };
}

describe('refunds nobody knows the end of', () => {
  it('found after the closing of a shut workspace: given back in one act, whatever dies then; a debt since its end changes nothing', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'ended');
    // An invoice of it that nobody paid since its end: it is as gone as before.
    await sql(
      `update platform.tenant_billing set past_due_since = now() - interval '50 days' where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    await sql(
      `update platform.tenant_billing set clock_event_at = now() - interval '100 days' where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    let refundId = '';
    let dies = true;
    const state = await go(
      w,
      {
        afterLine: async () => {
          expect(await standing(t.tenantId)).toMatchObject({ status: 'closed' });
          refundId = await askRefund(p);
        },
        afterGivenBack: () => {
          if (!dies) return;
          dies = false;
          throw new Error('test death');
        },
      },
      2,
      1,
    );
    expect(state).toBe('running');
    await expectGivenBack(t.tenantId, w.opId);
    expect((await row(w)).cursor).toMatchObject({ phase: 'retain', waiting: { for: 'refunds' } });
    await go(w);
    await expectWaits(w, 1);
    await expectGivenBack(t.tenantId, w.opId);
    // Staff are told after 30 days, as of a closed one.
    const late = { now: new Date(w.now.getTime() + 31 * DAY), tenantIds: [t.tenantId] };
    expect(await DELETION_REFUNDS_RULE.evaluate(late)).toMatchObject([
      { subjectId: t.tenantId, params: { refunds: 1 } },
    ]);
    await onePointer(t);
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
  }, 60_000);

  it.each(['staff', 'automatic', 'ended'] as const)(
    'a deletion waits for a refund that is asked, and goes on when it is done: %s',
    async (kind) => {
      const { t, p, refundId } = await withRefund();
      const w = await deletionOf(t, kind);
      const phases: DeletePhase[] = [];
      const afterPhase = (next: DeletePhase) => void phases.push(next);
      expect(await go(w, { afterPhase })).toBe('queued');
      await expectWaits(w, 1);
      const { waitingSince } = (await row(w)).progress;
      // Whatever its code says.
      for (const code of ['refund_stuck', 'account_closed']) {
        await setRefund(t, refundId, `error_code = '${code}'`);
        await go(w, { afterPhase });
        await expectWaits(w, 1);
      }
      expect((await row(w)).progress.waitingSince).toBe(waitingSince);
      // Not even the first phase ended.
      expect(phases).toEqual([]);
      await setRefund(t, refundId, 'error_code = null');
      expect(await runRefundJob(t, refundId)).toBe('done');
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'done' }]);
      await go(w);
      await expectGone(w);
    },
    60_000,
  );

  it.each(['staff', 'automatic', 'ended'] as const)(
    'a refund asked for after check is seen before anything is removed: %s',
    async (kind) => {
      const t = await plannedTenant(rig);
      const p = await rig.paid(t);
      const w = await deletionOf(t, kind);
      let refundId = '';
      // A member's call that began before the closing, so late that the deletion is past its line.
      await go(w, {
        afterLine: async () => {
          expect((await row(w)).cursor.removalStartedAt).not.toBeNull();
          refundId = await askRefund(p);
        },
      });
      await expectWaits(w, 1);
      if (kind === 'ended') await expectGivenBack(t.tenantId, w.opId);
      // Still there: it asks before it does anything again.
      await go(w);
      await expectWaits(w, 1);
      if (kind === 'ended') await onePointer(t);
      expect(await runRefundJob(t, refundId)).toBe('done');
      expect(rig.refundsAt(p.intentId).map((r) => r.status)).toEqual(['succeeded']);
      await go(w);
      await expectGone(w);
      // One audit log, no row twice, the settlement in it.
      const ids: unknown[] = [];
      const actions: unknown[] = [];
      for (const f of await registered(t.tenantId)) {
        for (const line of await retainedLines(f.object_key)) {
          ids.push(line.id);
          actions.push(line.action);
        }
      }
      expect(new Set(ids).size).toBe(ids.length);
      expect(actions).toEqual(expect.arrayContaining(['payments.refund', 'payments.event']));
    },
    60_000,
  );

  it('one whose reservation is not committed at the line is waited for, and holds it', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    let writer: Promise<unknown> = Promise.resolve();
    await go(w, {
      afterLine: () =>
        new Promise<void>((written, failed) => {
          writer = commitChange(getTenantDb(t.tenantId, 'client'), {
            actor: { userId: newId(), staffId: null, requestId: 'refund-late' },
            action: 'payments.refund',
            object: { kind: 'payment', id: p.paymentId },
            authorize: async () => {},
            validate: async () => {},
            apply: async (tx: TenantWriteTx) => {
              await tx.query(
                `insert into tenant.payment_refunds
                   (tenant_id, id, payment_id, command_id, amount_minor, state)
                 values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 100, 'asked')`,
                [t.tenantId, newId(), p.paymentId, newId()],
              );
              written();
              await new Promise((resolve) => setTimeout(resolve, 400));
            },
            audit: () => ({}),
            events: () => [{ topic: 'test.late', payload: {} }],
          });
          writer.catch(failed);
        }),
    });
    await writer;
    await expectWaits(w, 1);
  }, 60_000);

  it('an event that comes while the mark stands, before it is taken back, is not lost', async () => {
    const { t, p, refundId } = await withRefund();
    await setRefund(t, refundId, `state = 'failed'`);
    const w = await deletionOf(t, 'staff');
    // Given back by hand at Stripe: only this event says so.
    const [event] = await rig.during(() => rig.connect.refundByHand(p.intentId, 500));
    const answers: number[] = [];
    await go(w, {
      afterLine: async () => {
        await setRefund(t, refundId, `state = 'asked'`);
        answers.push(await rig.send(event as never));
      },
    });
    expect(answers).toEqual([200]);
    await expectWaits(w, 1);
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 500 });
  }, 60_000);

  it('after 30 days staff are told once, and it still waits', async () => {
    const { t, refundId } = await withRefund();
    const w = await deletionOf(t, 'staff');
    await go(w);
    const since = Date.parse(String((await row(w)).progress.waitingSince));
    const alert = (days: number, ms = 0) =>
      DELETION_REFUNDS_RULE.evaluate({
        now: new Date(since + days * DAY + ms),
        tenantIds: [t.tenantId],
      });
    expect(await alert(30, -1)).toEqual([]);
    const told = [
      {
        key: `deletion_refunds:${t.tenantId}`,
        subjectId: t.tenantId,
        params: { tenantId: t.tenantId, refunds: 1 },
      },
    ];
    expect(await alert(30)).toEqual(told);
    // It goes on waiting under the same key, also while a slice of it runs: one alert, told once.
    await go(w, {}, 31 * 24);
    await expectWaits(w, 1);
    expect(await alert(32)).toEqual(told);
    await sql(`update platform.tenant_operations set state = 'running' where id = $1`, [w.opId]);
    expect(await alert(32)).toEqual(told);
    await sql(`update platform.tenant_operations set state = 'queued' where id = $1`, [w.opId]);
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
    expect(await alert(60)).toEqual([]);
  }, 60_000);

  it('a refund whose account is closed holds the deletion until it is cancelled', async () => {
    const { t, refundId } = await withRefund();
    await sql(`update platform.payment_accounts set state = 'closed' where tenant_id = $1::uuid`, [
      t.tenantId,
    ]);
    await setRefund(t, refundId, `error_code = 'account_closed'`);
    const w = await deletionOf(t, 'staff');
    await go(w);
    await expectWaits(w, 1);
    // As the cancel by staff leaves it. A sender that was under way gets its time to be found.
    await setRefund(
      t,
      refundId,
      `state = 'failed', error_code = 'cancelled_by_staff', updated_at = now()`,
    );
    await go(w);
    await expectWaits(w, 1);
    await setRefund(
      t,
      refundId,
      `updated_at = now() - interval '${CANCEL_SETTLES_MINUTES} minutes'`,
    );
    await go(w);
    await expectGone(w);
  }, 60_000);

  it('staff cancel it while the deletion waits, and the deletion ends', async () => {
    const { t, p, refundId } = await withRefund();
    const w = await deletionOf(t, 'staff');
    await go(w);
    await expectWaits(w, 1);
    const app = adminTestApp({
      session: { staffId, roleKey: 'owner', secondFactor: true, signedInAt: new Date() },
    });
    const input = { tenantId: t.tenantId, refundId, reason: 'paid by transfer' };
    expect(await app.call('payments.refunds.cancel', input)).toMatchObject({
      status: 200,
      data: { outcome: 'cancelled' },
    });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'failed' }]);
    await go(w);
    await expectWaits(w, 1);
    await setRefund(t, refundId, `updated_at = now() - interval '16 minutes'`);
    await go(w);
    await expectGone(w);
  }, 60_000);

  it('no answer about them: nothing is removed, and it says so', async () => {
    const { t } = await withRefund();
    const w = await deletionOf(t, 'staff');
    seams.down.add(t.tenantId);
    await go(w, {}, 2, 1);
    expect(await row(w)).toMatchObject({ state: 'running', error_code: 'refunds_unreadable' });
    seams.down.clear();
    await go(w);
    await expectWaits(w, 1);
  }, 60_000);

  it('its database gives no answer while it waits: staff are told that, and the wait counts on', async () => {
    const { t, refundId } = await withRefund();
    const w = await deletionOf(t, 'automatic');
    const soon = (days: number) => ({
      now: new Date(w.now.getTime() + days * DAY),
      tenantIds: [t.tenantId],
    });
    await go(w);
    await expectWaits(w, 1);
    const { waitingSince } = (await row(w)).progress;
    expect(await DELETION_STUCK_RULE.evaluate(soon(5))).toEqual([]);
    seams.down.add(t.tenantId);
    expect(await go(w)).toBe('queued');
    expect((await row(w)).progress).not.toHaveProperty('waitingFor');
    expect(await DELETION_STUCK_RULE.evaluate(soon(5))).toHaveLength(1);
    seams.down.clear();
    await go(w);
    await expectWaits(w, 1);
    expect((await row(w)).progress.waitingSince).toBe(waitingSince);
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
  }, 60_000);

  it('an invoice posted while it waits at the line is kept: the documents are written anew', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const first = await postInvoice(t);
    const w = await deletionOf(t, 'staff');
    let refundId = '';
    let lines = 0;
    const options: DeleteRunnerOptions = {
      afterLine: async () => {
        lines += 1;
        if (lines === 1) refundId = await askRefund(p);
      },
    };
    await go(w, options);
    await expectWaits(w, 1);
    const second = await postInvoice(t);
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w, options);
    await expectGone(w);
    // The line with the refund, the one that found the invoice, and the last one.
    expect(lines).toBe(3);
    const kept: Record<string, unknown[]> = {};
    for (const f of await registered(t.tenantId)) {
      if (f.kind !== 'documents') continue;
      const [, ...written] = await retainedLines(f.object_key);
      const ids = written.map((l) => (l as { document?: { id?: unknown } }).document?.id);
      const pass = f.object_key.includes('-pass2') ? 'second' : 'first';
      kept[pass] = [...(kept[pass] ?? []), ...ids].sort();
    }
    expect(kept).toEqual({ first: [first], second: [first, second].sort() });
  }, 60_000);

  it('reopened while it waits, it ends and nothing was done', async () => {
    const { t } = await withRefund();
    const w = await deletionOf(t, 'staff');
    await go(w);
    await setStatus(t.tenantId, 'active');
    expect(await go(w)).toBe('cancelled');
    expect(await row(w)).toMatchObject({ error_code: 'not_closed' });
  }, 60_000);

  it('an earlier deletion closed the database for good: it does not wait for ever, and says how many', async () => {
    const { t } = await withRefund();
    await setStatus(t.tenantId, 'closed');
    const { id } = await createOperation(t.tenantId, 'delete', { requestedBy: staffId });
    await sql(
      `update platform.tenant_operations
          set state = 'failed', error_code = 'purge_refused', cursor = $2::text::jsonb
        where id = $1::uuid`,
      [id, JSON.stringify({ phase: 'purge', removalStartedAt: new Date().toISOString() })],
    );
    // Opened again by staff since (or never closed): asked in full.
    const w = await deletionOf(t, 'staff');
    await go(w);
    await expectWaits(w, 1);
    await closeTenantToChanges(t.tenantId);
    await go(w);
    await expectGone(w);
    expect((await row(w)).result).toMatchObject({ refundsUnsettled: 1 });
    const [audit] = await sql<{ detail: Record<string, unknown> }>(
      `select detail from platform.staff_audit where action = 'lifecycle.delete' and target = $1`,
      [`tenant:${t.tenantId}`],
    );
    expect(audit?.detail).toMatchObject({ refundsUnsettled: 1 });
  }, 60_000);

  /** A deletion that failed, as its cursor says it stood. */
  async function failedDeletion(tenantId: string, cursor: Record<string, unknown>) {
    await setStatus(tenantId, 'closed');
    const { id } = await createOperation(tenantId, 'delete', { requestedBy: staffId });
    await sql(
      `update platform.tenant_operations
          set state = 'failed', error_code = 'PostgresError', cursor = $2::text::jsonb
        where id = $1::uuid`,
      [
        id,
        JSON.stringify({ phase: 'objects', removalStartedAt: new Date().toISOString(), ...cursor }),
      ],
    );
  }
  const setHosted = (t: PayingTenant, state: string) =>
    inTenant(t.tenantId, (q) => q('select hosting.set_state($1, $2, null)', [t.tenantId, state]));
  /** As `expectWaits`, in a database that takes no write for another reason than a deletion. */
  async function expectWaitsClosed(w: World, refunds: number) {
    const { state, error_code, progress, cursor } = await row(w);
    expect({ state, error_code }).toEqual({ state: 'queued', error_code: null });
    expect(progress).toMatchObject({ waitingFor: 'refunds', refunds });
    expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
    expect(cursor).not.toHaveProperty('sealedAt');
    expect(await payments(w)).toBe(1);
  }

  it('a database closed by no deletion holds it, also when an earlier one came to its line', async () => {
    const { t, refundId } = await withRefund();
    await failedDeletion(t.tenantId, {});
    await setHosted(t, 'read_only');
    const w = await deletionOf(t, 'staff');
    await go(w);
    await expectWaitsClosed(w, 1);
    await setHosted(t, 'active');
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
    expect((await row(w)).result).not.toHaveProperty('refundsUnsettled');
  }, 60_000);

  it('the same at the line, and for a deletion that stopped right after its own mark', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    await failedDeletion(t.tenantId, {});
    const w = await deletionOf(t, 'staff');
    let refundId = '';
    await go(w, {
      afterLine: async () => {
        if (refundId) return;
        refundId = await askRefund(p);
        await setHosted(t, 'read_only');
        throw new Error('the process stopped');
      },
    });
    await expectWaitsClosed(w, 1);
    await setHosted(t, 'active');
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
  }, 60_000);

  it('held closed by somebody else it waits at the line while a refund is open, and then ends with nothing removed', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    let refundId = '';
    await go(w, {
      afterLine: async () => {
        if (refundId) return;
        refundId = await askRefund(p);
        await setHosted(t, 'read_only');
      },
    });
    await expectWaitsClosed(w, 1);
    await setRefund(t, refundId, `state = 'done', provider_refund_id = 're_1'`);
    await go(w);
    const { state, error_code, progress, cursor } = await row(w);
    expect({ state, error_code }).toEqual({
      state: 'failed',
      error_code: 'not_closed_for_deletion',
    });
    expect(progress).not.toHaveProperty('waitingFor');
    expect(cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
    expect(await payments(w)).toBe(1);
    expect(await hosted(w)).toBe('read_only');
  }, 60_000);

  it('one that closed the database and came no further is known by it: nothing waits for ever', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const refundId = await askRefund(p);
    expect(await runRefundJob(t, refundId)).toBe('done');
    const first = await deletionOf(t, 'staff');
    // The closing is committed, then the tenant's database gives no answer any more.
    await go(first, { afterLine: async () => void seams.down.add(t.tenantId) });
    expect(await row(first)).toMatchObject({ state: 'failed' });
    expect((await row(first)).cursor).toMatchObject({
      filesRemoved: null,
      sealedAt: expect.any(String),
    });
    expect(await hosted(first)).toBe('read_only');
    seams.down.clear();
    await setRefund(t, refundId, `state = 'asked'`);
    const w = await deletionOf(t, 'staff');
    await go(w);
    await expectGone(w);
    expect((await row(w)).result).toMatchObject({ refundsUnsettled: 1 });
  }, 60_000);

  it('a closing that was undone is not taken for one', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    let refundId = '';
    await go(w, {
      afterLine: async () => {
        refundId = await askRefund(p);
      },
    });
    await expectWaits(w, 1);
    expect((await row(w)).cursor).not.toHaveProperty('sealedAt');
    await setHosted(t, 'read_only');
    await go(w);
    await expectWaitsClosed(w, 1);
    await setHosted(t, 'active');
    expect(await runRefundJob(t, refundId)).toBe('done');
    await go(w);
    await expectGone(w);
  }, 60_000);

  it('nor one that failed: proven open, or found open by the next try', async () => {
    // The note of the closing cannot be saved in time: it is undone, and the tenant proven open.
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    let held: Promise<unknown> | undefined;
    const afterLine = () =>
      new Promise<void>((holds, failed) => {
        held = withConn('migrator', 'platform', async (c) => {
          await c.query('begin');
          await c.query('select 1 from platform.tenant_operations where id = $1::uuid for update', [
            w.opId,
          ]);
          holds();
          await new Promise((resolve) => setTimeout(resolve, 4_000));
          await c.query('commit');
        });
        held.catch(failed);
      });
    await go(w, { afterLine }, 2, 1);
    await held;
    expect((await row(w)).cursor).toMatchObject({ removalStartedAt: null, filesRemoved: null });
    expect((await row(w)).cursor).not.toHaveProperty('sealedAt');
    await askRefund(p);
    await setHosted(t, 'read_only');
    await go(w);
    await expectWaitsClosed(w, 1);

    // Nothing proves it: the note stays until the next try finds the tenant open.
    const other = await plannedTenant(rig);
    const q = await rig.paid(other);
    const x = await deletionOf(other, 'staff');
    seams.lost.add(other.tenantId);
    await go(x, {}, 2, 1);
    expect((await row(x)).cursor).toMatchObject({ sealedAt: expect.any(String) });
    expect(await hosted(x)).not.toBe('read_only');
    await askRefund(q);
    await go(x);
    await expectWaits(x, 1);
    expect((await row(x)).cursor).not.toHaveProperty('sealedAt');
    await setHosted(other, 'read_only');
    await go(x);
    await expectWaitsClosed(x, 1);
  }, 60_000);

  it('a tenant without a payment account is asked nothing in its own database before the line', async () => {
    const t = await plannedTenant(rig);
    await sql('delete from platform.payment_accounts where tenant_id = $1::uuid', [t.tenantId]);
    const w = await deletionOf(t, 'staff');
    seams.reads.set(t.tenantId, 0);
    let before = -1;
    await go(w, {
      afterPhase: (next) => {
        if (next === 'retain') before = seams.reads.get(t.tenantId) ?? 0;
      },
    });
    expect(before).toBe(0);
    expect(await row(w)).toMatchObject({ state: 'done' });
    // One with an account: the one count.
    const other = await plannedTenant(rig);
    const x = await deletionOf(other, 'staff');
    seams.reads.set(other.tenantId, 0);
    await go(x, {
      afterPhase: (next) => {
        if (next === 'retain') before = seams.reads.get(other.tenantId) ?? 0;
      },
    });
    expect(before).toBe(1);
  }, 60_000);
});

describe('the rows of the tables a deletion keeps', () => {
  /** As the list will name it; the only kind the platform knows today is `audit`. */
  const kept: RetainedTable[] = [
    { kind: 'audit', table: 'payments', at: 'created_at', id: 'id', changed: 'updated_at' },
  ];
  /** The lines of the tenant's files of each pass. */
  async function passes(tenantId: string): Promise<Record<string, Record<string, unknown>[]>> {
    const out: Record<string, Record<string, unknown>[]> = {};
    for (const f of await registered(tenantId)) {
      const pass = /-rows-(\d+)\./.exec(f.object_key)?.[1];
      if (pass) out[pass] = [...(out[pass] ?? []), ...(await retainedLines(f.object_key))];
    }
    return out;
  }
  const change = (t: PayingTenant, paymentId: string, hold = 0, written = () => {}) =>
    withConn('client', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select hosting.enter($1::uuid, 'main', true)`, [t.tenantId]);
      await c.query(
        `update tenant.payments set alarm_code = 'test_' || floor(random() * 1e9)::text, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [t.tenantId, paymentId],
      );
      written();
      await new Promise((resolve) => setTimeout(resolve, hold));
      await c.query('commit');
    });
  const alarmOf = (line: Record<string, unknown> | undefined) => line?.alarm_code;

  it.each([
    ['a row changed in place', 0],
    ['a row changed in place, not committed at the line', 400],
  ])(
    '%s after they were written is kept as it stood last',
    async (_what, hold) => {
      const t = await plannedTenant(rig);
      const [p, q] = [await rig.paid(t), await rig.paid(t)];
      const w = await deletionOf(t, 'staff');
      let writer: Promise<unknown> = Promise.resolve();
      let times = 0;
      await go(w, {
        retainedTables: kept,
        afterLine: async () => {
          times += 1;
          if (times > 1) return;
          await new Promise<void>((written, failed) => {
            writer = change(t, p.paymentId, hold, written);
            writer.catch(failed);
          });
          if (hold === 0) await writer;
        },
      });
      await writer;
      expect(await row(w)).toMatchObject({ state: 'done', error_code: null });
      expect(times).toBe(2);
      const files = await passes(t.tenantId);
      expect(Object.keys(files)).toEqual(['1', '2']);
      const last = files['2'] ?? [];
      expect(last.map((line) => line.id).sort()).toEqual([p.paymentId, q.paymentId].sort());
      expect(alarmOf(last.find((line) => line.id === p.paymentId))).toMatch(/^test_/);
      expect(alarmOf(files['1']?.find((line) => line.id === p.paymentId))).toBeNull();
    },
    60_000,
  );

  it('unchanged: written once', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    await go(w, { retainedTables: kept });
    expect(await row(w)).toMatchObject({ state: 'done' });
    const files = await passes(t.tenantId);
    expect(Object.keys(files)).toEqual(['1']);
    expect(files['1']?.map((line) => line.id)).toEqual([p.paymentId]);
  }, 60_000);

  it('changed each time: it fails after the third pass, open and with nothing removed', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const w = await deletionOf(t, 'staff');
    let times = 0;
    const state = await go(w, {
      retainedTables: kept,
      afterLine: async () => {
        times += 1;
        await change(t, p.paymentId);
      },
    });
    expect([state, times]).toEqual(['failed', 3]);
    expect(await row(w)).toMatchObject({ error_code: 'kept_rows_changed' });
    expect((await row(w)).cursor.removalStartedAt).toBeNull();
    expect(await hosted(w)).not.toBe('read_only');
    expect(await payments(w)).toBe(1);
  }, 60_000);
});
