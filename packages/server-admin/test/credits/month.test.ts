// A whole credit month against the stand-in (T11CS06), the way production runs it: the figure from
// the file source (`UPTIME_SOURCE=file:`), the fees from the Stripe stand-in, `runMonthlyCredits`
// on the days it acts (page by page, budget 0 and `resume`), and the staff procedures in between
// (waive, hold, release, apply again, compute again). Then the cap: a fee without its tax, and a
// band of 100 % that never credits more than the fee. Months of this file: 2018 (03 to 05; March
// and April are in the run's window of three months). Procedure calls use the default Stripe
// client, pointed at this file's stand-in before the first call.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  computeCredits,
  readCreditMonth,
  readCreditRow,
  runMonthlyCredits,
  tenantCustomers,
  uptimeSource,
  writeSchedule,
} from '../../src/credits/index.ts';
import type { CreditsDeps } from '../../src/credits/types.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  asMigrator,
  auditRows,
  clearMonths,
  creditsLock,
  DEFAULT_BANDS,
  newId,
  plant,
  SLOW,
  type StripeMock,
  standIn,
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

const MAY = '2018-05';
const APRIL = '2018-04';
const MARCH = '2018-03';

let mock: StripeMock;
let stripe: Awaited<ReturnType<typeof standIn>>['stripe'];
let uptimeFile: string;
const owner = newId();
const app = adminTestApp({ session: { staffId: owner, roleKey: 'owner', secondFactor: true } });

beforeAll(async () => {
  ({ mock, stripe } = await standIn());
  process.env.STRIPE_MOCK_URL = mock.url;
  uptimeFile = join(mkdtempSync(join(tmpdir(), 'credits-month-')), 'uptime.json');
  writeFileSync(uptimeFile, JSON.stringify({ [MAY]: 98.5, [APRIL]: 40 }));
  await clearMonths(MARCH, APRIL, MAY);
});

afterAll(async () => {
  await clearMonths(MARCH, APRIL, MAY);
  await mock.close();
});

type Answer = Awaited<ReturnType<typeof runMonthlyCredits>>;

/** One day of the monthly run: budget 0, `resume` passed back until `done`; every answer. */
async function runDay(
  iso: string,
  deps: CreditsDeps,
): Promise<{ answers: Answer[]; last: Answer }> {
  const answers: Answer[] = [];
  let resume: string | null = null;
  for (let i = 0; i < 20; i++) {
    const answer = await runMonthlyCredits(new Date(iso), { budgetMs: 0, resume }, deps);
    answers.push(answer);
    if (answer.done) return { answers, last: answer };
    expect(answer.resume).toEqual(expect.any(String));
    expect(answer.resume).not.toBe(resume);
    resume = answer.resume;
  }
  throw new Error(`the run of ${iso} did not finish in 20 calls`);
}

/** A procedure call that must answer `status`. */
async function call(path: string, input: unknown, status = 200): Promise<Record<string, unknown>> {
  const res = await app.call(path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(status);
  return res.data as Record<string, unknown>;
}

/** `credits.compute` (or `apply`) page by page until `done`; the last answer. */
async function untilDone(path: string, month: string): Promise<Record<string, unknown>> {
  let page = await call(path, { month });
  for (let i = 0; !page.done; i++) {
    expect(i).toBeLessThan(200);
    expect(typeof page.next).toBe('string');
    page = await call(path, { month, after: page.next });
  }
  return page;
}

/** The stored application of a row: its Stripe transaction and time. */
async function appliedOf(
  tenantId: string,
  month: string,
): Promise<{ stripe_txn_id: string | null; applied_at: string | null }> {
  const [row] = await asMigrator<{ stripe_txn_id: string | null; applied_at: string | null }>(
    `select stripe_txn_id, applied_at::text as applied_at from platform.service_credits
      where tenant_id = $1::uuid and month = $2::date`,
    [tenantId, `${month}-01`],
  );
  return row ?? { stripe_txn_id: null, applied_at: null };
}

describe('a whole credit month against the stand-in', () => {
  it(
    'computes on the 2nd, waives, holds, applies once on release, and caps a credit at the fee',
    async () => {
      const txns = (customer: string) => mock.state.balanceTransactions.get(customer) ?? [];
      await creditsLock(async () => {
        // ---- three tenants: A pays in EUR, B in SEK, C has no Stripe customer ----
        const a = await tenantWithCustomer(stripe);
        const b = await tenantWithCustomer(stripe);
        const c = await tenantWithCustomer(stripe, { customer: null });
        // A: two paid invoices in May (the tax of the second is left out), an open and a paid
        // one of June (both left out).
        await plant(mock, { customer: a.customer, amount_excluding_tax: 12_345, month: MAY });
        await plant(mock, {
          customer: a.customer,
          amount_excluding_tax: 6_789,
          tax: 1_697,
          month: MAY,
        });
        await plant(mock, {
          customer: a.customer,
          amount_excluding_tax: 50_000,
          status: 'open',
          month: '2018-06',
        });
        await plant(mock, { customer: a.customer, amount_excluding_tax: 70_000, month: '2018-06' });
        await plant(mock, {
          customer: b.customer,
          amount_excluding_tax: 49_900,
          currency: 'sek',
          month: MAY,
        });
        const feeA = 12_345 + 6_789;
        const creditA = Math.floor((feeA * 25) / 100); // 98.5 % is below 99: 25 %
        const feeB = 49_900;
        const creditB = Math.floor((feeB * 25) / 100);
        expect(creditA).toBe(4_783);

        // The customers by the product's own rule, limited to this file's tenants.
        const mine = new Set([a.tenantId, b.tenantId, c.tenantId]);
        const customers = new Map([...(await tenantCustomers())].filter(([id]) => mine.has(id)));
        expect(customers).toEqual(
          new Map([
            [a.tenantId, a.customer],
            [b.tenantId, b.customer],
          ]),
        );
        const source = uptimeSource({ UPTIME_SOURCE: `file:${uptimeFile}` });
        expect(source?.kind).toBe('file');
        const deps: CreditsDeps = { stripe, customers, source };
        const since = new Date(Date.now() - 2_000);

        // ---- 1 June: May is too early. April, in the window and without a paid invoice yet,
        // is caught up (rows of fee 0, nothing to apply), in two pages through `resume`. ----
        const june1 = await runDay('2018-06-01T12:00:00Z', deps);
        expect(june1.answers.length).toBeGreaterThan(1);
        expect(june1.last).toEqual({
          month: MAY,
          phase: 'compute',
          computed: 0,
          applied: 0,
          skipped: 'too_early',
          failed: [],
          done: true,
          resume: null,
        });
        expect(await readCreditMonth(MAY)).toBeNull();
        expect(await readCreditRow(a.tenantId, MAY)).toBeNull();
        expect(await readCreditMonth(APRIL)).toMatchObject({
          availabilityPct: 40,
          source: 'file',
          appliedAt: expect.any(String),
          tenants: 2,
          totals: [],
        });
        expect(await readCreditRow(a.tenantId, APRIL)).toMatchObject({
          feeMinor: 0,
          creditMinor: 0,
          state: 'none',
        });
        expect(await readCreditMonth(MARCH)).toBeNull();
        expect(txns(a.customer)).toEqual([]);
        expect(txns(b.customer)).toEqual([]);

        // ---- 2 June: May is computed; A and B at 25 % of their own fees, C has no row ----
        const june2 = await runDay('2018-06-02T00:00:00Z', deps);
        expect(june2.last).toEqual({
          month: MAY,
          phase: 'compute',
          computed: 2,
          applied: 0,
          failed: [],
          done: true,
          resume: null,
        });
        expect(await readCreditRow(a.tenantId, MAY)).toMatchObject({
          feeMinor: feeA,
          currency: 'eur',
          creditPct: 25,
          creditMinor: creditA,
          state: 'computed',
          appliedAt: null,
        });
        expect(await readCreditRow(b.tenantId, MAY)).toMatchObject({
          feeMinor: feeB,
          currency: 'sek',
          creditPct: 25,
          creditMinor: creditB,
          state: 'computed',
        });
        expect(await readCreditRow(c.tenantId, MAY)).toBeNull();
        const [stored] = await asMigrator<{
          source: string;
          availability_pct: string;
          computed_at: string | null;
          applied_at: string | null;
        }>(
          `select source, availability_pct::text as availability_pct,
                  computed_at::text as computed_at, applied_at::text as applied_at
             from platform.uptime_months where month = $1::date`,
          [`${MAY}-01`],
        );
        expect(stored).toMatchObject({
          source: 'file',
          availability_pct: '98.5000',
          applied_at: null,
        });
        expect(stored?.computed_at).not.toBeNull();
        // Totals per currency, before anything is waived.
        expect((await readCreditMonth(MAY))?.totals).toEqual([
          { currency: 'eur', creditMinor: creditA },
          { currency: 'sek', creditMinor: creditB },
        ]);
        expect(txns(a.customer)).toEqual([]);

        // ---- 4 June: computed again, nothing applied ----
        const day2At = (await readCreditMonth(MAY))?.computedAt as string;
        const june4 = await runDay('2018-06-04T23:00:00Z', deps);
        expect(june4.last).toMatchObject({ month: MAY, phase: 'compute', computed: 2, applied: 0 });
        const day4 = await readCreditMonth(MAY);
        expect(Date.parse(day4?.computedAt as string)).toBeGreaterThan(Date.parse(day2At));
        expect(day4?.appliedAt).toBeNull();
        expect(txns(a.customer)).toEqual([]);
        expect(txns(b.customer)).toEqual([]);

        // ---- staff: B waived, the month held ----
        expect(
          await call('credits.waive', {
            tenantId: b.tenantId,
            month: MAY,
            reason: 'credited by hand',
          }),
        ).toMatchObject({ tenantId: b.tenantId, state: 'waived', reason: 'credited by hand' });
        expect(await call('credits.hold', { month: MAY, held: true })).toMatchObject({
          month: MAY,
          held: true,
        });

        // ---- 5 June: computed, not applied: held ----
        const june5 = await runDay('2018-06-05T06:00:00Z', deps);
        expect(june5.last).toMatchObject({
          month: MAY,
          phase: 'apply',
          applied: 0,
          skipped: 'held',
          failed: [],
          done: true,
        });
        expect((await readCreditRow(a.tenantId, MAY))?.state).toBe('computed');
        expect((await readCreditRow(b.tenantId, MAY))?.state).toBe('waived');
        expect(txns(a.customer)).toEqual([]);
        expect(txns(b.customer)).toEqual([]);

        // ---- released; 6 June: A applied (compute page, then the apply page via `resume`) ----
        expect(await call('credits.hold', { month: MAY, held: false })).toMatchObject({
          held: false,
        });
        const june6 = await runDay('2018-06-06T06:00:00Z', deps);
        expect(june6.answers.length).toBeGreaterThan(1);
        expect(june6.last).toMatchObject({ month: MAY, phase: 'apply', applied: 1, failed: [] });
        expect(june6.last.skipped).toBeUndefined();

        const [txn, ...more] = txns(a.customer);
        expect(more).toEqual([]);
        expect(txn).toMatchObject({
          amount: -creditA,
          currency: 'eur',
          description: 'Service credit 2018-05',
        });
        expect(txn?.metadata).toEqual({ tenant_id: a.tenantId, month: MAY });
        // What went to Stripe, under the key of the tenant and month: nothing else.
        const keyed = mock.state.idempotency.get(`credit:${a.tenantId}:${MAY}`);
        expect(JSON.parse(keyed?.fingerprint as string)).toEqual([
          'POST',
          `/v1/customers/${a.customer}/balance_transactions`,
          {
            amount: String(-creditA),
            currency: 'eur',
            description: 'Service credit 2018-05',
            metadata: { tenant_id: a.tenantId, month: MAY },
          },
        ]);
        expect(mock.state.idempotency.has(`credit:${b.tenantId}:${MAY}`)).toBe(false);
        expect(txns(b.customer)).toEqual([]);
        expect((await readCreditRow(b.tenantId, MAY))?.state).toBe('waived');
        const first = await appliedOf(a.tenantId, MAY);
        expect(first.stripe_txn_id).toBe(txn?.id);
        expect(first.applied_at).not.toBeNull();
        expect((await readCreditMonth(MAY))?.appliedAt).toEqual(expect.any(String));

        // The run's audit rows of May: every one `auto`, without a staff member.
        const audit = await auditRows(MAY, since);
        expect(audit.map((r) => r.action)).toEqual([
          'credits.compute',
          'credits.compute',
          'credits.compute',
          'credits.compute',
          'credits.apply',
        ]);
        for (const row of audit) {
          expect(row.staff_id).toBeNull();
          expect(row.detail).toMatchObject({ source: 'auto', month: MAY });
        }
        expect(audit[4]?.detail).toMatchObject({ counts: { applied: 1, failed: 0 } });

        // ---- apply twice: staff apply again, then the run of 7 June ----
        expect(await untilDone('credits.apply', MAY)).toMatchObject({
          applied: 0,
          failed: [],
          done: true,
        });
        const june7 = await runDay('2018-06-07T06:00:00Z', deps);
        expect(june7.last).toMatchObject({ applied: 0, failed: [], done: true });
        expect(txns(a.customer)).toHaveLength(1);
        expect(await appliedOf(a.tenantId, MAY)).toEqual(first);

        // Staff compute May again (every tenant of the database, by the default rule): A and B
        // keep their rows.
        const again = await untilDone('credits.compute', MAY);
        for (const f of again.failed as { tenantId: string }[])
          expect(mine).not.toContain(f.tenantId);
        expect(await readCreditRow(a.tenantId, MAY)).toMatchObject({
          feeMinor: feeA,
          creditMinor: creditA,
          state: 'applied',
        });
        expect(await appliedOf(a.tenantId, MAY)).toEqual(first);
        expect(await readCreditRow(b.tenantId, MAY)).toMatchObject({
          creditMinor: creditB,
          state: 'waived',
          reason: 'credited by hand',
        });
        expect(await readCreditRow(c.tenantId, MAY)).toBeNull();
        expect(txns(a.customer)).toHaveLength(1);
        // GET /v1/customers/:id through the product's client.
        const customerA = await stripe.customers.retrieve(a.customer);
        expect(customerA).toMatchObject({ id: a.customer, balance: -creditA, currency: 'eur' });

        // ---- the cap: April 1999 plus 500 tax, 40 % under a band of 100 % below 50 ----
        await plant(mock, {
          customer: a.customer,
          amount_excluding_tax: 1_999,
          tax: 500,
          month: APRIL,
        });
        await writeSchedule([...DEFAULT_BANDS, { belowPct: 50.0, creditPct: 100 }]);
        try {
          for (let i = 0; i < 2; i++) {
            const page = await computeCredits(APRIL, { budgetMs: 0 }, deps);
            expect(page).toMatchObject({ done: true, failed: [] });
            expect(await readCreditRow(a.tenantId, APRIL)).toMatchObject({
              feeMinor: 1_999,
              currency: 'eur',
              creditPct: 100,
              creditMinor: 1_999,
              state: 'computed',
            });
          }
        } finally {
          await writeSchedule(DEFAULT_BANDS);
        }
        expect((await readCreditMonth(APRIL))?.availabilityPct).toBe(40);
        expect(await readCreditRow(a.tenantId, APRIL)).toMatchObject({
          creditMinor: 1_999,
          state: 'computed',
        });
        expect(txns(a.customer)).toHaveLength(1);

        // ---- what staff see: both months, totals per currency (B's waived credit left out) ----
        const months = await call('credits.months', { cursor: '2018-06', limit: 2 });
        expect(months.items).toEqual([
          expect.objectContaining({
            month: MAY,
            availabilityPct: 98.5,
            source: 'file',
            held: false,
            appliedAt: expect.any(String),
            tenants: 2,
            totals: [{ currency: 'eur', creditMinor: creditA }],
          }),
          expect.objectContaining({
            month: APRIL,
            availabilityPct: 40,
            source: 'file',
            tenants: 2,
            totals: [{ currency: 'eur', creditMinor: 1_999 }],
          }),
        ]);
        const may = await call('credits.month', { month: MAY, limit: 200 });
        expect(may).toMatchObject({ month: MAY, availabilityPct: 98.5, nextCursor: null });
        const byTenant = (items: unknown) =>
          Object.fromEntries((items as { tenantId: string }[]).map((r) => [r.tenantId, r]));
        expect(byTenant(may.items)).toEqual({
          [a.tenantId]: expect.objectContaining({
            feeMinor: feeA,
            currency: 'eur',
            creditMinor: creditA,
            state: 'applied',
          }),
          [b.tenantId]: expect.objectContaining({
            feeMinor: feeB,
            currency: 'sek',
            creditMinor: creditB,
            state: 'waived',
          }),
        });
        const april = await call('credits.month', { month: APRIL, limit: 200 });
        expect(april).toMatchObject({ month: APRIL, availabilityPct: 40 });
        expect(byTenant(april.items)).toEqual({
          [a.tenantId]: expect.objectContaining({
            feeMinor: 1_999,
            creditMinor: 1_999,
            state: 'computed',
          }),
          [b.tenantId]: expect.objectContaining({ feeMinor: 0, creditMinor: 0, state: 'none' }),
        });
      });
    },
    2 * SLOW,
  );
});
