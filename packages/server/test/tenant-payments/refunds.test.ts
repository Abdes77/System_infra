// Refunds (steps TWS9S07 and TWS9S14; autobuild/SPEC.md Q45.907): an administrator gives money back,
// never more than came in and once for each command, against the stand-in for Stripe; what was given
// back is Stripe's own total, whoever gave it. What is held throughout: every refund that is `asked`
// has a try to come, unless its account is closed for good. "The walk" stops a refund at every place
// and ends it. Calls at once are in refund-races.test.ts.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Actor, commitChange, ForbiddenError, platformApi, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { applySnapshot, type PaymentLook } from '../../src/tenant-payments/apply.ts';
import { PAYMENTS_DAILY_JOB, PAYMENTS_REFUND_JOB } from '../../src/tenant-payments/jobs.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import type { PaymentRow, PaymentSnapshot } from '../../src/tenant-payments/types.ts';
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
  toldOf,
  topicsOf,
  triesOf,
} from './payments-rig.ts';
import {
  type Delivered,
  giveAccount,
  type PayingTenant,
  setPayments,
  setStage,
} from './support.ts';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./refund-child.ts', import.meta.url));

const ALL = 24_950;
const HALF = ALL / 2;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const admin: Actor = { userId: newId(), staffId: null, requestId: 'payments-refund-test' };

let rig: AppRig;
let shop: PayingTenant;
let other: PayingTenant;
const tenants: PayingTenant[] = [];
/** Those made in the test that runs. */
const fresh: PayingTenant[] = [];
const logged: string[] = [];
async function newShop(): Promise<PayingTenant> {
  const t = await plannedTenant(rig);
  tenants.push(t);
  fresh.push(t);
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
  for (const t of new Set([shop, other, ...fresh.splice(0)])) await expectNoneForgotten(t);
});

/** Every refund that waits has a try to come, unless nobody will ever find out about it here. */
async function expectNoneForgotten(t: PayingTenant): Promise<void> {
  const waiting = await asMigrator<{ id: string }>(
    t.tenantId,
    `select id from tenant.payment_refunds
      where tenant_id = $1::uuid and state = 'asked'
        and error_code is distinct from 'account_closed'`,
    [t.tenantId],
  );
  for (const { id } of waiting) expect(await triesOf(t, id), id).not.toEqual([]);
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
/** Ours: `[amount, state]`, the oldest first. */
const states = async (p: Started) => (await refundRowsOf(p)).map((r) => [r.amount_minor, r.state]);
/**
 * Whatever happened: the sum is Stripe's own total, the purpose heard exactly that, never a
 * difference of nothing, and no refund of ours lives twice at Stripe.
 */
async function expectBooks(p: Paid): Promise<void> {
  const total = rig.totalAt(p.intentId);
  expect((await storedPayment(p)).refunded_minor).toBe(total);
  const heard = await refundEffectsOf(p);
  expect(heard).not.toContain(0);
  expect(heard.reduce((sum, amount) => sum + amount, 0)).toBe(total);
  const live = rig
    .refundsAt(p.intentId)
    .filter((r) => r.status !== 'failed' && r.metadata.erp_refund !== undefined)
    .map((r) => r.metadata.erp_refund);
  expect(new Set(live).size).toBe(live.length);
}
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
const provider = () => paymentProvider({ budgetMs: 60_000 }) as PaymentProvider;
/** The provider of the next call or run, with some of its calls replaced; they get the real one. */
function providerWith(change: (real: PaymentProvider) => Partial<PaymentProvider>): void {
  setPaymentProviderForTests(undefined);
  const real = provider();
  setPaymentProviderForTests({ ...real, ...change(real) });
}
/** Every look shows another payment. */
const mismatched = () =>
  providerWith((real) => ({
    readPayment: async (i) => ({ ...(await real.readPayment(i)), paymentRef: newId() }),
  }));
/** Takes the platform's access away in Stripe; `heard`: the event of it comes. */
async function takeAccess(t: PayingTenant, heard = true): Promise<void> {
  const [event] = await rig.during(() => rig.connect.revokeAccess(t.accountId));
  if (heard) expect(await rig.send(event as Delivered)).toBe(200);
}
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
  expect(row?.state).toBe('asked');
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
      command_id: commandId,
      amount_minor: ALL,
      state: 'done',
      provider_refund_id: there?.id,
      error_code: null,
      created_by: admin.userId,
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

  it('while the feature is off and the workspace is shut for not paying us', async () => {
    const t = await newShop();
    const p = await rig.paid(t);
    await setPayments(t.tenantId, false);
    await setStage(t.tenantId, 'shut');
    expect(await refund(p, HALF)).toMatchObject({ refundedMinor: HALF });
  });

  it.each([
    ['less than was agreed', { amount: 300 }, 300, 'SEK'],
    ['more than was agreed', { amount: ALL + 50 }, ALL + 50, 'SEK'],
    ['our number in another currency', { currency: 'eur' }, ALL, 'EUR'],
  ])(
    'of a sum that differs (%s): up to what came in, in its currency',
    async (_name, how, came, currency) => {
      const o = await rig.opened(shop);
      await sendAll(() => rig.connect.paySession(o.sessionId, how));
      const p = { ...o, intentId: rig.intentOf(o.sessionId) };
      expect(await storedPayment(p)).toMatchObject({ state: 'differs' });
      expect(await refusal(refund(p, came + 1))).toBe('amountMinor refund_too_large');
      // Nobody has decided about the rest.
      expect(await refund(p, 100)).toMatchObject({ state: 'differs', refundedMinor: 100 });
      expect(await refund(p, came - 100)).toMatchObject({
        ...{ state: 'refunded', refundedMinor: came, receivedCurrency: currency, paidAt: null },
      });
      const requested = (await outboxOf(p)).filter((e) => e.topic === 'payments.refund_requested');
      expect(requested.map((e) => e.payload.currency)).toEqual([currency, currency]);
      await expectBooks(p);
    },
  );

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
    const commandId = newId();
    expect(await refusal(refund(p, HALF, commandId))).toMatch(/^payment refund_refused /);
    expect(await refundRowsOf(p)).toEqual([]);
    expect(atStripe(p)).toEqual([]);
    // The same command starts anew.
    expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
  });

  it('when the look shows another payment', async () => {
    const p = await rig.paid(shop);
    mismatched();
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
    expect(row).toMatchObject({ state: 'failed', provider_refund_id: null });
    expect(first.endsWith(row?.error_code as string)).toBe(true);
    // The same command says the same and sends nothing.
    rig.sent.length = 0;
    expect(await refusal(refund(p, ALL, commandId))).toBe(first);
    expect(rig.sent).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    // Who asked has heard it, and nobody else is told. What Stripe said leaves ids and codes.
    expect(await toldOf(p)).toEqual([]);
    const said = (await outboxOf(p)).find((e) => e.topic === 'payments.refund_refused');
    expect(said?.payload).toEqual({ paymentId: p.paymentId, refundId: row?.id });
    const audit = await asMigrator<{ detail: object }>(
      p.t.tenantId,
      `select detail from (
         select action, object_id, detail from tenant.audit_log where tenant_id = $1::uuid
         union all
         select action, object_id, detail from tenant.audit_log_v2 where tenant_id = $1::uuid) a
        where object_id = $2 and action = 'payments.refund_refused'`,
      [p.t.tenantId, p.paymentId],
    );
    expect(audit).toEqual([{ detail: { refundId: row?.id, code: row?.error_code } }]);
    expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(p)).toEqual([ALL]);
  });

  /** The provider of this process, whose refunds a bank still works on. */
  const slowBank = () =>
    providerWith((real) => ({
      createRefund: async (i) => {
        const made = await real.createRefund(i);
        await rig.during(() => rig.connect.setRefund(made.id, 'pending'));
        return { ...made, state: 'pending' };
      },
    }));

  it('a bank still works on it: it is given back, and its end changes nothing more', async () => {
    const p = await rig.paid(shop);
    const commandId = newId();
    slowBank();
    expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
    expect(await states(p)).toEqual([[HALF, 'done']]);
    expect(await storedPayment(p)).toMatchObject({ refund_pending: true });
    expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
    expect(await refund(p, HALF, commandId)).toMatchObject({ refundedMinor: HALF });
    const id = rig.refundsAt(p.intentId)[0]?.id as string;
    const events = await rig.during(() => rig.connect.setRefund(id, 'succeeded'));
    for (const event of [...events, ...events]) expect(await rig.send(event)).toBe(200);
    expect(await storedPayment(p)).toMatchObject({
      ...{ state: 'partly_refunded', refund_pending: false },
    });
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    expect(atStripe(p)).toHaveLength(1);
  });

  it.each([
    ['while it is under way', true],
    ['after it had succeeded', false],
  ])(
    'the bank returns it (%s): the sum falls, once, the admins are told, and it can be given again',
    async (_name, slow) => {
      const p = await rig.paid(shop);
      const commandId = newId();
      if (slow) slowBank();
      await refund(p, ALL, commandId);
      setPaymentProviderForTests(undefined);
      expect(await storedPayment(p)).toMatchObject({ state: 'refunded' });
      const id = rig.refundsAt(p.intentId)[0]?.id as string;
      const events = await rig.during(() => rig.connect.setRefund(id, 'failed'));
      for (const event of [...events, ...events]) expect(await rig.send(event)).toBe(200);
      expect(await storedPayment(p)).toMatchObject({
        ...{ state: 'paid', refunded_minor: 0, refund_pending: false, alarm_code: null },
      });
      expect(await states(p)).toEqual([[ALL, 'failed']]);
      expect(await refundEffectsOf(p)).toEqual([ALL, -ALL]);
      expect(await toldOf(p)).toEqual([['refund_failed', null]]);
      // The same command is over; another one gives it again.
      expect(await refusal(refund(p, ALL, commandId))).toBe('payment refund_refused');
      expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
      await expectBooks(p);
    },
  );

  it('Stripe takes it and it fails at once: the caller hears it, and nobody else', async () => {
    const p = await rig.paid(shop);
    providerWith((real) => ({
      createRefund: async (i) => {
        const made = await real.createRefund(i);
        await rig.during(() => rig.connect.setRefund(made.id, 'failed'));
        return made;
      },
    }));
    expect(await refusal(refund(p, HALF))).toBe('payment refund_refused');
    expect(await states(p)).toEqual([[HALF, 'failed']]);
    expect([await refundEffectsOf(p), await toldOf(p)]).toEqual([[], []]);
  });
});

describe("refunds made in Stripe's dashboard", () => {
  it('show up here by their event, and count', async () => {
    const p = await rig.paid(shop);
    await sendAll(() => rig.connect.refundByHand(p.intentId, 1_000));
    expect(await storedPayment(p)).toMatchObject({ state: 'partly_refunded' });
    expect(await refundRowsOf(p)).toEqual([]);
    expect(await refundEffectsOf(p)).toEqual([1_000]);
    expect(await refusal(refund(p, ALL - 999))).toBe('amountMinor refund_too_large');
    expect(await refund(p, ALL - 1_000)).toMatchObject({ state: 'refunded' });
  });

  it('without their event are found before one of ours is made, and by the daily run', async () => {
    const p = await rig.paid(shop);
    await rig.during(() => rig.connect.refundByHand(p.intentId, 1_000));
    expect(await refusal(refund(p, ALL - 999))).toBe('amountMinor refund_too_large');
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 1_000 });
    const t = await newShop();
    const q = await rig.paid(t);
    await rig.during(() => rig.connect.refundByHand(q.intentId));
    await setStored(q, `looked_at = now() - interval '1 day'`);
    expect(await daily(t)).toBe('done');
    expect(await storedPayment(q)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(q)).toEqual([ALL]);
  });

  it.each(['lost', 'repeated', 'swapped'] as const)(
    'ours, by hand and both, with every event %s: the total is Stripe’s, and each sum is heard once',
    async (fate) => {
      const t = await newShop();
      const p = await rig.paid(t);
      const held: Delivered[] = [];
      /** A step at Stripe or here, and what becomes of its events. */
      const step = async (work: () => Promise<unknown>) => {
        const events = await rig.during(work);
        if (fate === 'swapped') held.unshift(...events);
        if (fate !== 'repeated') return;
        for (const event of [...events, ...events, ...events]) {
          expect(await rig.send(event)).toBe(200);
        }
        await expectBooks(p);
      };
      const at = (n: number) => rig.refundsAt(p.intentId)[n]?.id as string;
      await step(() => refund(p, 1_000));
      await step(() => rig.connect.refundByHand(p.intentId, 2_000));
      await step(() => refund(p, 3_000));
      await step(() => rig.connect.refundByHand(p.intentId, 4_000));
      await step(() => rig.connect.setRefund(at(0), 'failed'));
      await step(() => rig.connect.setRefund(at(1), 'failed'));
      await step(() => rig.connect.setRefund(at(3), 'pending'));
      for (const event of [...held, ...held]) expect(await rig.send(event)).toBe(200);
      if (fate === 'lost') {
        await setStored(p, 'looked_at = null');
        expect(await daily(t)).toBe('done');
      }
      await expectBooks(p);
      expect(await storedPayment(p)).toMatchObject({ refunded_minor: 7_000, refund_pending: true });
      expect(await states(p)).toEqual([
        [1_000, 'failed'],
        [3_000, 'done'],
      ]);
      expect((await toldOf(p)).length).toBeGreaterThan(0);
      expect(await refusal(refund(p, ALL - 6_999))).toBe('amountMinor refund_too_large');
      expect(await refund(p, ALL - 7_000)).toMatchObject({ state: 'refunded' });
      await expectBooks(p);
    },
  );
});

describe('two looks at one payment that overlap (step TWS9S17)', () => {
  /** The time of the tenant's database: a look begins with it, before it reads anything. */
  const clock = async (p: Started): Promise<string> => {
    const [now] = await p.t.db.read((tx) =>
      tx.query<{ now: string }>('select clock_timestamp()::text as now'),
    );
    return now?.now as string;
  };
  const read = (p: Paid) =>
    provider().readPayment({ accountId: p.t.accountId, sessionId: p.sessionId });
  const store = (p: Paid, look: PaymentLook) =>
    applySnapshot({
      commit: (change) => commitChange(p.t.db, change),
      ...{ actor: admin, paymentId: p.paymentId, look, event: null },
    });
  /** What happens at Stripe by hand; its events are lost. */
  const byHand = async (p: Paid, amount: number): Promise<string> => {
    let id = '';
    await rig.during(async () => {
      ({ id } = await rig.connect.refundByHand(p.intentId, amount));
    });
    return id;
  };
  const moves = (id: string, status: 'failed' | 'pending') =>
    rig.during(() => rig.connect.setRefund(id, status));

  interface Story {
    /** Before both looks, and seen here; answers the refund it is about. */
    before: (p: Paid) => Promise<string>;
    /** After the one look has read the list and before the other one does. */
    between: (p: Paid, id: string) => Promise<unknown>;
    end: Record<string, unknown>;
    heard: number[];
    told: number;
  }
  const STORIES: [string, Story][] = [
    [
      'one of 400 fails between the lists',
      {
        before: (p) => byHand(p, 400),
        between: (_p, id) => moves(id, 'failed'),
        end: { state: 'paid', refunded_minor: 0, refunds_listed: 1, refunds_failed: 1 },
        heard: [400, -400],
        told: 1,
      },
    ],
    [
      'one of 500 had failed, and one of 300 is made between the lists',
      {
        before: async (p) => {
          const id = await byHand(p, 500);
          await store(p, { began: await clock(p), snapshot: await read(p) });
          await moves(id, 'failed');
          return id;
        },
        between: (p) => byHand(p, 300),
        end: {
          ...{ state: 'partly_refunded', refunded_minor: 300 },
          ...{ refunds_listed: 2, refunds_failed: 1 },
        },
        heard: [500, -500, 300],
        told: 1,
      },
    ],
    [
      'one of 400 fails and another of 400 is made between the lists',
      {
        before: (p) => byHand(p, 400),
        between: async (p, id) => {
          await moves(id, 'failed');
          await moves(await byHand(p, 400), 'pending');
        },
        end: {
          ...{ state: 'partly_refunded', refunded_minor: 400, refund_pending: true },
          ...{ refunds_listed: 2, refunds_failed: 1 },
        },
        heard: [400],
        told: 0,
      },
    ],
  ];

  for (const [name, story] of STORIES) {
    // `crossed`: the look that began first reads the list last.
    it.each([
      ['crossed', 'the list read first is stored last'],
      ['crossed', 'the list read first is stored first'],
      ['as they began', 'the list read first is stored last'],
      ['as they began', 'the list read first is stored first'],
    ])(`${name}: read %s, %s`, async (reading, order) => {
      const p = await rig.paid(shop);
      const id = await story.before(p);
      await store(p, { began: await clock(p), snapshot: await read(p) });
      const [one, two] = [await clock(p), await clock(p)];
      const older = { began: reading === 'crossed' ? two : one, snapshot: await read(p) };
      await story.between(p, id);
      const newer = { began: reading === 'crossed' ? one : two, snapshot: await read(p) };
      const last = order === 'the list read first is stored last';
      const looks = last ? [newer, older] : [older, newer];
      const results = [];
      for (const look of looks) results.push((await store(p, look)).result);
      expect(results).toEqual(last ? ['changed', 'no_change'] : ['no_change', 'changed']);
      const check = async () => {
        expect(await storedPayment(p)).toMatchObject({ ...story.end, alarm_code: null });
        expect(await refundEffectsOf(p)).toEqual(story.heard);
        expect(await toldOf(p)).toEqual(Array(story.told).fill(['refund_failed', null]));
        await expectBooks(p);
      };
      await check();
      // The next look finds nothing that was missed.
      expect((await store(p, { began: await clock(p), snapshot: await read(p) })).result).toBe(
        'no_change',
      );
      await check();
    });
  }

  it('a refund of ours whose own look read an older list than the one stored is measured by the stored one', async () => {
    const p = await rig.paid(shop);
    await moves(await byHand(p, 500), 'failed');
    await store(p, { began: await clock(p), snapshot: await read(p) });
    // It begins before the look of the refund, and reads and is stored after that one has read.
    const began = await clock(p);
    let looks = 0;
    providerWith((real) => ({
      readPayment: async (of) => {
        const snapshot = await real.readPayment(of);
        looks += 1;
        if (looks === 1) {
          await byHand(p, 300);
          await store(p, { began, snapshot: await real.readPayment(of) });
        }
        return snapshot;
      },
    }));
    expect(await refusal(refund(p, ALL - 299))).toBe('amountMinor refund_too_large');
    expect(looks).toBe(1);
    expect(await refundRowsOf(p)).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 300 });
    expect(await refund(p, ALL - 300)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(p)).toEqual([300, ALL - 300]);
    await expectBooks(p);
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
      expect(await states(p)).toEqual([[HALF, 'asked']]);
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
      expect(await states(p)).toEqual([[HALF, 'asked']]);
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
    expect(await states(p)).toEqual([[1_000, 'done']]);
    expect(await storedPayment(p)).toMatchObject({
      ...{ alarm_code: 'refund_double', refunded_minor: 2_000 },
    });
    expect(await refundEffectsOf(p)).toEqual([1_000, 1_000]);
    // Later looks find it again, and it is not told again.
    expect(await rig.send(rig.another(p))).toBe(200);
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
    expect(row?.state).toBe('asked');
    rig.connect.clearFaults();
    rig.connect.forgetKeys();
    rig.sent.length = 0;
    expect(await runRefundJob(shop, row?.id as string)).toBe('done');
    expect(rig.sent.filter((s) => s.method === 'POST')).toEqual([]);
    expect(await states(p)).toEqual([[HALF, 'done']]);
    expect(atStripe(p)).toHaveLength(1);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('is refused by Stripe: failed, no further try, and the admins are told', async () => {
    const p = await waiting(shop);
    await rig.during(() => rig.connect.refundByHand(p.intentId));
    expect(await runRefundJob(shop, p.refundId)).toBe('done');
    const [row] = await refundRowsOf(p);
    expect(row).toMatchObject({ state: 'failed', error_code: 'charge_already_refunded' });
    expect(await triesOf(shop, p.refundId)).toEqual([]);
    expect(atStripe(p)).toEqual([[ALL, 'succeeded']]);
    expect(await toldOf(p)).toEqual([['refund_failed', null]]);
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
    expect(await states(p)).toEqual([[HALF, 'done']]);
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: HALF + 700 });
  });

  it('an answer about something else: it still waits, with a try in an hour', async () => {
    const p = await waiting(shop);
    mismatched();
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
    expect(await states(theirs)).toEqual([[HALF, 'asked']]);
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
      expect(await states(p)).toEqual([[HALF, 'asked']]);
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
    expect(await states(p)).toEqual([[HALF, 'asked']]);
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
    expect(row?.state).toBe('asked');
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

  it('after 7 days: once a day, without an end, and the operators are told once', async () => {
    const t = await newShop();
    const p = await waiting(t);
    await setRefunds(p, `created_at = now() - interval '7 days 1 minute'`);
    // It is not over: this try is made, and Stripe does not answer.
    const stop = rig.connect.fail('sessions.read', 503, { times: 9 });
    for (let n = 0; n < 3; n += 1) {
      rig.sent.length = 0;
      expect(await runRefundJob(t, p.refundId, true)).toBe('done');
      expect(rig.sent.length).toBeGreaterThan(0);
      await expectNextIn(t, p.refundId, DAY);
      expect((await refundRowsOf(p))[0]).toMatchObject({
        ...{ state: 'asked', error_code: 'refund_stuck' },
      });
    }
    expect(alarms('refund_stuck')).toHaveLength(1);
    // It stands in its own row, so another alarm of the payment does not hide it, nor it another.
    expect(await storedPayment(p)).toMatchObject({ alarm_code: null });
    expect(await refusal(refund(p, HALF + 1))).toMatch(/payments_provider_unavailable/);
    stop();
    rig.connect.clearFaults();
    expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
    // Months later Stripe answers.
    await setRefunds(p, `created_at = now() - interval '90 days'`);
    rig.connect.forgetKeys();
    expect(await runRefundJob(t, p.refundId)).toBe('done');
    expect((await refundRowsOf(p))[0]).toMatchObject({ state: 'done', error_code: null });
    await expectBooks(p);
  });

  it('without a key for more than 7 days: once a day too', async () => {
    const p = await waiting(await newShop());
    await setRefunds(p, `created_at = now() - interval '8 days'`);
    setPaymentProviderForTests(null);
    expect(await runRefundJob(p.t, p.refundId)).toBe('done');
    await expectNextIn(p.t, p.refundId, DAY);
    expect(alarms('refund_stuck')).toHaveLength(1);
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

  it('one of more than 7 days whose job is gone: revived after 25 hours, with the alarm', async () => {
    const t = await newShop();
    const p = await waiting(t);
    await deleteTries(p, p.refundId);
    const old = `created_at = now() - interval '8 days'`;
    await setRefunds(p, `${old}, updated_at = now() - interval '24 hours 50 minutes'`);
    expect(await daily(t)).toBe('done');
    expect(await triesOf(t, p.refundId)).toEqual([]);
    await setRefunds(p, `updated_at = now() - interval '25 hours 1 minute'`);
    expect(await daily(t)).toBe('done');
    await expectNextIn(t, p.refundId, 0);
    expect(alarms('refund_stuck')).toHaveLength(1);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: null });
  });
});

describe('a process that is killed with SIGKILL', () => {
  /** A call or a run of the job in a process of its own that kills itself at the moment. */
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
    ['after the reservation', 'reserved', 'asked', 0],
    ['after the sending', 'sent', 'asked', 1],
    ['after the new look', 'seen', 'asked', 1],
    ['inside the change that settles', 'settling', 'asked', 1],
    ['after the settling', 'settled', 'done', 1],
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

  it.each([
    ['after its look', 'looked', 0],
    ['after its sending', 'sent', 1],
    ['after its new look', 'seen', 1],
    ['inside its change', 'settling', 1],
  ] as const)(
    'the job, %s: the queue repeats it, and one refund is made',
    { timeout: 60_000 },
    async (_name, killed, made) => {
      const p = await waiting(await newShop());
      const [{ outboxId } = { outboxId: '' }] = await triesOf(p.t, p.refundId);
      await killedCall({ tenantId: p.t.tenantId, ref: outboxId, killed });
      expect(await states(p)).toEqual([[HALF, 'asked']]);
      expect(atStripe(p)).toHaveLength(made);
      rig.connect.forgetKeys();
      expect(await runOnce(p.t, PAYMENTS_REFUND_JOB, outboxId)).toBe('done');
      expect(await states(p)).toEqual([[HALF, 'done']]);
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      await expectBooks(p);
    },
  );
});

// ---- the walk of a refund ----

/** What ends a process at a place: nothing here knows it, so nothing is stored after it. */
class Killed extends Error {
  constructor() {
    super('killed');
  }
}
const die = () => Promise.reject(new Killed());

/** Where a refund stops, and what is there then. */
interface Stop {
  name: string;
  /** Ends the call, or the run of the job whose pointer it answers. */
  stop: (p: Paid, commandId: string) => Promise<string | undefined>;
  state: 'asked' | 'done' | 'failed';
  /** Refunds of ours at Stripe. */
  made: 0 | 1;
  /** What it comes to; Stripe refuses it when it `failed`. */
  end?: 'failed';
  /** Every try gets the stored 500 of the key, until Stripe forgot it. */
  stored500?: true;
}
const ask = (p: Paid, commandId: string) => refund(p, HALF, commandId);
const killedCallOf = async (p: Paid, commandId: string) => {
  await expect(ask(p, commandId)).rejects.toThrow(Killed);
  return undefined;
};
/** The first call is killed before it sends, and the first run of the job where `change` says. */
const killedJob = (change: () => void) => async (p: Paid, commandId: string) => {
  providerWith(() => ({ createRefund: die }));
  await killedCallOf(p, commandId);
  const [row] = await refundRowsOf(p);
  const [{ outboxId } = { outboxId: '' }] = await triesOf(p.t, row?.id as string);
  setPaymentProviderForTests(undefined);
  change();
  expect(await runOnce(p.t, PAYMENTS_REFUND_JOB, outboxId)).toBe('failed');
  return outboxId;
};
const dieInChange = () =>
  onEffect(() => {
    throw new Killed();
  });
/** The new look after the sending is `after(answer)`. */
const newLook = (after: (answer: PaymentSnapshot) => Promise<PaymentSnapshot>) =>
  providerWith((real) => {
    let sent = false;
    return {
      createRefund: async (i) => {
        const made = await real.createRefund(i);
        sent = true;
        return made;
      },
      readPayment: async (i) => {
        const answer = await real.readPayment(i);
        return sent ? after(answer) : answer;
      },
    };
  });

/**
 * A look that began before this and shows one refund is dropped; the next one counts. A list that
 * says more than the stored one is never dropped, so the stored one says as much, and the refund
 * still waits, which no order of looks can leave.
 */
const ASIDE = 'refunds_listed = 1, merged_look_at = clock_timestamp()';

/** The SDK repeats nothing by itself, so one failure is enough and no pause is waited for. */
const onceOnly = () => providerWith(() => ({}));

const STOPS: Stop[] = [
  {
    ...{ name: '3: reserved, killed before the sending', state: 'asked', made: 0 },
    stop: (p, id) => {
      providerWith(() => ({ createRefund: die }));
      return killedCallOf(p, id);
    },
  },
  {
    ...{ name: '4: sent, and Stripe never got it', state: 'asked', made: 0 },
    stop: async (p, id) => {
      onceOnly();
      rig.connect.fail('refunds.create', 503);
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      return undefined;
    },
  },
  {
    ...{ name: '5: Stripe acted, and the answer was lost', state: 'asked', made: 1 },
    stop: async (p, id) => {
      onceOnly();
      rig.connect.fail('refunds.create', 503, { acted: true });
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      return undefined;
    },
  },
  {
    ...{ name: '5: Stripe acted, killed', state: 'asked', made: 1 },
    stop: (p, id) => {
      providerWith((real) => ({ createRefund: (i) => real.createRefund(i).then(die) }));
      return killedCallOf(p, id);
    },
  },
  {
    ...{ name: '6: refused, killed before that was stored', state: 'asked', made: 0 },
    end: 'failed',
    stop: (p, id) => {
      rig.connect.fail('refunds.create', 400, { times: 2 });
      providerWith((real) => ({ createRefund: (i) => real.createRefund(i).catch(die) }));
      return killedCallOf(p, id);
    },
  },
  {
    ...{ name: '7: a 500 that Stripe keeps under our key', state: 'asked', made: 0 },
    stored500: true,
    stop: async (p, id) => {
      rig.connect.fail('refunds.create', 500);
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      return undefined;
    },
  },
  {
    ...{ name: '8: the look after the answer failed', state: 'asked', made: 1 },
    stop: async (p, id) => {
      const off = rig.connect.onRequest(({ op, phase }) => {
        if (op === 'refunds.create' && phase === 'done') rig.connect.fail('sessions.read', 503);
      });
      onceOnly();
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      off();
      return undefined;
    },
  },
  {
    ...{ name: '9: that look is dropped, and the newer one had it', state: 'done', made: 1 },
    stop: async (p, id) => {
      newLook(async (answer) => {
        setPaymentProviderForTests(undefined);
        expect(await rig.send(rig.another(p))).toBe(200);
        return answer;
      });
      expect(await ask(p, id)).toMatchObject({ refundedMinor: HALF });
      return undefined;
    },
  },
  {
    ...{ name: '9: that look is dropped, and it is still asked', state: 'asked', made: 1 },
    stop: async (p, id) => {
      newLook(async (answer) => {
        await setStored(p, ASIDE);
        return answer;
      });
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      return undefined;
    },
  },
  {
    ...{ name: '9: one that began later is stored first, without it', state: 'done', made: 1 },
    stop: async (p, id) => {
      newLook(async (answer) => {
        await setStored(p, 'merged_look_at = clock_timestamp()');
        return answer;
      });
      expect(await ask(p, id)).toMatchObject({ refundedMinor: HALF });
      return undefined;
    },
  },
  {
    ...{ name: '10: that look shows another payment', state: 'asked', made: 1 },
    stop: async (p, id) => {
      newLook(async (answer) => ({ ...answer, paymentRef: newId() }));
      expect(await ask(p, id)).toMatchObject({ refundedMinor: 0 });
      expect(await storedPayment(p)).toMatchObject({ alarm_code: 'session_mismatch' });
      return undefined;
    },
  },
  {
    ...{ name: '11: killed in the change that settles', state: 'asked', made: 1 },
    stop: (p, id) => {
      dieInChange();
      return killedCallOf(p, id);
    },
  },
  {
    ...{ name: '12: settled, killed before the caller heard', state: 'done', made: 1 },
    stop: async (p, id) => {
      await ask(p, id);
      return undefined;
    },
  },
  {
    ...{ name: '13: the job killed after its look', state: 'asked', made: 0 },
    stop: killedJob(() => providerWith(() => ({ createRefund: die }))),
  },
  {
    ...{ name: '13: the job killed after its sending', state: 'asked', made: 1 },
    stop: killedJob(() =>
      providerWith((real) => ({ createRefund: (i) => real.createRefund(i).then(die) })),
    ),
  },
  {
    ...{ name: '13: the job killed after its new look', state: 'asked', made: 1 },
    stop: killedJob(() => newLook(die)),
  },
  {
    ...{ name: '13: the job killed in its change', state: 'asked', made: 1 },
    stop: killedJob(dieInChange),
  },
];

/** What happens before the next try, and while its look is under way. */
const BETWEEN = {
  'nothing else': '',
  '(a) Stripe forgot the key': 'a',
  '(b) a look that failed and a mismatch are stored': 'b',
  '(c) a newer look of an event is merged first': 'c',
  '(a) and (b)': 'ab',
  '(a) and (c)': 'ac',
} as const;

describe('the walk of a refund, at a Stripe without a limit of its own', () => {
  let limited: AppRig;
  beforeAll(async () => {
    limited = rig;
    rig = await startPaymentsRig('gate', {}, { enforceRefundLimit: false });
    rig.use();
  });
  afterAll(async () => {
    await rig.close();
    rig = limited;
  });

  /** `meanwhile` runs after the next look here began and has its answer, and before it is stored. */
  const duringLook = (meanwhile: () => Promise<void>) =>
    providerWith((real) => {
      let first = true;
      return {
        readPayment: async (i) => {
          const answer = await real.readPayment(i);
          if (first) {
            first = false;
            setPaymentProviderForTests(undefined);
            await meanwhile();
          }
          return answer;
        },
      };
    });
  /** The daily run looks at the payment and fails, and once more and finds another payment. */
  async function failedLooks(p: Paid): Promise<void> {
    await setStored(p, 'looked_at = null');
    const off = rig.connect.fail('sessions.read', 400);
    expect(await daily(p.t)).toBe('done');
    off();
    expect(await storedPayment(p)).toMatchObject({ looked_at: expect.any(Date) });
    await setStored(p, 'looked_at = null');
    mismatched();
    expect(await daily(p.t)).toBe('done');
    setPaymentProviderForTests(undefined);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'session_mismatch' });
  }

  for (const [between, how] of Object.entries(BETWEEN)) {
    it.each(STOPS)(`$name; ${between}`, { timeout: 30_000 }, async (line) => {
      const p = await rig.paid(await newShop());
      const commandId = newId();
      const ref = await line.stop(p, commandId);
      setPaymentProviderForTests(undefined);
      onEffect(null);
      const [row, ...more] = await refundRowsOf(p);
      const refundId = row?.id as string;
      expect([row?.state, more]).toEqual([line.state, []]);
      expect(atStripe(p)).toHaveLength(line.made);

      const next = () =>
        ref === undefined
          ? runRefundJob(p.t, refundId, true)
          : runOnce(p.t, PAYMENTS_REFUND_JOB, ref, true);
      if (how.includes('a')) rig.connect.forgetKeys();
      if (how.includes('b')) duringLook(() => failedLooks(p));
      if (how.includes('c')) {
        duringLook(async () => {
          expect(await rig.send(rig.another(p))).toBe(200);
        });
      }
      rig.sent.length = 0;
      expect(await next()).toBe('done');
      setPaymentProviderForTests(undefined);
      const sendings = () => rig.sent.filter((s) => s.method === 'POST');
      if (line.made === 1) expect(sendings()).toEqual([]);
      if (line.stored500 && !how.includes('a')) {
        // Once more in an hour, for as long as the key is kept.
        for (let n = 0; n < 2; n += 1) {
          expect(await states(p)).toEqual([[HALF, 'asked']]);
          await expectNextIn(p.t, refundId, HOUR);
          if (n === 1) rig.connect.forgetKeys();
          expect(await runRefundJob(p.t, refundId, true)).toBe('done');
        }
      }

      const { end = 'done' } = line;
      // The look of the try may have been dropped as the older one, when it had nothing to send.
      if ((await refundRowsOf(p))[0]?.state === 'asked') {
        expect(await triesOf(p.t, refundId)).toHaveLength(1);
        expect(await runRefundJob(p.t, refundId)).toBe('done');
      }
      expect(await states(p)).toEqual([[HALF, end]]);
      expect(atStripe(p)).toEqual(end === 'done' ? [[HALF, 'succeeded']] : []);
      expect(await refundEffectsOf(p)).toEqual(end === 'done' ? [HALF] : []);
      expect(await toldOf(p)).toEqual(end === 'done' ? [] : [['refund_failed', null]]);
      await expectBooks(p);

      // The same command answers what became of it, and sends nothing; the rest can be given.
      rig.sent.length = 0;
      if (end === 'done') {
        expect(await ask(p, commandId)).toMatchObject({ refundedMinor: HALF });
        expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
      } else {
        expect(await refusal(ask(p, commandId))).toMatch(/^payment refund_refused/);
        expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
      }
      expect(sendings()).toHaveLength(end === 'done' ? 0 : 1);
    });
  }

  it('10: no try sends anything while Stripe shows another payment, however often', async () => {
    const p = await rig.paid(await newShop());
    providerWith(() => ({ createRefund: die }));
    const commandId = newId();
    await killedCallOf(p, commandId);
    const [row] = await refundRowsOf(p);
    mismatched();
    rig.sent.length = 0;
    for (let n = 0; n < 3; n += 1) {
      expect(await runRefundJob(p.t, row?.id as string)).toBe('done');
      expect(await ask(p, commandId)).toMatchObject({ refundedMinor: 0 });
      await expectNextIn(p.t, row?.id as string, HOUR);
    }
    expect(rig.sent.filter((s) => s.method === 'POST')).toEqual([]);
    expect(await storedPayment(p)).toMatchObject({ alarm_code: 'session_mismatch' });
  });

  it('one that is at Stripe and failed there is not sent again: it is over, and the admins hear it', async () => {
    const p = await rig.paid(await newShop());
    providerWith((real) => ({ createRefund: (i) => real.createRefund(i).then(die) }));
    await killedCallOf(p, newId());
    setPaymentProviderForTests(undefined);
    const [there] = rig.refundsAt(p.intentId);
    await rig.during(() => rig.connect.setRefund(there?.id as string, 'failed'));
    rig.connect.forgetKeys();
    const [row] = await refundRowsOf(p);
    expect(await runRefundJob(p.t, row?.id as string)).toBe('done');
    expect(await states(p)).toEqual([[HALF, 'failed']]);
    expect(atStripe(p)).toEqual([[HALF, 'failed']]);
    expect(await toldOf(p)).toEqual([['refund_failed', null]]);
    await expectBooks(p);
  });

  it('5: the look of the next try is dropped as the older one and shows it all the same: nothing is sent', async () => {
    const p = await rig.paid(await newShop());
    providerWith((real) => ({ createRefund: (i) => real.createRefund(i).then(die) }));
    await killedCallOf(p, newId());
    setPaymentProviderForTests(undefined);
    rig.connect.forgetKeys();
    const [row] = await refundRowsOf(p);
    duringLook(() => setStored(p, ASIDE).then(() => {}));
    rig.sent.length = 0;
    expect(await runRefundJob(p.t, row?.id as string)).toBe('done');
    expect(rig.sent.filter((s) => s.method === 'POST')).toEqual([]);
    expect(await states(p)).toEqual([[HALF, 'asked']]);
    await expectNextIn(p.t, row?.id as string, HOUR);
    expect(await runRefundJob(p.t, row?.id as string)).toBe('done');
    expect(await states(p)).toEqual([[HALF, 'done']]);
    expect(atStripe(p)).toHaveLength(1);
    await expectBooks(p);
  });

  // ---- 14: access taken away ----

  it('14: before the look: refused with account_closed, and nothing is reserved', async () => {
    for (const heard of [true, false]) {
      const p = await rig.paid(await newShop());
      await takeAccess(p.t, heard);
      expect(await refusal(refund(p, HALF))).toBe('payment account_closed');
      expect(await refundRowsOf(p)).toEqual([]);
    }
  });

  it('14: at the first sending: failed with account_closed, and the amount is free', async () => {
    const p = await rig.paid(await newShop());
    const off = rig.connect.onRequest(async ({ op, phase }) => {
      if (op === 'refunds.create' && phase === 'received') {
        await rig.connect.revokeAccess(p.t.accountId);
      }
    });
    const commandId = newId();
    expect(await refusal(ask(p, commandId))).toBe('payment account_closed');
    off();
    expect(await refundRowsOf(p)).toMatchObject([
      { state: 'failed', error_code: 'account_closed', provider_refund_id: null },
    ]);
    expect(atStripe(p)).toEqual([]);
    // Who asked has heard it; the same command says it again, and the job finds nothing to do.
    expect(await toldOf(p)).toEqual([]);
    rig.sent.length = 0;
    expect(await refusal(ask(p, commandId))).toBe('payment account_closed');
    const [row] = await refundRowsOf(p);
    expect(await runRefundJob(p.t, row?.id as string)).toBe('done');
    expect(rig.sent).toEqual([]);
  });

  it('14: at the sending of the job, after a look that did not show it: failed, and the admins hear it', async () => {
    const p = await waiting(await newShop());
    const off = rig.connect.onRequest(async ({ op, phase }) => {
      if (op === 'refunds.create' && phase === 'received') {
        await rig.connect.revokeAccess(p.t.accountId);
      }
    });
    expect(await runRefundJob(p.t, p.refundId)).toBe('done');
    off();
    expect(await refundRowsOf(p)).toMatchObject([
      { state: 'failed', error_code: 'account_closed' },
    ]);
    expect(await toldOf(p)).toEqual([['refund_failed', null]]);
    expect(await triesOf(p.t, p.refundId)).toEqual([]);
  });

  it.each(['the job', 'the same command'] as const)(
    '14: before %s: it may have been made, so it stays asked and counts, the admins hear it once, and no try follows',
    async (by) => {
      const p = await waiting(await newShop());
      await takeAccess(p.t);
      if (by === 'the job') expect(await runRefundJob(p.t, p.refundId)).toBe('done');
      else expect(await refusal(ask(p, p.commandId))).toBe('payment account_closed');
      const left = async () => {
        expect(await refundRowsOf(p)).toMatchObject([
          { state: 'asked', error_code: 'account_closed' },
        ]);
        expect(await toldOf(p)).toEqual([['refund_unclear', null]]);
      };
      await left();
      if (by === 'the same command') expect(await runRefundJob(p.t, p.refundId)).toBe('done');
      expect(await triesOf(p.t, p.refundId)).toEqual([]);
      rig.sent.length = 0;
      expect(await refusal(ask(p, p.commandId))).toBe('payment account_closed');
      expect(rig.sent).toEqual([]);
      // The daily run leaves it alone, however long it waits.
      await setRefunds(
        p,
        `created_at = now() - interval '9 days', updated_at = now() - interval '5 days'`,
      );
      expect(await daily(p.t)).toBe('done');
      expect(await triesOf(p.t, p.refundId)).toEqual([]);
      expect(alarms('refund_stuck')).toEqual([]);
      await left();
    },
  );

  it('14: refused while the account is not closed here (a wrong key): the tries go on', async () => {
    const p = await waiting(await newShop());
    await takeAccess(p.t, false);
    expect(await runRefundJob(p.t, p.refundId, true)).toBe('done');
    expect(await ask(p, p.commandId)).toMatchObject({ refundedMinor: 0 });
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'asked', error_code: null }]);
    await expectNextIn(p.t, p.refundId, HOUR);
    expect(await toldOf(p)).toEqual([]);
  });

  // ---- 15: two senders of one command ----

  /** Calls of one command, each held just before its sending and after it, as `Stripe` is told. */
  function sender(p: Paid, commandId: string, refuse: boolean) {
    const gate = () => {
      let open = () => {};
      const opened = new Promise<void>((resolve) => {
        open = resolve;
      });
      return { opened, open };
    };
    const [reached, send, sent, look] = [gate(), gate(), gate(), gate()];
    providerWith((real) => {
      let done = false;
      return {
        createRefund: async (i) => {
          reached.open();
          await send.opened;
          // Not kept under the key, as when the access or the key of the platform is refused.
          if (refuse) rig.connect.fail('refunds.create', 400);
          const answer = await real.createRefund(i);
          done = true;
          sent.open();
          return answer;
        },
        readPayment: async (i) => {
          if (done) await look.opened;
          return real.readPayment(i);
        },
      };
    });
    const answer = ask(p, commandId).then(
      (payment) => payment.refundedMinor,
      (error: ValidationError) => error.issues[0]?.code,
    );
    const { opened: atSending } = reached;
    return { atSending, send: send.open, sent: sent.opened, look: look.open, answer };
  }

  it.each([
    ['the refused one first', true],
    ['the refused one last', false],
  ])(
    '15: one is refused while the other acts (%s): failed until a look sees it, and never beyond the limit',
    async (_name, refusedFirst) => {
      const p = await rig.paid(await newShop());
      const commandId = newId();
      const refused = sender(p, commandId, true);
      await refused.atSending;
      const acts = sender(p, commandId, false);
      await acts.atSending;
      setPaymentProviderForTests(undefined);
      const order = [
        async () => {
          refused.send();
          expect(await refused.answer).toBe('refund_refused');
        },
        async () => {
          acts.send();
          await acts.sent;
        },
      ];
      for (const step of refusedFirst ? order : order.reverse()) await step();
      expect(await states(p)).toEqual([[HALF, 'failed']]);
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      // Another refund looks first, sees that the money left, and gets only what is left.
      expect(await refusal(refund(p, HALF + 1))).toBe('amountMinor refund_too_large');
      expect(await states(p)).toEqual([[HALF, 'done']]);
      acts.look();
      expect(await acts.answer).toBe(HALF);
      expect(await refund(p, HALF)).toMatchObject({ state: 'refunded' });
      expect(await refusal(refund(p, 1))).toBe('amountMinor refund_too_large');
      expect(await refundEffectsOf(p)).toEqual([HALF, HALF]);
      expect(await storedPayment(p)).toMatchObject({ alarm_code: null });
      await expectBooks(p);
    },
  );

  it.each([
    ['its event', 'event'],
    ['the daily run', 'daily'],
  ])(
    '15: the one that acted is killed: %s finds the refund, and the row is done',
    async (_name, by) => {
      const p = await rig.paid(await newShop());
      const commandId = newId();
      const refused = sender(p, commandId, true);
      await refused.atSending;
      const acts = sender(p, commandId, false);
      await acts.atSending;
      setPaymentProviderForTests(undefined);
      const events = await rig.during(async () => {
        acts.send();
        await acts.sent;
      });
      refused.send();
      expect(await refused.answer).toBe('refund_refused');
      expect(await states(p)).toEqual([[HALF, 'failed']]);
      // Its look never comes back.
      if (by === 'event') for (const event of events) expect(await rig.send(event)).toBe(200);
      else {
        const old = `created_at = now() - interval '40 days'`;
        await setStored(p, `${old}, looked_at = now() - interval '1 day'`);
        expect(await daily(p.t)).toBe('done');
      }
      expect(await states(p)).toEqual([[HALF, 'done']]);
      expect(await refundEffectsOf(p)).toEqual([HALF]);
      await expectBooks(p);
      acts.look();
      expect(await acts.answer).toBe(HALF);
    },
  );

  it('15: the one that acted comes back from the bank before anybody looked: nothing is told twice', async () => {
    const p = await rig.paid(await newShop());
    const commandId = newId();
    const refused = sender(p, commandId, true);
    await refused.atSending;
    const acts = sender(p, commandId, false);
    await acts.atSending;
    setPaymentProviderForTests(undefined);
    acts.send();
    await acts.sent;
    refused.send();
    expect(await refused.answer).toBe('refund_refused');
    const [there] = rig.refundsAt(p.intentId);
    for (const e of await rig.during(() => rig.connect.setRefund(there?.id as string, 'failed'))) {
      expect(await rig.send(e)).toBe(200);
    }
    expect(await refundRowsOf(p)).toMatchObject([
      { state: 'failed', provider_refund_id: there?.id },
    ]);
    acts.look();
    expect(await acts.answer).toBe('refund_refused');
    // Both callers heard it, and nobody ever thought that the money was given back.
    expect([await toldOf(p), await refundEffectsOf(p)]).toEqual([[], []]);
    await expectBooks(p);
  });

  it('15: one is refused while the other still looks: that one sends nothing any more', async () => {
    const p = await rig.paid(await newShop());
    const commandId = newId();
    const refused = sender(p, commandId, true);
    await refused.atSending;
    duringLook(async () => {
      refused.send();
      expect(await refused.answer).toBe('refund_refused');
      // The amount is free, and somebody takes it.
      expect(await refund(p, ALL)).toMatchObject({ state: 'refunded' });
    });
    expect(await refusal(ask(p, commandId))).toMatch(/^payment refund_refused/);
    expect(atStripe(p)).toEqual([[ALL, 'succeeded']]);
    await expectBooks(p);
  });
});
