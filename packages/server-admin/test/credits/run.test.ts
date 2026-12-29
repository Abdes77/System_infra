// The monthly run of the service credits (T11CS03) against the Stripe stand-in: days 1, 2, 4 and 5
// after a month, a tenant failing on day 2 credited on day 5, a held month, the catch-up of an
// older month, `resume`, the audit rows, and `pnpm credits:run --month --apply --staff` with the
// real functions. Months of this file: 2017 (and the end of 2016, which the windows reach).
import { closeConnections, newTenantId, restoreProcessEnv } from '@erp/db/testing';
import type { StripeClient } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { creditFunctions, main } from '../../../../tools/credits/run.mjs';
import * as credits from '../../src/credits/index.ts';
import {
  pendingCreditMonths,
  readCreditMonth,
  readCreditRow,
  runMonthlyCredits,
  setHeld,
} from '../../src/credits/index.ts';
import type { CreditsDeps } from '../../src/credits/types.ts';
import {
  asMigrator,
  auditRows,
  clearMonths,
  creditsLock,
  fixedSource,
  newCustomer,
  plant,
  SLOW,
  STAFF,
  type StripeMock,
  standIn,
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

async function payers(months: string[], count: number): Promise<[string, string][]> {
  const out: [string, string][] = [];
  for (let i = 0; i < count; i++) {
    const customer = await newCustomer(stripe);
    for (const month of months)
      await plant(mock, { customer, amount_excluding_tax: 10_000, month });
    out.push([newTenantId(), customer]);
  }
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

const txnsOf = (customer: string) => mock.state.balanceTransactions.get(customer) ?? [];

const BUDGET = 20_000;

describe('runMonthlyCredits', () => {
  it(
    'waits on day 1, computes on days 2 and 4, applies on day 5, then leaves the month alone',
    async () => {
      const month = '2017-02';
      await clearMonths('2016-12', '2017-01', month);
      const tenants = await payers([month], 2);
      const deps: CreditsDeps = {
        stripe,
        customers: new Map(tenants),
        source: fixedSource({ [month]: 98 }),
      };
      const since = new Date(Date.now() - 2_000);
      await creditsLock(async () => {
        const run = (iso: string) => runMonthlyCredits(new Date(iso), { budgetMs: BUDGET }, deps);

        expect(await run('2017-03-01T12:00:00Z')).toEqual({
          month,
          phase: 'compute',
          computed: 0,
          applied: 0,
          skipped: 'too_early',
          failed: [],
          done: true,
          resume: null,
        });
        expect(await readCreditMonth(month)).toBeNull();

        for (const day of ['2017-03-02T00:00:00Z', '2017-03-04T23:59:59Z']) {
          expect(await run(day)).toEqual({
            month,
            phase: 'compute',
            computed: 2,
            applied: 0,
            failed: [],
            done: true,
            resume: null,
          });
          const m = await readCreditMonth(month);
          expect(m?.computedAt).not.toBeNull();
          expect(m?.appliedAt).toBeNull();
          for (const [tenant, customer] of tenants) {
            expect((await readCreditRow(tenant, month))?.state).toBe('computed');
            expect(txnsOf(customer)).toHaveLength(0);
          }
        }

        expect(await run('2017-03-05T00:00:00Z')).toMatchObject({
          month,
          phase: 'apply',
          computed: 2,
          applied: 2,
          failed: [],
          done: true,
        });
        expect((await readCreditMonth(month))?.appliedAt).not.toBeNull();
        for (const [tenant, customer] of tenants) {
          expect((await readCreditRow(tenant, month))?.state).toBe('applied');
          expect(txnsOf(customer)).toHaveLength(1);
        }

        // Idempotent: the month is no longer pending.
        expect(await pendingCreditMonths(new Date('2017-03-10T00:00:00Z'))).toEqual([
          '2016-12',
          '2017-01',
        ]);
        expect(await run('2017-03-06T00:00:00Z')).toMatchObject({
          month: '2017-01',
          applied: 0,
          skipped: 'no_uptime',
          done: true,
        });
        for (const [, customer] of tenants) expect(txnsOf(customer)).toHaveLength(1);
      });

      const audit = await auditRows(month, since);
      expect(audit.map((r) => r.action)).toEqual([
        'credits.compute',
        'credits.compute',
        'credits.compute',
        'credits.apply',
      ]);
      for (const row of audit) {
        expect(row.staff_id).toBeNull();
        expect(row.detail).toMatchObject({ source: 'auto', month });
      }
      expect(audit[3]?.detail).toMatchObject({ counts: { applied: 2, failed: 0 } });
      expect(audit[0]?.detail).toMatchObject({ counts: { written: 2, computed: 2, failed: 0 } });
    },
    SLOW,
  );

  it(
    'credits on day 5 a tenant whose Stripe call failed on day 2',
    async () => {
      const month = '2017-05';
      await clearMonths('2017-03', '2017-04', month);
      const tenants = await payers([month], 2);
      const [[a], [b, bCustomer]] = tenants as [[string, string], [string, string]];
      const source = fixedSource({ [month]: 98 });
      await creditsLock(async () => {
        const day2 = await runMonthlyCredits(
          new Date('2017-06-02T06:00:00Z'),
          { budgetMs: BUDGET },
          { stripe, source, customers: new Map([...tenants.slice(0, 1), [b, 'cus_gone']]) },
        );
        expect(day2).toMatchObject({ month, phase: 'compute', computed: 1, done: true });
        expect(day2.failed).toEqual([{ tenantId: b, code: 'resource_missing' }]);
        expect((await readCreditRow(a, month))?.state).toBe('computed');
        expect(await readCreditRow(b, month)).toBeNull();

        const day5 = await runMonthlyCredits(
          new Date('2017-06-05T06:00:00Z'),
          { budgetMs: BUDGET },
          { stripe, source, customers: new Map(tenants) },
        );
        expect(day5).toMatchObject({ month, phase: 'apply', applied: 2, failed: [], done: true });
        expect((await readCreditRow(b, month))?.state).toBe('applied');
        expect(txnsOf(bCustomer)).toHaveLength(1);
      });
    },
    SLOW,
  );

  it(
    'computes a held month but applies it only once released',
    async () => {
      const month = '2017-08';
      await clearMonths('2017-06', '2017-07', month);
      const tenants = await payers([month], 1);
      const [[tenant, customer]] = tenants as [[string, string]];
      const deps: CreditsDeps = {
        stripe,
        customers: new Map(tenants),
        source: fixedSource({ [month]: 98 }),
      };
      await creditsLock(async () => {
        await runMonthlyCredits(new Date('2017-09-02T00:00:00Z'), { budgetMs: BUDGET }, deps);
        await setHeld(month, true);
        const held = await runMonthlyCredits(
          new Date('2017-09-08T00:00:00Z'),
          { budgetMs: BUDGET },
          deps,
        );
        expect(held).toMatchObject({
          month,
          phase: 'apply',
          computed: 1,
          applied: 0,
          skipped: 'held',
          done: true,
        });
        expect((await readCreditRow(tenant, month))?.state).toBe('computed');
        expect(txnsOf(customer)).toHaveLength(0);
        await setHeld(month, false);
        const released = await runMonthlyCredits(
          new Date('2017-09-09T00:00:00Z'),
          { budgetMs: BUDGET },
          deps,
        );
        expect(released).toMatchObject({ month, phase: 'apply', applied: 1, done: true });
        expect(released.skipped).toBeUndefined();
        expect(txnsOf(customer)).toHaveLength(1);
      });
    },
    SLOW,
  );

  it(
    'catches up an older month and goes on page by page with resume',
    async () => {
      const older = '2017-10';
      const last = '2017-11';
      await clearMonths('2017-09', older, last);
      const tenants = await payers([older, last], 6);
      const deps: CreditsDeps = {
        stripe,
        customers: new Map(tenants),
        source: fixedSource({ [older]: 98, [last]: 94 }),
      };
      const now = new Date('2017-12-03T08:00:00Z');
      await creditsLock(async () => {
        expect(await pendingCreditMonths(now)).toEqual(['2017-09', older, last]);
        const answers: Awaited<ReturnType<typeof runMonthlyCredits>>[] = [];
        let resume: string | null = null;
        for (let i = 0; i < 50; i++) {
          const answer = await runMonthlyCredits(now, { budgetMs: 0, resume }, deps);
          answers.push(answer);
          if (answer.done) break;
          expect(answer.resume).toEqual(expect.any(String));
          expect(answer.resume).not.toBe(resume);
          resume = answer.resume;
        }
        const final = answers.at(-1);
        expect(answers.length).toBeGreaterThan(3);
        expect(final).toMatchObject({
          month: last,
          phase: 'compute',
          computed: 12,
          applied: 6,
          done: true,
          resume: null,
        });
        expect(answers.map((a) => a.phase)).toContain('apply');
        expect((await readCreditMonth(older))?.appliedAt).not.toBeNull();
        const lastMonth = await readCreditMonth(last);
        expect(lastMonth?.computedAt).not.toBeNull();
        expect(lastMonth?.appliedAt).toBeNull();
        for (const [tenant, customer] of tenants) {
          expect(await readCreditRow(tenant, older)).toMatchObject({
            state: 'applied',
            creditMinor: 2_500,
          });
          expect(await readCreditRow(tenant, last)).toMatchObject({
            state: 'computed',
            creditMinor: 5_000,
          });
          expect(txnsOf(customer)).toHaveLength(1);
        }
        // A resume that is not one starts afresh; the work is idempotent.
        const fresh = await runMonthlyCredits(
          now,
          { budgetMs: BUDGET, resume: 'not-a-resume' },
          deps,
        );
        expect(fresh).toMatchObject({ month: last, applied: 0, done: true });
        expect(await pendingCreditMonths(now)).toEqual(['2017-09', last]);
      });
    },
    SLOW,
  );

  it(
    'runs `pnpm credits:run --month --apply --staff` with the real functions',
    async () => {
      const month = '2017-12';
      await clearMonths(month);
      const tenants = await payers([month], 2);
      const lines: string[] = [];
      const since = new Date(Date.now() - 2_000);
      await creditsLock(async () => {
        const code = await main(['--month', month, '--apply', '--staff', STAFF], {
          ...creditFunctions(credits, {
            stripe,
            customers: new Map(tenants),
            source: fixedSource({ [month]: 98 }),
          }),
          log: (line: string) => lines.push(line),
        });
        expect(lines).toHaveLength(1);
        expect(JSON.parse(lines[0] as string)).toMatchObject({
          ok: true,
          mode: 'apply',
          month,
          applied: 2,
          failed: [],
        });
        expect(code).toBe(0);
      });
      for (const [tenant, customer] of tenants) {
        const [row] = await asMigrator<{ state: string; applied_by: string }>(
          `select state, applied_by::text as applied_by from platform.service_credits
            where tenant_id = $1::uuid and month = $2::date`,
          [tenant, `${month}-01`],
        );
        expect(row).toEqual({ state: 'applied', applied_by: STAFF });
        expect(txnsOf(customer)).toHaveLength(1);
      }
      const audit = await auditRows(month, since);
      expect(audit.map((r) => r.action)).toEqual(['credits.compute', 'credits.apply']);
      for (const row of audit) {
        expect(row.staff_id).toBe(STAFF);
        expect(row.detail).toMatchObject({ source: 'cli', month });
      }
    },
    SLOW,
  );
});
