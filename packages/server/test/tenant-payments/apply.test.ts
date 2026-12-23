// One look at Stripe becomes a state and an effect (step TWS9S05; autobuild/SPEC.md Q45.905): the
// event's id, the state, the handler of the purpose and what the caller adds are one transaction,
// one effect comes out of any number of looks at once, and the audit row and the events say what
// changed. The looks are made by hand here; hook.test.ts reads them from the stand-in.
import { type Actor, commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applySnapshot } from '../../src/tenant-payments/apply.ts';
import { stateOf } from '../../src/tenant-payments/facts.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import type {
  PaymentRow,
  PaymentSnapshot,
  ProviderRefund,
} from '../../src/tenant-payments/types.ts';
import { inChange } from '../inbox/support.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type AppRig,
  auditOf,
  effectsOf,
  eventsOf,
  onEffect,
  outboxOf,
  refundEffectsOf,
  refundRowsOf,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  topicsOf,
} from './payments-rig.ts';
import { type PayingTenant, payingTenant, prepared } from './support.ts';

const actor: Actor = { userId: null, staffId: null, requestId: 'payments-apply-test' };
let rig: AppRig;
let shop: PayingTenant;
beforeAll(async () => {
  rig = await startPaymentsRig();
  rig.use();
  shop = await payingTenant(rig);
});
afterAll(() => rig.close());
beforeEach(() => {
  rig.use();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  onEffect(null);
  vi.restoreAllMocks();
});

const look = (p: Started, extra: Partial<PaymentSnapshot> = {}): PaymentSnapshot => ({
  sessionId: `cs_${p.paymentId.replaceAll('-', '')}`,
  paymentRef: p.paymentId,
  session: 'open',
  paid: false,
  failed: false,
  amountMinor: 24_950,
  currency: 'SEK',
  intentId: null,
  refunds: [],
  disputes: [],
  ...extra,
});
const paid = (p: Started, extra: Partial<PaymentSnapshot> = {}) =>
  look(p, {
    session: 'complete',
    paid: true,
    intentId: `pi_${p.paymentId.replaceAll('-', '')}`,
    ...extra,
  });
const event = () => ({ id: `evt_${newId()}`, type: 'checkout.session.completed' });
const apply = (
  p: Started,
  snapshot: PaymentSnapshot,
  extra: Partial<Parameters<typeof applySnapshot>[0]> = {},
) =>
  applySnapshot({
    commit: (change) => commitChange(p.t.db, change),
    actor,
    paymentId: p.paymentId,
    snapshot,
    event: null,
    ...extra,
  });
const payload = (p: Started) => ({
  paymentId: p.paymentId,
  purpose: 'test.effect',
  referenceId: p.input.referenceId,
  amountMinor: 24_950,
  currency: 'SEK',
});

describe('what is written', () => {
  it('paid: facts, state, event id, effect, audit row and event, and the address goes', async () => {
    const p = await rig.start(shop);
    const e = event();
    const applied = await apply(p, paid(p), { event: e });
    expect(applied).toMatchObject({
      result: 'changed',
      payment: { id: p.paymentId, state: 'paid', paidAt: expect.any(Date) },
    });
    const { sessionId, intentId } = paid(p);
    expect(await storedPayment(p)).toEqual({
      state: 'paid',
      session_id: sessionId,
      intent_id: intentId,
      email: null,
      paid_at: expect.any(Date),
      expired_at: null,
      dispute_count: 0,
      dispute_state: null,
      alarm_code: null,
      looked_at: expect.any(Date),
    });
    expect(await eventsOf(p)).toEqual({ [e.id]: 'changed' });
    expect(await effectsOf(p)).toEqual([['paid', 'paid']]);
    expect((await outboxOf(p)).at(-1)).toEqual({ topic: 'payments.paid', payload: payload(p) });
    expect(await auditOf(p)).toEqual([
      {
        eventId: e.id,
        referenceId: p.input.referenceId,
        from: 'started',
        to: 'paid',
        outcome: 'changed',
      },
    ]);
  });

  it('nothing new: the look is noted, the address stays while the payment is started', async () => {
    const p = await rig.start(shop);
    expect((await apply(p, look(p))).result).toBe('changed');
    const before = await storedPayment(p);
    expect(before).toMatchObject({ state: 'started', email: 'payer@example.test' });
    const { result } = await apply(p, look(p));
    expect(result).toBe('no_change');
    const { looked_at: lookedAt, ...rest } = await storedPayment(p);
    expect(before).toMatchObject(rest);
    expect(lookedAt?.getTime()).toBeGreaterThan(before.looked_at?.getTime() ?? Infinity);
    expect(await topicsOf(p)).toEqual(['payments.checked', 'payments.checked']);
    expect((await outboxOf(p))[0]?.payload).toEqual(payload(p));
    expect(await eventsOf(p)).toEqual({});
  });

  it('expired, then paid after all, then disputed: each fact once, with its handler', async () => {
    const p = await rig.start(shop);
    await apply(p, look(p, { session: 'expired' }));
    expect(await storedPayment(p)).toMatchObject({ state: 'expired', email: null, paid_at: null });
    await apply(p, look(p, { session: 'expired' }));
    await apply(p, paid(p));
    const { paid_at: paidAt, expired_at: expiredAt } = await storedPayment(p);
    await apply(p, paid(p, { disputes: [{ id: 'du_1', state: 'open' }] }));
    await apply(p, look(p, { session: 'expired' }));
    await apply(p, paid(p));
    expect(await storedPayment(p)).toMatchObject({
      state: 'disputed',
      paid_at: paidAt,
      expired_at: expiredAt,
      dispute_count: 1,
      dispute_state: 'open',
    });
    expect(await effectsOf(p)).toEqual([
      ['expired', 'expired'],
      ['paid', 'paid'],
    ]);
    expect((await topicsOf(p)).filter((topic) => topic !== 'test.effect')).toEqual([
      'payments.expired',
      'payments.checked',
      'payments.paid',
      'payments.disputed',
      'payments.checked',
      'payments.checked',
    ]);
  });

  it('paid and disputed already at the first look: the handler runs, with that state', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p, { disputes: [{ id: 'du_1', state: 'open' }] }));
    expect(await effectsOf(p)).toEqual([['paid', 'disputed']]);
    expect(await topicsOf(p)).toEqual(['test.effect', 'payments.paid', 'payments.disputed']);
  });

  it('another amount: one alarm, no handler, and the id of the event is kept', async () => {
    const p = await rig.start(shop);
    const report = vi.fn();
    const [one, two] = [event(), event()];
    for (const e of [one, two]) {
      const { result, payment } = await apply(p, paid(p, { amountMinor: 50 }), {
        event: e,
        report,
      });
      expect([result, payment.state]).toEqual(['mismatch', 'started']);
    }
    expect(await storedPayment(p)).toMatchObject({
      state: 'started',
      session_id: null,
      intent_id: null,
      email: 'payer@example.test',
      alarm_code: 'amount_mismatch',
      looked_at: expect.any(Date),
    });
    expect(await eventsOf(p)).toEqual({ [one.id]: 'mismatch', [two.id]: 'mismatch' });
    expect(await topicsOf(p)).toEqual(['payments.checked', 'payments.checked']);
    expect(report.mock.calls.map(([e, info]) => [(e as Error).message, info])).toEqual([
      ['payments: amount_mismatch', { requestId: actor.requestId }],
    ]);
  });
});

describe('all or nothing', () => {
  const untouched = async (p: Started) => {
    expect(await storedPayment(p)).toMatchObject({ state: 'started', looked_at: null });
    expect(await eventsOf(p)).toEqual({});
    expect(await outboxOf(p)).toEqual([]);
    expect(await auditOf(p)).toEqual([]);
  };

  it('a handler that throws, `after` that throws, a purpose nobody knows here', async () => {
    const p = await rig.start(shop);
    onEffect(() => {
      throw new Error('no stock');
    });
    await expect(apply(p, paid(p), { event: event() })).rejects.toThrow('no stock');
    onEffect(null);
    const after = async () => {
      throw new Error('no queue');
    };
    await expect(apply(p, paid(p), { event: event(), after })).rejects.toThrow('no queue');
    await untouched(p);
    await setStored(p, `purpose = 'test.gone'`);
    await expect(apply(p, paid(p), { event: event() })).rejects.toThrow('"test.gone" is not known');
    await untouched(p);
  });

  it('`after` runs last, in the transaction, with the row as it is then', async () => {
    const p = await rig.start(shop);
    const order: string[] = [];
    onEffect((_tx, row) => {
      order.push(`handler ${row.state}`);
    });
    let seen: PaymentRow | undefined;
    await apply(p, paid(p), {
      after: async (tx, row) => {
        order.push('after');
        seen = row;
        const [stored] = await tx.query(
          'select state from tenant.payments where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, row.id],
        );
        expect(stored?.state).toBe('paid');
        expect(await storedPayment(p)).toMatchObject({ state: 'started' });
      },
    });
    expect(order).toEqual(['handler paid', 'after']);
    expect(seen).toMatchObject({ id: p.paymentId, state: 'paid' });
  });

  it('the same event again: already done, nothing is written, no handler', async () => {
    const p = await rig.start(shop);
    const e = event();
    await apply(p, look(p), { event: e });
    const before = [await storedPayment(p), await outboxOf(p), await auditOf(p)];
    const after = vi.fn();
    expect(await apply(p, paid(p), { event: e, after })).toMatchObject({
      result: 'already_done',
      payment: { state: 'started' },
    });
    expect([await storedPayment(p), await outboxOf(p), await auditOf(p)]).toEqual(before);
    expect(after).not.toHaveBeenCalled();
  });
});

describe('at once', () => {
  it('the same event, other events and a job: one effect', async () => {
    const p = await rig.start(shop);
    const same = event();
    const looks = [same, same, same, event(), event(), null, null];
    const results = await Promise.all(looks.map((e) => apply(p, paid(p), { event: e })));
    const count = (result: string) => results.filter((r) => r.result === result).length;
    expect([count('changed'), count('already_done'), count('no_change')]).toEqual([1, 2, 4]);
    expect(await effectsOf(p)).toEqual([['paid', 'paid']]);
    expect(Object.keys(await eventsOf(p))).toHaveLength(3);
  });

  it('the address of the payment can be given out again while its handler runs', async () => {
    const p = await rig.start(shop);
    let payUrl = '';
    // With `for update` on the payment this would wait for the lock of the transaction it is in.
    onEffect(async () => {
      payUrl = prepared(await inChange(shop.db, (tx) => preparePayment(tx, p.input))).payUrl;
    });
    await apply(p, paid(p));
    expect(payUrl).toBe(p.payUrl);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
  });
});

describe('refunds of a look (step TWS9S07)', () => {
  const byHand = (extra: Partial<ProviderRefund> = {}): ProviderRefund => ({
    id: `re_${newId().replaceAll('-', '')}`,
    refundRef: null,
    amountMinor: 1_000,
    state: 'succeeded',
    ...extra,
  });

  it('paid and given back at the first look: the handlers in this order, rows, events, audit', async () => {
    const p = await rig.start(shop);
    const refunds = [byHand(), byHand({ amountMinor: 500 }), byHand({ state: 'pending' })];
    expect((await apply(p, paid(p, { refunds }))).payment).toMatchObject({
      state: 'partly_refunded',
      refundedMinor: 1_500,
    });
    expect((await effectsOf(p)).map(([kind]) => kind)).toEqual(['paid', 'refunded', 'refunded']);
    expect(await refundEffectsOf(p)).toEqual([1_000, 500]);
    const rows = await refundRowsOf(p);
    expect(rows.map((r) => [r.source, r.provider_refund_id, r.state, r.told_at !== null])).toEqual([
      ['provider', refunds[0]?.id, 'succeeded', true],
      ['provider', refunds[1]?.id, 'succeeded', true],
      ['provider', refunds[2]?.id, 'pending', false],
    ]);
    expect((await outboxOf(p)).slice(-3)).toEqual([
      { topic: 'payments.paid', payload: payload(p) },
      ...rows.slice(0, 2).map((r) => ({
        topic: 'payments.refunded',
        payload: { ...payload(p), refundId: r.id, refundMinor: r.amount_minor },
      })),
    ]);
    const [audit] = await auditOf(p);
    expect(audit?.refunds).toEqual(
      rows.map((r) => ({ refundId: r.id, amountMinor: r.amount_minor, state: r.state })),
    );
    // The same look again.
    expect((await apply(p, paid(p, { refunds }))).result).toBe('no_change');
    expect(await refundRowsOf(p)).toEqual(rows);
    expect(await refundEffectsOf(p)).toEqual([1_000, 500]);
  });

  it('a handler that throws leaves no refund; ten looks at once tell once', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    const refunds = [byHand()];
    onEffect(() => {
      throw new Error('no stock');
    });
    await expect(apply(p, paid(p, { refunds }))).rejects.toThrow('no stock');
    expect(await refundRowsOf(p)).toEqual([]);
    onEffect(null);
    await Promise.all(Array.from({ length: 10 }, () => apply(p, paid(p, { refunds }))));
    expect(await refundRowsOf(p)).toHaveLength(1);
    expect(await refundEffectsOf(p)).toEqual([1_000]);
  });

  it('more than was paid: the alarm, once', async () => {
    const p = await rig.start(shop);
    const report = vi.fn();
    const refunds = [byHand({ amountMinor: 24_950 }), byHand()];
    for (let n = 0; n < 2; n += 1) await apply(p, paid(p, { refunds }), { report });
    expect(await storedPayment(p)).toMatchObject({
      state: 'refunded',
      alarm_code: 'refund_excess',
    });
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toEqual([
      'payments: refund_excess',
    ]);
  });
});

it('the state is the one the check of the table wants, for every set of facts', async () => {
  const [check] = await asMigrator<{ def: string }>(
    shop.tenantId,
    `select pg_get_constraintdef(oid) as def from pg_constraint
      where conname = 'payments_state_check' and conrelid = 'tenant.payments'::regclass`,
  );
  const rows = [];
  for (const disputeState of [null, 'open', 'lost', 'won'] as const) {
    for (const isPaid of [false, true]) {
      for (const expired of [false, true]) {
        for (const refundedMinor of [0, 1, 100]) {
          const facts = { amountMinor: 100, paid: isPaid, expired, refundedMinor, disputeState };
          rows.push({
            state: stateOf(facts),
            dispute_state: disputeState,
            paid_at: isPaid ? '2026-06-01T12:00:00Z' : null,
            expired_at: expired ? '2026-06-01T12:00:00Z' : null,
            refunded_minor: refundedMinor,
            amount_minor: 100,
          });
        }
      }
    }
  }
  const wrong = await asMigrator(
    shop.tenantId,
    `select * from jsonb_to_recordset($1::jsonb) as p(state text, dispute_state text,
        paid_at timestamptz, expired_at timestamptz, refunded_minor bigint, amount_minor bigint)
      where not (${check?.def.replace(/^CHECK /, '')})`,
    [JSON.stringify(rows)],
  );
  expect(rows).toHaveLength(48);
  expect(wrong).toEqual([]);
});
