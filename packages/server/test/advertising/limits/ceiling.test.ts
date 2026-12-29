// @vitest-environment node
// Q41.1134: the ceiling of a tenant, its own or 5,000 US dollars, rounded down; without a rate 0.
import { type Actor, ForbiddenError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setAdsClockForTests } from '../../../src/advertising/core/clock.ts';
import { ceilingOf, setCeiling } from '../../../src/advertising/limits/ceiling.ts';
import type { Rates } from '../../../src/advertising/limits/money.ts';
import {
  amounts,
  audits,
  dueRuns,
  ecb,
  inTx,
  NOBODY,
  purgeAll,
  refusal,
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

afterEach(() => setAdsClockForTests(null));
afterAll(purgeAll);

const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'test' };
const of = (db: TenantDb, currency: string, rates: Rates = {}) =>
  inTx(db, (tx) => ceilingOf(tx, { currency, rates }));

describe('ceilingOf', () => {
  it.each<[string, Rates, number]>([
    ['USD', {}, 500_000],
    // 5,000 x 0.925925925926 = 4,629.62963
    ['EUR', { USD: '0.925925925926' }, 462_962],
    // 5,000 x 149.77777 = 748,888.85
    ['JPY', { USD: '149.77777' }, 748_888],
    // 5,000 x 0.30711 = 1,535.55
    ['KWD', { USD: '0.30711' }, 1_535_550],
    ['EUR', { USD: null, EUR: '1' }, 0],
    ['EUR', {}, 0],
  ])('every tenant has 5,000 dollars, in %s at %o', async (currency, rates, minor) => {
    // Without a row of settings too.
    expect(await of(await tenant(), currency, rates)).toBe(minor);
  });

  it("is the tenant's own when staff set one, converted from its currency", async () => {
    const db = await tenant();
    await setCeiling(db, STAFF, { amountMinor: 1_000_001, currency: 'JPY' });
    expect(await of(db, 'JPY')).toBe(1_000_001);
    // 1,000,001 x 0.0067 = 6,700.0067
    expect(await of(db, 'USD', { JPY: '0.0067' })).toBe(670_000);
    // The dollar has nothing to do with it.
    expect(await of(db, 'EUR', { USD: '1', JPY: null })).toBe(0);
    await setCeiling(db, STAFF, { amountMinor: 0, currency: 'USD' });
    expect(await of(db, 'USD')).toBe(0);
    await setCeiling(db, STAFF, { amountMinor: null, currency: 'USD' });
    expect(await of(db, 'USD')).toBe(500_000);
  });
});

describe('setCeiling', () => {
  it('is for staff alone and refuses what is no amount', async () => {
    const db = await tenant();
    const user = { ...NOBODY, userId: newId() };
    for (const actor of [NOBODY, user]) {
      const attempt = setCeiling(db, actor, { amountMinor: 1, currency: 'USD' });
      await expect(attempt).rejects.toBeInstanceOf(ForbiddenError);
    }
    const bad = (amountMinor: number, currency: string) =>
      refusal(setCeiling(db, STAFF, { amountMinor, currency }));
    expect(await bad(-1, 'USD')).toEqual(['invalid_value amountMinor']);
    expect(await bad(0.5, 'usd')).toEqual(['invalid_value amountMinor', 'invalid_value currency']);
    expect(await bad(1, 'XXX')).toEqual(['invalid_value currency']);
    expect(await of(db, 'USD')).toBe(500_000);
  });

  it('leaves the limits, counts at the next split, is audited and wakes the watchdog', async () => {
    const now = new Date().toISOString();
    setAdsClockForTests(now);
    const { db, ids } = await world(60_000, 1);
    const a = ids[0] as string;
    await setLimits(db, { [a]: 60_000 });
    await setCeiling(db, STAFF, { amountMinor: 30_000, currency: 'USD' });
    expect(await amounts(db, ids)).toEqual([60_000, 60_000]);
    expect(await audits(db, 'advertising.ceiling.set')).toEqual([
      {
        staff: STAFF.staffId,
        detail: { before: null, after: { amountMinor: 30_000, currency: 'USD' } },
      },
    ]);
    expect(await dueRuns(db)).toEqual([['watch', now]]);
    expect(await refusal(setLimits(db, { [a]: 30_001 }))).toEqual(['over_budget limits']);
    expect(await setLimits(db, { [a]: 30_000 })).toHaveLength(1);
  });

  it('counts in the budget currency with the frozen rate of its own currency', async () => {
    const { db, ids } = await world(60_000, 1);
    await setCeiling(db, STAFF, { amountMinor: 10_000, currency: 'EUR' });
    const a = ids[0] as string;
    expect(await refusal(setLimits(db, { [a]: 1 }))).toEqual(['over_budget limits']);
    const rows = ecb('2027-02-09', { USD: '1.08' });
    expect(await refusal(setLimits(db, { [a]: 10_801 }, { rows }))).toEqual(['over_budget limits']);
    expect(await setLimits(db, { [a]: 10_800 }, { rows })).toHaveLength(1);
  });
});
