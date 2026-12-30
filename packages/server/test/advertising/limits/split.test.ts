// @vitest-environment node
// Q41.1131 and Q41.1137: the limits of the accounts never come to more than the budget leaves free,
// they keep their shares when it changes, and the highest limit of a month is kept.
import { type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setAdsClockForTests } from '../../../src/advertising/core/clock.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import type { Rates } from '../../../src/advertising/limits/money.ts';
import { budgetShareChanged } from '../../../src/advertising/limits/share.ts';
import {
  type LimitRow,
  openLimit,
  peakOf,
  rescaleLimits,
  setAccountLimits,
} from '../../../src/advertising/limits/split.ts';
import { registerBudgetShare } from '../../../src/advertising/share-port.ts';
import { attackCase } from '../attacks/cases.ts';
import {
  amounts,
  audits,
  closeAccount,
  dueRuns,
  inTx,
  locked,
  NOW,
  purgeAll,
  putAccount,
  putBudget,
  refusal,
  seeded,
  setLimits,
  tenant,
  world,
} from './setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What lead finding claims while a test runs. */
let claimed = 0;
const withShare = (minor: number) => {
  claimed = minor;
  registerBudgetShare({
    view: async () => ({ claimedMinor: claimed, openMinor: claimed }),
    settle: async () => 'settled',
  });
};

afterEach(() => {
  registerBudgetShare(null as never);
  setAdsClockForTests(null);
});
afterAll(purgeAll);

const OVER = ['over_budget limits'];
const rescale = (db: TenantDb, toMinor: number, now = NOW, rates?: Rates) =>
  inTx(db, async (tx) => {
    const found = await locked(tx, now);
    return rescaleLimits(tx, { toMinor, now, rates: rates ?? found });
  });
type StoredLimit = Pick<LimitRow, keyof LimitRow> & { setBy: string };
const rowOf = async (db: TenantDb, id: string): Promise<StoredLimit> => {
  const [row] = await db.read((tx) =>
    tx.query<StoredLimit>(
      `select amount_minor::int as "amountMinor", currency, peak_month as "peakMonth",
              peak_minor::int as "peakMinor", set_by as "setBy"
         from tenant.ads_limits where tenant_id = $1::uuid and scope_id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return row as StoredLimit;
};

describe('setAccountLimits', () => {
  it('fills the budget to the last unit and not one more', async () => {
    const { db, ids } = await world(1_000, 3);
    const [a, b, c] = ids as [string, string, string];
    expect(await setLimits(db, { [a]: 600, [b]: 400 })).toEqual([
      { accountId: a, beforeMinor: null, amountMinor: 600 },
      { accountId: b, beforeMinor: null, amountMinor: 400 },
    ]);
    expect(await amounts(db, ids)).toEqual([600, 400, null, 1_000]);
    // The limits that are not named count too.
    expect(await refusal(setLimits(db, { [c]: 1 }))).toEqual(OVER);
    expect(await refusal(setLimits(db, { [a]: 601 }))).toEqual(OVER);
    expect(await amounts(db, ids)).toEqual([600, 400, null, 1_000]);
    await setLimits(db, { [a]: 599, [c]: 1 });
    expect(await amounts(db, ids)).toEqual([599, 400, 1, 1_000]);
    expect((await rowOf(db, c)).setBy).toBe('staff');
  });

  it('refuses what is no amount, a repeated account, and an account that is closed or unknown', async () => {
    const { db, ids } = await world(1_000, 2);
    const [a, b] = ids as [string, string];
    await closeAccount(db, b);
    const at = (accountId: string, amountMinor: number) =>
      refusal(
        inTx(db, async (tx) => {
          const rates = await locked(tx);
          const limits = [
            { accountId: a, amountMinor: 1 },
            { accountId, amountMinor },
          ];
          return setAccountLimits(tx, { limits, setBy: 'planner', now: NOW, rates });
        }),
      );
    for (const amount of [-1, 0.5, Number.NaN, 2 ** 53]) {
      expect(await at(newId(), amount)).toEqual(['invalid_value limits.1.amountMinor']);
    }
    expect(await at(a, 1)).toEqual(['duplicate limits.1.accountId']);
    expect(await at(b, 1)).toEqual(['account_closed limits.1.accountId']);
    expect(await at(newId(), 1)).toEqual(['not_found limits.1.accountId']);
    // The tenant's own id is the scope of the budget, not an account.
    expect(await at(db.tenantId, 1)).toEqual(['not_found limits.1.accountId']);
    expect(await amounts(db, ids)).toEqual([null, null, null]);
  });

  it('A2-20: a limit for a foreign account', async () => {
    expect(attackCase('A2-20').title).toBe('A limit for a foreign account');
    const [t1, t2] = [await world(60_000, 1), await world(60_000, 1)];
    const [a1, b1] = [t1.ids[0] as string, t2.ids[0] as string];
    await setLimits(t1.db, { [a1]: 30_000 });
    await setLimits(t2.db, { [b1]: 20_000 });
    expect(await refusal(setLimits(t1.db, { [a1]: 30_000, [b1]: 30_000 }))).toEqual([
      'not_found limits.1.accountId',
    ]);
    expect(await amounts(t1.db, [a1, b1])).toEqual([30_000, null, 60_000]);
    expect(await amounts(t2.db, [b1])).toEqual([20_000, 60_000]);
  });

  it('does not count a closed account, which cannot spend any more', async () => {
    const { db, ids } = await world(1_000, 2);
    const [a, b] = ids as [string, string];
    await setLimits(db, { [a]: 500, [b]: 500 });
    await closeAccount(db, b);
    await setLimits(db, { [a]: 1_000 });
    expect(await amounts(db, ids)).toEqual([1_000, 500, 1_000]);
  });

  it('without a budget in force allows 0 and nothing over it', async () => {
    const db = await tenant();
    const a = await putAccount(db);
    expect(await refusal(setLimits(db, { [a]: 1 }))).toEqual(OVER);
    expect(await amounts(db, [a])).toEqual([null, null]);
    await setLimits(db, { [a]: 0 });
    expect(await amounts(db, [a])).toEqual([0, null]);
  });

  it('refuses a currency without a rate, whoever has it, and never reads it as free', async () => {
    const { db, ids } = await world(1_000, 1);
    const a = ids[0] as string;
    const yen = await putAccount(db, { currency: 'JPY' });
    expect(await refusal(setLimits(db, { [yen]: 1 }))).toEqual(['no_rate limits']);
    expect(await setLimits(db, { [yen]: 0, [a]: 1_000 })).toHaveLength(2);
    expect(await amounts(db, [a, yen])).toEqual([1_000, 0, 1_000]);
  });

  it('A3-25: two people split the budget at once', async () => {
    expect(attackCase('A3-25').title).toBe('Two people split the budget at once');
    const { db, ids } = await world(60_000, 2);
    const [a1, a2] = ids as [string, string];
    await setLimits(db, { [a1]: 30_000, [a2]: 20_000 });
    const answers = await Promise.all([
      refusal(setLimits(db, { [a1]: 40_000 })),
      refusal(setLimits(db, { [a2]: 30_000 })),
    ]);
    expect(answers.flat()).toEqual(OVER);
    const [one, two] = (await amounts(db, ids)) as [number, number];
    expect(one + two).toBe(60_000);
    expect(await refusal(setLimits(db, { [a1]: 30_001, [a2]: 30_000 }))).toEqual(OVER);
    expect(await amounts(db, ids)).toEqual([one, two, 60_000]);
  });
});

describe('rescaleLimits', () => {
  it('keeps the shares, rounded down, and who set them', async () => {
    const { db, ids } = await world(1_000, 3);
    const [a, b, c] = ids as [string, string, string];
    await setLimits(db, { [a]: 500, [b]: 333, [c]: 0 });
    // 500 x 0.501 = 250.5 and 333 x 0.501 = 166.8.
    expect(await rescale(db, 501)).toEqual([
      { accountId: a, beforeMinor: 500, amountMinor: 250 },
      { accountId: b, beforeMinor: 333, amountMinor: 166 },
    ]);
    expect(await amounts(db, ids)).toEqual([250, 166, 0, 501]);
    expect((await rowOf(db, a)).setBy).toBe('staff');
    // The same total again: nothing.
    expect(await rescale(db, 501)).toEqual([]);
  });

  it('comes back to the shares that were set, however small the total was and however often it changed', async () => {
    const { db, ids } = await world(1_000, 3);
    await setLimits(db, Object.fromEntries(ids.map((id, at) => [id, [600, 390, 7][at] as number])));
    for (const [total, expected] of [
      // One unit is no share of anybody.
      [1, [0, 0, 0]],
      [1_000, [600, 390, 7]],
      [3, [1, 1, 0]],
      [500, [300, 195, 3]],
      [2_000, [1_200, 780, 14]],
    ] as const) {
      await rescale(db, total);
      expect(await amounts(db, ids)).toEqual([...expected, total]);
    }
    await inTx(db, async (tx) => {
      const rates = await locked(tx);
      const next = seeded(7);
      for (let n = 0; n < 60; n += 1) {
        await rescaleLimits(tx, { toMinor: 1 + next(3_000), now: NOW, rates });
      }
      await rescaleLimits(tx, { toMinor: 1_000, now: NOW, rates });
    });
    expect(await amounts(db, ids)).toEqual([600, 390, 7, 1_000]);
  });

  it('starts from the new shares after a limit was set, also of the accounts not named', async () => {
    const { db, ids } = await world(1_000, 2);
    const [a, b] = ids as [string, string];
    await setLimits(db, { [a]: 600, [b]: 400 });
    await rescale(db, 500);
    await inTx(db, (tx) => putBudget(tx, 500));
    await setLimits(db, { [a]: 100 });
    await rescale(db, 1_000);
    expect(await amounts(db, ids)).toEqual([200, 400, 1_000]);
  });

  it('gives all to the account that is left, which keeps it beside a new one', async () => {
    const { db, ids } = await world(1_000, 1);
    const yen = await putAccount(db, { currency: 'JPY' });
    const rates = { USD: '1', JPY: '0.0067' };
    await inTx(db, async (tx) => {
      await locked(tx);
      const limits = [
        { accountId: ids[0] as string, amountMinor: 700 },
        { accountId: yen, amountMinor: 400 },
      ];
      return setAccountLimits(tx, { limits, setBy: 'staff', now: NOW, rates });
    });
    await closeAccount(db, ids[0] as string);
    // 1 cent is 1.49 yen; 10 dollars are 1,492.5.
    await rescale(db, 1, NOW, rates);
    expect(await amounts(db, [yen])).toEqual([1, 1]);
    const second = await putAccount(db);
    await rescale(db, 1_000, NOW, rates);
    expect(await amounts(db, [yen, second])).toEqual([1_492, null, 1_000]);
  });

  it('raises no limit when the total falls and a rate is not known', async () => {
    const { db, ids } = await world(1_000, 1);
    const euro = await putAccount(db, { currency: 'EUR' });
    const set = (rate: string | null) => ({ USD: '1', EUR: rate });
    await inTx(db, async (tx) => {
      await locked(tx);
      const limits = [ids[0] as string, euro].map((accountId) => ({ accountId, amountMinor: 500 }));
      return setAccountLimits(tx, { limits, setBy: 'staff', now: NOW, rates: set('1') });
    });
    // At 3 dollars a euro 450 and 450 cost 1,800: a half of it is what fits.
    await rescale(db, 900, NOW, set('3'));
    expect(await amounts(db, [...ids, euro])).toEqual([225, 225, 900]);
    // Their shares of 800 are 400 and 400, and nobody knows what the euros cost.
    await rescale(db, 800, NOW, set(null));
    expect(await amounts(db, [...ids, euro])).toEqual([225, 225, 800]);
    // 450 and 450 would cost 1,125 at 1.5: 0.8 of it is what fits.
    await rescale(db, 900, NOW, set('1.5'));
    expect(await amounts(db, [...ids, euro])).toEqual([360, 360, 900]);
  });

  it('writes nothing for 0, so that the old shares come back', async () => {
    const { db, ids } = await world(1_000, 2);
    await setLimits(db, { [ids[0] as string]: 600, [ids[1] as string]: 400 });
    expect(await rescale(db, 0)).toEqual([]);
    expect(await amounts(db, ids)).toEqual([600, 400, 1_000]);
    await rescale(db, 500);
    expect(await amounts(db, ids)).toEqual([300, 200, 500]);
    await expect(rescale(db, -1)).rejects.toThrow(RangeError);
  });

  it('gives an only account all, in its currency, and several nothing before a first split', async () => {
    const { db, ids } = await world(1_000, 1);
    const yen = await putAccount(db, { currency: 'JPY' });
    const rates = { USD: '1', JPY: '0.0067' };
    for (const accountId of [...ids, yen]) {
      await inTx(db, (tx) => openLimit(tx, { accountId, setBy: 'planner', now: NOW }));
    }
    expect(await rescale(db, 1_000, NOW, rates)).toEqual([]);
    expect(await amounts(db, [...ids, yen])).toEqual([0, 0, null]);
    await closeAccount(db, ids[0] as string);
    // 10 dollars / 0.0067 = 1,492.5 yen.
    await rescale(db, 1_000, NOW, rates);
    expect(await amounts(db, [...ids, yen])).toEqual([0, 1_492, 1_000]);
    // A second account has 0 until somebody splits.
    const second = await putAccount(db);
    await inTx(db, (tx) => openLimit(tx, { accountId: second, setBy: 'planner', now: NOW }));
    await rescale(db, 2_000, NOW, rates);
    expect(await amounts(db, [yen, second])).toEqual([2_984, 0, 2_000]);
    // It keeps a limit it has.
    await inTx(db, (tx) => openLimit(tx, { accountId: yen, setBy: 'planner', now: NOW }));
    expect(await amounts(db, [yen])).toEqual([2_984, 2_000]);
  });

  it('gives all to an only account that came after the others were closed, with the same total', async () => {
    const { db, ids } = await world(1_000, 1);
    const [first] = ids as [string];
    await setLimits(db, { [first]: 1_000 });
    await closeAccount(db, first);
    const next = await putAccount(db);
    await inTx(db, (tx) => openLimit(tx, { accountId: next, setBy: 'planner', now: NOW }));
    expect(await rescale(db, 1_000)).toEqual([
      { accountId: next, beforeMinor: 0, amountMinor: 1_000 },
    ]);
    // Once: what somebody sets after it stands.
    expect(await rescale(db, 1_000)).toEqual([]);
    await setLimits(db, { [next]: 400 });
    expect(await rescale(db, 1_000)).toEqual([]);
    expect(await amounts(db, [next])).toEqual([400, 1_000]);
  });

  it('gives a foreign account no row', async () => {
    const [mine, theirs] = [await world(1_000, 0), await world(1_000, 1)];
    const accountId = theirs.ids[0] as string;
    expect(
      await refusal(inTx(mine.db, (tx) => openLimit(tx, { accountId, setBy: 'staff', now: NOW }))),
    ).toEqual(['not_found accountId']);
    expect(await amounts(mine.db, [accountId])).toEqual([null, null]);
  });

  it('raises nothing on a currency without a rate, and lowers it all the same', async () => {
    const { db, ids } = await world(1_000, 1);
    const yen = await putAccount(db, { currency: 'JPY' });
    const rates = { USD: '1', JPY: '0.01' };
    await inTx(db, (tx) => putBudget(tx, 1_000));
    await inTx(db, async (tx) => {
      await locked(tx);
      const limits = [
        { accountId: ids[0] as string, amountMinor: 500 },
        { accountId: yen, amountMinor: 500 },
      ];
      return setAccountLimits(tx, { limits, setBy: 'staff', now: NOW, rates });
    });
    const unknown = { USD: '1', JPY: null };
    expect(await rescale(db, 2_000, NOW, unknown)).toEqual([]);
    expect(await amounts(db, [...ids, yen])).toEqual([500, 500, 1_000]);
    await rescale(db, 500, NOW, unknown);
    expect(await amounts(db, [...ids, yen])).toEqual([250, 250, 500]);
    await rescale(db, 1_000, NOW, rates);
    expect(await amounts(db, [...ids, yen])).toEqual([500, 500, 1_000]);
  });

  it('makes all smaller when a rate has risen since the split', async () => {
    const { db, ids } = await world(1_000, 1);
    const euro = await putAccount(db, { currency: 'EUR' });
    await inTx(db, async (tx) => {
      await locked(tx);
      const limits = [
        { accountId: ids[0] as string, amountMinor: 500 },
        { accountId: euro, amountMinor: 500 },
      ];
      return setAccountLimits(tx, {
        limits,
        setBy: 'staff',
        now: NOW,
        rates: { USD: '1', EUR: '1' },
      });
    });
    await rescale(db, 2_000, NOW, { USD: '1', EUR: '1.5' });
    const [usd, eur] = (await amounts(db, [...ids, euro])) as [number, number];
    // 1,000 and 1,000 would be 2,500: each becomes 0.8 of it.
    expect([usd, eur]).toEqual([800, 800]);
  });

  it('refuses rates to another currency, and does nothing without a budget', async () => {
    const { db } = await world(1_000, 1);
    await expect(rescale(db, 1, NOW, { EUR: '1' })).rejects.toThrow('not to USD');
    const none = await tenant();
    await putAccount(none);
    expect(await rescale(none, 1_000)).toEqual([]);
  });
});

// 100 in a transaction, so that each stays far from the time limits of a test and of a transaction.
describe('1,000 generated splits', () => {
  const CODES = ['USD', 'EUR', 'JPY', 'KWD'] as const;
  const DIGITS = { USD: 2, EUR: 2, JPY: 0, KWD: 3 } as const;
  /** The sum in thousandths of the budget's unit x 10^6, by another way than the code: no rounding. */
  const costs = (parts: { minor: number; code: (typeof CODES)[number] }[], rates: Rates) =>
    parts.map(({ minor, code }) => {
      const [whole, fraction = ''] = (rates[code] as string).split('.');
      const rate = BigInt(whole as string) * 1_000_000n + BigInt(fraction.padEnd(6, '0'));
      // Budget in US cents.
      const top = BigInt(minor) * rate * 100n;
      const bottom = 1_000_000n * 10n ** BigInt(DIGITS[code]);
      return Number(top % bottom === 0n ? top / bottom : top / bottom + 1n);
    });
  const total = (list: number[]) => list.reduce((sum, one) => sum + one, 0);

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
    'never pass the budget by one minor unit, seed %i',
    async (seed) => {
      const next = seeded(seed);
      const db = await tenant();
      const ids: string[] = [];
      for (const currency of CODES) ids.push(await putAccount(db, { currency }));
      const seen = { accepted: 0, refused: 0 };
      await inTx(db, async (tx) => {
        await lockSettings(tx);
        const read = async () => {
          const rows = await tx.query<{ scope: string; minor: string }>(
            `select scope_id as scope, amount_minor::text as minor from tenant.ads_limits
            where tenant_id = $1::uuid`,
            [tx.tenantId],
          );
          return CODES.map((code, at) => ({
            code,
            minor: Number(rows.find((r) => r.scope === ids[at])?.minor ?? 0),
          }));
        };
        for (let n = 0; n < 100; n += 1) {
          const rate = (max: number) =>
            `${next(max)}.${String(1 + next(999_998)).padStart(6, '0')}`;
          const rates: Rates = {
            USD: '1',
            EUR: rate(3),
            JPY: `0.0${10_000 + next(9_999)}`,
            KWD: rate(5),
          };
          const wanted = CODES.map((code) => ({ code, minor: next(20_000) }));
          const cost = total(costs(wanted, rates));
          // At the limit, one over it, or anywhere.
          const budget = cost - 1 + next(3) + (next(4) === 0 ? next(5_000) : 0);
          await putBudget(tx, Math.max(0, budget));
          const before = await read();
          const limits = wanted.map(({ minor }, at) => ({
            accountId: ids[at] as string,
            amountMinor: minor,
          }));
          const answer = await setAccountLimits(tx, {
            limits,
            setBy: 'staff',
            now: NOW,
            rates,
          }).catch((error: ValidationError) => error);
          if (cost > budget) {
            expect(answer).toBeInstanceOf(ValidationError);
            expect(await read()).toEqual(before);
            seen.refused += 1;
            continue;
          }
          seen.accepted += 1;
          expect(answer).toHaveLength(4);
          expect(await read()).toEqual(wanted);
          const toMinor = 1 + next(2 * budget);
          await rescaleLimits(tx, { toMinor, now: NOW, rates });
          const after = await read();
          expect(total(costs(after, rates))).toBeLessThanOrEqual(toMinor);
          for (const [at, { minor }] of after.entries()) {
            const share = ((wanted[at]?.minor as number) * toMinor) / budget;
            expect(minor).toBeLessThanOrEqual(share);
            // At most a few units below it, for the rounding of four conversions.
            expect(minor).toBeGreaterThan(share - 1 - (4 * share) / toMinor - share / 1_000);
          }
          // Back at the total they were set from, they are what was set.
          if (budget > 0) {
            await rescaleLimits(tx, { toMinor: budget, now: NOW, rates });
            expect(await read()).toEqual(wanted);
          }
        }
      });
      expect(seen.accepted).toBeGreaterThan(40);
      expect(seen.refused).toBeGreaterThan(10);
    },
  );
});

describe('the highest limit of a month', () => {
  it.each([
    ['the month of the last change', { peakMonth: '2027-02', peakMinor: 900 }, 900],
    ['a month without a change', { peakMonth: '2027-01', peakMinor: 900 }, 100],
    ['a limit never changed', { peakMonth: null, peakMinor: null }, 100],
  ])('is right for %s', (_what, columns, peak) => {
    expect(peakOf({ amountMinor: 100, ...columns }, '2027-02')).toBe(peak);
  });

  it('A8-7: it stays when the limit is lowered', async () => {
    expect(attackCase('A8-7').title).toBe('The highest limit of a month after it was lowered');
    const { db, ids } = await world(50_000, 1);
    const a1 = ids[0] as string;
    await setLimits(db, { [a1]: 50_000 }, { now: '2027-01-05T12:00:00Z' });
    expect((await rowOf(db, a1)).peakMonth).toBe('2027-01');
    expect(peakOf(await rowOf(db, a1), '2027-02')).toBe(50_000);
    for (const [day, amount] of [
      ['10', 10_000],
      ['11', 5_000],
      ['12', 20_000],
    ] as const) {
      await setLimits(db, { [a1]: amount }, { now: `2027-02-${day}T12:00:00Z` });
      expect(peakOf(await rowOf(db, a1), '2027-02')).toBe(50_000);
    }
    expect(peakOf(await rowOf(db, a1), '2027-03')).toBe(20_000);
  });

  it('rises with the limit, also by a rescale', async () => {
    const { db, ids } = await world(1_000, 1);
    const a = ids[0] as string;
    await setLimits(db, { [a]: 300 }, { now: '2027-01-05T12:00:00Z' });
    await rescale(db, 700);
    expect(await rowOf(db, a)).toMatchObject({ amountMinor: 700, peakMinor: 700 });
    await rescale(db, 200);
    expect(await rowOf(db, a)).toMatchObject({
      amountMinor: 200,
      peakMonth: '2027-02',
      peakMinor: 700,
    });
  });

  it('is of the month in the zone of each account', async () => {
    const db = await tenant();
    await inTx(db, (tx) => putBudget(tx, 1_000));
    const east = await putAccount(db, { timeZone: 'Pacific/Kiritimati' });
    const west = await putAccount(db, { timeZone: 'Pacific/Pago_Pago' });
    await setLimits(db, { [east]: 500, [west]: 500 }, { now: '2027-01-20T12:00:00Z' });
    // 1 March 02:00 in the east, 28 February 01:00 in the west.
    await setLimits(db, { [east]: 100, [west]: 100 }, { now: '2027-02-28T12:00:00Z' });
    await setLimits(db, { [east]: 200, [west]: 200 }, { now: '2027-03-01T12:00:00Z' });
    const [e, w] = [await rowOf(db, east), await rowOf(db, west)];
    expect(e).toMatchObject({ peakMonth: '2027-03', peakMinor: 500 });
    // March began with 100 in the west and was then raised.
    expect(w).toMatchObject({ peakMonth: '2027-03', peakMinor: 200 });
  });
});

describe('the share of lead finding', () => {
  const split = async () => {
    const { db, ids } = await world(1_000, 2);
    const [a, b] = ids as [string, string];
    await setLimits(db, { [a]: 600, [b]: 400 });
    return { db, ids, a, b };
  };
  const changed = async (db: TenantDb, minor: number) => {
    claimed = minor;
    await budgetShareChanged(db);
  };

  it('is not there to split', async () => {
    withShare(300);
    const { db, ids } = await world(1_000, 2);
    const [a, b] = ids as [string, string];
    expect(await refusal(setLimits(db, { [a]: 400, [b]: 301 }))).toEqual(OVER);
    await setLimits(db, { [a]: 400, [b]: 300 });
    expect(await amounts(db, ids)).toEqual([400, 300, 700]);
  });

  it('moves the limits up and down, not at all when it is all, and back to the old shares', async () => {
    const { db, ids } = await split();
    withShare(0);
    for (const [minor, expected] of [
      [0, [600, 400, 1_000]],
      [500, [300, 200, 500]],
      [250, [450, 300, 750]],
      // Lead finding leaves one unit: it is nobody's, and no share is lost.
      [999, [0, 0, 1]],
      [250, [450, 300, 750]],
      [1_000, [450, 300, 750]],
      [5_000, [450, 300, 750]],
      [0, [600, 400, 1_000]],
    ] as const) {
      await changed(db, minor);
      expect(await amounts(db, ids)).toEqual(expected);
    }
  });

  it('comes out the same for two changes at once, and beside a split by hand', async () => {
    const { db, ids, a, b } = await split();
    withShare(500);
    await Promise.all([budgetShareChanged(db), budgetShareChanged(db)]);
    expect(await amounts(db, ids)).toEqual([300, 200, 500]);
    claimed = 600;
    const [, byHand, over] = await Promise.all([
      budgetShareChanged(db),
      refusal(setLimits(db, { [a]: 100, [b]: 300 })),
      refusal(setLimits(db, { [a]: 101, [b]: 300 })),
    ]);
    expect([byHand, over]).toEqual([[], OVER]);
    expect(await amounts(db, ids)).toEqual([100, 300, 400]);
  });

  it('writes one audit row, one event and the wake, also when no limit changes', async () => {
    const now = new Date().toISOString();
    setAdsClockForTests(now);
    const { db, a } = await split();
    const none = await tenant();
    withShare(500);
    for (const one of [db, none]) {
      await budgetShareChanged(one);
      const rows = await audits<{ limits: unknown[] }>(one, 'advertising.limits.rescale');
      expect(rows.map((r) => r.detail.limits.length)).toEqual([one === db ? 2 : 0]);
      expect(await dueRuns(one)).toEqual([['watch', now]]);
    }
    expect((await rowOf(db, a)).amountMinor).toBe(300);
  });

  it('A8-19: the part of lead finding split away', async () => {
    expect(attackCase('A8-19').title).toBe('The part of lead finding split away');
    const { db, ids } = await world(60_000, 2);
    const [a1, a2] = ids as [string, string];
    await setLimits(db, { [a1]: 20_000, [a2]: 20_000 });
    withShare(18_000);
    for (const second of [30_000, 12_001]) {
      expect(await refusal(setLimits(db, { [a1]: 30_000, [a2]: second }))).toEqual(OVER);
      expect(await amounts(db, ids)).toEqual([20_000, 20_000, 60_000]);
    }
    await setLimits(db, { [a1]: 30_000, [a2]: 12_000 });
    expect(await amounts(db, ids)).toEqual([30_000, 12_000, 42_000]);
    expect(30_000 + 12_000 + claimed).toBe(60_000);
  });
});

describe("the tenant's lock", () => {
  it('is one row for twenty first callers, one after the other', async () => {
    const db = await tenant();
    let inside = 0;
    const answers = await Promise.all(
      Array.from({ length: 20 }, () =>
        inTx(db, async (tx) => {
          const settings = await lockSettings(tx);
          inside += 1;
          await tx.query('select pg_sleep(0.005)');
          const alone = inside === 1;
          inside -= 1;
          return { alone, settings };
        }),
      ),
    );
    expect(answers.every((one) => one.alone)).toBe(true);
    expect(answers[0]?.settings).toEqual({
      state: 'off',
      mode: 'automatic',
      onlyPlatform: null,
      termsVersion: null,
      countryFeesAt: null,
      percentOnAllAt: null,
      wanted: null,
      ceiling: null,
    });
    const rows = await db.read((tx) =>
      tx.query('select 1 from tenant.ads_settings where tenant_id = $1::uuid', [tx.tenantId]),
    );
    expect(rows).toHaveLength(1);
  });

  it('answers since when the country fees and our percentage on them are accepted', async () => {
    const db = await tenant();
    const accepted = '2027-02-01T09:30:00.123Z';
    const later = '2027-02-05T00:00:00.000Z';
    await inTx(db, async (tx) => {
      await lockSettings(tx);
      await tx.query(
        `update tenant.ads_settings
            set terms_version = '2.1500', terms_by = $2::uuid, terms_at = $3::timestamptz,
                country_fees_at = $4::timestamptz
          where tenant_id = $1::uuid`,
        [tx.tenantId, newId(), later, accepted],
      );
      expect(await lockSettings(tx)).toMatchObject({
        termsVersion: '2.1500',
        countryFeesAt: accepted,
        percentOnAllAt: null,
      });
      await tx.query(
        'update tenant.ads_settings set percent_on_all_at = $2::timestamptz where tenant_id = $1::uuid',
        [tx.tenantId, later],
      );
      expect(await lockSettings(tx)).toMatchObject({
        countryFeesAt: accepted,
        percentOnAllAt: later,
      });
    });
  });
});
