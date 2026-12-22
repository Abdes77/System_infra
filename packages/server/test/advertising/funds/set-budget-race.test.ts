/**
 * Two calls at the same moment (Q41.523, contract section 9). `100` is a budget of 310.00, which
 * costs 220.00 for the 22 days that are left on 10 December.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inForce } from '../../../src/advertising/funds/amounts.ts';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import { lockFunding } from '../../../src/advertising/funds/book.ts';
import {
  insertCharge,
  unpaidCharges,
  unsettledVoids,
} from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import { markVoid } from '../../../src/advertising/funds/invoice.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import {
  change,
  chargesOf,
  type FundsRig,
  type FundsTenant,
  finishCharges,
  fundingOf,
  fundsRig,
  invoicesAt,
  payableNow,
  receivedOf,
  START,
  whileAt,
} from './support.ts';

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  await rig.close();
});

const B100 = 31_000;
const B150 = 46_500;
const B200 = 62_000;
const REST = 22_000;

type At = NonNullable<FundsDeps['at']>;
const ATTEMPT: FundsPoint[] = [
  'claimed',
  'draft',
  'stored',
  'line_advertising',
  'line_fee',
  'finalized',
  'opened',
  'paid',
];
const VOIDING: FundsPoint[] = ['void_marked', 'voided'];

/** `deps` that look at every point of a call: never can two invoices of the tenant be paid. */
const watched = ({ customer }: FundsTenant, at?: At): FundsDeps =>
  rig.deps(async (point) => {
    expect(payableNow(rig, customer)).toBeLessThanOrEqual(1);
    await at?.(point);
  });
const set = (tenant: FundsTenant, budgetMinor: number, at?: At) =>
  setBudget(tenant.db, tenant.actor(), { budgetMinor, currency: 'EUR' }, watched(tenant, at));
/** A first charge the bank declined; its invoice is open. */
async function declined(tenant: FundsTenant, budgetMinor: number) {
  await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
  expect(await set(tenant, budgetMinor)).toMatchObject({ paid: false });
}
const paymentsOf = async ({ customer }: FundsTenant) =>
  (await invoicesAt(rig.stripe, customer)).reduce((sum, { payments }) => sum + payments, 0);

/** Nothing is unfinished, and nothing more happens when the job comes. */
async function expectQuiet(tenant: FundsTenant) {
  const { db, customer } = tenant;
  expect(await db.read((tx) => unpaidCharges(tx))).toEqual([]);
  expect(await db.read(unsettledVoids)).toEqual([]);
  expect(payableNow(rig, customer)).toBe(0);
  const received = await receivedOf(db);
  await rig.advance(601);
  await finishCharges(db, watched(tenant));
  expect(await receivedOf(db)).toEqual(received);
}

describe('setBudget: two at once', () => {
  it.each([...VOIDING, ...ATTEMPT])(
    'the same budget, the first waiting at %s: one charge, one payment',
    async (point) => {
      const tenant = await rig.tenant();
      if (VOIDING.includes(point)) await declined(tenant, B150);
      const [first] = await whileAt(
        point,
        (at) => set(tenant, B100, at),
        () => set(tenant, B100),
      );
      expect(first).toMatchObject({ ok: true, paid: true });
      expect((await receivedOf(tenant.db))[0]).toBe(REST);
      expect(await paymentsOf(tenant)).toBe(1);
      const charges = await chargesOf(tenant.db);
      expect(charges.filter(({ state }) => state !== 'void')).toMatchObject([
        { state: 'paid', budgetMinor: B100 },
      ]);
      await expectQuiet(tenant);
    },
  );

  it.each(
    [B100, B200].flatMap((budget) => [...VOIDING, ...ATTEMPT].map((at) => [budget, at] as const)),
  )('%i and then the other of 100 and 200, the first waiting at %s', async (one, point) => {
    const other = one === B100 ? B200 : B100;
    const tenant = await rig.tenant();
    if (VOIDING.includes(point)) await declined(tenant, B150);
    const [first, second] = await whileAt(
      point,
      (at) => set(tenant, one, at),
      () => set(tenant, other),
    );
    // The second call was the last word, and it is paid when it answers.
    expect(second).toMatchObject({ ok: true, paid: true });
    expect(first).toMatchObject({ ok: true, chargeMinor: 0, paid: one < other });
    const { budgetMinor, wantedMinor, agreedBudgetMinor } = await fundingOf(tenant.db);
    expect([budgetMinor, wantedMinor, agreedBudgetMinor]).toEqual([other, other, other]);
    // One payment for the budget that holds; what was paid before is part of it, never on top.
    const wasPaid = point === 'paid';
    expect((await receivedOf(tenant.db))[0]).toBe(wasPaid ? 2 * REST : (other / B100) * REST);
    expect(await paymentsOf(tenant)).toBe(wasPaid && one === B100 ? 2 : 1);
    await expectQuiet(tenant);
  });

  it('the other budget is not paid: the first call does not answer with its amount and page', async () => {
    const tenant = await rig.tenant();
    const [first] = await whileAt(
      'opened',
      (at) => set(tenant, B100, at),
      () => declined(tenant, B200),
    );
    expect(first).toEqual({ ok: true, paid: false, chargeMinor: 0, paymentUrl: null });
    expect(payableNow(rig, tenant.customer)).toBe(1);
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    expect((await receivedOf(tenant.db))[0]).toBe(2 * REST);
    await expectQuiet(tenant);
  });

  it.each([
    [300, false],
    [100, true],
  ])(
    '%i asked, and the call pays the 200 of another one: its own budget holds: %s',
    async (hundreds, paid) => {
      const tenant = await rig.tenant();
      await declined(tenant, B150);
      const [first] = await whileAt(
        'void_marked',
        (at) => set(tenant, (hundreds / 100) * B100, at),
        () => declined(tenant, B200),
      );
      expect(await fundingOf(tenant.db)).toMatchObject({ budgetMinor: B200, wantedMinor: B200 });
      expect((await receivedOf(tenant.db))[0]).toBe(2 * REST);
      expect(first).toEqual({ ok: true, paid, chargeMinor: 0, paymentUrl: null });
      await expectQuiet(tenant);
    },
  );

  it('really at once, with the same budget and with two', async () => {
    for (const [one, other] of [
      [B100, B100],
      [B100, B200],
      [B200, B100],
    ] as const) {
      const tenant = await rig.tenant();
      await Promise.all([set(tenant, one), set(tenant, other)]);
      await rig.advance(601);
      await finishCharges(tenant.db, watched(tenant));
      const { budgetMinor, wantedMinor } = await fundingOf(tenant.db);
      expect(budgetMinor).toBe(wantedMinor);
      const [media] = await receivedOf(tenant.db);
      // What the budget costs; more only when the higher one was paid before it was lowered.
      const cost = ((budgetMinor ?? 0) / B100) * REST;
      expect([cost, Math.max(cost, (Math.max(one, other) / B100) * REST)]).toContain(media);
      await expectQuiet(tenant);
    }
  });
});

describe('setBudget: the job in between', () => {
  const NEW_YEAR = new Date('2027-01-01T00:00:00Z');

  /** What the job of the renewals does: a charge for January by what is wanted under the lock. */
  async function renew(tenant: FundsTenant, at?: At): Promise<void> {
    const { db } = tenant;
    const made = await change(db, async (tx) => {
      const { wantedMinor, renew, agreedFeeBp } = await lockFunding(tx);
      if (!renew || wantedMinor === null || agreedFeeBp === null) return null;
      const month = '2027-01';
      const [covered] = await tx.query(
        `select 1 as yes from tenant.ads_charges where tenant_id = $1::uuid
          and purpose = 'renewal' and through_month = $2 and state <> 'void'`,
        [tx.tenantId, month],
      );
      if (covered) return null;
      for (const { id } of await unpaidCharges(tx, 'raise')) await markVoid(tx, id, rig.now());
      const { charge } = await insertCharge(
        tx,
        {
          purpose: 'renewal',
          month,
          throughMonth: month,
          budgetMinor: wantedMinor,
          mediaMinor: wantedMinor,
          feeBp: agreedFeeBp,
          currency: tenant.currency,
        },
        rig.now(),
      );
      return charge.id;
    });
    if (made) await attemptCharge(db, made, watched(tenant, at));
  }

  /** 200 in force since 10 December; now it is 28 December, and January is to be renewed. */
  async function ready() {
    const tenant = await rig.tenant();
    expect(await set(tenant, B200)).toMatchObject({ paid: true });
    await rig.setClock('2026-12-28T12:00:00Z');
    return tenant;
  }
  /**
   * From now on 100 at most: in force, for January, and in the renewal that counts. `paidBefore`: a
   * renewal that was paid before the lowering stays, only its budget falls.
   */
  async function expectLow(tenant: FundsTenant, paidBefore: number[] = [B100]) {
    await rig.advance(601);
    await finishCharges(tenant.db, watched(tenant));
    await renew(tenant);
    const funding = await fundingOf(tenant.db);
    expect(funding.agreedBudgetMinor).toBe(B100);
    expect([inForce(funding, rig.now()), inForce(funding, NEW_YEAR)]).toEqual([B100, B100]);
    const renewals = (await chargesOf(tenant.db)).filter(
      ({ purpose, state }) => purpose === 'renewal' && state !== 'void',
    );
    expect(renewals).toMatchObject([{ state: 'paid' }]);
    expect(paidBefore).toContain(renewals[0]?.budgetMinor);
    await expectQuiet(tenant);
  }

  it.each(ATTEMPT)('lowered while the renewal of 200 is at %s', async (point) => {
    const tenant = await ready();
    const [, answer] = await whileAt(
      point,
      (at) => renew(tenant, at),
      () => set(tenant, B100),
    );
    expect(answer).toEqual({ ok: true, paid: true, chargeMinor: 0, paymentUrl: null });
    await expectLow(tenant);
  });

  it.each(VOIDING)('the job makes a renewal while the lowering is at %s', async (point) => {
    const tenant = await ready();
    // A raise that is not paid, so that the lowering has something to void.
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
    expect(await set(tenant, 2 * B200)).toMatchObject({ paid: false });
    await whileAt(
      point,
      (at) => set(tenant, B100, at),
      () => renew(tenant),
    );
    await expectLow(tenant);
  });

  it('a renewal before the lowering, one after it, and both really at once', async () => {
    const before = await ready();
    await renew(before);
    expect(await set(before, B100)).toMatchObject({ paid: true });
    await expectLow(before, [B200]);

    await rig.setClock(START);
    const after = await ready();
    expect(await set(after, B100)).toMatchObject({ paid: true });
    await renew(after);
    await expectLow(after);

    await rig.setClock(START);
    const atOnce = await ready();
    await Promise.all([renew(atOnce), set(atOnce, B100)]);
    await expectLow(atOnce, [B100, B200]);
  });
});
