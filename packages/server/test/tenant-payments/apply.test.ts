// One look at Stripe becomes a state and an effect (steps TWS9S05 and TWS9S13; autobuild/SPEC.md
// Q45.905): the event's id, the state, the handler of the purpose, the notice to the admins and what
// the caller adds are one transaction, one effect comes out of any number of looks at once, a look
// that began earlier takes nothing back, and the audit row and the events say in ids and codes what
// changed. The looks are made by hand here; hook.test.ts reads them from the stand-in.
import { type Actor, commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applySnapshot, noteEvent } from '../../src/tenant-payments/apply.ts';
import { stateOf } from '../../src/tenant-payments/facts.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import type {
  DisputeState,
  PaymentRow,
  PaymentSnapshot,
  ProviderDispute,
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
  toldOf,
  topicsOf,
} from './payments-rig.ts';
import { type PayingTenant, payingTenant, prepared, withoutIds } from './support.ts';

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
/** The time of the tenant's database, as a look keeps it. */
const clock = async (p: Started): Promise<string> => {
  const [now] = await p.t.db.read((tx) =>
    tx.query<{ now: string }>('select clock_timestamp()::text as now'),
  );
  return now?.now as string;
};
/** Stores a look that began at `began`, or just now. */
const apply = async (
  p: Started,
  snapshot: PaymentSnapshot,
  { began, ...extra }: Partial<Parameters<typeof applySnapshot>[0]> & { began?: string } = {},
) =>
  applySnapshot({
    commit: (change) => commitChange(p.t.db, change),
    actor,
    paymentId: p.paymentId,
    look: { began: began ?? (await clock(p)), snapshot },
    event: null,
    ...extra,
  });
const payload = (p: Started) => ({
  paymentId: p.paymentId,
  purpose: 'test.effect',
  referenceId: p.input.referenceId,
});
const DUE = new Date('2027-01-08T23:59:59Z');
const dispute = (state: DisputeState): ProviderDispute => ({ id: 'du_1', state, dueBy: DUE });
const disputed = (p: Started, state: DisputeState) => paid(p, { disputes: [dispute(state)] });
/** When the look began whose facts were merged last, as text with its microseconds. */
const mergedAt = async (p: Started) => {
  const [row] = await asMigrator<{ at: string | null }>(
    p.t.tenantId,
    `select merged_look_at::text as at from tenant.payments
      where tenant_id = $1::uuid and id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
  return row?.at ?? null;
};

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
      waiting_at: null,
      expired_at: null,
      received_minor: 24_950,
      received_currency: 'SEK',
      refunded_minor: 0,
      refund_pending: false,
      refunds_listed: 0,
      refunds_failed: 0,
      refunded_at: null,
      dispute: null,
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
    expect(await toldOf(p)).toEqual([]);
  });

  it('money still to come: waiting, once, and then paid', async () => {
    const p = await rig.start(shop);
    const waits = look(p, { session: 'complete', intentId: paid(p).intentId });
    await apply(p, waits);
    expect(await storedPayment(p)).toMatchObject({
      ...{ state: 'waiting', waiting_at: expect.any(Date), paid_at: null, received_minor: 0 },
      email: null,
    });
    expect((await apply(p, waits)).result).toBe('no_change');
    await apply(p, paid(p));
    // An older look, stored last.
    expect((await apply(p, waits)).payment.state).toBe('paid');
    expect(await effectsOf(p)).toEqual([
      ['waiting', 'waiting'],
      ['paid', 'paid'],
    ]);
    expect(await topicsOf(p)).toEqual([
      ...['test.effect', 'payments.waiting', 'payments.checked'],
      ...['test.effect', 'payments.paid', 'payments.checked'],
    ]);
    expect(await toldOf(p)).toEqual([]);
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

  it('expired, then paid after all, then disputed: each move once, with its handler', async () => {
    const p = await rig.start(shop);
    await apply(p, look(p, { session: 'expired' }));
    expect(await storedPayment(p)).toMatchObject({ state: 'expired', email: null, paid_at: null });
    await apply(p, look(p, { session: 'expired' }));
    await apply(p, paid(p));
    const { paid_at: paidAt, expired_at: expiredAt } = await storedPayment(p);
    await apply(p, disputed(p, 'open'));
    await apply(p, look(p, { session: 'expired' }));
    await apply(p, paid(p));
    expect(await storedPayment(p)).toMatchObject({
      state: 'paid',
      paid_at: paidAt,
      expired_at: expiredAt,
      dispute: 'open',
    });
    expect(await effectsOf(p)).toEqual([
      ['expired', 'expired'],
      ['paid', 'paid'],
      ['disputed', 'paid'],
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

  it('a dispute: its handler at every change, and the admins, with the last day while it is open', async () => {
    const p = await rig.start(shop);
    await apply(p, disputed(p, 'open'));
    for (const state of ['open', 'lost', 'won', 'open'] as const) {
      await apply(p, disputed(p, state));
      expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: state });
    }
    expect(await effectsOf(p)).toEqual([
      ['paid', 'paid'],
      ...Array.from({ length: 4 }, () => ['disputed', 'paid']),
    ]);
    const said = (await outboxOf(p)).filter((e) => e.topic === 'payments.disputed');
    expect(said.map((e) => e.payload)).toEqual(
      ['open', 'lost', 'won', 'open'].map((state) => ({ ...payload(p), dispute: state })),
    );
    expect((await auditOf(p)).map((d) => d.dispute)).toEqual([
      ...['open', undefined, 'lost', 'won', 'open'],
    ]);
    expect(await toldOf(p)).toEqual([
      ['dispute_open', '2027-01-08'],
      ['dispute_lost', null],
      ['dispute_won', null],
      ['dispute_open', '2027-01-08'],
    ]);
  });

  it('a dispute the bank takes no answer to: told without a day', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p, { disputes: [{ ...dispute('open'), dueBy: null }] }));
    expect(await toldOf(p)).toEqual([['dispute_open', null]]);
  });

  it.each([
    ['another sum', { amountMinor: 50 }, 50, 'SEK'],
    ['another currency', { currency: 'NOK' }, 24_950, 'NOK'],
  ])(
    '%s: it differs, once, nothing counts as paid, and the admins are told',
    async (_name, how, sum, currency) => {
      const p = await rig.start(shop);
      const report = vi.fn();
      const [one, two] = [event(), event()];
      const results = [];
      for (const e of [one, two]) {
        results.push((await apply(p, paid(p, how), { event: e, report })).result);
      }
      expect(results).toEqual(['changed', 'no_change']);
      expect(await storedPayment(p)).toMatchObject({
        ...{ state: 'differs', paid_at: null, received_minor: sum, received_currency: currency },
        ...{ session_id: paid(p).sessionId, intent_id: paid(p).intentId, email: null },
        alarm_code: null,
      });
      expect(await eventsOf(p)).toEqual({ [one.id]: 'changed', [two.id]: 'no_change' });
      expect(await effectsOf(p)).toEqual([['differs', 'differs']]);
      expect((await outboxOf(p))[0]?.payload.extra).toEqual({ came: sum, currency });
      expect(await topicsOf(p)).toEqual(['test.effect', 'payments.differs', 'payments.checked']);
      expect(await toldOf(p)).toEqual([['differs', null]]);
      expect(report).not.toHaveBeenCalled();
    },
  );

  it('money that differs, given back in part and then wholly: it differs until nothing is left', async () => {
    const p = await rig.start(shop);
    const given = (...amounts: number[]) =>
      paid(p, {
        amountMinor: 50,
        refunds: amounts.map((amountMinor, i) => ({
          ...{ id: `re_${p.paymentId}_${i}`, refundRef: null, amountMinor },
          state: 'succeeded' as const,
        })),
      });
    await apply(p, given());
    await apply(p, given(20));
    expect(await storedPayment(p)).toMatchObject({ state: 'differs', refunded_minor: 20 });
    await apply(p, given(20, 30));
    expect(await storedPayment(p)).toMatchObject({ state: 'refunded', refunded_minor: 50 });
    expect(await refundEffectsOf(p)).toEqual([20, 30]);
    expect(await effectsOf(p)).toEqual([
      ['differs', 'differs'],
      ['refunded', 'differs'],
      ['refunded', 'refunded'],
    ]);
  });

  it('a session that is not ours: one alarm, no handler, and the id of the event is kept', async () => {
    const p = await rig.start(shop);
    const report = vi.fn();
    const [one, two] = [event(), event()];
    for (const e of [one, two]) {
      const { result, payment } = await apply(p, look(p, { amountMinor: 50 }), {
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
      alarm_code: 'session_mismatch',
      looked_at: expect.any(Date),
    });
    expect(await eventsOf(p)).toEqual({ [one.id]: 'mismatch', [two.id]: 'mismatch' });
    expect(await topicsOf(p)).toEqual(['payments.checked', 'payments.checked']);
    expect(await toldOf(p)).toEqual([]);
    expect(report.mock.calls.map(([e, info]) => [(e as Error).message, info])).toEqual([
      ['payments: session_mismatch', { requestId: actor.requestId }],
    ]);
  });

  it('another sum for a page that was paid: the operators, once, and nothing changes', async () => {
    const p = await rig.start(shop);
    const report = vi.fn();
    await apply(p, paid(p));
    for (let n = 0; n < 2; n += 1) await apply(p, paid(p, { amountMinor: 50 }), { report });
    expect(await storedPayment(p)).toMatchObject({
      ...{ state: 'paid', received_minor: 24_950, alarm_code: 'amount_mismatch' },
    });
    expect(report).toHaveBeenCalledOnce();
    expect(await effectsOf(p)).toEqual([['paid', 'paid']]);
  });

  it('leaves ids and codes in the audit row and the events, whatever happened', async () => {
    const p = await rig.start(shop);
    const refund = {
      id: 're_ids',
      refundRef: null,
      amountMinor: 1_234,
      state: 'succeeded',
    } as const;
    await apply(p, look(p, { session: 'complete' }), { event: event() });
    await apply(
      p,
      paid(p, { amountMinor: 4_321, refunds: [refund], disputes: [dispute('open')] }),
      {
        event: event(),
      },
    );
    await noteEvent({
      commit: (change) => commitChange(p.t.db, change),
      ...{ actor, paymentId: p.paymentId, event: { id: 'evt_noted', type: 'charge.updated' } },
    });
    const events = (await outboxOf(p)).filter((e) => e.topic !== 'test.effect');
    const audit = await auditOf(p);
    const allowed = new Set([
      ...['paymentId', 'purpose', 'referenceId', 'refundId', 'dispute'],
      ...['eventId', 'from', 'to', 'outcome', 'refunds', 'state'],
    ]);
    const keys = new Set<string>();
    JSON.stringify([events.map((e) => e.payload), audit], (key, value) => {
      if (key !== '' && !/^\d+$/.test(key)) keys.add(key);
      return value;
    });
    expect([...keys].filter((key) => !allowed.has(key))).toEqual([]);
    expect(withoutIds(JSON.stringify([events, audit]))).not.toMatch(
      /4_?321|1_?234|SEK|payer|Chair|cs_|pi_|re_/,
    );
    expect(events.map((e) => e.topic)).toEqual([
      ...['payments.waiting', 'payments.differs', 'payments.disputed', 'payments.refunded'],
      'payments.noted',
    ]);
  });
});

describe('looks that are stored in another order than they began', () => {
  const tryIt = async (
    order: readonly ('first' | 'second')[],
    between: (p: Started) => Promise<unknown> = async () => {},
  ) => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    const looks = {
      first: { began: await clock(p), snapshot: disputed(p, 'open') },
      second: { began: await clock(p), snapshot: disputed(p, 'won') },
    };
    const results = [];
    for (const which of order) {
      const { began, snapshot } = looks[which];
      results.push((await apply(p, snapshot, { began })).result);
      await between(p);
    }
    return { p, looks, results };
  };

  it('the later one counts, and its beginning stays to the microsecond', async () => {
    const inOrder = await tryIt(['first', 'second']);
    expect(await storedPayment(inOrder.p)).toMatchObject({ dispute: 'won' });
    const swapped = await tryIt(['second', 'first', 'second']);
    expect(swapped.results).toEqual(['changed', 'no_change', 'no_change']);
    expect(await storedPayment(swapped.p)).toMatchObject({ dispute: 'won' });
    expect(await toldOf(swapped.p)).toEqual([['dispute_won', null]]);
    for (const { p, looks } of [inOrder, swapped]) {
      expect(await mergedAt(p)).toBe(looks.second.began);
    }
  });

  it('what only grows is merged however early a look began, and so is a list of refunds that says more; a dispute is not', async () => {
    const p = await rig.start(shop);
    const began = await clock(p);
    await apply(p, look(p));
    const later = await mergedAt(p);
    const refund = { id: `re_${p.paymentId}`, refundRef: null, state: 'succeeded' } as const;
    const early = paid(p, {
      refunds: [{ ...refund, amountMinor: 100 }],
      disputes: [dispute('open')],
    });
    expect((await apply(p, early, { began })).payment).toMatchObject({
      ...{ state: 'partly_refunded', refundedMinor: 100, dispute: null },
    });
    expect(await refundEffectsOf(p)).toEqual([100]);
    expect(await mergedAt(p)).toBe(later);
    expect((await apply(p, early)).payment).toMatchObject({
      ...{ state: 'partly_refunded', refundedMinor: 100, dispute: 'open' },
    });
  });

  it('a refund that failed: whichever look is stored last, the later one counts, and it is told once', async () => {
    for (const order of ['in order', 'swapped'] as const) {
      const p = await rig.start(shop);
      const by = (state: 'succeeded' | 'failed') =>
        paid(p, {
          refunds: [{ id: `re_${p.paymentId}`, refundRef: null, amountMinor: 100, state }],
        });
      await apply(p, by('succeeded'));
      const first = { began: await clock(p) };
      const second = { began: await clock(p) };
      if (order === 'in order') await apply(p, by('succeeded'), first);
      await apply(p, by('failed'), second);
      if (order === 'swapped') await apply(p, by('succeeded'), first);
      expect(await storedPayment(p), order).toMatchObject({ state: 'paid', refunded_minor: 0 });
      expect(await refundEffectsOf(p), order).toEqual([100, -100]);
      expect(await toldOf(p), order).toEqual([['refund_failed', null]]);
      expect((await topicsOf(p)).filter((t) => t.startsWith('payments.refund'))).toEqual([
        'payments.refunded',
        'payments.refund_failed',
      ]);
    }
  });

  it('a look that began first counts after one that failed, and after one about something else', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    const one = { began: await clock(p) };
    // What `markLooked` of ./look.ts writes after a look that failed.
    await setStored(p, 'looked_at = now(), updated_at = now()');
    await apply(p, disputed(p, 'open'), one);
    expect(await storedPayment(p)).toMatchObject({ dispute: 'open' });

    const two = { began: await clock(p) };
    const other = look(p, { paymentRef: newId(), disputes: [dispute('won')] });
    expect((await apply(p, other)).result).toBe('mismatch');
    await apply(p, disputed(p, 'lost'), two);
    expect(await storedPayment(p)).toMatchObject({ dispute: 'lost' });
    // The other way round neither of them takes anything back.
    await setStored(p, 'looked_at = now(), updated_at = now()');
    await apply(p, other);
    expect(await storedPayment(p)).toMatchObject({ dispute: 'lost' });
    expect(await mergedAt(p)).toBe(two.began);
  });

  it('a stored time ahead of the clock counts as old, so a clock that was set back shuts nothing out', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    await setStored(p, `merged_look_at = clock_timestamp() + interval '1 hour'`);
    const began = await clock(p);
    await apply(p, disputed(p, 'open'), { began });
    expect(await storedPayment(p)).toMatchObject({ dispute: 'open' });
    expect(await mergedAt(p)).toBe(began);
  });

  it('ten at once: what the latest shows is what stays', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    const states = [
      'open',
      'lost',
      'open',
      'won',
      'open',
      'lost',
      'won',
      'open',
      'won',
      'lost',
    ] as const;
    const looks = [];
    for (const state of states) {
      looks.push({ began: await clock(p), snapshot: disputed(p, state) });
    }
    await Promise.all(looks.map(({ began, snapshot }) => apply(p, snapshot, { began })));
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'lost' });
    expect((await toldOf(p)).at(-1)).toEqual(['dispute_lost', null]);
  });
});

describe('all or nothing', () => {
  const untouched = async (p: Started) => {
    expect(await storedPayment(p)).toMatchObject({ state: 'started', looked_at: null });
    expect(await eventsOf(p)).toEqual({});
    expect(await outboxOf(p)).toEqual([]);
    expect(await auditOf(p)).toEqual([]);
    expect(await toldOf(p)).toEqual([]);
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
    // The handler of a dispute runs after others; it takes them back too, and the notices.
    onEffect((_tx, _p, kind) => {
      if (kind === 'disputed') throw new Error('no office');
    });
    const both = paid(p, { amountMinor: 50, disputes: [dispute('open')] });
    await expect(apply(p, both, { event: event() })).rejects.toThrow('no office');
    onEffect(null);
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

describe('what a look says was given back (step TWS9S14)', () => {
  const byHand = (extra: Partial<ProviderRefund> = {}): ProviderRefund => ({
    id: `re_${newId().replaceAll('-', '')}`,
    refundRef: null,
    amountMinor: 1_000,
    state: 'succeeded',
    ...extra,
  });

  it('paid and given back at the first look: each handler once, no row of ours, one event', async () => {
    const p = await rig.start(shop);
    const refunds = [byHand(), byHand({ amountMinor: 500 }), byHand({ state: 'pending' })];
    expect((await apply(p, paid(p, { refunds }))).payment).toMatchObject({
      state: 'partly_refunded',
      refundedMinor: 2_500,
    });
    expect((await effectsOf(p)).map(([kind]) => kind)).toEqual(['paid', 'refunded']);
    expect(await refundEffectsOf(p)).toEqual([2_500]);
    expect(await refundRowsOf(p)).toEqual([]);
    const stored = await storedPayment(p);
    expect(stored).toMatchObject({ refund_pending: true, refunded_at: expect.any(Date) });
    expect((await outboxOf(p)).slice(-2)).toEqual([
      { topic: 'payments.paid', payload: payload(p) },
      { topic: 'payments.refunded', payload: payload(p) },
    ]);
    // The same look again.
    expect((await apply(p, paid(p, { refunds }))).result).toBe('no_change');
    expect(await refundEffectsOf(p)).toEqual([2_500]);
    // One failed: the time is that of the last new one.
    const failed = refunds.map((r) => (r.state === 'pending' ? { ...r, state: 'failed' } : r));
    await apply(p, paid(p, { refunds: failed as ProviderRefund[] }));
    expect(await storedPayment(p)).toMatchObject({
      ...{ refunded_minor: 1_500, refund_pending: false, refunded_at: stored.refunded_at },
    });
    expect(await refundEffectsOf(p)).toEqual([2_500, -1_000]);
    expect(await toldOf(p)).toEqual([['refund_failed', null]]);
  });

  it('a handler that throws leaves the sum as it was; ten looks at once tell once', async () => {
    const p = await rig.start(shop);
    await apply(p, paid(p));
    const refunds = [byHand()];
    onEffect(() => {
      throw new Error('no stock');
    });
    await expect(apply(p, paid(p, { refunds }))).rejects.toThrow('no stock');
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 0, refunded_at: null });
    onEffect(null);
    await Promise.all(Array.from({ length: 10 }, () => apply(p, paid(p, { refunds }))));
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 1_000 });
    expect(await refundEffectsOf(p)).toEqual([1_000]);
  });

  it('more than came in: the alarm, once, and the sum stays within it', async () => {
    const p = await rig.start(shop);
    const report = vi.fn();
    const refunds = [byHand({ amountMinor: 24_950 }), byHand()];
    for (let n = 0; n < 2; n += 1) await apply(p, paid(p, { refunds }), { report });
    expect(await storedPayment(p)).toMatchObject({
      ...{ state: 'refunded', refunded_minor: 24_950, alarm_code: 'refund_excess' },
    });
    expect(report.mock.calls.map(([e]) => (e as Error).message)).toEqual([
      'payments: refund_excess',
    ]);
    expect(await refundEffectsOf(p)).toEqual([24_950]);
  });
});

it('the state is the one the check of the table wants, for every set of facts', async () => {
  const [check] = await asMigrator<{ def: string }>(
    shop.tenantId,
    `select pg_get_constraintdef(oid) as def from pg_constraint
      where conname = 'payments_state_check' and conrelid = 'tenant.payments'::regclass`,
  );
  const at = (is: boolean) => (is ? '2026-06-01T12:00:00Z' : null);
  const rows = [];
  for (const receivedMinor of [0, 100]) {
    for (const isPaid of [false, true]) {
      for (const waiting of [false, true]) {
        for (const expired of [false, true]) {
          for (const refundedMinor of [0, 1, 100]) {
            const facts = { receivedMinor, paid: isPaid, waiting, expired, refundedMinor };
            rows.push({
              state: stateOf(facts),
              paid_at: at(isPaid),
              waiting_at: at(waiting),
              expired_at: at(expired),
              received_minor: receivedMinor,
              refunded_minor: refundedMinor,
            });
          }
        }
      }
    }
  }
  const wrong = await asMigrator(
    shop.tenantId,
    `select * from jsonb_to_recordset($1::jsonb) as p(state text, paid_at timestamptz,
        waiting_at timestamptz, expired_at timestamptz, received_minor bigint, refunded_minor bigint)
      where not (${check?.def.replace(/^CHECK /, '')})`,
    [JSON.stringify(rows)],
  );
  expect(rows).toHaveLength(48);
  expect(wrong).toEqual([]);
});
