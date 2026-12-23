// Refunds (step TWS9S07; autobuild/SPEC.md Q45.907): an administrator gives money back, never more
// than was paid and once for each command, against the stand-in for Stripe. What is held
// throughout: every refund that is `requested` has a try to come or an alarm. Calls at once are in
// refund-races.test.ts.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Actor, ForbiddenError, platformApi, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { PAYMENTS_DAILY_JOB, PAYMENTS_REFUND_JOB } from '../../src/tenant-payments/jobs.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import type { PaymentRow } from '../../src/tenant-payments/types.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type AppRig,
  onEffect,
  outboxOf,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runOnce,
  runRefundJob,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  topicsOf,
  triesOf,
} from './payments-rig.ts';
import { giveAccount, type PayingTenant, setPayments } from './support.ts';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./refund-child.ts', import.meta.url));

const ALL = 24_950;
const HALF = ALL / 2;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const admin: Actor = { userId: newId(), staffId: null, requestId: 'payments-refund-test' };

let rig: AppRig;
let shop: PayingTenant;
let other: PayingTenant;
const tenants: PayingTenant[] = [];
const logged: string[] = [];
async function newShop(): Promise<PayingTenant> {
  const t = await plannedTenant(rig);
  tenants.push(t);
  return t;
}
beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  resetJobs();
  registerServerJobs();
  shop = await newShop();
  other = await newShop();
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
  vi.restoreAllMocks();
  rig.connect.clearFaults();
  await rig.connect.idle();
  // Whatever happened: no account, session, refund, event, person or address in a log.
  expect(logged.join('\n')).not.toMatch(
    /acct_|cs_test|pi_mock|re_mock|evt_|@example\.test|https?:\/\//,
  );
  for (const t of tenants) await expectNoneForgotten(t);
});

/** Every refund that waits has a try to come, or its payment has the alarm. */
async function expectNoneForgotten(t: PayingTenant): Promise<void> {
  const waiting = await asMigrator<{ id: string; alarm_code: string | null }>(
    t.tenantId,
    `select r.id, p.alarm_code from tenant.payment_refunds r
       join tenant.payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
      where r.tenant_id = $1::uuid and r.state = 'requested'`,
    [t.tenantId],
  );
  for (const { id, alarm_code: alarm } of waiting) {
    if (alarm !== 'refund_stuck') expect(await triesOf(t, id), id).not.toEqual([]);
  }
}

const refund = (
  p: Started,
  amountMinor: number,
  commandId = newId(),
  actor = admin,
): Promise<PaymentRow> =>
  refundPayment(p.t.db, actor, { paymentId: p.paymentId, amountMinor, commandId });
/** The refusal of a call: `path code`, and the provider's code. */
async function refusal(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw error ?? new Error('it was not refused');
  return error.issues
    .map(({ path, code, message }) => [path, code, message].filter(Boolean).join(' '))
    .join();
}
/** The refunds at the stand-in: `[amount, status]`, the oldest first. */
const atStripe = (p: Paid) => rig.refundsAt(p.intentId).map((r) => [r.amount, r.status]);
const states = async (p: Started) =>
  (await refundRowsOf(p)).map((r) => [r.source, r.amount_minor, r.state]);
/** Changes refunds as their owner, past the guard: what the clock would do. */
const setRefunds = (p: Started, change: string) =>
  asMigrator(
    p.t.tenantId,
    `update tenant.payment_refunds set ${change} where tenant_id = $1::uuid and payment_id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
const sendAll = async (step: () => Promise<unknown>) => {
  for (const event of await rig.during(step)) expect(await rig.send(event)).toBe(200);
};
const daily = (t: PayingTenant) => runOnce(t, PAYMENTS_DAILY_JOB, null);
const alarms = (code: string) => logged.filter((line) => line.startsWith(`payments: ${code} `));
const provider = () => paymentProvider({ budgetMs: 8_000 }) as PaymentProvider;
/** Stripe is down for sending refunds: nothing is made, and no answer comes. */
const sendingFails = () => rig.connect.fail('refunds.create', 503, { times: 3 });
/** A refund that waits: its first sending got no answer and did nothing. */
async function waiting(t: PayingTenant, amountMinor = HALF) {
  const p = await rig.paid(t);
  const commandId = newId();
  const stop = sendingFails();
  await refund(p, amountMinor, commandId);
  stop();
  const [row] = await refundRowsOf(p);
  expect(row?.state).toBe('requested');
  expect(rig.refundsAt(p.intentId)).toEqual([]);
  return { ...p, commandId, refundId: row?.id as string };
}

describe('an administrator gives money back', () => {
  it('the whole payment: one refund there, one effect here, and who and how much in the audit', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    expect(await refund(p, ALL, commandId)).toMatchObject({
      id: p.paymentId,
      state: 'refunded',
      amountMinor: ALL,
      refundedMinor: ALL,
      currency: 'SEK',
    });
    expect(atStripe(p)).toEqual([[ALL, 'succeeded']]);
    expect(await refundEffectsOf(p)).toEqual([ALL]);
    const [row] = await refundRowsOf(p);
    const [there] = rig.refundsAt(p.intentId);
    expect(row).toEqual({
      id: there?.metadata.erp_refund,
      source: 'own',
      command_id: commandId,
      amount_minor: ALL,
      state: 'succeeded',
      provider_refund_id: there?.id,
      error_code: null,
      created_by: admin.userId,
      told_at: expect.any(Date),
    });
    const audit = await asMigrator<{ action: string; actor_user_id: string; detail: object }>(
      shop.tenantId,
      `select action, actor_user_id, detail from (
         select * from tenant.audit_log where tenant_id = $1::uuid
         union all
         select * from tenant.audit_log_v2 where tenant_id = $1::uuid) a
        where object_id = $2 and actor_user_id is not null order by id`,
      [shop.tenantId, p.paymentId],
    );
    expect(audit.map((a) => a.actor_user_id)).toEqual(audit.map(() => admin.userId));
    expect(audit.find((a) => a.action === 'payments.refund')?.detail).toEqual({
      refundId: row?.id,
      referenceId: p.input.referenceId,
      amountMinor: ALL,
      currency: 'SEK',
    });
    expect((await topicsOf(p)).slice(-4)).toEqual([
      'payments.checked',
      'payments.refund_requested',
      'test.effect',
      'payments.refunded',
    ]);
    // Nothing of Stripe's in what was written.
    expect(JSON.stringify([audit, await outboxOf(p)])).not.toMatch(/acct_|cs_test|pi_|re_mock/);
    // Its events and its job find it settled.
    await sendAll(() => rig.connect.setRefund(there?.id as string, 'succeeded'));
    expect(await runRefundJob(shop, row?.id as string)).toBe('done');
    expect(await refundEffectsOf(p)).toEqual([ALL]);
    expect(atStripe(p)).toHaveLength(1);
  });

  it('a part, then another part, and not one unit more', async () => {
    const p = await rig.paid(shop);
    expect(await refund(p, 1)).toMatchObject({ state: 'partly_refunded', refundedMinor: 1 });
    expect(await refusal(refund(p, ALL))).toBe('amountMinor refund_too_large');
    expect(await refund(p, ALL - 1)).toMatchObject({ state: 'refunded', refundedMinor: ALL });
    expect(await refusal(refund(p, 1))).toBe('amountMinor refund_too_large');
    expect(atStripe(p)).toEqual([
      [1, 'succeeded'],
      [ALL - 1, 'succeeded'],
    ]);
    expect(await refundEffectsOf(p)).toEqual([1, ALL - 1]);
  });

  it('while the feature is off', async () => {
    const t = await newShop();
    const p = await rig.paid(t);
    await setPayments(t.tenantId, false);
    expect(await refund(p, HALF)).toMatchObject({ refundedMinor: HALF });
  });

  it('on the account the payment was made on, when the tenant has another one now', async () => {
    const t = await newShop();
    const p = await rig.paid(t);
    const row = await platformApi().payment_account_get(t.tenantId);
    await platformApi().payment_account_set(
      t.tenantId,
      t.accountId,
      'closed',
      row?.askedAt as Date,
    );
    expect(await giveAccount(rig, t.tenantId)).not.toBe(t.accountId);
    expect(await refund(p, HALF)).toMatchObject({ refundedMinor: HALF });
    const book = rig.connect.books().refunds.find((r) => r.object.payment_intent === p.intentId);
    expect(book?.account).toBe(t.accountId);
  });
});

describe('it is refused, and nothing is reserved', () => {
  it('for an id that is not of a payment of this tenant', async () => {
    const theirs = await rig.paid(other);
    for (const paymentId of [theirs.paymentId, newId(), 'x', '']) {
      const input = { paymentId, amountMinor: HALF, commandId: newId() };
      await expect(refundPayment(shop.db, admin, input)).rejects.toThrow(NotFoundError);
    }
    expect(await refundRowsOf(theirs)).toEqual([]);
    expect(atStripe(theirs)).toEqual([]);
  });

  it('for a support session and for nobody', async () => {
    const p = await rig.paid(shop);
    const nobody = { ...admin, userId: null };
    for (const actor of [{ ...admin, staffId: newId() }, nobody, { ...nobody, staffId: newId() }]) {
      await expect(refund(p, HALF, newId(), actor)).rejects.toThrow(ForbiddenError);
    }
    expect(await refundRowsOf(p)).toEqual([]);
  });

  it('for a payment nobody paid: never opened, open, expired', async () => {
    const never = await rig.start(shop);
    const open = await rig.opened(shop);
    const over = await rig.opened(shop);
    await sendAll(() => rig.connect.expireSession(over.sessionId));
    for (const p of [never, open, over]) {
      expect(await refusal(refund(p, HALF))).toBe('payment payment_not_paid');
      expect(await refundRowsOf(p)).toEqual([]);
    }
    // One that was paid, and whose event was lost, is found by the look.
    await rig.during(() => rig.connect.paySession(open.sessionId));
    expect(await refund(open, HALF)).toMatchObject({ state: 'partly_refunded' });
  });

  it('for an amount that is none, or a command that is none', async () => {
    const p = await rig.paid(shop);
    for (const amount of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(await refusal(refund(p, amount)), String(amount)).toBe('amountMinor invalid_amount');
    }
    expect(await refusal(refund(p, ALL + 1))).toBe('amountMinor refund_too_large');
    expect(await refusal(refund(p, HALF, 'x'))).toBe('commandId invalid_id');
    expect(await refundRowsOf(p)).toEqual([]);
    expect(atStripe(p)).toEqual([]);
  });

  it('while a dispute is open or lost, known here or not; a won one is over', async () => {
    const p = await rig.paid(shop);
    let id = '';
    await rig.during(async () => {
      id = (await rig.connect.openDispute(p.intentId)).id;
    });
    expect((await storedPayment(p)).state).toBe('paid');
    expect(await refusal(refund(p, HALF))).toBe('payment payment_disputed');
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
    expect(await refundRowsOf(p)).toEqual([]);
    await rig.during(() => rig.connect.closeDispute(id, 'won'));
    expect(await refund(p, HALF)).toMatchObject({ refundedMinor: HALF });
  });

  it('without a key here, without an answer to the look, or when the look is refused', async () => {
    const p = await rig.paid(shop);
    setPaymentProviderForTests(null);
    expect(await refusal(refund(p, HALF))).toBe('payment payments_not_configured');
    setPaymentProviderForTests(undefined);
    rig.connect.fail('sessions.read', 503, { times: 3 });
    expect(await refusal(refund(p, HALF))).toMatch(/^payment payments_provider_unavailable /);
    rig.connect.fail('sessions.read', 400);
    expect(await refusal(refund(p, HALF))).toMatch(/^payment refund_refused /);
    expect(await refundRowsOf(p)).toEqual([]);
    expect(atStripe(p)).toEqual([]);
  });

  it('when the look shows another payment', async () => {
    const p = await rig.paid(shop);
    const real = provider();
    setPaymentProviderForTests({
      ...real,
      readPayment: async (i) => ({ ...(await real.readPayment(i)), paymentRef: newId() }),
    });
    expect(await refusal(refund(p, HALF))).toBe('payment refund_refused');
    expect(await refundRowsOf(p)).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'session_mismatch' });
  });

  it('when this process does not know the purpose', async () => {
    const p = await rig.paid(shop);
    await setStored(p, `purpose = 'test.gone'`);
    await expect(refund(p, HALF)).rejects.toThrow('"test.gone" is not known');
    expect(await refundRowsOf(p)).toEqual([]);
    expect(atStripe(p)).toEqual([]);
  });
});

describe('Stripe says how it went', () => {
  it('refuses the sending: failed with the code, and the amount is free again', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    rig.connect.fail('refunds.create', 400);
    const first = await refusal(refund(p, ALL, commandId));
    expect(first).toMatch(/^payment refund_refused /);
    const [row] = await refundRowsOf(p);
    expect(row).toMatchObject({ state: 'failed', provider_refund_id: null, told_at: null });
    expect(first.endsWith(row?.error_code as string)).toBe(true);
    // The same command says the same and sends nothing.
    rig.sent.length = 0;
    expect(await refusal(refund(p, ALL, commandId))).toBe(first);
    expect(rig.sent).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(p)).toEqual([ALL]);
  });

  it('pending counts against the limit and not as given back; then it succeeds, once', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    const real = provider();
    setPaymentProviderForTests({
      ...real,
      createRefund: async (i) => {
        const made = await real.createRefund(i);
        await rig.during(() => rig.connect.setRefund(made.id, 'pending'));
        return { ...made, state: 'pending' };
      },
    });
    expect(await refund(p, HALF, commandId)).toMatchObject({ state: 'paid', refundedMinor: 0 });
    expect(await states(p)).toEqual([['own', HALF, 'pending']]);
    expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
    expect(await refund(p, HALF, commandId)).toMatchObject({ state: 'paid' });
    expect(await refundEffectsOf(p)).toEqual([]);
    const id = rig.refundsAt(p.intentId)[0]?.id as string;
    const events = await rig.during(() => rig.connect.setRefund(id, 'succeeded'));
    for (const event of [...events, ...events]) expect(await rig.send(event)).toBe(200);
    expect(await storedPayment(p)).toMatchObject({ state: 'partly_refunded' });
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    expect(atStripe(p)).toHaveLength(1);
  });

  it('pending, then failed: refused from then on, nothing told, free again', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    const real = provider();
    setPaymentProviderForTests({
      ...real,
      createRefund: async (i) => {
        const made = await real.createRefund(i);
        await rig.during(() => rig.connect.setRefund(made.id, 'pending'));
        return { ...made, state: 'pending' };
      },
    });
    await refund(p, ALL, commandId);
    setPaymentProviderForTests(undefined);
    const id = rig.refundsAt(p.intentId)[0]?.id as string;
    await sendAll(() => rig.connect.setRefund(id, 'failed'));
    expect(await states(p)).toEqual([['own', ALL, 'failed']]);
    expect(await refusal(refund(p, ALL, commandId))).toBe('payment refund_refused');
    expect(await refundEffectsOf(p)).toEqual([]);
    expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
  });

  it('succeeded, and later the bank returns it: the sum falls, with an alarm', async () => {
    const p = await rig.paid(shop);
    await refund(p, ALL);
    const id = rig.refundsAt(p.intentId)[0]?.id as string;
    await sendAll(() => rig.connect.setRefund(id, 'failed'));
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', alarm_code: 'refund_returned' });
    expect(alarms('refund_returned')).toHaveLength(1);
    expect(alarms('refund_returned')[0]).toContain(p.paymentId);
    expect(await refundEffectsOf(p)).toEqual([ALL]);
    // It can be given again.
    expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
  });
});

describe("refunds made in Stripe's dashboard", () => {
  it('show up here by their event, and count', async () => {
    const p = await rig.paid(shop);
    await sendAll(() => rig.connect.refundByHand(p.intentId, 1_000));
    expect(await storedPayment(p)).toMatchObject({ state: 'partly_refunded' });
    expect(await states(p)).toEqual([['provider', 1_000, 'succeeded']]);
    expect(await refundEffectsOf(p)).toEqual([1_000]);
    expect(await refusal(refund(p, ALL - 999))).toBe('amountMinor refund_too_large');
    expect(await refund(p, ALL - 1_000)).toMatchObject({ state: 'refunded' });
  });

  it('without their event are found before one of ours is made, and by the daily run', async () => {
    const p = await rig.paid(shop);
    await rig.during(() => rig.connect.refundByHand(p.intentId, 1_000));
    expect(await refusal(refund(p, ALL - 999))).toBe('amountMinor refund_too_large');
    expect(await states(p)).toEqual([['provider', 1_000, 'succeeded']]);
    const t = await newShop();
    const q = await rig.paid(t);
    await rig.during(() => rig.connect.refundByHand(q.intentId));
    await setStored(q, `looked_at = now() - interval '1 day'`);
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(q)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(q)).toEqual([ALL]);
  });
});

describe('the same command again is the same refund', () => {
  it('at once, after success, and a day later, for half the amount', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    const answers = await Promise.all([1, 2, 3].map(() => refund(p, HALF, commandId)));
    for (const a of answers) expect([0, HALF]).toContain(a.refundedMinor);
    expect(atStripe(p)).toHaveLength(1);
    expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
    rig.connect.forgetKeys();
    rig.sent.length = 0;
    expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
    expect(rig.sent).toEqual([]);
    expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    expect(await refundRowsOf(p)).toHaveLength(1);
  });

  it('with another amount, payment or person: the command is taken', async () => {
    const [p, q] = [await rig.paid(shop), await rig.paid(shop)];
    const commandId = newId();
    await refund(p, HALF, commandId);
    const someone = { ...admin, userId: newId() };
    for (const call of [
      () => refund(p, HALF - 1, commandId),
      () => refund(q, HALF, commandId),
      () => refund(p, HALF, commandId, someone),
    ]) {
      expect(await refusal(call())).toBe('commandId key_reused');
    }
    expect(await refundRowsOf(q)).toEqual([]);
    // The same for two payments at once: one of them has it.
    const same = newId();
    const both = await Promise.allSettled([refund(p, 100, same), refund(q, 100, same)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(rig.refundsAt(p.intentId).length + rig.refundsAt(q.intentId).length).toBe(2);
  });

  it.each([
    ['it acted', true],
    ['it did nothing', false],
  ])(
    'after a sending without an answer (%s): it counts, and a repeat a day later settles it',
    async (_name, acted) => {
      const p = await rig.paid(shop);
      const commandId = newId();
      rig.connect.fail('refunds.create', 503, { times: 3, acted });
      expect(await refund(p, HALF, commandId)).toMatchObject({ state: 'paid', refundedMinor: 0 });
      expect(await states(p)).toEqual([['own', HALF, 'requested']]);
      expect(atStripe(p)).toHaveLength(acted ? 1 : 0);
      if (!acted) expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
      rig.connect.clearFaults();
      rig.connect.forgetKeys();
      expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      expect(await refundEffectsOf(p)).toEqual([HALF]);
    },
  );

  it('while the look fails or is refused: nothing is sent, and it still waits', async () => {
    const p = await waiting(shop);
    for (const status of [503, 400]) {
      rig.connect.fail('sessions.read', status, { times: 3 });
      expect(await refund(p, HALF, p.commandId)).toMatchObject({ refundedMinor: 0 });
      rig.connect.clearFaults();
      expect(await states(p)).toEqual([['own', HALF, 'requested']]);
      expect(atStripe(p)).toEqual([]);
    }
  });

  it('a double at Stripe raises the alarm, and both count', async () => {
    const p = await rig.paid(shop);
    await refund(p, 1_000);
    const [row] = await refundRowsOf(p);
    rig.connect.forgetKeys();
    // Somebody sends ours again without looking.
    await sendAll(() =>
      provider().createRefund({
        accountId: shop.accountId,
        intentId: p.intentId,
        refundId: row?.id as string,
        paymentId: p.paymentId,
        amountMinor: 1_000,
      }),
    );
    expect(await states(p)).toEqual([
      ['own', 1_000, 'succeeded'],
      ['provider', 1_000, 'succeeded'],
    ]);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'refund_double' });
    expect(alarms('refund_double')).toHaveLength(1);
    expect(await refusal(refund(p, ALL - 1_999))).toBe('amountMinor refund_too_large');
  });
});

describe('payments.refund.send', () => {
  it('runs for every tenant, a minute after the refund was reserved', async () => {
    expect(jobByName(PAYMENTS_REFUND_JOB)).toMatchObject({ queue: 'automation', feature: 'core' });
    const p = await waiting(shop);
    const [next, ...more] = await triesOf(shop, p.refundId);
    expect(more).toEqual([]);
    const off = (next?.at.getTime() ?? 0) - Date.now() - MINUTE;
    expect(Math.abs(off)).toBeLessThan(30_000);
  });

  it('sends one that was never sent, also a day later and with the feature off', async () => {
    const t = await newShop();
    const p = await waiting(t);
    rig.connect.forgetKeys();
    await setPayments(t.tenantId, false);
    expect(await runRefundJob(t, p.refundId)).toBe('done');
    expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    expect(await triesOf(t, p.refundId)).toEqual([]);
  });

  it('finds one that was sent, after Stripe forgot its key, and sends nothing', async () => {
    const p = await rig.paid(shop);
    rig.connect.fail('refunds.create', 503, { times: 3, acted: true });
    await refund(p, HALF);
    const [row] = await refundRowsOf(p);
    expect(row?.state).toBe('requested');
    rig.connect.clearFaults();
    rig.connect.forgetKeys();
    rig.sent.length = 0;
    expect(await runRefundJob(shop, row?.id as string)).toBe('done');
    expect(rig.sent.filter((s) => s.method === 'POST')).toEqual([]);
    expect(await states(p)).toEqual([['own', HALF, 'succeeded']]);
    expect(atStripe(p)).toHaveLength(1);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('is refused by Stripe: failed, and no further try', async () => {
    const p = await waiting(shop);
    await rig.during(() => rig.connect.refundByHand(p.intentId));
    expect(await runRefundJob(shop, p.refundId)).toBe('done');
    const [row] = await refundRowsOf(p);
    expect(row).toMatchObject({ state: 'failed', error_code: 'charge_already_refunded' });
    expect(await triesOf(shop, p.refundId)).toEqual([]);
    expect(atStripe(p)).toEqual([[ALL, 'succeeded']]);
  });

  it('a reference somebody else wrote does not settle it with another amount', async () => {
    const p = await waiting(shop);
    await rig.during(() =>
      provider().createRefund({
        accountId: shop.accountId,
        intentId: p.intentId,
        refundId: p.refundId,
        paymentId: p.paymentId,
        amountMinor: 700,
      }),
    );
    rig.connect.forgetKeys();
    expect(await runRefundJob(shop, p.refundId)).toBe('done');
    expect(await states(p)).toEqual([
      ['own', HALF, 'succeeded'],
      ['provider', 700, 'succeeded'],
    ]);
  });

  it('an answer about something else: it still waits, with a try in an hour', async () => {
    const p = await waiting(shop);
    const real = provider();
    setPaymentProviderForTests({
      ...real,
      readPayment: async (i) => ({ ...(await real.readPayment(i)), paymentRef: newId() }),
    });
    expect(await runRefundJob(shop, p.refundId)).toBe('done');
    expect(atStripe(p)).toEqual([]);
    await expectNextIn(shop, p.refundId, HOUR);
  });

  it('takes nothing for an id that is none, or that is of another tenant', async () => {
    const theirs = await waiting(other);
    const handler = jobByName(PAYMENTS_REFUND_JOB)?.handler;
    rig.sent.length = 0;
    for (const payload of [
      {},
      { refundId: 7 },
      { refundId: "x' or true" },
      { refundId: theirs.refundId },
    ]) {
      await handler?.({
        job: PAYMENTS_REFUND_JOB,
        tenantId: shop.tenantId,
        attempt: 1,
        lastAttempt: true,
        signal: new AbortController().signal,
        db: shop.db,
        actor: { userId: null, staffId: null, requestId: 'job:test' },
        idempotencyKey: newId(),
        commit: () => Promise.reject(new Error('it wrote')),
        event: { id: newId(), topic: 'job.payments.refund.send', payload, createdAt: new Date() },
      });
    }
    expect(rig.sent).toEqual([]);
    expect(await states(theirs)).toEqual([['own', HALF, 'requested']]);
  });
});

/** The refund has one try to come, `ms` from now. */
async function expectNextIn(t: PayingTenant, refundId: string, ms: number): Promise<void> {
  const [next, ...more] = await triesOf(t, refundId);
  expect(more).toEqual([]);
  const off = (next?.at.getTime() ?? 0) - Date.now() - ms;
  expect(Math.abs(off), `the next try is ${off} ms off`).toBeLessThan(30_000);
}

describe('a refund that cannot be settled', () => {
  it('Stripe hangs: the last attempt leaves a try in an hour, and that one settles', {
    timeout: 60_000,
  }, async () => {
    for (const op of ['sessions.read', 'refunds.create'] as const) {
      const p = await waiting(shop);
      rig.connect.hang(op);
      const [{ outboxId } = { outboxId: '' }] = await triesOf(shop, p.refundId);
      const began = Date.now();
      // An attempt before the last one writes nothing.
      if (op === 'sessions.read') {
        expect(await runOnce(shop, PAYMENTS_REFUND_JOB, outboxId)).toBe('failed');
        expect((await triesOf(shop, p.refundId)).map((next) => next.outboxId)).toEqual([outboxId]);
      }
      expect(await runRefundJob(shop, p.refundId, true)).toBe('done');
      expect(Date.now() - began).toBeLessThan(2 * 10_000);
      // Stripe has made the one whose answer hangs, and nobody here knows.
      expect(atStripe(p)).toHaveLength(op === 'refunds.create' ? 1 : 0);
      expect(await states(p)).toEqual([['own', HALF, 'requested']]);
      await expectNextIn(shop, p.refundId, HOUR);
      expect(
        logged.filter((l) => l.startsWith('payments look: ') && l.includes(p.paymentId)),
      ).toHaveLength(1);
      rig.connect.clearFaults();
      expect(await runRefundJob(shop, p.refundId)).toBe('done');
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      expect(await refundEffectsOf(p)).toEqual([HALF]);
    }
  });

  it('a refused look proves nothing: it waits, and nothing is sent', async () => {
    const p = await waiting(shop);
    rig.connect.fail('sessions.read', 400);
    expect(await runRefundJob(shop, p.refundId, true)).toBe('done');
    expect(await states(p)).toEqual([['own', HALF, 'requested']]);
    expect(atStripe(p)).toEqual([]);
    await expectNextIn(shop, p.refundId, HOUR);
  });

  it('the handler throws after the money left: tried again, one refund and one effect', async () => {
    const p = await rig.paid(shop);
    onEffect(() => {
      throw new Error('no stock for payer@example.test');
    });
    await expect(refund(p, HALF)).rejects.toThrow('no stock');
    const [row] = await refundRowsOf(p);
    expect(row?.state).toBe('requested');
    expect(await runRefundJob(shop, row?.id as string, true)).toBe('done');
    await expectNextIn(shop, row?.id as string, HOUR);
    onEffect(null);
    expect(await runRefundJob(shop, row?.id as string)).toBe('done');
    expect(atStripe(p)).toHaveLength(1);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('without a key: in an hour', async () => {
    const p = await waiting(shop);
    setPaymentProviderForTests(null);
    expect(await runRefundJob(shop, p.refundId)).toBe('done');
    await expectNextIn(shop, p.refundId, HOUR);
  });

  it('after 7 days: the alarm, once, no further try, and it still counts', async () => {
    const t = await newShop();
    const p = await waiting(t);
    await setRefunds(p, `created_at = now() - interval '7 days 1 minute'`);
    expect(await runRefundJob(t, p.refundId)).toBe('done');
    expect(await triesOf(t, p.refundId)).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'refund_stuck' });
    expect(alarms('refund_stuck')).toHaveLength(1);
    expect(atStripe(p)).toEqual([]);
    await setRefunds(p, `updated_at = now() - interval '3 hours'`);
    expect(await daily(t)).toBe('done');
    expect(await triesOf(t, p.refundId)).toEqual([]);
    expect(alarms('refund_stuck')).toHaveLength(1);
    expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
  });
});

describe('payments.daily', () => {
  /** The try of a refund is gone, as if somebody deleted it. */
  async function deleteTries(p: Started, refundId: string) {
    const ids = (await triesOf(p.t, refundId)).map((next) => next.outboxId);
    for (const table of ['outbox', 'outbox_v2']) {
      await asMigrator(p.t.tenantId, `delete from tenant.${table} where id = any($1::uuid[])`, [
        ids,
      ]);
    }
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where outbox_id = any($1::uuid[])', [ids]),
    );
  }

  it('a deleted job is revived, once, after two hours', async () => {
    const t = await newShop();
    const p = await waiting(t);
    await deleteTries(p, p.refundId);
    await setRefunds(p, `updated_at = now() - interval '119 minutes'`);
    expect(await daily(t)).toBe('done');
    expect(await triesOf(t, p.refundId)).toEqual([]);
    await setRefunds(p, `updated_at = now() - interval '121 minutes'`);
    expect(await daily(t)).toBe('done');
    expect(await daily(t)).toBe('done');
    await expectNextIn(t, p.refundId, 0);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === PAYMENTS_REFUND_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('one of more than 7 days whose job is gone: the alarm', async () => {
    const t = await newShop();
    const p = await waiting(t);
    await deleteTries(p, p.refundId);
    await setRefunds(
      p,
      `created_at = now() - interval '8 days', updated_at = now() - interval '3 hours'`,
    );
    expect(await daily(t)).toBe('done');
    expect(await triesOf(t, p.refundId)).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'refund_stuck' });
    expect(alarms('refund_stuck')).toHaveLength(1);
  });

  it('compares payments of any age while a refund of theirs is open', async () => {
    const t = await newShop();
    const [open, over] = [await rig.paid(t), await rig.paid(t)];
    for (const p of [open, over]) {
      await refund(p, HALF);
      await setStored(
        p,
        `created_at = now() - interval '40 days', looked_at = now() - interval '1 day'`,
      );
    }
    // The bank still works on this one.
    await setRefunds(open, `state = 'pending', told_at = null`);
    await setStored(open, `state = 'paid', refunded_minor = 0`);
    expect(await daily(t)).toBe('done');
    expect(await states(open)).toEqual([['own', HALF, 'succeeded']]);
    const age = async (p: Started) =>
      Date.now() - ((await storedPayment(p)).looked_at?.getTime() ?? 0);
    expect(await age(open)).toBeLessThan(30_000);
    expect(await age(over)).toBeGreaterThan(20 * HOUR);
  });
});

describe('a process that is killed with SIGKILL', () => {
  /** A call in a process of its own that kills itself at the moment. */
  async function killedCall(input: object): Promise<void> {
    const { STRIPE_CONNECT_SECRET_KEY: _key, ...env } = process.env;
    const child = spawn(process.execPath, ['--import', 'tsx', childFile, JSON.stringify(input)], {
      cwd: root,
      env: {
        ...env,
        STRIPE_MOCK_URL: rig.mock.url,
        TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
      });
    }
    const signal = await new Promise<NodeJS.Signals | null>((resolve) =>
      child.once('close', (_code, by) => resolve(by)),
    );
    expect(signal, text).toBe('SIGKILL');
    expect(text).toMatch(/^refunding \d+$/m);
    expect(text).not.toContain('answered');
  }

  it.each([
    ['after the read', 'read', null, 0],
    ['after the look', 'looked', null, 0],
    ['after the reservation', 'reserved', 'requested', 0],
    ['after the sending', 'sent', 'requested', 1],
    ['inside the change that settles', 'settling', 'requested', 1],
    ['after the settling', 'settled', 'succeeded', 1],
  ] as const)(
    '%s: one refund and one effect in the end',
    { timeout: 60_000 },
    async (_name, killed, state, made) => {
      const t = await newShop();
      const p = await rig.paid(t);
      const commandId = newId();
      const { paymentId } = p;
      const { userId } = admin;
      await killedCall({
        tenantId: t.tenantId,
        paymentId,
        amountMinor: HALF,
        commandId,
        userId,
        killed,
      });
      const [row] = await refundRowsOf(p);
      expect(row?.state ?? null).toBe(state);
      expect(atStripe(p)).toHaveLength(made);
      expect(await refundEffectsOf(p)).toEqual(killed === 'settled' ? [HALF] : []);
      rig.connect.forgetKeys();
      if (row) expect(await runRefundJob(t, row.id)).toBe('done');
      expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
      expect(await refundRowsOf(p)).toHaveLength(1);
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      expect(await refundEffectsOf(p)).toEqual([HALF]);
    },
  );
});
