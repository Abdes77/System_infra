// Computing a month's service credits (T11CS03, docs/design/part-11.md 2.25 and 4.3) against the
// Stripe stand-in: the bands and their edges, rounding and the cap, currencies, which invoices
// count, the failures, rows kept on a recompute, where the figure comes from, and paging. Months
// of this file: 2021.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeConnections,
  createTestTenant,
  newTenantId,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import type { StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type CreditsDeps,
  CreditsError,
  computeCredits,
  creditFor,
  creditPctFor,
  invoiceFee,
  listCreditRows,
  readCreditMonth,
  readCreditRow,
  setManualUptime,
  tenantCustomers,
  uptimeSource,
  validateBands,
  waiveCredit,
  writeSchedule,
} from '../../src/credits/index.ts';
import {
  asMigrator,
  clearMonths,
  creditsLock,
  DEFAULT_BANDS,
  endOf,
  failingSource,
  fixedSource,
  newCustomer,
  plant,
  SLOW,
  type StripeMock,
  standIn,
  startOf,
  tenantWithCustomer,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

let mock: StripeMock;
let stripe: StripeClient;

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
});
afterAll(async () => {
  await mock.close();
});

/** A fresh tenant id and stand-in customer (no tenant rows: compute needs only the map). */
async function customerFor(): Promise<[string, string]> {
  return [newTenantId(), await newCustomer(stripe)];
}

const deps = (customers: [string, string][], extra: CreditsDeps = {}): CreditsDeps => ({
  stripe,
  customers: new Map(customers),
  source: null,
  ...extra,
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CreditsError);
    return (error as CreditsError).code;
  }
  throw new Error('expected a CreditsError');
}

describe('the schedule as numbers', () => {
  it('takes the largest credit of the bands above the availability, integers only', () => {
    const table: [number | string, number][] = [
      [99.9, 0],
      ['99.9000', 0],
      [99.8999, 10],
      [99.0, 10],
      [98.99, 25],
      [95.0, 25],
      [94.99, 50],
      [0, 50],
      [100, 0],
    ];
    for (const [availability, pct] of table) {
      expect(creditPctFor(availability, DEFAULT_BANDS), String(availability)).toBe(pct);
    }
    expect(creditFor(10_000, 10)).toBe(1_000);
    expect(creditFor(1_999, 25)).toBe(499);
    expect(creditFor(1, 10)).toBe(0);
    expect(creditFor(0, 50)).toBe(0);
    expect(creditFor(10_000, 100)).toBe(10_000);
    expect(creditFor(Number.MAX_SAFE_INTEGER, 100)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => creditFor(1.5, 10)).toThrow(RangeError);
    expect(() => creditFor(-1, 10)).toThrow(RangeError);
    expect(() => creditFor(100, 101)).toThrow(RangeError);
  });

  it('validates bands', () => {
    expect(validateBands(DEFAULT_BANDS)).toEqual([]);
    expect(validateBands([])).toEqual([{ code: 'count' }]);
    expect(
      validateBands(Array.from({ length: 11 }, (_, i) => ({ belowPct: 99 - i, creditPct: i + 1 }))),
    ).toEqual([{ code: 'count' }]);
    expect(validateBands([{ belowPct: 0, creditPct: 10 }])).toEqual([
      { code: 'out_of_range', index: 0 },
    ]);
    expect(validateBands([{ belowPct: 100.0001, creditPct: 10 }])[0]?.code).toBe('out_of_range');
    expect(validateBands([{ belowPct: 99.12345, creditPct: 10 }])[0]?.code).toBe('out_of_range');
    expect(validateBands([{ belowPct: 99, creditPct: 0 }])[0]?.code).toBe('out_of_range');
    expect(validateBands([{ belowPct: 99, creditPct: 10.5 }])[0]?.code).toBe('out_of_range');
    expect(validateBands([{ belowPct: 99.1234, creditPct: 100 }])).toEqual([]);
    expect(
      validateBands([
        { belowPct: 99, creditPct: 10 },
        { belowPct: 99.0, creditPct: 20 },
      ]),
    ).toEqual([{ code: 'duplicate_band', index: 1 }]);
    expect(
      validateBands([
        { belowPct: 95, creditPct: 10 },
        { belowPct: 99, creditPct: 25 },
      ]),
    ).toEqual([{ code: 'credit_not_ascending', index: 0 }]);
    expect(
      validateBands([
        { belowPct: 99, creditPct: 25 },
        { belowPct: 95, creditPct: 25 },
      ]),
    ).toEqual([{ code: 'credit_not_ascending', index: 1 }]);
  });

  it('works out the fee of an invoice without tax', () => {
    expect(invoiceFee({ total_excluding_tax: 1000, total: 1250 })).toBe(1000);
    expect(
      invoiceFee({ total_excluding_tax: null, total: 1250, total_taxes: [{ amount: 250 }] }),
    ).toBe(1000);
    expect(invoiceFee({ total_excluding_tax: null, total: 1250, total_taxes: [] })).toBe(1250);
    expect(invoiceFee({ total_excluding_tax: null, total: 1250 })).toBeNull();
    expect(invoiceFee({ total_excluding_tax: null, total: null })).toBeNull();
  });
});

describe('computeCredits', () => {
  it(
    'gives each band edge of the table (fee 10000)',
    async () => {
      const cases: [string, number, number, string][] = [
        ['2021-01', 99.9, 0, 'none'],
        ['2021-02', 99.8999, 10, 'computed'],
        ['2021-03', 99.0, 10, 'computed'],
        ['2021-04', 98.99, 25, 'computed'],
        ['2021-05', 95.0, 25, 'computed'],
        ['2021-06', 94.99, 50, 'computed'],
        ['2021-07', 0, 50, 'computed'],
      ];
      await clearMonths(...cases.map((c) => c[0]));
      const [tenant, customer] = await customerFor();
      for (const [month] of cases)
        await plant(mock, { customer, amount_excluding_tax: 10_000, month });
      const source = fixedSource(Object.fromEntries(cases.map((c) => [c[0], c[1]])));
      await creditsLock(async () => {
        for (const [month, availability, pct, state] of cases) {
          const page = await computeCredits(month, {}, deps([[tenant, customer]], { source }));
          expect(page).toMatchObject({ failed: [], done: true, next: null });
          expect(page.month.availabilityPct).toBe(availability);
          expect(page.month.source).toBe('betterstack');
          expect(page.month.computedAt).not.toBeNull();
          const row = await readCreditRow(tenant, month);
          expect(row, month).toMatchObject({
            feeMinor: 10_000,
            currency: 'eur',
            creditPct: pct,
            creditMinor: (10_000 * pct) / 100,
            state,
            name: '',
            reason: null,
          });
        }
      });
    },
    SLOW,
  );

  it(
    'rounds down, caps at the fee, keeps minor units of each currency and totals by currency',
    async () => {
      const month = '2021-08';
      await clearMonths(month, '2021-09', '2021-10');
      const [a, ca] = await customerFor();
      const [b, cb] = await customerFor();
      const [c, cc] = await customerFor();
      await plant(mock, { customer: ca, amount_excluding_tax: 1_999, month });
      await plant(mock, { customer: cb, amount_excluding_tax: 10_000, month, currency: 'jpy' });
      const [d, cd] = await customerFor();
      await plant(mock, { customer: cd, amount_excluding_tax: 1, month: '2021-09' });
      const [e, ce] = await customerFor();
      await plant(mock, { customer: ce, amount_excluding_tax: 10_000, month: '2021-10' });
      const source = fixedSource({ [month]: 98, '2021-09': 99.5, '2021-10': 0 });
      await creditsLock(async () => {
        const page = await computeCredits(
          month,
          {},
          deps(
            [
              [a, ca],
              [b, cb],
              [c, cc],
            ],
            { source },
          ),
        );
        expect(page.failed).toEqual([]);
        expect(await readCreditRow(a, month)).toMatchObject({
          feeMinor: 1_999,
          creditPct: 25,
          creditMinor: 499,
          state: 'computed',
        });
        expect(await readCreditRow(b, month)).toMatchObject({
          feeMinor: 10_000,
          currency: 'jpy',
          creditMinor: 2_500,
          state: 'computed',
        });
        // No paid invoice: fee 0, nothing to credit.
        expect(await readCreditRow(c, month)).toMatchObject({
          feeMinor: 0,
          creditMinor: 0,
          state: 'none',
        });
        expect(page.month.tenants).toBe(3);
        expect(page.month.totals).toEqual([
          { currency: 'eur', creditMinor: 499 },
          { currency: 'jpy', creditMinor: 2_500 },
        ]);

        await computeCredits('2021-09', {}, deps([[d, cd]], { source }));
        expect(await readCreditRow(d, '2021-09')).toMatchObject({
          feeMinor: 1,
          creditPct: 10,
          creditMinor: 0,
          state: 'none',
        });

        // A band of 100 % credits the whole fee and never more.
        await writeSchedule([{ belowPct: 100, creditPct: 100 }]);
        await computeCredits('2021-10', {}, deps([[e, ce]], { source }));
        expect(await readCreditRow(e, '2021-10')).toMatchObject({
          feeMinor: 10_000,
          creditPct: 100,
          creditMinor: 10_000,
          state: 'computed',
        });
      });
    },
    SLOW,
  );

  it(
    'counts paid invoices of the month without tax and leaves out the others',
    async () => {
      const month = '2021-11';
      await clearMonths(month);
      const [t, customer] = await customerFor();
      const p = (body: Record<string, unknown>) =>
        plant(mock, { customer, amount_excluding_tax: 0, ...body });
      await p({ amount_excluding_tax: 10_000, tax: 2_500, month }); // counts 10000
      await p({ amount_excluding_tax: 1_000, created: startOf(month) }); // first second: counts
      await p({ amount_excluding_tax: 5_000, month, status: 'open' });
      await p({ amount_excluding_tax: 6_000, month, status: 'uncollectible' });
      await p({ amount_excluding_tax: 7_000, month, status: 'void' });
      await p({ amount_excluding_tax: 3_000, created: endOf(month) }); // next month
      await p({ amount_excluding_tax: 4_000, created: startOf(month) - 1 }); // month before
      // Without `total_excluding_tax`: the total minus the tax.
      const bare = await p({ amount_excluding_tax: 800, tax: 200, month });
      const invoice = mock.state.invoices.get(bare.id) as Record<string, unknown>;
      invoice.total_excluding_tax = null;
      await creditsLock(async () => {
        const page = await computeCredits(
          month,
          {},
          deps([[t, customer]], { source: fixedSource({ [month]: 98 }) }),
        );
        expect(page.failed).toEqual([]);
        expect(await readCreditRow(t, month)).toMatchObject({
          feeMinor: 11_800,
          creditMinor: 2_950,
          state: 'computed',
        });
      });
    },
    SLOW,
  );

  it(
    'fails fee_unknown and period_over_month, takes the largest currency, and writes no row without a customer',
    async () => {
      const month = '2021-12';
      await clearMonths(month);
      const [unknown, cu] = await customerFor();
      const odd = await plant(mock, { customer: cu, amount_excluding_tax: 500, month });
      Object.assign(mock.state.invoices.get(odd.id) as Record<string, unknown>, {
        total_excluding_tax: null,
        total: null,
      });
      const [yearly, cy] = await customerFor();
      await plant(mock, { customer: cy, amount_excluding_tax: 120_000, month, period_days: 365 });
      const [mixed, cm] = await customerFor();
      await plant(mock, { customer: cm, amount_excluding_tax: 10_000, month });
      await plant(mock, { customer: cm, amount_excluding_tax: 3_000, month, currency: 'usd' });
      const [missing] = await customerFor();
      const without = await createTestTenant();
      await creditsLock(async () => {
        const page = await computeCredits(
          month,
          {},
          deps(
            [
              [unknown, cu],
              [yearly, cy],
              [mixed, cm],
              [missing, 'cus_missing_here'],
            ],
            { source: fixedSource({ [month]: 98 }) },
          ),
        );
        expect(page.done).toBe(true);
        expect(new Map(page.failed.map((f) => [f.tenantId, f.code]))).toEqual(
          new Map([
            [unknown, 'fee_unknown'],
            [yearly, 'period_over_month'],
            [missing, 'resource_missing'],
          ]),
        );
        for (const f of page.failed) expect(Object.keys(f).sort()).toEqual(['code', 'tenantId']);
        expect(await readCreditRow(unknown, month)).toBeNull();
        expect(await readCreditRow(yearly, month)).toBeNull();
        expect(await readCreditRow(missing, month)).toBeNull();
        expect(await readCreditRow(mixed, month)).toMatchObject({
          feeMinor: 10_000,
          currency: 'eur',
          creditMinor: 2_500,
          reason: 'mixed_currency',
        });
        expect(await readCreditRow(without.tenantId, month)).toBeNull();
        expect(page.month.tenants).toBe(1);
      });
    },
    SLOW,
  );

  it(
    'finds the Stripe customer of each tenant like customerOfTenant, closed tenants too',
    async () => {
      const own = await tenantWithCustomer(stripe);
      const closed = await tenantWithCustomer(stripe, { status: 'closed' });
      const bySubscription = await tenantWithCustomer(stripe, { customer: null });
      const none = await tenantWithCustomer(stripe, { customer: null });
      const noOrganization = await createTestTenant();
      await withConn('migrator', 'platform', async (conn) => {
        for (const [customer, start] of [
          ['cus_older', '2021-01-01'],
          ['cus_newer', '2021-06-01'],
          [null, '2021-09-01'],
        ] as const) {
          await conn.query(
            `insert into auth.subscription (id, plan, reference_id, stripe_customer_id, period_start)
             values (gen_random_uuid(), 'standard', $1::uuid, $2, $3::timestamptz)`,
            [bySubscription.tenantId, customer, start],
          );
        }
      });
      const map = await tenantCustomers();
      expect(map.get(own.tenantId)).toBe(own.customer);
      expect(map.get(closed.tenantId)).toBe(closed.customer);
      expect(map.get(bySubscription.tenantId)).toBe('cus_newer');
      expect(map.has(none.tenantId)).toBe(false);
      expect(map.has(noOrganization.tenantId)).toBe(false);
      // The name of a row is the tenant's; '' once the tenant is gone.
      const month = '2021-12';
      await creditsLock(async () => {
        await computeCredits(
          month,
          {},
          deps([[own.tenantId, own.customer]], { source: fixedSource({ [month]: 98 }) }),
        );
      });
      expect((await readCreditRow(own.tenantId, month))?.name).toBe(`Test ${own.subdomain}`);
    },
    SLOW,
  );

  it(
    'keeps applied and waived rows on a recompute',
    async () => {
      const month = '2021-06';
      await clearMonths(month);
      const tenants = await Promise.all([customerFor(), customerFor(), customerFor()]);
      for (const [, customer] of tenants) {
        await plant(mock, { customer, amount_excluding_tax: 10_000, month });
      }
      const [[applied], [waived], [open]] = tenants as [
        [string, string],
        [string, string],
        [string, string],
      ];
      await creditsLock(async () => {
        await computeCredits(month, {}, deps(tenants, { source: fixedSource({ [month]: 98 }) }));
        await asMigrator(
          `update platform.service_credits set state = 'applied', stripe_txn_id = 'cbtxn_x',
                  applied_at = now() where tenant_id = $1::uuid and month = $2::date`,
          [applied, `${month}-01`],
        );
        expect((await waiveCredit(waived, month, 'goodwill')).state).toBe('waived');
        expect(await codeOf(waiveCredit(waived, month, 'again'))).toBe('not_waivable');
        expect(await codeOf(waiveCredit(open, '2021-05', 'x'))).toBe('not_found');
        // A new figure: every open row follows it, the others stay as they were.
        await computeCredits(month, {}, deps(tenants, { source: fixedSource({ [month]: 90 }) }));
        expect(await readCreditRow(applied, month)).toMatchObject({
          state: 'applied',
          creditPct: 25,
          creditMinor: 2_500,
        });
        expect(await readCreditRow(waived, month)).toMatchObject({
          state: 'waived',
          creditPct: 25,
          creditMinor: 2_500,
          reason: 'goodwill',
        });
        expect(await readCreditRow(open, month)).toMatchObject({
          state: 'computed',
          creditPct: 50,
          creditMinor: 5_000,
        });
      });
    },
    SLOW,
  );

  it(
    'refuses a bad month, a month not over, and a month without a figure',
    async () => {
      await clearMonths('2021-01', '2021-02');
      const d = deps([]);
      expect(await codeOf(computeCredits('2021-13', {}, d))).toBe('invalid_month');
      expect(
        await codeOf(
          computeCredits('2021-01', {}, { ...d, now: new Date('2021-01-31T23:59:59Z') }),
        ),
      ).toBe('month_not_over');
      await creditsLock(async () => {
        expect(await codeOf(computeCredits('2021-01', {}, d))).toBe('no_uptime');
        expect(await codeOf(computeCredits('2021-01', {}, { ...d, source: fixedSource({}) }))).toBe(
          'no_uptime',
        );
        expect(await codeOf(computeCredits('2021-02', {}, { ...d, source: failingSource }))).toBe(
          'uptime_failed',
        );
        // A stored figure is used when the source fails or has none.
        await computeCredits('2021-02', {}, { ...d, source: fixedSource({ '2021-02': 99.5 }) });
        const failed = await computeCredits('2021-02', {}, { ...d, source: failingSource });
        expect(failed.month).toMatchObject({ availabilityPct: 99.5, source: 'betterstack' });
        const empty = await computeCredits('2021-02', {}, { ...d, source: fixedSource({}) });
        expect(empty.month.availabilityPct).toBe(99.5);
        // A misconfigured environment counts as a failing source.
        const saved = process.env.UPTIME_SOURCE;
        process.env.UPTIME_SOURCE = 'nonsense';
        try {
          await clearMonths('2021-02');
          expect(await codeOf(computeCredits('2021-02', {}, { ...d, source: undefined }))).toBe(
            'uptime_failed',
          );
        } finally {
          if (saved === undefined) delete process.env.UPTIME_SOURCE;
          else process.env.UPTIME_SOURCE = saved;
        }
      });
    },
    SLOW,
  );

  it(
    'keeps a typed figure, and reads the file source',
    async () => {
      await clearMonths('2021-03', '2021-04');
      const [t, customer] = await customerFor();
      await plant(mock, { customer, amount_excluding_tax: 10_000, month: '2021-03' });
      await plant(mock, { customer, amount_excluding_tax: 10_000, month: '2021-04' });
      const dir = mkdtempSync(join(tmpdir(), 'credits-'));
      const file = join(dir, 'uptime.json');
      writeFileSync(file, JSON.stringify({ '2021-04': 99.5 }));
      await creditsLock(async () => {
        const typed = await setManualUptime('2021-03', 97, 'outage on the 3rd');
        expect(typed).toMatchObject({ availabilityPct: 97, source: 'manual', computedAt: null });
        const source = fixedSource({ '2021-03': 99.99 });
        const page = await computeCredits('2021-03', {}, deps([[t, customer]], { source }));
        expect(source.reads).toEqual([]);
        expect(page.month).toMatchObject({ availabilityPct: 97, source: 'manual' });
        expect((await readCreditRow(t, '2021-03'))?.creditPct).toBe(25);
        // The same figure again keeps `computed_at`; another clears it.
        expect((await setManualUptime('2021-03', 97, 'again')).computedAt).not.toBeNull();
        expect((await setManualUptime('2021-03', 96, 'corrected')).computedAt).toBeNull();

        const fileSource = uptimeSource({ UPTIME_SOURCE: `file:${file}` });
        const fromFile = await computeCredits(
          '2021-04',
          {},
          deps([[t, customer]], { source: fileSource }),
        );
        expect(fromFile.month).toMatchObject({ availabilityPct: 99.5, source: 'file' });
        expect((await readCreditRow(t, '2021-04'))?.creditMinor).toBe(1_000);
      });
    },
    SLOW,
  );

  it(
    'computes 300 customers over several calls of a small budget, computed_at only at the end',
    async () => {
      const month = '2021-05';
      await clearMonths(month);
      const tenants: [string, string][] = [];
      for (let i = 0; i < 300; i++) {
        const [t, customer] = await customerFor();
        await plant(mock, { customer, amount_excluding_tax: 1_000 + i, month });
        tenants.push([t, customer]);
      }
      await creditsLock(async () => {
        const d = deps(tenants, { source: fixedSource({ [month]: 98 }) });
        let after: string | null = null;
        const seen: string[] = [];
        let pages = 0;
        for (;;) {
          const page = await computeCredits(month, { after, budgetMs: 20 }, d);
          pages++;
          expect(page.failed).toEqual([]);
          if (page.done) {
            expect(page.next).toBeNull();
            expect(page.month.computedAt).not.toBeNull();
            break;
          }
          expect(page.month.computedAt).toBeNull();
          expect(page.next).not.toBeNull();
          if (after !== null) expect((page.next as string) > after).toBe(true);
          seen.push(page.next as string);
          after = page.next;
        }
        expect(pages).toBeGreaterThan(1);
        const month1 = await readCreditMonth(month);
        expect(month1?.tenants).toBe(300);
        let rows = 0;
        let cursor: string | null = null;
        do {
          const list = await listCreditRows(month, { cursor, limit: 100 });
          for (const row of list.items) {
            expect(row.creditMinor).toBe(Math.floor((row.feeMinor * 25) / 100));
          }
          rows += list.items.length;
          cursor = list.nextCursor;
        } while (cursor);
        expect(rows).toBe(300);
      });
    },
    SLOW,
  );
});
