// Applying a month's service credits (T11C, docs/design/part-11.md sections 2.25 and 4.3): for each
// row `computed` with a credit, a Stripe customer balance transaction of minus the credit, which
// Stripe takes off the customer's next invoice. Only ids, the month and amounts go to Stripe.
// A repeat never credits twice:
//   - the whole page runs under the month's lock, Stripe calls included, so two calls at once
//     apply in turn and the second finds the rows `applied`;
//   - before creating, the customer's balance transactions are looked up (Stripe forgets
//     idempotency keys after 24 hours): one whose metadata names this tenant and month is reused
//     when its amount and currency are the row's, else the row fails `amount_mismatch`;
//   - the create call carries the idempotency key `credit:<tenant id>:<YYYY-MM>`;
//   - the row becomes `applied` only while it is still `computed` with the amount sent.
// A failure leaves the row `computed` for the next call and is reported by tenant id and code.
import type { SqlRunner } from '@erp/db';
import { type StripeClient, stripeClient } from '@erp/server';
import { serviceCreditText } from '@erp/server/emails';
import {
  AUTO_AUDIT,
  auditCredits,
  DEFAULT_BUDGET_MS,
  STRIPE_PARALLEL,
  spent,
  stripeCode,
} from './audit.ts';
import { monthDate } from './calendar.ts';
import { withMonthLock } from './lock.ts';
import { checkMonth, readUptime } from './store.ts';
import { type CreditFailure, type CreditsDeps, CreditsError, type Paging } from './types.ts';

export interface ApplyPage {
  /** Rows this page made `applied`. */
  applied: number;
  failed: CreditFailure[];
  done: boolean;
  /** The `after` of the next page; null when done. */
  next: string | null;
}

type OpenCredit = {
  tenant_id: string;
  credit_minor: string;
  currency: string;
  stripe_customer_id: string | null;
};

type BalanceTransaction = Awaited<
  ReturnType<StripeClient['customers']['listBalanceTransactions']>
>['data'][number];

/** The idempotency key of one tenant's credit of one month. */
export const creditKey = (tenantId: string, month: string): string => `credit:${tenantId}:${month}`;

/** The customer's balance transaction made for this tenant and month, if any (every page). */
async function findCredit(
  stripe: StripeClient,
  customer: string,
  tenantId: string,
  month: string,
): Promise<BalanceTransaction | null> {
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.customers.listBalanceTransactions(customer, {
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const found = page.data.find(
      (t) => t.metadata?.tenant_id === tenantId && t.metadata?.month === month,
    );
    if (found) return found;
    const last = page.data.at(-1);
    if (!page.has_more || !last?.id) return null;
    startingAfter = last.id;
  }
}

/** Applies one row; null when applied, else the failure code. */
async function applyOne(
  stripe: StripeClient,
  tx: SqlRunner,
  row: OpenCredit,
  month: string,
  staffId: string | null,
): Promise<string | null> {
  const credit = Number(row.credit_minor);
  const currency = row.currency.toLowerCase();
  const customer = row.stripe_customer_id;
  if (!customer) return 'no_customer';
  if (!Number.isSafeInteger(credit) || credit <= 0) return 'amount_mismatch';
  let txnId: string;
  try {
    const found = await findCredit(stripe, customer, row.tenant_id, month);
    if (found) {
      if (found.amount !== -credit || String(found.currency).toLowerCase() !== currency) {
        return 'amount_mismatch';
      }
      txnId = found.id;
    } else {
      const created = await stripe.customers.createBalanceTransaction(
        customer,
        {
          amount: -credit,
          currency,
          description: serviceCreditText(month),
          metadata: { tenant_id: row.tenant_id, month },
        },
        { idempotencyKey: creditKey(row.tenant_id, month) },
      );
      if (created.amount !== -credit || String(created.currency).toLowerCase() !== currency) {
        return 'amount_mismatch';
      }
      txnId = created.id;
    }
  } catch (error) {
    return stripeCode(error);
  }
  const updated = await tx.query(
    `update platform.service_credits
        set state = 'applied', stripe_txn_id = $3, applied_at = now(), applied_by = $4::uuid
      where tenant_id = $1::uuid and month = $2::date and state = 'computed'
        and credit_minor = $5::bigint
      returning tenant_id`,
    [row.tenant_id, monthDate(month), txnId, staffId, String(credit)],
  );
  return updated.length > 0 ? null : 'row_changed';
}

/** Applies one page of the month's computed credits; see the top of this file. */
export async function applyCredits(
  month: string,
  paging: Paging = {},
  deps: CreditsDeps = {},
): Promise<ApplyPage> {
  const m = checkMonth(month);
  const started = Date.now();
  const budget = paging.budgetMs ?? DEFAULT_BUDGET_MS;
  const after = paging.after ?? null;
  const stripe = deps.stripe ?? stripeClient();
  const audit = deps.audit ?? AUTO_AUDIT;
  return withMonthLock(m, async (tx) => {
    const uptime = await readUptime(tx, m);
    if (!uptime || uptime.computedAt === null) throw new CreditsError('not_computed');
    if (uptime.held) throw new CreditsError('month_held');
    const rows = await tx.query<OpenCredit>(
      `select tenant_id::text as tenant_id, credit_minor::text as credit_minor, currency,
              stripe_customer_id
         from platform.service_credits
        where month = $1::date and state = 'computed' and credit_minor > 0
          and ($2::uuid is null or tenant_id > $2::uuid)
        order by tenant_id`,
      [monthDate(m), after],
    );
    const failed: CreditFailure[] = [];
    let applied = 0;
    let index = 0;
    while (index < rows.length) {
      if (index > 0 && spent(started, budget)) break;
      const group = rows.slice(index, index + STRIPE_PARALLEL);
      const codes = await Promise.all(
        group.map((row) => applyOne(stripe, tx, row, m, audit.staffId)),
      );
      for (const [i, row] of group.entries()) {
        const code = codes[i];
        if (code) failed.push({ tenantId: row.tenant_id, code });
        else applied++;
      }
      index += group.length;
    }
    const done = index >= rows.length;
    if (done) {
      // The month is applied once no credit is left `computed` (a failed row keeps it open).
      await tx.query(
        `update platform.uptime_months set applied_at = now()
          where month = $1::date and applied_at is null
            and not exists (select 1 from platform.service_credits c
                             where c.month = $1::date and c.state = 'computed' and c.credit_minor > 0)`,
        [monthDate(m)],
      );
    }
    if (applied > 0) {
      await auditCredits(tx, audit, 'credits.apply', m, { applied, failed: failed.length });
    }
    return { applied, failed, done, next: done ? null : (rows[index - 1]?.tenant_id ?? null) };
  });
}
