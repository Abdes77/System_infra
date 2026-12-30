// Computing a month's service credits (T11C, docs/design/part-11.md sections 2.25 and 4.3).
// The figure: a typed (`manual`) one as it is; else the source is read on the first page and
// stored; a source with no figure or one that fails falls back to the stored figure. The fee of
// each tenant is the sum, excluding tax, of its Stripe invoices `paid` and created in the month
// (UTC); the credit is `creditFor(fee, creditPctFor(figure, bands))`. Tenants are taken in id
// order after `paging.after`, four Stripe calls at a time, until the time budget is spent. A row
// already `applied` or `waived` is never changed. `computed_at` of the month is set only by the
// last page, after every row still open has been brought to the month's figure and bands.
import { authDb, type SqlRunner } from '@erp/db';
import { FUNDS_INVOICE_KIND, type StripeClient, stripeClient } from '@erp/server';
import { tenantCustomers } from '../auth/customers.ts';
import {
  AUTO_AUDIT,
  auditCredits,
  DEFAULT_BUDGET_MS,
  STRIPE_PARALLEL,
  spent,
  stripeCode,
} from './audit.ts';
import { isMonthOver, monthDate, monthEnd, monthStart } from './calendar.ts';
import { lockSchedule, withMonthLock } from './lock.ts';
import { creditFor, creditPctFor, readSchedule } from './schedule.ts';
import { checkMonth, readCreditMonth, readUptime } from './store.ts';
import {
  type CreditBand,
  type CreditFailure,
  type CreditMonth,
  type CreditsDeps,
  CreditsError,
  type Paging,
} from './types.ts';
import { type UptimeReading, type UptimeSource, uptimeSource } from './uptime.ts';

export interface ComputePage {
  month: CreditMonth;
  failed: CreditFailure[];
  done: boolean;
  /** The `after` of the next page; null when done. */
  next: string | null;
  /** Rows written by this page (`none` or `computed`). */
  written: number;
  /** Rows of this page now `computed` (a credit above 0). */
  computed: number;
}

type Invoice = Awaited<ReturnType<StripeClient['invoices']['list']>>['data'][number];
type InvoiceLine = Invoice['lines']['data'][number];

/** The longest line period of a monthly price, in seconds (31 days). */
const MONTH_SECONDS = 31 * 24 * 60 * 60;

const seconds = (d: Date): number => Math.floor(d.getTime() / 1000);

/** What the page learnt of one tenant: its fee and currency, or a failure code. */
type FeeResult =
  | { ok: true; feeMinor: number; currency: string; reason: string | null }
  | { ok: false; code: string };

/**
 * Every `paid` invoice of `customer` created in the month (every page of the list), without those
 * for advertising money: they are no fee of the subscription (Q41.526).
 */
async function paidInvoices(
  stripe: StripeClient,
  customer: string,
  month: string,
): Promise<Invoice[]> {
  const gte = seconds(monthStart(month));
  const lt = seconds(monthEnd(month));
  const out: Invoice[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.invoices.list({
      customer,
      status: 'paid',
      created: { gte, lt },
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    out.push(...page.data);
    const last = page.data.at(-1);
    if (!page.has_more || !last?.id) break;
    startingAfter = last.id;
  }
  // The filter of the list again: only paid invoices of the month count.
  return out.filter(
    (inv) =>
      inv.status === 'paid' &&
      inv.created >= gte &&
      inv.created < lt &&
      inv.metadata?.kind !== FUNDS_INVOICE_KIND,
  );
}

/** Every line of an invoice: those it carries, and the rest of the list when it has more. */
async function linesOf(stripe: StripeClient, invoice: Invoice): Promise<InvoiceLine[]> {
  const lines = [...(invoice.lines?.data ?? [])];
  let more = invoice.lines?.has_more === true;
  while (more && invoice.id) {
    const last = lines.at(-1);
    const page = await stripe.invoices.listLineItems(invoice.id, {
      limit: 100,
      ...(last?.id ? { starting_after: last.id } : {}),
    });
    lines.push(...page.data);
    more = page.has_more && page.data.length > 0;
  }
  return lines;
}

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x);

/** The fee of one invoice, excluding tax, in minor units; null when it cannot be known. */
export function invoiceFee(invoice: {
  total_excluding_tax?: number | null;
  total?: number | null;
  total_taxes?: { amount?: number | null }[] | null;
  tax?: number | null;
}): number | null {
  if (isCount(invoice.total_excluding_tax)) return invoice.total_excluding_tax;
  if (!isCount(invoice.total)) return null;
  let tax: number | null = null;
  if (Array.isArray(invoice.total_taxes)) {
    tax = 0;
    for (const t of invoice.total_taxes) {
      if (!isCount(t?.amount)) return null;
      tax += t.amount;
    }
  } else if (isCount(invoice.tax)) {
    tax = invoice.tax;
  }
  return tax === null ? null : invoice.total - tax;
}

/** The fee of one tenant for the month, from its Stripe invoices. */
async function feeOf(stripe: StripeClient, customer: string, month: string): Promise<FeeResult> {
  const byCurrency = new Map<string, number>();
  try {
    for (const invoice of await paidInvoices(stripe, customer, month)) {
      const fee = invoiceFee(invoice as Parameters<typeof invoiceFee>[0]);
      if (fee === null) return { ok: false, code: 'fee_unknown' };
      for (const line of await linesOf(stripe, invoice)) {
        const start = line.period?.start;
        const end = line.period?.end;
        if (isCount(start) && isCount(end) && end - start > MONTH_SECONDS) {
          return { ok: false, code: 'period_over_month' };
        }
      }
      const currency = String(invoice.currency ?? '').toLowerCase();
      byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + fee);
    }
  } catch (error) {
    return { ok: false, code: stripeCode(error) };
  }
  if (byCurrency.size === 0) return { ok: true, feeMinor: 0, currency: '', reason: null };
  // More than one currency: the largest fee's (the first currency in order on a tie).
  const [currency, fee] = [...byCurrency.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  )[0] as [string, number];
  return {
    ok: true,
    feeMinor: Math.max(0, fee),
    currency,
    reason: byCurrency.size > 1 ? 'mixed_currency' : null,
  };
}

/** Upserts a tenant's row unless it is `applied` or `waived`; true when written. */
async function writeRow(
  tx: SqlRunner,
  input: {
    tenantId: string;
    month: string;
    figure: string;
    feeMinor: number;
    currency: string;
    pct: number;
    creditMinor: number;
    customer: string;
    reason: string | null;
  },
): Promise<boolean> {
  const state = input.creditMinor > 0 ? 'computed' : 'none';
  const rows = await tx.query(
    `insert into platform.service_credits
       (tenant_id, month, availability_pct, fee_minor, currency, credit_pct, credit_minor, state,
        stripe_customer_id, reason, computed_at)
     values ($1::uuid, $2::date, $3::numeric, $4::bigint, $5, $6::int, $7::bigint, $8, $9, $10, now())
     on conflict (tenant_id, month) do update set
       availability_pct = excluded.availability_pct, fee_minor = excluded.fee_minor,
       currency = excluded.currency, credit_pct = excluded.credit_pct,
       credit_minor = excluded.credit_minor, state = excluded.state,
       stripe_customer_id = excluded.stripe_customer_id, reason = excluded.reason,
       computed_at = now()
     where platform.service_credits.state in ('none', 'computed')
     returning tenant_id`,
    [
      input.tenantId,
      monthDate(input.month),
      input.figure,
      String(input.feeMinor),
      input.currency,
      input.pct,
      String(input.creditMinor),
      state,
      input.customer,
      input.reason,
    ],
  );
  return rows.length > 0;
}

/**
 * Brings every open row (`none` or `computed`) of the month to its figure and bands, from the fee
 * it holds: rows of earlier pages written before a typed figure or a schedule change.
 */
async function settleRows(
  tx: SqlRunner,
  month: string,
  figure: string,
  bands: readonly CreditBand[],
): Promise<void> {
  const rows = await tx.query<{
    tenant_id: string;
    availability_pct: string;
    fee_minor: string;
    credit_pct: number;
    credit_minor: string;
    state: string;
  }>(
    `select tenant_id::text as tenant_id, availability_pct::text as availability_pct,
            fee_minor::text as fee_minor, credit_pct, credit_minor::text as credit_minor, state
       from platform.service_credits
      where month = $1::date and state in ('none', 'computed')`,
    [monthDate(month)],
  );
  const pct = creditPctFor(figure, bands);
  for (const row of rows) {
    const credit = creditFor(Number(row.fee_minor), pct);
    const state = credit > 0 ? 'computed' : 'none';
    if (
      row.availability_pct === figure &&
      Number(row.credit_pct) === pct &&
      row.credit_minor === String(credit) &&
      row.state === state
    ) {
      continue;
    }
    await tx.query(
      `update platform.service_credits
          set availability_pct = $3::numeric, credit_pct = $4::int, credit_minor = $5::bigint,
              state = $6, computed_at = now()
        where tenant_id = $1::uuid and month = $2::date and state in ('none', 'computed')`,
      [row.tenant_id, monthDate(month), figure, pct, String(credit), state],
    );
  }
}

/** What the source said of the month: a reading and its kind, null (no source, no figure), or `failed`. */
type SourceAnswer = { reading: UptimeReading; kind: UptimeSource['kind'] } | null | 'failed';

async function readSource(
  given: UptimeSource | null | undefined,
  month: string,
): Promise<SourceAnswer> {
  try {
    const source = given === undefined ? uptimeSource() : given;
    if (!source) return null;
    const reading = await source.read(month);
    return reading ? { reading, kind: source.kind } : null;
  } catch {
    return 'failed';
  }
}

/** Computes one page of the month's credits; see the top of this file. */
export async function computeCredits(
  month: string,
  paging: Paging = {},
  deps: CreditsDeps = {},
): Promise<ComputePage> {
  const m = checkMonth(month);
  if (!isMonthOver(m, deps.now ?? new Date())) throw new CreditsError('month_not_over');
  const started = Date.now();
  const budget = paging.budgetMs ?? DEFAULT_BUDGET_MS;
  const after = paging.after ?? null;
  const stripe = deps.stripe ?? stripeClient();
  const audit = deps.audit ?? AUTO_AUDIT;
  const customers = deps.customers ?? (await tenantCustomers());

  // The source is read on the first page only (and never for a typed figure), before the lock.
  let answer: SourceAnswer = null;
  if (after === null) {
    const stored = await readUptime(authDb('admin'), m);
    if (stored?.source !== 'manual') answer = await readSource(deps.source, m);
  }

  return withMonthLock(m, async (tx) => {
    await lockSchedule(tx, 'shared');
    if (answer && answer !== 'failed') {
      const figure = (Math.round(answer.reading.availabilityPct * 10_000) / 10_000).toFixed(4);
      // A typed figure is never overwritten; a changed figure clears `computed_at`.
      await tx.query(
        `insert into platform.uptime_months (month, availability_pct, downtime_seconds, source, fetched_at)
         values ($1::date, $2::numeric, $3::int, $4, now())
         on conflict (month) do update set
           availability_pct = excluded.availability_pct,
           downtime_seconds = excluded.downtime_seconds, source = excluded.source,
           fetched_at = now(),
           computed_at = case when platform.uptime_months.availability_pct = excluded.availability_pct
                              then platform.uptime_months.computed_at end
         where platform.uptime_months.source <> 'manual'`,
        [monthDate(m), figure, answer.reading.downtimeSeconds, answer.kind],
      );
    }
    const stored = await readUptime(tx, m);
    if (!stored) throw new CreditsError(answer === 'failed' ? 'uptime_failed' : 'no_uptime');
    const figure = stored.availabilityPct;
    const bands = await readSchedule(tx);
    const pct = creditPctFor(figure, bands);

    const tenants = [...customers.keys()]
      .filter((id) => after === null || id > after)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const failed: CreditFailure[] = [];
    let index = 0;
    let written = 0;
    let computed = 0;
    while (index < tenants.length) {
      if (index > 0 && spent(started, budget)) break;
      const group = tenants.slice(index, index + STRIPE_PARALLEL);
      const results = await Promise.all(
        group.map((tenantId) => feeOf(stripe, customers.get(tenantId) as string, m)),
      );
      for (const [i, tenantId] of group.entries()) {
        const result = results[i] as FeeResult;
        if (!result.ok) {
          failed.push({ tenantId, code: result.code });
          continue;
        }
        const creditMinor = creditFor(result.feeMinor, pct);
        const wrote = await writeRow(tx, {
          tenantId,
          month: m,
          figure,
          feeMinor: result.feeMinor,
          currency: result.currency,
          pct,
          creditMinor,
          customer: customers.get(tenantId) as string,
          reason: result.reason,
        });
        if (wrote) {
          written++;
          if (creditMinor > 0) computed++;
        }
      }
      index += group.length;
    }
    const done = index >= tenants.length;
    if (done) {
      await settleRows(tx, m, figure, bands);
      await tx.query(
        'update platform.uptime_months set computed_at = now() where month = $1::date',
        [monthDate(m)],
      );
    }
    if (written > 0) {
      await auditCredits(tx, audit, 'credits.compute', m, {
        written,
        computed,
        failed: failed.length,
      });
    }
    return {
      month: (await readCreditMonth(m, tx)) as CreditMonth,
      failed,
      done,
      next: done ? null : (tenants[index - 1] ?? null),
      written,
      computed,
    };
  });
}
