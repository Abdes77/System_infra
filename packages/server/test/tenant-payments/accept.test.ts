// Accepting a sum that differs (step TWS9S14; autobuild/SPEC.md Q45.912, Q45.909): a member decides
// that what came in counts as paid, once, after Stripe was asked, and only in the payment's own
// currency; in everything else nothing is accepted and `paid` of the purpose is not called.
import { type Actor, ForbiddenError, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { acceptPayment, refundPayment } from '../../src/tenant-payments/index.ts';
import {
  type PaymentProvider,
  paymentProvider,
  setPaymentProviderForTests,
} from '../../src/tenant-payments/provider/index.ts';
import type { PaymentRow } from '../../src/tenant-payments/types.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type AppRig,
  effectsOf,
  onEffect,
  outboxOf,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runRefundJob,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
} from './payments-rig.ts';
import { type PayingTenant, setPayments, setStage } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const CAME = 20_000;
const member: Actor = { userId: newId(), staffId: null, requestId: 'payments-accept-test' };
let rig: AppRig;
let shop: PayingTenant;
let other: PayingTenant;
beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  resetJobs();
  registerServerJobs();
  shop = await plannedTenant(rig);
  other = await plannedTenant(rig);
});
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);
beforeEach(() => {
  rig.use();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  onEffect(null);
  setPaymentProviderForTests(undefined);
  rig.connect.clearFaults();
  vi.restoreAllMocks();
});

const accept = (p: Started, commandId = newId(), actor = member): Promise<PaymentRow> =>
  acceptPayment(p.t.db, actor, { paymentId: p.paymentId, commandId });
const refund = (p: Started, amountMinor: number) =>
  refundPayment(p.t.db, member, { paymentId: p.paymentId, amountMinor, commandId: newId() });
/** The refusal of a call: `path code`. */
async function refusal(call: Promise<unknown>): Promise<string> {
  const error = await call.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw error ?? new Error('it was not refused');
  return error.issues.map(({ path, code }) => `${path} ${code}`).join();
}
/** A payment whose payer paid another sum than ours, there and here. */
async function differing(t: PayingTenant, how: object = { amount: CAME }): Promise<Paid> {
  const p = await rig.opened(t);
  for (const e of await rig.during(() => rig.connect.paySession(p.sessionId, how))) {
    expect(await rig.send(e)).toBe(200);
  }
  expect(await storedPayment(p)).toMatchObject({ state: 'differs', paid_at: null });
  return { ...p, intentId: rig.intentOf(p.sessionId) };
}
const kindsOf = async (p: Started) => (await effectsOf(p)).map(([kind]) => kind);
/** Nothing was accepted. */
async function expectNotAccepted(p: Started): Promise<void> {
  expect((await storedPayment(p)).paid_at).toBeNull();
  expect(await kindsOf(p)).not.toContain('paid');
}
/** What the command log holds of a payment: a refused command leaves nothing and can come again. */
const commandsOf = (p: Started) =>
  asMigrator(
    p.t.tenantId,
    `select 1 from tenant.command_log where tenant_id = $1::uuid and object_id = $2`,
    [p.t.tenantId, p.paymentId],
  );

describe('a sum that differs is accepted', () => {
  it('it is paid from then on: the row, the effect with it, the event and the audit row', async () => {
    const p = await differing(shop);
    const commandId = newId();
    expect(await accept(p, commandId)).toMatchObject({
      ...{ id: p.paymentId, state: 'paid', paidAt: expect.any(Date) },
      ...{ receivedMinor: CAME, receivedCurrency: 'SEK', amountMinor: 24_950 },
    });
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', received_minor: CAME });
    expect(await effectsOf(p)).toEqual([
      ['differs', 'differs'],
      ['paid', 'paid'],
    ]);
    expect((await outboxOf(p)).at(-1)).toEqual({
      topic: 'payments.paid',
      payload: {
        ...{ paymentId: p.paymentId, purpose: 'test.effect' },
        referenceId: p.input.referenceId,
      },
    });
    const audit = await asMigrator<{ actor_user_id: string; detail: object }>(
      p.t.tenantId,
      `select actor_user_id, detail from (
         select action, object_id, actor_user_id, detail from tenant.audit_log
          where tenant_id = $1::uuid
         union all
         select action, object_id, actor_user_id, detail from tenant.audit_log_v2
          where tenant_id = $1::uuid) a
        where action = 'payments.accept' and object_id = $2`,
      [p.t.tenantId, p.paymentId],
    );
    expect(audit).toEqual([
      {
        actor_user_id: member.userId,
        detail: {
          ...{ referenceId: p.input.referenceId, from: 'differs', to: 'paid' },
          ...{ amountMinor: 24_950, receivedMinor: CAME, currency: 'SEK' },
        },
      },
    ]);
    // Later looks leave it paid, and it can be given back like any other.
    expect(await rig.send(rig.another(p))).toBe(200);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    expect(await refund(p, CAME)).toMatchObject({ state: 'refunded' });
  });

  it('the same command again answers the payment as it is, without a look; another one is too late', async () => {
    const p = await differing(shop);
    const commandId = newId();
    const first = await accept(p, commandId);
    rig.sent.length = 0;
    expect(await accept(p, commandId)).toEqual(first);
    await refund(p, 1_000);
    rig.sent.length = 0;
    expect(await accept(p, commandId)).toMatchObject({ state: 'partly_refunded' });
    expect(await refusal(accept(p))).toBe('payment payment_not_differs');
    expect(rig.sent).toEqual([]);
    expect((await kindsOf(p)).filter((kind) => kind === 'paid')).toHaveLength(1);
  });

  it('two at once, by one command or by two: once', async () => {
    const [p, q] = [await differing(shop), await differing(shop)];
    const commandId = newId();
    const same = await Promise.all([accept(p, commandId), accept(p, commandId)]);
    expect(same.map((r) => r.state)).toEqual(['paid', 'paid']);
    const two = await Promise.allSettled([accept(q), accept(q)]);
    expect(two.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    const [lost] = two.filter((r) => r.status === 'rejected');
    expect(await refusal(Promise.reject(lost?.reason))).toBe('payment payment_not_differs');
    for (const one of [p, q]) expect(await kindsOf(one)).toEqual(['differs', 'paid']);
  });

  it('one command is for one payment and one person', async () => {
    const [p, q] = [await differing(shop), await differing(shop)];
    const commandId = newId();
    await accept(p, commandId);
    expect(await refusal(accept(q, commandId))).toBe('commandId key_reused');
    const someone = { ...member, userId: newId() };
    expect(await refusal(accept(p, commandId, someone))).toBe('commandId key_reused');
    expect(await refusal(accept(q, 'x'))).toBe('commandId invalid_id');
    await expectNotAccepted(q);
  });

  it('with the feature off, and while the workspace is shut for not paying us', async () => {
    const t = await plannedTenant(rig);
    const [p, q] = [await differing(t), await differing(t)];
    await setPayments(t.tenantId, false);
    expect(await accept(p)).toMatchObject({ state: 'paid' });
    await setStage(t.tenantId, 'shut');
    expect(await accept(q)).toMatchObject({ state: 'paid' });
  });

  it('after a part was given back: the rest counts as paid', async () => {
    const p = await differing(shop);
    await refund(p, 1_000);
    expect(await accept(p)).toMatchObject({ state: 'partly_refunded', refundedMinor: 1_000 });
    expect(await kindsOf(p)).toEqual(['differs', 'refunded', 'paid']);
  });

  it('one that differs only since it was read is compared all the same', async () => {
    const p = await rig.opened(shop);
    const events = await rig.during(() => rig.connect.paySession(p.sessionId, { amount: CAME }));
    // The event is stored between the read of the payment and its lock.
    const read = p.t.db.read.bind(p.t.db);
    const spy = vi.spyOn(p.t.db, 'read').mockImplementationOnce(async (fn) => {
      const found = await read(fn);
      for (const e of events) expect(await rig.send(e)).toBe(200);
      rig.sent.length = 0;
      return found;
    });
    const input = { paymentId: p.paymentId, commandId: newId() };
    expect(await acceptPayment(p.t.db, member, input)).toMatchObject({ state: 'paid' });
    expect(spy).toHaveBeenCalled();
    expect(rig.sent.some((s) => s.url.includes(p.sessionId))).toBe(true);
  });
});

describe('nothing is accepted', () => {
  it('that came in another currency; it can be paid back in full in the one that came in', async () => {
    const p = await differing(shop, { currency: 'eur' });
    expect(await refusal(accept(p))).toBe('payment payment_other_currency');
    await expectNotAccepted(p);
    expect(await commandsOf(p)).toEqual([]);
    expect(await refund(p, 24_950)).toMatchObject({
      ...{ state: 'refunded', receivedCurrency: 'EUR', refundedMinor: 24_950 },
    });
    expect(rig.refundsAt(p.intentId)).toMatchObject([{ amount: 24_950, currency: 'eur' }]);
    expect(await refusal(accept(p))).toBe('payment payment_not_differs');
    expect(await kindsOf(p)).toEqual(['differs', 'refunded']);
  });

  it('of a payment in any other state', async () => {
    const [started, waits, paid] = [
      await rig.start(shop),
      await rig.opened(shop),
      await rig.paid(shop),
    ];
    const over = await rig.opened(shop);
    const step = async (work: () => Promise<unknown>) => {
      for (const e of await rig.during(work)) expect(await rig.send(e)).toBe(200);
    };
    await step(() => rig.connect.paySession(waits.sessionId, { async: true }));
    await step(() => rig.connect.expireSession(over.sessionId));
    const [part, whole, back] = [await rig.paid(shop), await rig.paid(shop), await differing(shop)];
    await refund(part, 100);
    await refund(whole, 24_950);
    await refund(back, CAME);
    for (const [p, state] of [
      [started, 'started'],
      [waits, 'waiting'],
      [over, 'expired'],
      [paid, 'paid'],
      [part, 'partly_refunded'],
      [whole, 'refunded'],
      [back, 'refunded'],
    ] as const) {
      const before = await storedPayment(p);
      expect(before.state).toBe(state);
      rig.sent.length = 0;
      expect(await refusal(accept(p)), state).toBe('payment payment_not_differs');
      expect(await storedPayment(p), state).toEqual(before);
      expect(rig.sent, state).toEqual([]);
    }
  });

  it("of another tenant's payment, for an id that is none, in a support session, for nobody", async () => {
    const p = await differing(other);
    for (const paymentId of [p.paymentId, newId(), 'x']) {
      const input = { paymentId, commandId: newId() };
      await expect(acceptPayment(shop.db, member, input)).rejects.toThrow(NotFoundError);
    }
    const nobody = { ...member, userId: null };
    for (const actor of [
      { ...member, staffId: newId() },
      nobody,
      { ...nobody, staffId: newId() },
    ]) {
      await expect(accept(p, newId(), actor)).rejects.toThrow(ForbiddenError);
    }
    await expectNotAccepted(p);
  });

  it('beside a refund that is asked; once it is known what became of it, the rest may be', async () => {
    const p = await differing(shop);
    const stop = rig.connect.fail('refunds.create', 503, { times: 3 });
    await refund(p, 1_000);
    stop();
    const [row] = await refundRowsOf(p);
    expect(row?.state).toBe('asked');
    expect(await refusal(accept(p))).toBe('payment refund_under_way');
    await expectNotAccepted(p);
    expect(await runRefundJob(shop, row?.id as string)).toBe('done');
    expect(await accept(p)).toMatchObject({ state: 'partly_refunded' });
  });

  it('while a dispute is open or lost, also one whose event was lost; a won one is over', async () => {
    for (const end of ['lost', 'won'] as const) {
      const p = await differing(shop);
      let id = '';
      await rig.during(async () => {
        id = (await rig.connect.openDispute(p.intentId)).id;
      });
      expect(await storedPayment(p)).toMatchObject({ dispute: null });
      expect(await refusal(accept(p))).toBe('payment payment_disputed');
      expect(await storedPayment(p)).toMatchObject({ state: 'differs', dispute: 'open' });
      await expectNotAccepted(p);
      await rig.during(() => rig.connect.closeDispute(id, end));
      if (end === 'won') expect(await accept(p)).toMatchObject({ state: 'paid', dispute: 'won' });
      else {
        expect(await refusal(accept(p))).toBe('payment payment_disputed');
        await expectNotAccepted(p);
      }
    }
  });

  it("that was given back in Stripe's dashboard, with the event lost", async () => {
    const p = await differing(shop);
    await rig.during(() => rig.connect.refundByHand(p.intentId));
    expect(await storedPayment(p)).toMatchObject({ state: 'differs' });
    expect(await refusal(accept(p))).toBe('payment payment_not_differs');
    expect(await storedPayment(p)).toMatchObject({ state: 'refunded' });
    expect(await refundEffectsOf(p)).toEqual([CAME]);
    await expectNotAccepted(p);
  });

  it('when Stripe does not answer, refuses, shows another payment, or was never set up', async () => {
    const p = await differing(shop);
    const commandId = newId();
    rig.connect.fail('sessions.read', 503, { times: 3 });
    expect(await refusal(accept(p, commandId))).toBe('payment payments_provider_unavailable');
    rig.connect.clearFaults();
    rig.connect.fail('sessions.read', 400);
    expect(await refusal(accept(p, commandId))).toBe('payment payment_not_checked');
    const real = paymentProvider() as PaymentProvider;
    setPaymentProviderForTests({
      ...real,
      readPayment: async (i) => ({ ...(await real.readPayment(i)), paymentRef: newId() }),
    });
    expect(await refusal(accept(p, commandId))).toBe('payment payment_not_checked');
    setPaymentProviderForTests(null);
    expect(await refusal(accept(p, commandId))).toBe('payment payments_not_configured');
    setPaymentProviderForTests(undefined);
    await expectNotAccepted(p);
    expect(await commandsOf(p)).toEqual([]);
    expect(await accept(p, commandId)).toMatchObject({ state: 'paid' });
  });

  it('when the platform may no longer act on the account', async () => {
    const t = await plannedTenant(rig);
    const p = await differing(t);
    await rig.during(() => rig.connect.revokeAccess(t.accountId));
    expect(await refusal(accept(p))).toBe('payment account_closed');
    await expectNotAccepted(p);
  });

  it('when the purpose throws or is not known here: all or nothing, and the command is free', async () => {
    const p = await differing(shop);
    const commandId = newId();
    onEffect(() => {
      throw new Error('no stock');
    });
    await expect(accept(p, commandId)).rejects.toThrow('no stock');
    onEffect(null);
    await expectNotAccepted(p);
    await setStored(p, `purpose = 'test.gone'`);
    await expect(accept(p, commandId)).rejects.toThrow('"test.gone" is not known');
    await setStored(p, `purpose = 'test.effect'`);
    expect(await accept(p, commandId)).toMatchObject({ state: 'paid' });
  });
});
