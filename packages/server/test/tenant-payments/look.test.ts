// Looking again (steps TWS9S06 and TWS9S13; autobuild/SPEC.md Q45.906, Q45.909): the job
// `payments.look` and the schedule `payments.daily`, run by the real runner against the stand-in
// for Stripe. An event that a test does not send is a lost one. What is held throughout: a payment
// that is `started` or `waiting` has one job to come at the time in its `look_at`, whatever became
// of the run before.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob } from '@erp/db/queue';
import { createTestTenant, scratchQueue, withConn } from '@erp/db/testing';
import {
  dispatchOnce,
  type JobContext,
  jobByName,
  type RunOutcome,
  registeredSchedules,
  runJob,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { PaymentProviderError } from '../../src/tenant-payments/errors.ts';
import { PAYMENTS_DAILY_JOB, PAYMENTS_LOOK_JOB } from '../../src/tenant-payments/jobs.ts';
import { lookAgain, lookDaily } from '../../src/tenant-payments/look.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import { lockPayment } from '../../src/tenant-payments/rows.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type AppRig,
  effectsOf,
  onEffect,
  outboxOf,
  refundEffectsOf,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  toldOf,
  topicsOf,
} from './payments-rig.ts';
import { type Delivered, type PayingTenant, payingTenant, setPayments } from './support.ts';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./look-child.ts', import.meta.url));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** From the start of a payment to the look after the end of its page: 60, 35 and 5 minutes. */
const PAGE_OVER = 100 * MINUTE;
const PAID_ONCE = [['paid', 'paid']];
const EXPIRED_ONCE = [['expired', 'expired']];
const WAITS = [['waiting', 'waiting']];

let rig: AppRig;
let shop: PayingTenant;
const tenants: PayingTenant[] = [];
const logged: string[] = [];
/** A tenant of a plan, which has the feature `core` as every plan of the product does. */
async function newShop(): Promise<PayingTenant> {
  const t = await payingTenant(rig);
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `update platform.tenant_overrides set features = features || '{"core": true}'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
  });
  tenants.push(t);
  return t;
}
beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  resetJobs();
  registerServerJobs();
  shop = await newShop();
});
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
  const ids = tenants.map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
}, 30_000);
beforeEach(() => {
  rig.use();
  rig.sent.length = 0;
  logged.length = 0;
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});
afterEach(async () => {
  onEffect(null);
  setPaymentProviderForTests(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rig.connect.clearFaults();
  await rig.connect.idle();
  // Whatever happened: no account, session, event, person or address in a log.
  expect(logged.join('\n')).not.toMatch(/acct_|cs_test|pi_mock|evt_|@example\.test|https?:\/\//);
});

// ---- what is to come ----

interface QueuedLook {
  id: string;
  payload: unknown;
}
/** The queued looks of a payment, done or not. */
const queuedLooks = (p: Started) =>
  asMigrator<QueuedLook>(
    p.t.tenantId,
    `select id, payload from (
       select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
       union all
       select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where topic = 'job.payments.look' and payload->>'paymentId' = $2`,
    [p.t.tenantId, p.paymentId],
  );
/** The pointers of a payment's looks: what the dispatcher will make a run of, and when. */
async function toCome(p: Started): Promise<{ outboxId: string; at: Date }[]> {
  const ids = (await queuedLooks(p)).map((row) => row.id);
  return withConn('dispatch', 'tenant', async (c) => {
    const rows = await c.query<{ outbox_id: string; run_at: Date }>(
      'select outbox_id, run_at from jobs.due where outbox_id = any($1::uuid[]) order by run_at',
      [ids],
    );
    return rows.map((row) => ({ outboxId: row.outbox_id, at: row.run_at }));
  });
}
const lookAt = async (p: Started) => {
  const [row] = await asMigrator<{ look_at: Date | null }>(
    p.t.tenantId,
    'select look_at from tenant.payments where tenant_id = $1::uuid and id = $2::uuid',
    [p.t.tenantId, p.paymentId],
  );
  return row?.look_at ?? null;
};
/** The payment has one look to come, `ms` from now, and its row says the same. */
async function expectNext(p: Started, ms: number) {
  const [next, ...more] = await toCome(p);
  expect(more).toEqual([]);
  expect(next?.at).toEqual(await lookAt(p));
  const off = (next?.at.getTime() ?? 0) - Date.now() - ms;
  expect(Math.abs(off), `the next look is ${off} ms off`).toBeLessThan(30_000);
}
/** The payment has no look to come. */
async function expectNone(p: Started) {
  expect(await toCome(p)).toEqual([]);
}
/** The clock: the look to come is due. */
async function makeDue(p: Started) {
  await setStored(p, 'look_at = now()');
  const ids = (await toCome(p)).map((next) => next.outboxId);
  expect(ids).toHaveLength(1);
  await withConn('dispatch', 'tenant', (c) =>
    c.query('update jobs.due set run_at = now() where outbox_id = any($1::uuid[])', [ids]),
  );
}
/** The clock: the page of the payment ended, 35 minutes after its address did. */
const pageOver = (p: Started) => setStored(p, `pay_until = now() - interval '95 minutes'`);
const started = (p: Started, ago: string) => setStored(p, `created_at = now() - interval '${ago}'`);

// ---- runs ----

/** Runs what is due, all attempts of it, as the worker does; the outcomes of the looks. */
const runDue = async (t: PayingTenant, timeLimitMs?: number): Promise<RunOutcome[]> =>
  (
    await runJobsUntilIdle({
      tenantIds: [t.tenantId],
      ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
    })
  )
    .filter((ran) => ran.job === PAYMENTS_LOOK_JOB)
    .map((ran) => ran.outcome);

/** One run by the real runner; the queue under it only takes the answer. */
async function runOnce(
  t: PayingTenant,
  job: string,
  ref: string | null,
  lastAttempt = false,
): Promise<RunOutcome> {
  const fetched: QueueJob = {
    id: newId(),
    queue: 'automation',
    data: { v: 1, job, tenantId: t.tenantId, ref, n: 0 },
    attempt: lastAttempt ? 5 : 1,
    lastAttempt,
    createdOn: new Date(),
  };
  const queue = {
    databaseId: 'main',
    send: async () => newId(),
    complete: async () => {},
    fail: async () => {},
  };
  return runJob(fetched, { queue: queue as unknown as Queue });
}
/** The look to come of a payment, now; its pointer goes, as the dispatcher takes it. */
async function look(p: Started, lastAttempt = false): Promise<RunOutcome> {
  await setStored(p, 'look_at = now()');
  const [next, ...more] = await toCome(p);
  expect(more).toEqual([]);
  if (next === undefined) throw new Error('no look is to come');
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where outbox_id = $1::uuid', [next.outboxId]),
  );
  return runOnce(p.t, PAYMENTS_LOOK_JOB, next.outboxId, lastAttempt);
}
const daily = (t: PayingTenant, lastAttempt = false) =>
  runOnce(t, PAYMENTS_DAILY_JOB, null, lastAttempt);

/** The sessions that were read at Stripe since the last call, in order. */
const readSessions = () =>
  rig.sent.splice(0).flatMap(({ method, url }) => {
    const id = method === 'GET' ? url.match(/^\/v1\/checkout\/sessions\/([^/?]+)/)?.[1] : undefined;
    return id === undefined ? [] : [id];
  });
const alarms = (code: string) => logged.filter((line) => line.startsWith(`payments: ${code} `));
const told = () => logged.filter((line) => line.startsWith('payments look: '));

/** What `payments.look` left in the audit, in order. */
const auditOfLooks = async (p: Started) =>
  (
    await asMigrator<{ detail: Record<string, unknown> }>(
      p.t.tenantId,
      `select detail from (
         select id, action, object_id, detail from tenant.audit_log where tenant_id = $1::uuid
         union all
         select id, action, object_id, detail from tenant.audit_log_v2 where tenant_id = $1::uuid) a
        where action = 'payments.look' and object_id = $2 order by id`,
      [p.t.tenantId, p.paymentId],
    )
  ).map((row) => row.detail);

/** A context of a run of its own, whose commit a test can get in the way of. */
const contextOf = (t: PayingTenant, extra: Partial<JobContext> = {}): JobContext => ({
  job: 'test',
  tenantId: t.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db: t.db,
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  idempotencyKey: newId(),
  commit: (change) => commitChange(t.db, change),
  ...extra,
});

it('the jobs run for every tenant, the feature of payments or not', () => {
  for (const name of [PAYMENTS_LOOK_JOB, PAYMENTS_DAILY_JOB]) {
    expect(jobByName(name)).toMatchObject({ queue: 'automation', feature: 'core' });
  }
  expect(registeredSchedules().filter((s) => s.name.startsWith('payments.'))).toEqual([
    { name: PAYMENTS_DAILY_JOB, job: jobByName(PAYMENTS_DAILY_JOB), everySeconds: 86_400 },
  ]);
});

describe('payments.look', () => {
  it('is queued with a new payment, 31 minutes later, once', async () => {
    const p = await rig.start(shop);
    await expectNext(p, 31 * MINUTE);
    // The same command again starts nothing.
    const again = await rig.start(shop, { ...p.input });
    expect(again.paymentId).toBe(p.paymentId);
    expect((await queuedLooks(p)).map((row) => row.payload)).toEqual([{ paymentId: p.paymentId }]);
    // Nothing runs before its time.
    expect(await runDue(shop)).toEqual([]);
  });

  it('does nothing without a payment, and for one that is not started', async () => {
    const p = await rig.opened(shop);
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
    await rig.send(event as Delivered);
    rig.sent.length = 0;
    const topics = await topicsOf(p);
    expect(await look(p)).toBe('done');
    expect(await topicsOf(p)).toEqual(topics);
    await expectNone(p);
    const stranger = contextOf(shop, { commit: () => Promise.reject(new Error('it wrote')) });
    await lookAgain(stranger, newId());
    expect(rig.sent).toEqual([]);
  });

  it('nobody opened it yet: 5 minutes after its address ends', async () => {
    const p = await rig.start(shop);
    expect(await look(p)).toBe('done');
    await expectNext(p, HOUR + 5 * MINUTE);
    expect(rig.sent).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ state: 'started', looked_at: null });
    expect(await auditOfLooks(p)).toEqual([
      {
        outcome: 'not_opened',
        referenceId: p.input.referenceId,
        nextLookAt: (await lookAt(p))?.toISOString(),
      },
    ]);
  });

  it('nobody opened it, and its time is over: expired, once, without a call', async () => {
    const p = await rig.start(shop);
    await pageOver(p);
    expect(await look(p)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({
      state: 'expired',
      expired_at: expect.any(Date),
      email: null,
    });
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
    expect(await topicsOf(p)).toEqual(['test.effect', 'payments.expired']);
    await expectNone(p);
    expect(rig.sent).toEqual([]);
  });

  it('an opening that began in time is waited for: nothing ends for 5 minutes', async () => {
    const p = await rig.start(shop);
    await setStored(p, `pay_until = now() - interval '4 minutes 50 seconds'`);
    expect(await look(p)).toBe('done');
    await expectNext(p, 10_000);
    expect(await storedPayment(p)).toMatchObject({ state: 'started' });
    await setStored(p, `pay_until = now() - interval '5 minutes'`);
    expect(await look(p)).toBe('done');
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
    // What nobody asked for leaves ids and codes, no sum.
    const { referenceId, purpose } = p.input;
    expect((await outboxOf(p)).at(-1)).toEqual({
      topic: 'payments.expired',
      payload: { paymentId: p.paymentId, purpose, referenceId },
    });
    expect((await auditOfLooks(p)).at(-1)).toEqual({
      outcome: 'expired',
      referenceId,
      nextLookAt: null,
    });
  });

  it('it ends while Stripe makes its page: one end, and nobody is sent to the page', async () => {
    const p = await rig.start(shop);
    const ends = async () => {
      await setStored(p, `pay_until = now() - interval '6 minutes'`);
      expect(await look(p)).toBe('done');
      return undefined;
    };
    const stop = rig.connect.onRequest(({ op, phase }) =>
      op === 'sessions.create' && phase === 'done' ? ends() : undefined,
    );
    const res = await rig.app.fetch(new Request(p.payUrl)).finally(stop);
    expect([res.status, res.headers.get('location')]).toEqual([200, null]);
    expect(await storedPayment(p)).toMatchObject({ state: 'expired', session_id: null });
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
  });

  it('it was opened between the read and the lock: it is not given up, and Stripe is asked', async () => {
    const p = await rig.start(shop);
    let sessionId = '';
    const ctx = contextOf(shop, {
      commit: async (change) => {
        if (sessionId === '') sessionId = await rig.open(p);
        return commitChange(shop.db, change);
      },
    });
    await lookAgain(ctx, p.paymentId);
    expect(readSessions()).toEqual([sessionId]);
    // An event brought the session when its time was over.
    const late = await rig.opened(shop);
    await rig.during(() => rig.connect.paySession(late.sessionId));
    await setStored(late, 'session_id = null, session_url = null');
    await pageOver(late);
    let came = false;
    const lateCtx = contextOf(shop, {
      commit: async (change) => {
        if (!came) await setStored(late, `session_id = '${late.sessionId}'`);
        came = true;
        return commitChange(shop.db, change);
      },
    });
    await lookAgain(lateCtx, late.paymentId);
    expect(await effectsOf(late)).toEqual(PAID_ONCE);
  });

  it('still open at Stripe: after the end of the page, then once a day', async () => {
    const p = await rig.opened(shop);
    expect(await look(p)).toBe('done');
    await expectNext(p, PAGE_OVER);
    expect(readSessions()).toEqual([p.sessionId]);
    expect(await storedPayment(p)).toMatchObject({ looked_at: expect.any(Date) });
    await setStored(p, `pay_until = now() + interval '25 minutes'`);
    expect(await look(p)).toBe('done');
    await expectNext(p, HOUR + 5 * MINUTE);
    // A bank takes its time.
    await rig.during(() => rig.connect.paySession(p.sessionId, { async: true }));
    await pageOver(p);
    await started(p, '13 days 23 hours');
    expect(await look(p)).toBe('done');
    await expectNext(p, DAY);
    expect(await storedPayment(p)).toMatchObject({ state: 'waiting', alarm_code: null });
    expect(await effectsOf(p)).toEqual(WAITS);
    await rig.during(() => rig.connect.settleAsync(p.sessionId, 'paid'));
    expect(await look(p)).toBe('done');
    expect(await effectsOf(p)).toEqual([...WAITS, ...PAID_ONCE]);
    await expectNone(p);
  });

  it('waiting for more than 14 days: the alarm too, and no further look', async () => {
    const p = await rig.opened(shop);
    await rig.during(() => rig.connect.paySession(p.sessionId, { async: true }));
    await pageOver(p);
    expect(await look(p)).toBe('done');
    await expectNext(p, DAY);
    await started(p, '14 days 1 minute');
    expect(await look(p)).toBe('done');
    await expectNone(p);
    expect(await storedPayment(p)).toMatchObject({ state: 'waiting', alarm_code: 'payment_stuck' });
    expect(alarms('payment_stuck')).toHaveLength(1);
  });

  it('open for more than 14 days: an alarm, unless it has one, and no further look', async () => {
    const [p, known] = [await rig.opened(shop), await rig.opened(shop)];
    await setStored(known, `alarm_code = 'amount_mismatch'`);
    for (const one of [p, known]) {
      await pageOver(one);
      await started(one, '14 days 1 minute');
      expect(await look(one)).toBe('done');
      await expectNone(one);
      expect(await lookAt(one)).toBeNull();
    }
    expect(await storedPayment(p)).toMatchObject({ state: 'started', alarm_code: 'payment_stuck' });
    expect(await storedPayment(known)).toMatchObject({ alarm_code: 'amount_mismatch' });
    expect(alarms('payment_stuck')).toHaveLength(1);
    expect(alarms('payment_stuck')[0]).toContain(p.paymentId);
    // The daily run does not wake it.
    await daily(shop);
    await expectNone(p);
  });

  it('without a key: in 6 hours, however old it is', async () => {
    const p = await rig.opened(shop);
    await started(p, '20 days');
    setPaymentProviderForTests(null);
    expect(await look(p)).toBe('done');
    await expectNext(p, 6 * HOUR);
    expect(await storedPayment(p)).toMatchObject({ state: 'started', alarm_code: null });
  });

  it('takes nothing for an id that is none', async () => {
    const p = await rig.start(shop);
    const at = await toCome(p);
    for (const payload of [{}, { paymentId: 7 }, { paymentId: "x' or true" }, []]) {
      const event = { id: newId(), topic: 'job.payments.look', payload, createdAt: new Date() };
      await jobByName(PAYMENTS_LOOK_JOB)?.handler(contextOf(shop, { event }));
    }
    expect(await toCome(p)).toEqual(at);
  });
});

describe('an event that never came', () => {
  it('paid: found 31 minutes later, with one effect, also when the event comes after all', async () => {
    const p = await rig.opened(shop);
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
    await makeDue(p);
    expect(await runDue(shop)).toEqual(['done']);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', email: null });
    expect(await topicsOf(p)).toEqual(['test.effect', 'payments.paid']);
    await expectNone(p);
    expect(await rig.send(event as Delivered)).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('of a payment that waits: paid or failed, found by its look, with one effect each', async () => {
    for (const [outcome, end] of [
      ['paid', PAID_ONCE],
      ['failed', EXPIRED_ONCE],
    ] as const) {
      const p = await rig.opened(shop);
      const [begun] = await rig.during(() => rig.connect.paySession(p.sessionId, { async: true }));
      expect(await rig.send(begun as Delivered)).toBe(200);
      expect(await storedPayment(p)).toMatchObject({ state: 'waiting', email: null });
      // The look that was queued with the payment is still the one to come.
      await expectNext(p, 31 * MINUTE);
      await rig.during(() => rig.connect.settleAsync(p.sessionId, outcome));
      expect(await look(p)).toBe('done');
      expect(await effectsOf(p)).toEqual([...WAITS, ...end]);
      await expectNone(p);
    }
  });

  it('the job and the event at the same moment: one effect', async () => {
    for (let n = 0; n < 5; n += 1) {
      const p = await rig.opened(shop);
      const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
      const [status, outcome] = await Promise.all([rig.send(event as Delivered), look(p)]);
      expect([status, outcome]).toEqual([200, 'done']);
      expect(await effectsOf(p)).toEqual(PAID_ONCE);
      await expectNone(p);
    }
  });

  it('expired: found, with one effect', async () => {
    const p = await rig.opened(shop);
    await rig.during(() => rig.connect.expireSession(p.sessionId));
    expect(await look(p)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'expired' });
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
    await expectNone(p);
  });

  it('a dispute of a paid payment: found by the daily run', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId));
    await rig.send(event as Delivered);
    await rig.during(() => rig.connect.openDispute(rig.intentOf(p.sessionId)));
    // Compared today already.
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    await setStored(p, `looked_at = now() - interval '1 day'`);
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
    expect(await topicsOf(p)).toEqual([
      ...['test.effect', 'payments.paid', 'test.effect', 'payments.disputed'],
    ]);
    expect(await effectsOf(p)).toEqual([...PAID_ONCE, ['disputed', 'paid']]);
    expect(await toldOf(p)).toEqual([['dispute_open', expect.stringMatching(/^\d{4}-\d\d-\d\d$/)]]);
  });

  it('is found while the feature is off, by both', async () => {
    const t = await newShop();
    const [one, two] = [await rig.opened(t), await rig.opened(t)];
    await rig.during(() => rig.connect.paySession(one.sessionId));
    await rig.during(() => rig.connect.paySession(two.sessionId));
    await setPayments(t.tenantId, false);
    await makeDue(one);
    expect(await runDue(t)).toEqual(['done']);
    expect(await effectsOf(one)).toEqual(PAID_ONCE);
    expect(await daily(t)).toBe('done');
    expect(await effectsOf(two)).toEqual(PAID_ONCE);
  });
});

describe('the last attempt', () => {
  /** An attempt before the last one writes nothing; the last one writes the next look. */
  async function failsBoth(p: Started, next: number) {
    const [at, before] = [await toCome(p), await storedPayment(p)];
    const { outboxId } = at[0] as { outboxId: string };
    await setStored(p, 'look_at = now()');
    expect(await runOnce(p.t, PAYMENTS_LOOK_JOB, outboxId)).toBe('failed');
    expect(await toCome(p)).toEqual(at);
    expect(told()).toEqual([]);
    expect(await look(p, true)).toBe('done');
    await expectNext(p, next);
    expect(await storedPayment(p)).toEqual(before);
    expect(told()).toHaveLength(1);
    expect(told()[0]).toContain(p.paymentId);
  }

  it('Stripe hangs: in an hour, and the run ends in its time', { timeout: 40_000 }, async () => {
    const p = await rig.opened(shop);
    const began = Date.now();
    rig.connect.hang('sessions.read');
    await failsBoth(p, HOUR);
    rig.connect.clearFaults();
    rig.connect.hang('sessions.read', 'body');
    expect(await look(p, true)).toBe('done');
    await expectNext(p, HOUR);
    // Three runs of one budget each.
    expect(Date.now() - began).toBeLessThan(3 * 10_000);
  });

  it('Stripe is down: in an hour', async () => {
    rig.connect.fail('sessions.read', 503, { times: 10 });
    await failsBoth(await rig.opened(shop), HOUR);
  });

  it('Stripe refuses, and the account is not closed here (a wrong key): in a day', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await rig.during(() => rig.connect.revokeAccess(t.accountId));
    await failsBoth(p, DAY);
  });

  it('the handler of the purpose throws: in an hour; the repeat works', async () => {
    const paid = await rig.opened(shop);
    await rig.during(() => rig.connect.paySession(paid.sessionId));
    const over = await rig.start(shop);
    await pageOver(over);
    for (const p of [paid, over]) {
      logged.length = 0;
      onEffect(() => {
        throw new Error('no stock for payer@example.test');
      });
      await failsBoth(p, HOUR);
      expect(await topicsOf(p)).toEqual(['payments.checked']);
      onEffect(null);
      expect(await look(p)).toBe('done');
      await expectNone(p);
    }
    expect(await effectsOf(paid)).toEqual(PAID_ONCE);
    expect(await effectsOf(over)).toEqual(EXPIRED_ONCE);
  });

  it('this process does not know the purpose: in an hour', async () => {
    const p = await rig.start(shop);
    await pageOver(p);
    await setStored(p, `purpose = 'test.gone'`);
    await failsBoth(p, HOUR);
  });

  it('through the queue, all five attempts of it', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await rig.during(() => rig.connect.paySession(p.sessionId));
    onEffect(() => {
      throw new Error('no stock');
    });
    await makeDue(p);
    expect(await runDue(t)).toEqual(['failed', 'failed', 'failed', 'failed', 'done']);
    await expectNext(p, HOUR);
    onEffect(null);
    await makeDue(p);
    expect(await runDue(t)).toEqual(['done']);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('of a payment of more than 14 days: the alarm, and no further look', async () => {
    const p = await rig.opened(shop);
    await pageOver(p);
    await started(p, '15 days');
    rig.connect.fail('sessions.read', 503);
    expect(await look(p, true)).toBe('done');
    await expectNone(p);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'payment_stuck' });
    expect(alarms('payment_stuck')).toHaveLength(1);
  });
});

describe('an account whose access was taken away', () => {
  /** The account was closed here this long ago. */
  const closedAgo = (t: PayingTenant, ago: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.payment_accounts set updated_at = now() - $2::interval
          where account_id = $1 and state = 'closed'`,
        [t.accountId, ago],
      ),
    );
  /** The tenant takes the access away in Stripe, and the event of it comes. */
  async function takenAway(t: PayingTenant) {
    const [event] = await rig.during(() => rig.connect.revokeAccess(t.accountId));
    expect(await rig.send(event as Delivered)).toBe(200);
    expect((await platformApi().payment_account_find(t.accountId))?.state).toBe('closed');
  }

  it('for less than a day: the next look is that moment, at the first refusal', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await takenAway(t);
    expect(await look(p)).toBe('done');
    await expectNext(p, DAY);
    await closedAgo(t, '23 hours');
    expect(await look(p)).toBe('done');
    await expectNext(p, HOUR);
    expect(await storedPayment(p)).toMatchObject({ state: 'started', alarm_code: null });
    expect(await effectsOf(p)).toEqual([]);
    expect((await auditOfLooks(p)).map((d) => d.outcome)).toEqual([
      ...['account_closed', 'account_closed'],
    ]);
    // The daily run leaves that look as it is.
    const at = await toCome(p);
    expect(await daily(t)).toBe('done');
    expect(await toCome(p)).toEqual(at);
    expect(await storedPayment(p)).toMatchObject({ state: 'started' });
  });

  it('for a day: started and waiting ones end, by their look or by the daily run', async () => {
    for (const by of ['look', 'daily'] as const) {
      const t = await newShop();
      const [begun, waits, done] = [await rig.opened(t), await rig.opened(t), await rig.paid(t)];
      const [event] = await rig.during(() =>
        rig.connect.paySession(waits.sessionId, { async: true }),
      );
      expect(await rig.send(event as Delivered)).toBe(200);
      await takenAway(t);
      await closedAgo(t, '24 hours 1 second');
      for (const p of [begun, waits]) await setStored(p, 'looked_at = null');
      if (by === 'daily') expect(await daily(t)).toBe('done');
      else for (const p of [begun, waits]) expect(await look(p)).toBe('done');
      expect(await effectsOf(begun)).toEqual(EXPIRED_ONCE);
      expect(await effectsOf(waits)).toEqual([...WAITS, ...EXPIRED_ONCE]);
      for (const p of [begun, waits]) {
        expect(await storedPayment(p)).toMatchObject({ state: 'expired', email: null });
        expect(await lookAt(p)).toBeNull();
        expect((await outboxOf(p)).at(-1)).toEqual({
          topic: 'payments.expired',
          payload: {
            ...{ paymentId: p.paymentId, purpose: p.input.purpose },
            referenceId: p.input.referenceId,
          },
        });
      }
      expect(await storedPayment(done)).toMatchObject({ state: 'paid' });
      expect(await effectsOf(done)).toEqual(PAID_ONCE);
    }
  });

  it('the handler throws at that end: nothing is stored, and the repeat works', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await takenAway(t);
    await closedAgo(t, '2 days');
    onEffect(() => {
      throw new Error('no stock');
    });
    expect(await look(p, true)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'started' });
    await expectNext(p, HOUR);
    onEffect(null);
    expect(await look(p)).toBe('done');
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
  });

  it('a handler that throws at that end does not keep the daily run from the others', async () => {
    const t = await newShop();
    const [bad, good] = [await rig.opened(t), await rig.opened(t)];
    await takenAway(t);
    await closedAgo(t, '2 days');
    onEffect((_tx, p) => {
      if (p.id === bad.paymentId) throw new Error('no stock');
    });
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(bad)).toMatchObject({ state: 'started' });
    expect(told()).toHaveLength(1);
    expect(await effectsOf(good)).toEqual(EXPIRED_ONCE);
  });

  it('an account that was only disconnected here is still asked, and its payment is paid', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    const row = await platformApi().payment_account_get(t.tenantId);
    await platformApi().payment_account_set(
      t.tenantId,
      t.accountId,
      'closed',
      row?.askedAt as Date,
    );
    await closedAgo(t, '3 days');
    expect(await look(p)).toBe('done');
    await expectNext(p, PAGE_OVER);
    await rig.during(() => rig.connect.paySession(p.sessionId));
    expect(await look(p)).toBe('done');
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });
});

describe('a look that began first and is stored last', () => {
  /** An event whose look has its answer and waits to be stored while `meanwhile` runs. */
  async function overtaken(p: Started, event: Delivered, meanwhile: () => Promise<unknown>) {
    const real = paymentProvider() as PaymentProvider;
    let first = true;
    setPaymentProviderForTests({
      ...real,
      readPayment: async (i) => {
        if (!first) return real.readPayment(i);
        first = false;
        const answer = await real.readPayment(i);
        await meanwhile();
        return answer;
      },
    });
    expect(await rig.send(event)).toBe(200);
    expect(first).toBe(false);
    setPaymentProviderForTests(undefined);
    return p;
  }
  const disputeOf = async (t: PayingTenant) => {
    const p = await rig.paid(t);
    await setStored(p, 'looked_at = null');
    const [event] = await rig.during(() => rig.connect.openDispute(p.intentId));
    return { p, event: event as Delivered };
  };

  it('after a daily look that failed: its dispute counts', async () => {
    const t = await newShop();
    const { p, event } = await disputeOf(t);
    await overtaken(p, event, async () => {
      rig.connect.fail('sessions.read', 400);
      expect(await daily(t)).toBe('done');
      expect(await storedPayment(p)).toMatchObject({ looked_at: expect.any(Date), dispute: null });
    });
    expect(told()).toHaveLength(1);
    expect(await storedPayment(p)).toMatchObject({ dispute: 'open' });
    expect(await toldOf(p)).toHaveLength(1);
    // The other way round the failed look takes nothing back.
    await setStored(p, 'looked_at = null');
    rig.connect.fail('sessions.read', 400);
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ dispute: 'open' });
  });

  it('after a daily look that showed something else: its dispute counts', async () => {
    const t = await newShop();
    const { p, event } = await disputeOf(t);
    const real = paymentProvider() as PaymentProvider;
    const mismatch = async () => {
      setPaymentProviderForTests({
        ...real,
        readPayment: async (i) => ({ ...(await real.readPayment(i)), paymentRef: newId() }),
      });
      expect(await daily(t)).toBe('done');
    };
    await overtaken(p, event, mismatch);
    expect(await storedPayment(p)).toMatchObject({
      dispute: 'open',
      alarm_code: 'session_mismatch',
    });
    await setStored(p, 'looked_at = null');
    await mismatch();
    expect(await storedPayment(p)).toMatchObject({ dispute: 'open' });
  });

  it('after a look that saw more: what it knew is an old story', async () => {
    const t = await newShop();
    const { p, event } = await disputeOf(t);
    await overtaken(p, event, async () => {
      const [dispute] = rig.connect
        .books()
        .disputes.filter((d) => d.object.payment_intent === p.intentId);
      await rig.during(() => rig.connect.closeDispute(dispute?.object.id as string, 'won'));
      expect(await daily(t)).toBe('done');
    });
    expect(await storedPayment(p)).toMatchObject({ dispute: 'won' });
    expect(await toldOf(p)).toEqual([['dispute_won', null]]);
  });
});

describe('a look that got lost', () => {
  /** The clock: the time of the look passed more than an hour ago. */
  const overdue = (p: Started, ago = '61 minutes') =>
    setStored(p, `look_at = now() - interval '${ago}'`);

  it('a run that is cut every time: the daily run revives it', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await rig.during(() => rig.connect.paySession(p.sessionId));
    const free = rig.connect.hang('sessions.read');
    await makeDue(p);
    expect(await runDue(t, 300)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    await expectNone(p);
    expect(await lookAt(p)).not.toBeNull();
    free();
    // Only the net of the overdue looks, not the comparison.
    await setStored(p, 'looked_at = now()');
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'started' });
    await overdue(p);
    expect(await daily(t)).toBe('done');
    await expectNext(p, 0);
    expect(await runDue(t)).toEqual(['done']);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('of a payment that waits: the daily run revives it too', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    const [event] = await rig.during(() => rig.connect.paySession(p.sessionId, { async: true }));
    expect(await rig.send(event as Delivered)).toBe(200);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
    );
    await overdue(p);
    await rig.during(() => rig.connect.settleAsync(p.sessionId, 'paid'));
    expect(await daily(t)).toBe('done');
    await expectNext(p, 0);
    expect(await runDue(t)).toEqual(['done']);
    expect(await effectsOf(p)).toEqual([...WAITS, ...PAID_ONCE]);
  });

  it('a job deleted with plain SQL, of a payment that nobody opened: it expires', async () => {
    const t = await newShop();
    const p = await rig.start(t);
    const ids = (await queuedLooks(p)).map((row) => row.id);
    for (const table of ['outbox', 'outbox_v2']) {
      await asMigrator(t.tenantId, `delete from tenant.${table} where id = any($1::uuid[])`, [ids]);
    }
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where outbox_id = any($1::uuid[])', [ids]),
    );
    await pageOver(p);
    await overdue(p, '59 minutes');
    await daily(t);
    await expectNone(p);
    await overdue(p);
    expect(await daily(t)).toBe('done');
    await expectNext(p, 0);
    expect(await runDue(t)).toEqual(['done']);
    expect(await effectsOf(p)).toEqual(EXPIRED_ONCE);
    expect(readSessions()).toEqual([]);
  });

  it('of more than 15 days: the alarm, unless it has one, and no further look', async () => {
    const t = await newShop();
    const payments = [await rig.opened(t), await rig.start(t), await rig.opened(t)] as const;
    await setStored(payments[2], `alarm_code = 'amount_mismatch'`);
    for (const p of payments) {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.due where tenant_id = $1::uuid', [t.tenantId]),
      );
      await pageOver(p);
      await started(p, '15 days 1 minute');
      await overdue(p);
    }
    const young = await rig.start(t);
    await started(young, '14 days 23 hours');
    await makeDue(young);
    await overdue(young);
    expect(await daily(t)).toBe('done');
    const codes = [];
    for (const p of payments) {
      await expectNone(p);
      expect(await lookAt(p)).toBeNull();
      codes.push((await storedPayment(p)).alarm_code);
    }
    expect(codes).toEqual(['payment_stuck', 'payment_stuck', 'amount_mismatch']);
    expect(alarms('payment_stuck')).toHaveLength(2);
    expect(await lookAt(young)).not.toBeNull();
    expect(await storedPayment(young)).toMatchObject({ alarm_code: null });
  });

  it('a payment that somebody is working on is not waited for, and the others are revived', async () => {
    const t = await newShop();
    const [held, free] = [await rig.start(t), await rig.start(t)];
    await overdue(held, '3 hours');
    await overdue(free);
    const before = await lookAt(held);
    await inChange(t.db, async (tx) => {
      await lockPayment(tx, held.paymentId);
      expect(await daily(t)).toBe('done');
    });
    expect(await lookAt(held)).toEqual(before);
    expect((await lookAt(free))?.getTime()).toBeGreaterThan(Date.now() - 30_000);
  });

  it('at most 200 in one run, and the next run takes the rest', async () => {
    const t = await newShop();
    const p = await rig.start(t);
    await overdue(p);
    await asMigrator(
      t.tenantId,
      `insert into tenant.payments
         (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
          automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until,
          look_at, state)
       select tenant_id, gen_random_uuid(), purpose, reference_id, gen_random_uuid(), amount_minor,
              currency, lines, automatic_tax, success_url, cancel_url, account_id,
              encode(sha256(gen_random_uuid()::text::bytea), 'hex'), pay_until, look_at, state
         from tenant.payments, generate_series(1, 210)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, p.paymentId],
    );
    const left = async () => {
      const [row] = await asMigrator<{ n: number }>(
        t.tenantId,
        `select count(*)::int as n from tenant.payments
          where tenant_id = $1::uuid and look_at < now() - interval '1 hour'`,
        [t.tenantId],
      );
      return row?.n;
    };
    expect(await daily(t)).toBe('again');
    expect(await left()).toBe(11);
    expect(await daily(t)).toBe('done');
    expect(await left()).toBe(0);
  });
});

describe('payments.daily', () => {
  /** A member gives a part of a payment back. */
  const giveBack = (p: Started, amountMinor: number) =>
    refundPayment(
      p.t.db,
      { userId: newId(), staffId: null, requestId: 'payments-look-test' },
      { paymentId: p.paymentId, amountMinor, commandId: newId() },
    );
  /** The clock: everything that happened to the payment is this long ago. */
  async function longAgo(p: Started, ago: string): Promise<void> {
    const at = `now() - interval '${ago}'`;
    await setStored(
      p,
      `created_at = ${at}, looked_at = ${at}, refunded_at = case when refunded_at is not null then ${at} end`,
    );
    await asMigrator(
      p.t.tenantId,
      `update tenant.payment_refunds set created_at = ${at}, updated_at = ${at}
        where tenant_id = $1::uuid and payment_id = $2::uuid`,
      [p.t.tenantId, p.paymentId],
    );
  }
  /** `n` payments with a page, the first the oldest. */
  async function openedMany(t: PayingTenant, n: number) {
    const made: Awaited<ReturnType<AppRig['opened']>>[] = [];
    for (let i = 0; i < n; i += 1) {
      const p = await rig.opened(t);
      await started(p, `${2 * HOUR - i * 1000} milliseconds`);
      made.push(p);
    }
    rig.sent.length = 0;
    return made;
  }

  it('compares 60 payments in 3 runs, each once, oldest first', { timeout: 60_000 }, async () => {
    const t = await newShop();
    const made = await openedMany(t, 60);
    const runs: string[][] = [];
    for (const outcome of ['again', 'again', 'done', 'done']) {
      expect(await daily(t)).toBe(outcome);
      runs.push(readSessions());
    }
    expect(runs.map((ids) => ids.length)).toEqual([25, 25, 10, 0]);
    expect(runs.flat()).toEqual(made.map((p) => p.sessionId));
  });

  it.each([
    ['ours, given 10 days ago', 'ours', '10 days'],
    ['by hand, given 10 days ago', 'by hand', '10 days'],
    ['ours, given 29 days ago', 'ours', '29 days'],
  ])(
    'a refund that fails with its event lost (%s): the sum falls, the purpose and the admins hear it',
    async (_name, by, ago) => {
      const t = await newShop();
      const p = await rig.paid(t);
      if (by === 'ours') await giveBack(p, 5_000);
      else
        for (const e of await rig.during(() => rig.connect.refundByHand(p.intentId, 5_000)))
          await rig.send(e);
      await longAgo(p, ago);
      const [refund] = rig.refundsAt(p.intentId);
      await rig.during(() => rig.connect.setRefund(refund?.id as string, 'failed'));
      expect(await storedPayment(p)).toMatchObject({ refunded_minor: 5_000 });
      for (let n = 0; n < 2; n += 1) {
        await setStored(p, `looked_at = now() - interval '1 day'`);
        expect(await daily(t)).toBe('done');
      }
      expect(await storedPayment(p)).toMatchObject({ state: 'paid', refunded_minor: 0 });
      expect(await refundEffectsOf(p)).toEqual([5_000, -5_000]);
      expect(await toldOf(p)).toEqual([['refund_failed', null]]);
    },
  );

  it.each([
    ['the same sum', 5_000],
    ['a smaller sum', 3_000],
  ])(
    'a refund of %s that was made when an earlier one failed is watched for 30 days of its own',
    async (_name, second) => {
      const t = await newShop();
      const p = await rig.paid(t);
      const byHand = async (amountMinor: number): Promise<string> => {
        let id = '';
        await rig.during(async () => {
          ({ id } = await rig.connect.refundByHand(p.intentId, amountMinor));
        });
        return id;
      };
      const fails = (id: string) => rig.during(() => rig.connect.setRefund(id, 'failed'));
      /** The next day's run; no event ever came. */
      const nextRun = async () => {
        await setStored(p, `looked_at = now() - interval '1 day'`);
        expect(await daily(t)).toBe('done');
        return (await storedPayment(p)).refunded_minor;
      };
      const first = await byHand(5_000);
      expect(await nextRun()).toBe(5_000);
      await longAgo(p, '29 days');
      await fails(first);
      const later = await byHand(second);
      expect(await nextRun()).toBe(second);
      // Two days on, the first one is 31 days old.
      await setStored(p, `refunded_at = refunded_at - interval '2 days'`);
      await fails(later);
      expect(await nextRun()).toBe(0);
      expect(await storedPayment(p)).toMatchObject({ state: 'paid', refunds_failed: 2 });
    },
  );

  it('a payment is left alone 31 days after its last refund, unless one is still under way', async () => {
    const t = await newShop();
    const [over, slow] = [await rig.paid(t), await rig.paid(t)];
    for (const p of [over, slow]) await giveBack(p, 5_000);
    const [refund] = rig.refundsAt(slow.intentId);
    for (const e of await rig.during(() =>
      rig.connect.setRefund(refund?.id as string, 'pending'),
    )) {
      expect(await rig.send(e)).toBe(200);
    }
    for (const p of [over, slow]) await longAgo(p, '31 days');
    rig.sent.length = 0;
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toEqual([slow.sessionId]);
    // Compared today: not again before tomorrow.
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toEqual([]);
  });

  it('a payment of any age whose refund of ours changed in the last three days is compared', async () => {
    const t = await newShop();
    const [young, old] = [await rig.paid(t), await rig.paid(t)];
    for (const p of [young, old]) {
      rig.connect.fail('refunds.create', 400);
      await expect(giveBack(p, 5_000)).rejects.toThrow();
      await longAgo(p, '4 days');
    }
    await asMigrator(
      t.tenantId,
      `update tenant.payment_refunds set updated_at = now() - interval '2 days'
        where tenant_id = $1::uuid and payment_id = $2::uuid`,
      [t.tenantId, young.paymentId],
    );
    rig.sent.length = 0;
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toEqual([young.sessionId]);
  });

  it('compares the last three days only, and leaves the next look as it is', async () => {
    const t = await newShop();
    const [recent, old] = [await rig.opened(t), await rig.opened(t)];
    await started(recent, '71 hours');
    await started(old, '73 hours');
    rig.sent.length = 0;
    const at = await toCome(recent);
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toEqual([recent.sessionId]);
    expect(await toCome(recent)).toEqual(at);
  });

  it('one payment that fails every time does not hold up the 26th', async () => {
    const t = await newShop();
    const made = await openedMany(t, 26);
    const [bad, last] = [made[0], made[25]] as [(typeof made)[0], (typeof made)[0]];
    for (const p of [bad, last]) await rig.during(() => rig.connect.paySession(p.sessionId));
    onEffect((_tx, payment) => {
      if (payment.id === bad.paymentId) throw new Error('no stock for payer@example.test');
    });
    expect(await daily(t)).toBe('again');
    expect(await effectsOf(last)).toEqual([]);
    expect(told()).toHaveLength(1);
    expect(told()[0]).toContain(bad.paymentId);
    expect(await daily(t)).toBe('done');
    expect(await effectsOf(last)).toEqual(PAID_ONCE);
    expect(await storedPayment(bad)).toMatchObject({
      state: 'started',
      looked_at: expect.any(Date),
    });
    expect(await effectsOf(bad)).toEqual([]);
    // Its own look is still to come.
    expect(await toCome(bad)).toHaveLength(1);
  });

  it('a payment Stripe refuses to show is noted, and the next one compared', async () => {
    const t = await newShop();
    const [bad, good] = await openedMany(t, 2);
    rig.connect.fail('sessions.read', 400);
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toEqual([bad?.sessionId, good?.sessionId]);
    expect(told()).toHaveLength(1);
  });

  it('Stripe does not answer: the run fails, and nothing counts as compared', async () => {
    const t = await newShop();
    const [p] = await openedMany(t, 2);
    rig.connect.fail('sessions.read', 503);
    expect(await daily(t, true)).toBe('failed');
    expect(readSessions()).toEqual([p?.sessionId]);
    expect(await storedPayment(p as Started)).toMatchObject({ looked_at: null });
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toHaveLength(2);
  });

  it('an answer nobody can read, every time: the last attempt goes on with the others', async () => {
    const t = await newShop();
    const [bad, good] = (await openedMany(t, 2)) as [Started, Started];
    const { session_id: unreadable } = await storedPayment(bad);
    const { session_id: readable } = await storedPayment(good);
    await rig.during(() => rig.connect.paySession(readable as string));
    const real = paymentProvider({ budgetMs: 6_000 }) as PaymentProvider;
    const asked: string[] = [];
    setPaymentProviderForTests({
      ...real,
      readPayment: async (i) => {
        asked.push(i.sessionId);
        if (i.sessionId !== unreadable) return real.readPayment(i);
        throw new PaymentProviderError('unavailable', 'bad_answer', 'readPayment');
      },
    });
    // Until then the run is repeated, as for any answer that did not come.
    expect(await daily(t)).toBe('failed');
    expect(await storedPayment(bad)).toMatchObject({ looked_at: null });
    expect(asked).toEqual([unreadable]);
    expect(await daily(t, true)).toBe('done');
    expect(asked).toEqual([unreadable, unreadable, readable]);
    expect(await effectsOf(good)).toEqual(PAID_ONCE);
    expect(await storedPayment(bad)).toMatchObject({
      state: 'started',
      looked_at: expect.any(Date),
    });
    expect(told()).toHaveLength(1);
    expect(told()[0]).toContain(bad.paymentId);
    // Its own look is still to come.
    expect(await toCome(bad)).toHaveLength(1);
  });

  it('starts none after 10 seconds, and goes on in the next run', async () => {
    const t = await newShop();
    await openedMany(t, 5);
    let later = 0;
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + later);
    const stop = rig.connect.onRequest(({ op, phase }) => {
      if (op === 'sessions.read' && phase === 'done') later += 4_000;
    });
    expect(await daily(t)).toBe('again');
    expect(readSessions()).toHaveLength(3);
    expect(await daily(t)).toBe('done');
    expect(readSessions()).toHaveLength(2);
    stop();
  });

  it('asks what the account may do; a failure there is told and holds up nothing', async () => {
    const t = await newShop();
    const state = async () => (await platformApi().payment_account_get(t.tenantId))?.state;
    const [p, next] = [await rig.opened(t), await rig.opened(t)];
    await rig.during(() => rig.connect.setAccount(t.accountId, { cardPayments: false }));
    rig.connect.fail('accounts.read', 503);
    rig.sent.length = 0;
    expect(await daily(t)).toBe('done');
    expect(await state()).toBe('ready');
    expect(told()).toHaveLength(1);
    expect(readSessions()).toEqual([p.sessionId, next.sessionId]);
    expect(await daily(t)).toBe('done');
    expect(await state()).toBe('limited');
    // One that is closed here is not asked about.
    const row = await platformApi().payment_account_get(t.tenantId);
    await platformApi().payment_account_set(
      t.tenantId,
      t.accountId,
      'closed',
      row?.askedAt as Date,
    );
    rig.sent.length = 0;
    expect(await daily(t)).toBe('done');
    expect(rig.sent).toEqual([]);
  });

  it('without a key: overdue looks are revived all the same', async () => {
    const t = await newShop();
    const p = await rig.opened(t);
    await makeDue(p);
    await setStored(p, `look_at = now() - interval '2 hours'`);
    setPaymentProviderForTests(null);
    expect(await daily(t)).toBe('done');
    expect((await lookAt(p))?.getTime()).toBeGreaterThan(Date.now() - 30_000);
    expect(await toCome(p)).toHaveLength(2);
    expect(await storedPayment(p)).toMatchObject({ looked_at: null });
  });

  it('a tenant without an account and without payments costs one read of its payments', async () => {
    const { tenantId } = await createTestTenant();
    const db = getTenantDb(tenantId);
    const read = vi.fn(db.read.bind(db)) as unknown as typeof db.read;
    const commit = vi.fn();
    const ctx = contextOf(shop, { tenantId, db: { tenantId, read } as typeof db, commit });
    expect(await lookDaily(ctx)).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(rig.sent).toEqual([]);
  });
});

describe('a worker that is killed with SIGKILL', () => {
  /** Runs what waits in the queue in a process of its own, which kills itself at the moment. */
  async function killedWorker(schema: string, killed: 'before' | 'after') {
    const { STRIPE_CONNECT_SECRET_KEY: _key, ...env } = process.env;
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', childFile, JSON.stringify({ schema, killed })],
      {
        cwd: root,
        env: {
          ...env,
          STRIPE_MOCK_URL: rig.mock.url,
          TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let text = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
      });
    }
    let answered = 0;
    const stop = rig.connect.onRequest(({ op, phase }) => {
      if (op === 'sessions.read' && phase === 'done') answered += 1;
    });
    const signal = await new Promise<NodeJS.Signals | null>((resolve) =>
      child.once('close', (_code, by) => resolve(by)),
    );
    stop();
    expect(signal, text).toBe('SIGKILL');
    expect(text).toMatch(/^running \d+$/m);
    expect(text).not.toContain('finished');
    expect(answered).toBe(1);
  }

  it.each([
    ['before the commit, of a payment that was paid', 'before', true],
    ['before the commit, of one that is still open', 'before', false],
    ['right after the commit, of a payment that was paid', 'after', true],
    ['right after the commit, of one that is still open', 'after', false],
  ] as const)('%s', { timeout: 60_000 }, async (_name, moment, paid) => {
    const t = await newShop();
    const p = await rig.opened(t);
    if (paid) await rig.during(() => rig.connect.paySession(p.sessionId));
    await makeDue(p);
    const scratch = await scratchQueue({ expireInSeconds: 1, retryDelay: 0 });
    const { queue } = scratch;
    try {
      await dispatchOnce(queue, { tenantIds: [t.tenantId], workerIds: [] });
      await killedWorker(scratch.schema, moment);
      const committed = moment === 'after';
      expect(await effectsOf(p)).toEqual(committed && paid ? PAID_ONCE : []);
      // A payment that is still started has its look already, with the commit.
      if (committed && !paid) await expectNext(p, PAGE_OVER);
      else await expectNone(p);

      // The queue finds that the run is gone, and gives the job to the next worker.
      let jobs: QueueJob[] = [];
      for (let n = 0; n < 100 && jobs.length === 0; n += 1) {
        await queue.supervise();
        jobs = await queue.fetch('automation', { batchSize: 10 });
        if (jobs.length === 0) await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(jobs.map((job) => job.attempt)).toEqual([2]);
      expect(await runJob(jobs[0] as QueueJob, { queue })).toBe(committed ? 'skipped' : 'done');
    } finally {
      await scratch.drop();
    }
    expect(await storedPayment(p)).toMatchObject({ state: paid ? 'paid' : 'started' });
    expect(await effectsOf(p)).toEqual(paid ? PAID_ONCE : []);
    if (paid) await expectNone(p);
    else await expectNext(p, PAGE_OVER);
  });
});
