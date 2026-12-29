/**
 * Disputes (Q41.521, contract section 12). 1,000.00 costs 1,437.50: a fee of 15%, and the stand-in's
 * tax of 25% on both; so a loss is divided 100 : 15 : 28.75. Payments are in euro, the money of a
 * dispute moves in dollars, as the stand-in's account settles in them. Every event reaches the webhook
 * of the whole app before the call that made it answers, unless a case holds or drops them.
 */

import { closeConnections } from '@erp/db/testing';
import * as fc from 'fast-check';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { ledgerOf } from '../../../src/advertising/funds/book.ts';
import { fundsActor } from '../../../src/advertising/funds/deps.ts';
import {
  type ChargedRow,
  type Loss,
  lossesOf,
  planLosses,
} from '../../../src/advertising/funds/dispute.ts';
import { CLOSEOUT_JOB, runCloseout } from '../../../src/advertising/funds/job.ts';
import { beginRefunds } from '../../../src/advertising/funds/refund.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { stopFunds } from '../../../src/advertising/funds/stop.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import {
  agreedTenant,
  aroundList,
  Crash,
  change,
  chargesOf,
  crashAt,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fund,
  fundingOf,
  fundsRig,
  jobContext,
  ledgerRows,
  leftMoments,
  leftOf,
  moneyBackAt,
  payableNow,
  payCharge,
  refundRows,
  START,
  spend,
  stoppedTenant,
  switchOff,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
const alarms: FundsAlarm[] = [];
beforeAll(async () => {
  rig = await fundsRig({ webhooks: true });
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(async () => {
  await mode('drop');
  await rig.control('/mock/events/release');
  await mode('deliver');
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const MEDIA = 100_000;
const FEE = 15_000;
const TAX = 28_750;
const DAY = 86_400;

const mode = (to: 'deliver' | 'hold' | 'drop') => rig.control('/mock/events', { mode: to });
const dispute = (invoiceId: string, body: { amount?: number; inquiry?: boolean } = {}) =>
  rig.control<Stripe.Dispute>(`/mock/invoices/${invoiceId}/dispute`, body);
const decide = (id: string, act: 'win' | 'lose' | 'close' | 'escalate') =>
  rig.control<Stripe.Dispute>(`/mock/disputes/${id}/${act}`);
const giveBack = (id: string, amount: number) =>
  rig.control<Stripe.Dispute>(`/mock/disputes/${id}/return`, { amount });
const sync = (invoiceId: string, stripe = rig.stripe) =>
  syncInvoice(invoiceId, { ...rig.deps(), stripe });
const heldEvents = async (): Promise<Stripe.Event[]> =>
  (await fetch(`${rig.mock.url}/mock/events/held`)).json() as Promise<Stripe.Event[]>;
/** A promise and what settles it. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}
const inDays = (days: number) => new Date(rig.now().getTime() + days * DAY * 1_000);

/** A tenant in collection with one paid invoice. */
async function collecting() {
  const tenant = await rig.tenant();
  await fund(tenant.db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
  return { ...tenant, ...(await payCharge(rig, tenant, MEDIA)) };
}
/** The rows of the disputes: key without the id, media, fee, tax. */
const disputedOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
  (await ledgerRows(db))
    .filter(([kind]) => kind === 'disputed')
    .map(([, key, media, fee, tax]) => [String(key).replace(/:du_\w+:/, ' '), media, fee, tax]);
const absorbedOf = async ({ db }: Pick<FundsTenant, 'db'>) =>
  (await db.read(ledgerOf)).absorbedMinor;
/** What our ledger has lost to disputes, and what the stand-in's own says is gone. */
async function expectAgreed({ db, customer }: FundsTenant): Promise<void> {
  const answer = await fetch(`${rig.mock.url}/mock/ledger?customer=${customer}`);
  const { invoices } = (await answer.json()) as { invoices: { disputedMinor: number }[] };
  const ours = (await ledgerRows(db))
    .filter(([kind]) => kind === 'disputed')
    .reduce((sum, [, , media, fee, tax]) => sum - Number(media) - Number(fee) - Number(tax), 0);
  expect(ours).toBe(invoices.reduce((sum, one) => sum + one.disputedMinor, 0));
}
/** Every way in which the same is told again: nothing changes, nobody is told twice. */
async function expectSettled(tenant: FundsTenant, invoiceId: string): Promise<void> {
  const before = [await ledgerRows(tenant.db), alarms.length, await fundingOf(tenant.db)];
  await Promise.all([sync(invoiceId), sync(invoiceId)]);
  await rig.advance(25 * 3_600);
  await finishCharges(tenant.db, rig.deps());
  expect([await ledgerRows(tenant.db), alarms.length, await fundingOf(tenant.db)]).toEqual(before);
}

describe('dispute: withdrawn, won, lost', () => {
  it('withdrawn: all of it is off the ledger, staff and the watchdog are told, once', async () => {
    const tenant = await collecting();
    const { db, tenantId, chargeId, invoiceId } = tenant;
    const { id } = await dispute(invoiceId);
    expect((await ledgerRows(db)).slice(1)).toEqual([
      ['disputed', `dispute:${id}:1`, -MEDIA, -FEE, -TAX, chargeId],
    ]);
    expect(await leftOf(db)).toBe(0);
    expect(alarms).toEqual([{ code: 'dispute', tenantId, chargeId, invoiceId, disputeId: id }]);
    expect((await eventsOf(tenantId)).slice(-2)).toEqual([
      { topic: 'advertising.funds.lowered', payload: { cause: 'ended' } },
      { topic: 'advertising.funds.lowered', payload: { cause: 'dispute' } },
    ]);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceId);
  });

  it('lost: it stays away; a late win brings all of it back, due in 30 days', async () => {
    const tenant = await collecting();
    const { id } = await dispute(tenant.invoiceId);
    await decide(id, 'lose');
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -MEDIA, -FEE, -TAX]]);
    await rig.advance(40 * DAY);
    await finishCharges(tenant.db, rig.deps());
    expect((await fundingOf(tenant.db)).refundAfter).toBeNull();

    await decide(id, 'win');
    expect(await disputedOf(tenant)).toEqual([
      ['dispute 1', -MEDIA, -FEE, -TAX],
      ['dispute_won 2', MEDIA, FEE, TAX],
    ]);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: inDays(30) });
    expect(alarms).toHaveLength(1);
    await expectAgreed(tenant);
    await expectSettled(tenant, tenant.invoiceId);
  });

  it('money that was spent is carried by us, until the dispute is won', async () => {
    const tenant = await collecting();
    await spend(tenant.db, 40_000);
    const { id } = await dispute(tenant.invoiceId);
    expect([await leftOf(tenant.db), await absorbedOf(tenant)]).toEqual([0, 40_000]);
    await decide(id, 'win');
    expect([await leftOf(tenant.db), await absorbedOf(tenant)]).toEqual([60_000, 0]);
  });

  it.each(['made', 'reversed'] as const)('its events come after it was won, %s', async (order) => {
    const tenant = await collecting();
    await mode('hold');
    await decide((await dispute(tenant.invoiceId)).id, 'win');
    await rig.control('/mock/events/release', { order });
    expect(await ledgerRows(tenant.db)).toHaveLength(1);
    expect(alarms).toEqual([]);
    expect((await fundingOf(tenant.db)).renew).toBe(true);
  });

  it.each([
    [
      'a loss that is over',
      'win',
      [
        ['dispute 1', -MEDIA, -FEE, -TAX],
        ['dispute_won 2', MEDIA, FEE, TAX],
      ],
    ],
    ['a loss that was won before anybody knew of it', 'unknown', []],
  ] as const)('an answer overtaken by another sync does not book %s', async (_, how, rows) => {
    const tenant = await collecting();
    const { invoiceId } = tenant;
    await mode('drop');
    const { id } = await dispute(invoiceId);
    if (how === 'win') await sync(invoiceId);
    let times = 0;
    const slow = aroundList(rig.stripe, 'disputes.list', {
      after: async () => {
        times += 1;
        if (times > 1) return;
        await decide(id, 'win');
        await sync(invoiceId);
      },
    });
    await sync(invoiceId, slow);
    expect(await disputedOf(tenant)).toEqual(rows);
    // It is read again only when something would be booked by the old answer.
    expect(times).toBe(2);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
  });

  it('several syncs at once book it once and tell staff once', async () => {
    const tenant = await collecting();
    await mode('drop');
    await dispute(tenant.invoiceId);
    await Promise.all([1, 2, 3, 4].map(() => sync(tenant.invoiceId)));
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -MEDIA, -FEE, -TAX]]);
    expect(alarms).toHaveLength(1);
  });

  it('what a dispute has taken is read from its transactions, without fees', () => {
    const move = (amount: number, created: number, type = 'adjustment') => ({
      amount,
      created,
      type,
    });
    const targetOf = (status: string, ...balance_transactions: ReturnType<typeof move>[]) =>
      lossesOf(
        {
          notes: [],
          refunds: [],
          disputes: [
            { id: 'du_1', created: 1, amount: 1_000, status, balance_transactions },
          ] as unknown as Stripe.Dispute[],
        },
        [],
      )[0]?.targetMinor;
    const out = move(-1_100, 1);
    expect(targetOf('warning_needs_response')).toBe(0);
    expect(targetOf('needs_response')).toBe(0);
    expect(targetOf('needs_response', out)).toBe(1_000);
    expect(targetOf('lost', out)).toBe(1_000);
    // 1,000 disputed, 1,100 dollars out, 330 back.
    expect(targetOf('lost', move(330, 2), out)).toBe(700);
    expect(targetOf('lost', out, move(-15, 1, 'stripe_fee'))).toBe(1_000);
    expect(targetOf('lost', out, move(1_100, 2))).toBe(0);
    // More dollars back than went out: the rate has changed.
    expect(targetOf('lost', out, move(1_150, 2))).toBe(0);
    // Withdrawn a second time, at another rate; never more than was disputed.
    expect(targetOf('lost', out, move(1_100, 2), move(-1_120, 3))).toBe(1_000);
    expect(targetOf('won', out)).toBe(0);
  });

  // Found by KAD16 (TADYS14c): the proportion of the rounded dollars was a unit off.
  it('what came back is read at the rate of its own transaction, to the unit', () => {
    const targetOf = (amount: number, ...moved: [amount: number, rate: number | null][]) =>
      lossesOf(
        {
          notes: [],
          refunds: [],
          disputes: [
            {
              id: 'du_1',
              created: 1,
              amount,
              currency: 'eur',
              status: 'lost',
              balance_transactions: moved.map(([of, exchange_rate]) => ({
                amount: of,
                created: 1,
                currency: exchange_rate === null ? 'eur' : 'usd',
                exchange_rate,
                type: 'adjustment',
              })),
            },
          ] as unknown as Stripe.Dispute[],
        },
        [],
      )[0]?.targetMinor;
    // 416,530 of 1,041,555 came back: 458,183 of 1,145,711 dollars.
    expect(targetOf(1_041_555, [-1_145_711, 1.1], [458_183, 1.1])).toBe(625_025);
    // The rate has moved in between: half came back, and all of it.
    expect(targetOf(1_000, [-1_100, 1.1], [600, 1.2])).toBe(500);
    expect(targetOf(1_000, [-1_100, 1.1], [1_050, 1.05])).toBe(0);
    expect(targetOf(1_000, [-1_100, 1.1], [1_100, 1.1], [-1_200, 1.2])).toBe(1_000);
    // Three times 5 and the rest: each is rounded to 6 dollars, yet all of it is back. So too at a
    // rate below 1, where one dollar is several units.
    const threeFives: [number, number][] = [1, 2, 3].map(() => [6, 1.1]);
    expect(targetOf(104_155, [-114_571, 1.1], ...threeFives)).toBe(104_140);
    expect(targetOf(104_155, [-114_571, 1.1], ...threeFives, [114_553, 1.1])).toBe(0);
    expect(targetOf(1_001, [-300, 0.3], [300, 0.3])).toBe(0);
    // An account in the currency of the payment has no rate.
    expect(targetOf(1_000, [-1_000, null], [333, null])).toBe(667);
  });

  it('a lost dispute of an odd amount with a part back takes what Stripe took, to the unit', async () => {
    const tenant = await collecting();
    const { id } = await dispute(tenant.invoiceId, { amount: 104_155 });
    await decide(id, 'lose');
    for (const amount of [41_653, 1, 7_777]) {
      await giveBack(id, amount);
      await sync(tenant.invoiceId);
      await expectAgreed(tenant);
    }
  });
});

describe('dispute: lost, and a part comes back', () => {
  it('in one event with the closing, and the rest by a late win', async () => {
    const tenant = await collecting();
    const { id } = await dispute(tenant.invoiceId);
    await mode('hold');
    await decide(id, 'lose');
    await giveBack(id, 43_125);
    const closed = (await heldEvents()).find(({ type }) => type === 'charge.dispute.closed');
    await rig.control('/mock/events/release', { ids: [closed?.id] });
    // 30% of each part.
    const rows = [
      ['dispute 1', -MEDIA, -FEE, -TAX],
      ['dispute_won 2', 30_000, 4_500, 8_625],
    ];
    expect(await disputedOf(tenant)).toEqual(rows);
    expect(await leftOf(tenant.db)).toBe(30_000);
    await expectAgreed(tenant);
    await rig.control('/mock/events/release');
    expect(await disputedOf(tenant)).toEqual(rows);
    // Collection had ended with the dispute, so what came back is due back too.
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: inDays(30) });

    await mode('deliver');
    await decide(id, 'win');
    expect(await disputedOf(tenant)).toEqual([...rows, ['dispute_won 3', 70_000, 10_500, 20_125]]);
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    await expectAgreed(tenant);
  });

  it('in a later event, after a partial refund of ours: only what is above that refund', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 60_000 });
    const { db } = tenant;
    const invoiceId = String(tenant.paid[0]?.invoiceId);
    // 400.00 with 60.00 and 115.00 go back: 575.00. Then the spending turns out to be 0.
    await beginRefunds(db, fundsActor(), 'stopped', rig.deps());
    await spend(db, 0);
    expect(await leftOf(db)).toBe(60_000);

    const { id } = await dispute(invoiceId);
    const taken = ['dispute 1', -60_000, -9_000, -17_250];
    expect(await disputedOf(tenant)).toEqual([taken]);
    await decide(id, 'lose');
    expect(await disputedOf(tenant)).toEqual([taken]);
    // The refunded part comes back: Stripe has now taken 862.50 for the dispute, as booked.
    await giveBack(id, 57_500);
    expect(await disputedOf(tenant)).toEqual([taken]);
    expect(await leftOf(db)).toBe(0);
    // Half of what was booked: 431.25.
    await giveBack(id, 43_125);
    const half = ['dispute_won 2', 30_000, 4_500, 8_625];
    expect(await disputedOf(tenant)).toEqual([taken, half]);
    expect(await leftOf(db)).toBe(30_000);
    await decide(id, 'win');
    expect(await disputedOf(tenant)).toEqual([
      taken,
      half,
      ['dispute_won 3', 30_000, 4_500, 8_625],
    ]);
    expect(await leftOf(db)).toBe(60_000);
    // Refunded 40,000, 6,000 and 11,500, and nothing else is gone.
    const { feeMinor, taxMinor } = await db.read(ledgerOf);
    expect([feeMinor, taxMinor]).toEqual([9_000, 17_250]);
    await expectAgreed(tenant);
  });
});

describe('dispute: inquiry', () => {
  it('moves no money: nothing is booked, nobody is told, collection goes on', async () => {
    const tenant = await collecting();
    const { id } = await dispute(tenant.invoiceId, { inquiry: true });
    await decide(id, 'close');
    expect(await ledgerRows(tenant.db)).toHaveLength(1);
    expect(alarms).toEqual([]);
    expect((await fundingOf(tenant.db)).renew).toBe(true);
  });

  it('that becomes a dispute counts from then on', async () => {
    const tenant = await collecting();
    const { id } = await dispute(tenant.invoiceId, { inquiry: true });
    expect(await disputedOf(tenant)).toEqual([]);
    await decide(id, 'escalate');
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -MEDIA, -FEE, -TAX]]);
    expect(alarms).toMatchObject([{ code: 'dispute', disputeId: id }]);
    expect((await fundingOf(tenant.db)).renew).toBe(false);
  });
});

describe('dispute: partial, and after a refund', () => {
  it('two disputes of parts: each in proportion to what is left then', async () => {
    const tenant = await collecting();
    await dispute(tenant.invoiceId, { amount: 57_500 });
    await dispute(tenant.invoiceId, { amount: 28_750 });
    expect(await disputedOf(tenant)).toEqual([
      ['dispute 1', -40_000, -6_000, -11_500],
      ['dispute 1', -20_000, -3_000, -5_750],
    ]);
    expect(await leftOf(tenant.db)).toBe(40_000);
    expect(alarms).toHaveLength(2);
    await expectAgreed(tenant);
  });

  it('an uneven part: media rounded up, then the fee, the tax takes what remains', async () => {
    const tenant = await collecting();
    await dispute(tenant.invoiceId, { amount: 1_000 });
    // 695.65, 104.35 and 200.
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -696, -105, -199]]);
  });

  /** Our refund of 400.00 and a dispute of the whole payment, in three orders of events. */
  it.each([
    ['the refund, then the dispute', false, false],
    ['both held back, the events as they were made', true, false],
    ['both held back, the last event first', true, true],
  ])('after a partial refund of ours: %s', async (_, isHeld, isReversed) => {
    const tenant = await stoppedTenant(rig, [MEDIA], { spent: 60_000 });
    const { db, paid } = tenant;
    if (isHeld) await mode('hold');
    await beginRefunds(db, fundsActor(), 'stopped', rig.deps());
    await dispute(String(paid[0]?.invoiceId));
    if (isHeld)
      await rig.control('/mock/events/release', { order: isReversed ? 'reversed' : 'made' });
    // Paid 100,000 + 15,000 + 28,750; refunded 40,000 + 6,000 + 11,500; the rest is disputed.
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -60_000, -9_000, -17_250]]);
    const view = await db.read(ledgerOf);
    expect(view).toMatchObject({ leftMinor: 0, absorbedMinor: 60_000, feeMinor: 0, taxMinor: 0 });
    await expectSettled(tenant, String(paid[0]?.invoiceId));
  });

  it('of a payment refunded in full: a row of 0 remembers that staff were told', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    await beginRefunds(tenant.db, fundsActor(), 'stopped', rig.deps());
    const { id } = await dispute(String(tenant.paid[0]?.invoiceId));
    expect(await disputedOf(tenant)).toEqual([['dispute 1', 0, 0, 0]]);
    expect(await leftOf(tenant.db)).toBe(0);
    expect(alarms).toMatchObject([{ code: 'dispute', disputeId: id }]);
    await decide(id, 'win');
    expect(await disputedOf(tenant)).toHaveLength(1);
    expect(alarms).toHaveLength(1);
  });

  it('for every history: no part above its rest, nothing twice, nothing missed that has room', async () => {
    const minor = fc.integer({ min: 0, max: 5_000 });
    const type = fc.constantFrom<Loss['type']>('refund', 'dispute');
    const history = fc.array(fc.array(minor, { minLength: 3, maxLength: 3 }), { maxLength: 8 });
    const partOf = (rows: readonly ChargedRow[], part: 'mediaMinor' | 'feeMinor' | 'taxMinor') =>
      rows.reduce((sum, row) => sum + row[part], 0);
    const total = (rows: readonly ChargedRow[]) =>
      partOf(rows, 'mediaMinor') + partOf(rows, 'feeMinor') + partOf(rows, 'taxMinor');
    await fc.assert(
      fc.property(
        minor,
        minor,
        minor,
        fc.tuple(type, type, type),
        history,
        (m, f, t, types, all) => {
          const paid = { sourceKey: 'paid:in_1', mediaMinor: m, feeMinor: f, taxMinor: t };
          const rows: ChargedRow[] = [paid];
          for (const targets of all) {
            const losses = types.map((one, i) => ({
              id: `x${i}`,
              type: one,
              targetMinor: targets[i] as number,
            }));
            const plan = planLosses(rows, losses);
            rows.push(...plan);
            for (const part of ['mediaMinor', 'feeMinor', 'taxMinor'] as const) {
              expect(partOf(rows, part)).toBeGreaterThanOrEqual(0);
              expect(partOf(rows, part)).toBeLessThanOrEqual(paid[part]);
            }
            const wanted = losses.reduce((sum, one) => sum + one.targetMinor, 0);
            expect(total(rows)).toBe(Math.max(0, m + f + t - wanted));
            for (const { id, targetMinor } of losses) {
              const booked = -total(rows.filter((row) => row.sourceKey.includes(`:${id}:`)));
              expect(booked).toBeGreaterThanOrEqual(0);
              expect(booked).toBeLessThanOrEqual(targetMinor);
            }
            expect(planLosses(rows, losses)).toEqual([]);
            expect(new Set(rows.map(({ sourceKey }) => sourceKey)).size).toBe(rows.length);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('dispute: while a refund is pending', () => {
  const failRefund = (id: string | null | undefined) =>
    rig.control(`/mock/refunds/${id}/fail`, { reason: 'charge_for_pending_refund_disputed' });

  /** All of it is on its way back when the customer disputes it. */
  async function pending() {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { customer, db } = tenant;
    await rig.control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    await beginRefunds(db, fundsActor(), 'stopped', rig.deps());
    const [row] = await refundRows(db);
    expect(row).toMatchObject({ state: 'waiting' });
    return {
      ...tenant,
      refundId: row?.stripeRefundId,
      invoiceId: String(tenant.paid[0]?.invoiceId),
    };
  }
  async function expectBooked(tenant: Awaited<ReturnType<typeof pending>>): Promise<void> {
    const { db, invoiceId } = tenant;
    // Paid, and from the refund on nothing is left at any moment.
    const [first, ...later] = await leftMoments(db);
    expect(first).toEqual([MEDIA, 0]);
    expect(later.every(([left]) => left === 0)).toBe(true);
    expect((await disputedOf(tenant)).at(-1)).toEqual([
      expect.stringMatching(/^dispute [12]$/),
      -MEDIA,
      -FEE,
      -TAX,
    ]);
    expect(await refundRows(db)).toMatchObject([
      { state: 'failed', errorCode: 'charge_for_pending_refund_disputed' },
    ]);
    expect(alarms.map(({ code }) => code).sort()).toEqual(['dispute', 'refund_failed']);
    await expectAgreed(tenant);
    await expectSettled(tenant, invoiceId);
  }

  it('each event as it is made: the dispute finds room when the refund has failed', async () => {
    const tenant = await pending();
    await dispute(tenant.invoiceId);
    expect(await disputedOf(tenant)).toEqual([['dispute 1', 0, 0, 0]]);
    await failRefund(tenant.refundId);
    expect(await disputedOf(tenant)).toHaveLength(2);
    await expectBooked(tenant);
  });

  const TYPES = [
    'charge.dispute.created',
    'charge.dispute.funds_withdrawn',
    'refund.updated',
    'refund.failed',
  ];
  const ordersOf = (all: string[]): string[][] =>
    all.length < 2
      ? [all]
      : all.flatMap((one) => ordersOf(all.filter((x) => x !== one)).map((more) => [one, ...more]));
  it.each(ordersOf(TYPES).map((order) => [order.join(', ')]))('%s', async (order) => {
    const tenant = await pending();
    await mode('hold');
    await dispute(tenant.invoiceId);
    await failRefund(tenant.refundId);
    const held = new Map((await heldEvents()).map(({ type, id }) => [type as string, id]));
    const ids = order.split(', ').map((type) => held.get(type));
    await rig.control('/mock/events/release', { ids });
    await expectBooked(tenant);
  });

  it('an answer older than the dispute brings our refund back only with the dispute', async () => {
    const tenant = await pending();
    const { db, invoiceId, refundId } = tenant;
    await mode('drop');
    const [hasRead, goOn] = [gate(), gate()];
    let late: Promise<unknown> | undefined;
    // Reads that our refund has failed and that there is no dispute, and is then overtaken.
    const old = aroundList(rig.stripe, 'disputes.list', {
      after: async () => {
        hasRead.open();
        await goOn.opened;
      },
    });
    // Reads that our refund is on its way, and later the dispute, which finds no room yet.
    const other = aroundList(rig.stripe, 'refunds.list', {
      after: async () => {
        if (late) return;
        await rig.control(`/mock/refunds/${refundId}/fail`);
        late = sync(invoiceId, old);
        await hasRead.opened;
        await dispute(invoiceId);
      },
    });
    await sync(invoiceId, other);
    expect(await disputedOf(tenant)).toEqual([['dispute 1', 0, 0, 0]]);
    goOn.open();
    await late;
    expect((await leftMoments(db)).slice(1).every(([left]) => left === 0)).toBe(true);
    expect(await disputedOf(tenant)).toEqual([
      ['dispute 1', 0, 0, 0],
      ['dispute 2', -MEDIA, -FEE, -TAX],
    ]);
    expect(alarms.map(({ code }) => code).sort()).toEqual(['dispute', 'refund_failed']);
    await expectSettled(tenant, invoiceId);
  });

  it('while the change is open nobody reads that our refund came back', async () => {
    const tenant = await pending();
    const { db, invoiceId } = tenant;
    await mode('drop');
    await dispute(invoiceId);
    await failRefund(tenant.refundId);
    const before = await ledgerRows(db);
    const [isHeld, letGo] = [gate(), gate()];
    // The sync writes the charge last: whoever holds that row keeps its change open.
    const holder = change(db, async (tx) => {
      await tx.query(
        'select 1 from tenant.ads_charges where tenant_id = $1::uuid and id = $2::uuid for update',
        [tx.tenantId, tenant.paid[0]?.chargeId],
      );
      isHeld.open();
      await letGo.opened;
    });
    await isHeld.opened;
    const syncing = sync(invoiceId);
    const isWaiting = () =>
      db.read((tx) =>
        tx.query(
          `select 1 from pg_stat_activity
            where wait_event_type = 'Lock' and query like 'update tenant.ads_charges%'`,
        ),
      );
    await expect.poll(async () => (await isWaiting()).length).toBeGreaterThan(0);
    expect(await ledgerRows(db)).toEqual(before);
    expect(await leftOf(db)).toBe(0);
    letGo.open();
    await Promise.all([holder, syncing]);
    await expectBooked(tenant);
  });

  it('a refund that Stripe was not asked for yet is refused: the same', async () => {
    const tenant = await stoppedTenant(rig, [MEDIA]);
    const { db } = tenant;
    const invoiceId = String(tenant.paid[0]?.invoiceId);
    const dies = beginRefunds(db, fundsActor(), 'stopped', rig.deps(crashAt('refund_booked')));
    await expect(dies).rejects.toThrow(Crash);
    await dispute(invoiceId);
    expect(await refundRows(db)).toMatchObject([{ state: 'failed', errorCode: 'charge_disputed' }]);
    expect(await disputedOf(tenant)).toEqual([
      ['dispute 1', 0, 0, 0],
      ['dispute 2', -MEDIA, -FEE, -TAX],
    ]);
    expect((await leftMoments(db)).slice(1).every(([left]) => left === 0)).toBe(true);
    await expectSettled(tenant, invoiceId);
  });
});

describe('dispute: ends collection', () => {
  const B100 = 31_000;
  const REST = 22_000;
  const set = (tenant: FundsTenant, budgetMinor: number) =>
    setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, rig.deps());
  const invoiceAt = async ({ db }: FundsTenant, index: number) =>
    String((await chargesOf(db))[index]?.stripeInvoiceId);

  /** A first charge and a raise are paid, 220.00 each; the first is disputed. */
  async function disputed() {
    const tenant = await agreedTenant(rig);
    await set(tenant, B100);
    await set(tenant, 2 * B100);
    const invoiceId = await invoiceAt(tenant, 0);
    await dispute(invoiceId);
    return { tenant, invoiceId };
  }

  it('no renewal, and the rest of the money goes back after 30 days', async () => {
    const { tenant } = await disputed();
    const { db, customer } = tenant;
    expect(await fundingOf(db)).toMatchObject({
      renew: false,
      budgetMinor: null,
      stoppedAt: START,
      refundAfter: inDays(30),
    });
    await rig.setClock('2026-12-28T12:00:00Z');
    await finishCharges(db, rig.deps());
    expect(await chargesOf(db)).toHaveLength(2);
    await rig.setClock(new Date(START.getTime() + 30 * DAY * 1_000 - 1_000));
    await finishCharges(db, rig.deps());
    expect(await refundRows(db)).toEqual([]);
    await rig.advance(1);
    await finishCharges(db, rig.deps());
    expect(await refundRows(db)).toMatchObject([
      { cause: 'stopped', mediaMinor: REST, state: 'done' },
    ]);
    expect(moneyBackAt(rig, customer).notes).toHaveLength(1);
    expect(await leftOf(db)).toBe(0);
  });

  it('an unpaid charge is void, at Stripe too with the next job', async () => {
    const tenant = await agreedTenant(rig);
    await set(tenant, B100);
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
    await set(tenant, 2 * B100);
    expect(payableNow(rig, tenant.customer)).toBe(1);
    await dispute(await invoiceAt(tenant, 0));
    expect((await chargesOf(tenant.db)).map(({ state }) => state)).toEqual(['paid', 'void']);
    await finishCharges(tenant.db, rig.deps());
    expect(payableNow(rig, tenant.customer)).toBe(0);
  });

  it('staff can pay the rest back before that, and a stop before it stays the earlier day', async () => {
    const { tenant } = await disputed();
    const staff = beginRefunds(tenant.db, fundsActor(), 'staff', rig.deps());
    expect(await staff).toMatchObject({ refundMinor: REST });
    expect(await leftOf(tenant.db)).toBe(0);

    const stopped = await agreedTenant(rig);
    await set(stopped, B100);
    await stopFunds(stopped.db, stopped.actor(), { refundNow: true }, rig.deps());
    await rig.advance(DAY);
    await dispute(await invoiceAt(stopped, 0), { amount: 1_000 });
    expect(await fundingOf(stopped.db)).toMatchObject({ stoppedAt: START, refundAfter: inDays(6) });
  });

  it('a new budget starts again, and the same dispute does not end it, nor what it does later', async () => {
    const { tenant, invoiceId } = await disputed();
    const { db } = tenant;
    // 440.00 for the raised budget, of which 220.00 are left.
    expect(await set(tenant, 2 * B100)).toMatchObject({ ok: true, paid: true });
    const running = { renew: true, budgetMinor: 2 * B100, stoppedAt: null, refundAfter: null };
    expect(await fundingOf(db)).toMatchObject(running);
    const rows = await ledgerRows(db);

    await mode('drop');
    await rig.advance(25 * 3_600);
    await finishCharges(db, rig.deps());
    expect((await chargesOf(db))[0]?.syncedAt).toEqual(rig.now());
    expect(await ledgerRows(db)).toEqual(rows);
    expect(await fundingOf(db)).toMatchObject(running);

    const [open] = [...rig.mock.state.disputes.values()].slice(-1) as Stripe.Dispute[];
    await mode('deliver');
    await decide(String(open?.id), 'lose');
    await decide(String(open?.id), 'win');
    expect(await fundingOf(db)).toMatchObject(running);
    expect(alarms).toHaveLength(1);
    await expectSettledFor(db, invoiceId);
  });
  async function expectSettledFor(db: FundsTenant['db'], invoiceId: string): Promise<void> {
    const before = await ledgerRows(db);
    await sync(invoiceId);
    expect(await ledgerRows(db)).toEqual(before);
  }
});

describe('dispute: key off', () => {
  it('is booked by its events, and by the daily reading of the closing job when they are lost', async () => {
    const tenant = await collecting();
    await switchOff(tenant);
    const { id } = await dispute(tenant.invoiceId);
    expect(await disputedOf(tenant)).toEqual([['dispute 1', -MEDIA, -FEE, -TAX]]);
    expect(await fundingOf(tenant.db)).toMatchObject({ renew: false, refundAfter: inDays(30) });
    expect(alarms).toMatchObject([{ code: 'dispute', disputeId: id }]);

    await mode('drop');
    await decide(id, 'win');
    await rig.advance(DAY);
    await runCloseout({ ...jobContext(tenant.db), job: CLOSEOUT_JOB }, rig.deps());
    expect(await leftOf(tenant.db)).toBe(MEDIA);
    expect(await fundingOf(tenant.db)).toMatchObject({ refundAfter: inDays(30) });
  });
});
