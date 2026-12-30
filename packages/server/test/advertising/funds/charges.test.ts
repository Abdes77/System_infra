/** The rows of `ads_charges`, a charge of 0, the budget in force and the currencies (Q41.509). */
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { CURRENCY_CODES, currencyDigits, isCurrency } from '@erp/money';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type FundingRow,
  lockFunding,
  readFunding,
  saveFunding,
} from '../../../src/advertising/funds/book.ts';
import {
  applyPaid,
  type ChargePurpose,
  type ChargeRow,
  inForce,
  insertCharge,
  type NewCharge,
  readCharge,
  saveCharge,
  unpaidCharges,
} from '../../../src/advertising/funds/charges.ts';
import { FUNDS_CURRENCIES, floorOf } from '../../../src/advertising/funds/currencies.ts';
import { fundsText } from '../../../src/advertising/funds/text.ts';
import { change, eventsOf, type FundsRig, fundsRig, START } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterAll(async () => {
  await rig.close();
});

const PURPOSES: ChargePurpose[] = ['first', 'renewal', 'raise'];
const JANUARY = new Date('2027-01-01T00:00:00Z');

/** A charge of 1,000.00 for December with a fee of 15%. */
const december = (more: Partial<NewCharge> = {}): NewCharge => ({
  purpose: 'first',
  month: '2026-12',
  throughMonth: '2026-12',
  budgetMinor: 100_000,
  mediaMinor: 100_000,
  feeBp: 1_500,
  currency: 'EUR',
  ...more,
});
const renewal = (month: string, more: Partial<NewCharge> = {}) =>
  december({ purpose: 'renewal', month, throughMonth: month, ...more });

/** A tenant of the database alone: these rows need no customer. */
async function bare(funding: Partial<FundingRow> = {}) {
  const db = getTenantDb((await createTestTenant({ planKey: rig.planKey })).tenantId);
  await change(db, async (tx) => {
    await lockFunding(tx);
    await saveFunding(tx, funding);
  });
  return db;
}
type Db = Awaited<ReturnType<typeof bare>>;

/** Makes the charge as the code of later steps does: its events are those of the change. */
const insert = async (db: Db, charge: NewCharge, now = START): Promise<ChargeRow> =>
  (
    await change(
      db,
      (tx) => insertCharge(tx, charge, now),
      (made) => made.events,
    )
  ).charge;
const pay = (db: Db, charge: ChargeRow, now = START) =>
  change(
    db,
    (tx) => applyPaid(tx, charge, now),
    (events) => events,
  );
const save = (db: Db, id: string, patch: Partial<ChargeRow>) =>
  change(db, (tx) => saveCharge(tx, id, patch));
const budgetsOf = async (db: Db) => {
  const funding = (await db.read(readFunding)) as FundingRow;
  return [funding.budgetMinor, funding.nextBudgetMinor, funding.nextFrom];
};

describe('charges: rows', () => {
  it('a new charge has its fee, waits for its first try and is written with the time given', async () => {
    const db = await bare();
    const charge = await insert(db, december({ mediaMinor: 33_333 }));
    expect(charge).toEqual({
      id: charge.id,
      purpose: 'first',
      period: '2026-12',
      throughMonth: '2026-12',
      budgetMinor: 100_000,
      mediaMinor: 33_333,
      // 4,999.95
      feeMinor: 5_000,
      feeBp: 1_500,
      taxMinor: null,
      currency: 'EUR',
      stripeInvoiceId: null,
      paymentUrl: null,
      state: 'draft',
      tries: 0,
      nextAt: START,
      leaseUntil: null,
      syncedAt: null,
      errorCode: null,
      createdAt: START,
      paidAt: null,
    });
    expect(await db.read((tx) => readCharge(tx, charge.id))).toEqual(charge);
    // Nothing is in force before it is paid, and nobody is told.
    expect(await budgetsOf(db)).toEqual([null, null, null]);
    expect(await eventsOf(db.tenantId)).toEqual([]);
  });

  it('the period of a month has a number after a void and for every raise', async () => {
    const db = await bare();
    const periods: string[] = [];
    const make = async (charge: NewCharge) => {
      const { id, period } = await insert(db, charge);
      periods.push(`${charge.purpose} ${period}`);
      await save(db, id, { state: 'void', nextAt: null });
    };
    for (const purpose of PURPOSES) {
      for (let n = 0; n < 3; n += 1) await make(december({ purpose }));
      await make(december({ purpose, month: '2027-01', throughMonth: '2027-01' }));
    }
    expect(periods).toEqual([
      'first 2026-12',
      'first 2026-12#2',
      'first 2026-12#3',
      'first 2027-01',
      'renewal 2026-12',
      'renewal 2026-12#2',
      'renewal 2026-12#3',
      'renewal 2027-01',
      'raise 2026-12#1',
      'raise 2026-12#2',
      'raise 2026-12#3',
      'raise 2027-01#1',
    ]);
  });

  it('two renewals of a month, or two unpaid first charges, are refused by the database', async () => {
    const db = await bare();
    await insert(db, renewal('2027-01'));
    await expect(insert(db, renewal('2027-01'))).rejects.toMatchObject({ code: '23505' });
    await insert(db, december());
    await expect(insert(db, december({ month: '2027-01' }))).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('two raises at the same moment have two numbers', async () => {
    const db = await bare();
    const raise = december({ purpose: 'raise' });
    const made = await Promise.all([insert(db, raise), insert(db, raise)]);
    expect(made.map((charge) => charge.period).sort()).toEqual(['2026-12#1', '2026-12#2']);
  });

  it.each([
    // Media, basis points: just under, at and over 5.00 with the fee.
    [499, 0, true],
    [500, 0, false],
    [434, 1_500, true],
    [435, 1_500, false],
    [250, 10_000, false],
    [249, 10_000, true],
  ])('media %i at %i basis points: under the floor is %s', async (mediaMinor, feeBp, under) => {
    const charge = await insert(await bare(), december({ mediaMinor, feeBp }));
    expect(charge.state).toBe(under ? 'paid' : 'draft');
    expect(charge.mediaMinor).toBe(under ? 0 : mediaMinor);
  });

  it('unpaid ones are draft, open and failed, oldest first, of the tenant alone', async () => {
    const db = await bare();
    const later = new Date(START.getTime() + 1_000);
    const raise = await insert(db, december({ purpose: 'raise' }), later);
    const first = await insert(db, december());
    await save(db, raise.id, { state: 'open' });
    await save(db, first.id, { state: 'failed', errorCode: 'card_declined' });
    for (const [state, month] of [
      ['paid', '2027-01'],
      ['void', '2027-02'],
    ] as const) {
      await save(db, (await insert(db, renewal(month))).id, { state });
    }
    const draft = await insert(db, renewal('2027-03'), later);
    const unpaid = (of: Db, purpose?: ChargePurpose) =>
      of.read(async (tx) => (await unpaidCharges(tx, purpose)).map((charge) => charge.id));
    expect(await unpaid(db)).toEqual([first.id, raise.id, draft.id]);
    expect(await unpaid(db, 'raise')).toEqual([raise.id]);

    const other = await bare();
    expect(await unpaid(other)).toEqual([]);
    expect(await other.read((tx) => readCharge(tx, first.id))).toBeNull();
    await expect(save(other, first.id, { tries: 9 })).rejects.toThrow('does not exist');
    await expect(pay(other, first)).rejects.toThrow('does not exist');
    expect(await db.read((tx) => readCharge(tx, first.id))).toMatchObject({ tries: 0 });
  });

  it('saving changes the given members only; null is written', async () => {
    const db = await bare();
    const charge = await insert(db, december());
    const patch = {
      stripeInvoiceId: 'in_1',
      paymentUrl: 'https://pay.example.test/in_1',
      state: 'open',
      tries: 2,
      taxMinor: 28_750,
      nextAt: null,
      leaseUntil: new Date(START.getTime() + 600_000),
      syncedAt: START,
      errorCode: 'no_card',
    } as const;
    await save(db, charge.id, { ...patch, budgetMinor: undefined });
    expect(await db.read((tx) => readCharge(tx, charge.id))).toEqual({ ...charge, ...patch });
  });

  it('a negative or inexact amount and an unlisted currency are refused before anything is written', async () => {
    const db = await bare();
    for (const wrong of [
      { mediaMinor: -1 },
      { mediaMinor: 0.5 },
      { mediaMinor: Number.MAX_SAFE_INTEGER },
      { budgetMinor: 0.5 },
      { feeBp: 10_001 },
      { currency: 'HUF' },
      { currency: 'eur' },
    ]) {
      await expect(insert(db, december(wrong)), JSON.stringify(wrong)).rejects.toThrow();
    }
    expect(await db.read((tx) => unpaidCharges(tx))).toEqual([]);
  });
});

describe('charges: zero', () => {
  it.each(PURPOSES)('a %s of 0 is paid without an invoice and holds at once', async (purpose) => {
    // 100.00 is in force and 50.00 is what January would bring.
    const db = await bare({ budgetMinor: 10_000, nextBudgetMinor: 5_000, nextFrom: '2027-01' });
    const charge = await insert(db, december({ purpose, budgetMinor: 30_000, mediaMinor: 0 }));
    expect(charge).toMatchObject({
      state: 'paid',
      budgetMinor: 30_000,
      mediaMinor: 0,
      feeMinor: 0,
      taxMinor: 0,
      stripeInvoiceId: null,
      nextAt: null,
    });
    expect(await budgetsOf(db)).toEqual([30_000, null, null]);
    expect(await eventsOf(db.tenantId)).toEqual([
      { topic: 'advertising.funds.received', payload: { chargeId: charge.id, purpose } },
    ]);
    expect(await db.read((tx) => unpaidCharges(tx))).toEqual([]);
  });

  it('a renewal of 0 for next month holds when that month begins', async () => {
    const db = await bare({ budgetMinor: 10_000 });
    const charge = await insert(db, renewal('2027-01', { budgetMinor: 30_000, mediaMinor: 0 }));
    expect(charge.state).toBe('paid');
    expect(await budgetsOf(db)).toEqual([10_000, 30_000, '2027-01']);
    expect(await eventsOf(db.tenantId)).toHaveLength(1);
  });

  it('under the floor nothing of the amounts stays in the row', async () => {
    const charge = await insert(await bare(), december({ mediaMinor: 400 }));
    expect(charge).toMatchObject({ state: 'paid', mediaMinor: 0, feeMinor: 0, taxMinor: 0 });
  });
});

describe('charges: budget in force', () => {
  it.each([
    ['none', null, null, null, START, null],
    ['the present one', 100, null, null, START, 100],
    ['before the month of the next one', 100, 300, '2027-01', new Date(+JANUARY - 1), 100],
    ['from its first moment', 100, 300, '2027-01', JANUARY, 300],
    ['long after it', 100, 300, '2027-01', new Date('2027-11-30T00:00:00Z'), 300],
    ['none until the next one begins', null, 300, '2027-01', START, null],
  ] as const)('%s', (_name, budgetMinor, nextBudgetMinor, nextFrom, now, expected) => {
    expect(inForce({ budgetMinor, nextBudgetMinor, nextFrom }, now)).toBe(expected);
  });

  it('a paid renewal for next month changes it only when the month begins', async () => {
    const db = await bare({ budgetMinor: 10_000 });
    const charge = await insert(db, renewal('2027-01', { budgetMinor: 30_000 }));
    await pay(db, { ...charge, taxMinor: 28_750 });
    const funding = (await db.read(readFunding)) as FundingRow;
    expect(inForce(funding, new Date(+JANUARY - 1))).toBe(10_000);
    expect(inForce(funding, JANUARY)).toBe(30_000);
  });

  it('the budget of a month that has begun is not lost to the renewal of the next', async () => {
    // January has begun and the job has not written its budget over yet.
    const db = await bare({ budgetMinor: 10_000, nextBudgetMinor: 30_000, nextFrom: '2027-01' });
    const now = new Date('2027-01-27T00:00:00Z');
    await pay(db, await insert(db, renewal('2027-02', { budgetMinor: 40_000 }), now), now);
    expect(await budgetsOf(db)).toEqual([30_000, 40_000, '2027-02']);
  });

  it.each([
    ['a first', december(), START, 100_000],
    [
      'a first that also pays for next month',
      december({ throughMonth: '2027-01' }),
      START,
      100_000,
    ],
    ['a raise', december({ purpose: 'raise' }), START, 100_000],
    [
      'a renewal for next month with the same budget',
      renewal('2027-01', { budgetMinor: 10_000 }),
      START,
      10_000,
    ],
    ['a renewal paid after its month began', renewal('2027-01'), JANUARY, 100_000],
  ])('%s holds at once', async (_name, given, now, budget) => {
    const db = await bare({ budgetMinor: 10_000 });
    await pay(db, await insert(db, given), now);
    expect(await budgetsOf(db)).toEqual([budget, null, null]);
    expect((await db.read(readFunding))?.currency).toBe('EUR');
  });

  it('a paid charge has its tax, no plan, no lease and no error, and is told once', async () => {
    const db = await bare();
    const charge = await insert(db, december());
    await save(db, charge.id, {
      state: 'failed',
      errorCode: 'card_declined',
      stripeInvoiceId: 'in_1',
      leaseUntil: START,
      tries: 1,
    });
    // The caller's row is older than the one that stands there; only the tax is taken from it.
    await pay(db, { ...charge, taxMinor: 28_750 });
    const paid = await db.read((tx) => readCharge(tx, charge.id));
    expect(paid).toEqual({
      ...charge,
      state: 'paid',
      stripeInvoiceId: 'in_1',
      taxMinor: 28_750,
      tries: 1,
      nextAt: null,
      paidAt: START,
    });
    // Lowered since: paid a second time it must not bring the old budget back.
    await change(db, (tx) => saveFunding(tx, { budgetMinor: 5_000 }));
    expect(await pay(db, { ...charge, taxMinor: 1 })).toEqual([]);
    expect(await db.read((tx) => readCharge(tx, charge.id))).toEqual(paid);
    expect(await budgetsOf(db)).toEqual([5_000, null, null]);
    expect(await eventsOf(db.tenantId)).toEqual([
      { topic: 'advertising.funds.received', payload: { chargeId: charge.id, purpose: 'first' } },
    ]);
  });

  it('a void charge is refused, also when the caller still holds it as open', async () => {
    const db = await bare({ budgetMinor: 10_000 });
    const charge = await insert(db, december({ purpose: 'raise' }));
    await save(db, charge.id, { state: 'void' });
    await expect(pay(db, charge)).rejects.toThrow('void');
    expect(await budgetsOf(db)).toEqual([10_000, null, null]);
    expect((await db.read((tx) => readCharge(tx, charge.id)))?.state).toBe('void');
    await expect(pay(db, { ...charge, id: newId() })).rejects.toThrow('does not exist');
  });
});

describe('charges: currencies', () => {
  // https://docs.stripe.com/currencies, "Supported presentment currencies", read 22 December 2026.
  const PRESENTMENT = `USD AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BIF BMD BND BOB BRL
    BSD BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CVE CZK DJF DKK DOP DZD EGP ETB EUR FJD FKP GBP GEL
    GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR ISK JMD JPY KES KGS KHR KMF KRW KYD KZT LAK LBP
    LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN
    PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SEK SGD SHP SLE SOS SRD STD SZL THB TJS TOP
    TRY TTD TWD TZS UAH UGX UYU UZS VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW`.split(/\s+/);
  // Same page, the ones that link to "Zero-decimal currencies". The others have two decimals; none
  // has three. UGX is linked, but "Special cases" says that it is given with two, as ISK is.
  const ZERO = 'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF'.split(' ');
  const stripeDigits = (code: string) => (ZERO.includes(code) && code !== 'UGX' ? 0 : 2);

  it('exactly those of Stripe whose minor unit is ours', () => {
    expect(PRESENTMENT).toHaveLength(134);
    const same = PRESENTMENT.filter(
      (code) => isCurrency(code) && stripeDigits(code) === currencyDigits(code),
    );
    expect([...FUNDS_CURRENCIES].sort()).toEqual([...same].sort());
    const left = PRESENTMENT.filter((code) => !FUNDS_CURRENCIES.has(code));
    expect(left.join(' ')).toBe('AFN ALL ANG COP HUF IDR ISK LAK LBP MMK PKR SOS STD UGX YER');
    // Every one of ours is a currency of the platform with 0 or 2 digits.
    for (const code of CURRENCY_CODES.filter((one) => FUNDS_CURRENCIES.has(one))) {
      expect([0, 2], code).toContain(currencyDigits(code));
    }
  });

  it('the floor is 5.00 in strong currencies and never under a minimum Stripe names', () => {
    for (const code of ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD']) {
      expect(floorOf(code), code).toBe(500);
    }
    // Same page, "Minimum charge amount by currency", in minor units, without the ones left out.
    const minimums = {
      USD: 50,
      AED: 200,
      ARS: 50,
      AUD: 50,
      BRL: 50,
      CAD: 50,
      CHF: 50,
      CZK: 1_500,
      DKK: 250,
      EUR: 50,
      GBP: 30,
      HKD: 400,
      ILS: 50,
      INR: 50,
      JPY: 50,
      KRW: 50,
      MXN: 1_000,
      MYR: 200,
      NOK: 300,
      NZD: 50,
      PHP: 50,
      PLN: 200,
      RON: 200,
      RUB: 50,
      SEK: 300,
      SGD: 50,
      THB: 1_000,
      ZAR: 50,
    };
    for (const [code, minimum] of Object.entries(minimums)) {
      expect(floorOf(code), code).toBeGreaterThanOrEqual(minimum);
    }
    for (const code of FUNDS_CURRENCIES) {
      expect(floorOf(code), code).toBeGreaterThanOrEqual(5 * 10 ** currencyDigits(code));
    }
  });

  it('a weak currency has a floor worth 0.50 USD and more, since our account settles in dollars', () => {
    // 0.50 USD is about 5 SEK, 45 INR, 78 JPY and 13,000 VND.
    expect(['SEK', 'INR', 'JPY', 'VND'].map(floorOf)).toEqual([1_000, 10_000, 200, 50_000]);
    expect(() => floorOf('HUF')).toThrow(RangeError);
  });
});

describe('charges: texts', () => {
  it('fills the values in, and refuses a missing key or value', () => {
    expect(fundsText('invoice.fee')).toBe('Service fee');
    expect(fundsText('invoice.footer', { percent: '12.5' })).toMatch(
      /12\.5%.*https:\/\/support\.google\.com\/adspolicy\/answer\/9457109$/,
    );
    expect(() => fundsText('invoice.footer')).toThrow('percent');
    for (const key of ['invoice', 'invoice.none', 'invoice.fee.none', 'toString']) {
      expect(() => fundsText(key), key).toThrow('no text');
    }
  });
});
