// The last reading of a company's paid invoices, before it is deleted (step TAB2S05e, rule M15).
// The daily reading finds a company by its subscription, and that row is about to go: what was paid
// since the last reading would count for nobody. Refunds and disputes are not read here: they find
// their person later through the stored rows of the invoice (M14).
//
// Best effort: it never throws, ends after `limitMs` whatever Stripe or the database does, and
// tries nothing twice. A write that is still under way then does no harm: `revenue_put` stores
// nothing for a company that is gone, and `deleteTenant` takes the company off what came before.
import { authDb, type PlatformApi, type SqlRunner } from '@erp/db';
import { throttledReport } from '@erp/jobs';
import { putInvoiceRevenue, reportError, type StripeClient } from '@erp/server';
import { stripeSubscriptionIds } from '../auth/tenant-data.ts';
import { fleetErrorCode } from '../fleet/tick.ts';
import { storedInvoices } from './stored.ts';

/** The time the whole reading has, in milliseconds. */
export const BEFORE_DELETE_MS = 10_000;
const PAGE = 100;
const OUT_OF_TIME = 'out_of_time';

/**
 * Stores the paid invoices of every subscription of the tenant, ended ones too, that have no row
 * yet. `complete` is false when something could not be read or stored; that is reported, with a
 * code and the number of subscriptions left.
 */
export async function storeRevenueBeforeDelete(
  tenantId: string,
  deps: { stripe: StripeClient; platform: PlatformApi; db?: SqlRunner; limitMs?: number },
): Promise<{ added: number; complete: boolean }> {
  const { stripe, platform, limitMs = BEFORE_DELETE_MS } = deps;
  const end = Date.now() + limitMs;
  const left = () => end - Date.now();
  /** For one call to Stripe: a little later than our own limit, it only closes the connection. */
  const callMs = () => Math.max(left(), 0) + 100;
  const state = {
    added: 0,
    /** The subscriptions not read to their end; null: not known yet. */
    open: null as number | null,
    /** The code of the first error. */
    code: null as string | null,
  };

  /** True when every paid invoice of the subscription is stored or has nothing to store. */
  async function readSubscription(db: SqlRunner, subscription: string): Promise<boolean> {
    let whole = true;
    let after: { starting_after?: string } | null = {};
    while (after) {
      if (left() <= 0) return false;
      const page = await stripe.invoices.list(
        { subscription, status: 'paid', limit: PAGE, ...after },
        { timeout: callMs(), maxNetworkRetries: 0 },
      );
      const ids = page.data.map((invoice) => invoice.id);
      const stored = await storedInvoices(db, ids);
      for (const id of ids) {
        if (stored.has(id)) continue;
        if (left() <= 0) return false;
        try {
          const put = await putInvoiceRevenue({ stripe, platform, stripeMs: callMs() }, id);
          state.added += put.added;
        } catch (error) {
          state.code ??= fleetErrorCode(error);
          whole = false;
        }
      }
      const last = ids.at(-1);
      after = page.has_more && last ? { starting_after: last } : null;
    }
    return whole;
  }

  async function readAll(): Promise<void> {
    const db = deps.db ?? authDb('admin');
    const subscriptions = await stripeSubscriptionIds(db, tenantId);
    let open = subscriptions.length;
    state.open = open;
    for (const subscription of subscriptions) {
      if (left() <= 0) return;
      try {
        if (await readSubscription(db, subscription)) state.open = --open;
      } catch (error) {
        // A subscription Stripe does not have has no invoices.
        const failed = fleetErrorCode(error);
        if (failed === 'resource_missing') state.open = --open;
        else state.code ??= failed;
      }
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limitMs);
  });
  try {
    await Promise.race([readAll(), late]);
  } catch (error) {
    state.code ??= fleetErrorCode(error);
  } finally {
    clearTimeout(timer);
  }
  const { added, open, code } = state;
  const complete = open === 0;
  if (!complete) {
    const why = code ?? OUT_OF_TIME;
    throttledReport(
      reportError,
      `revenue:before-delete:${why}`,
      new Error(
        `revenue: the last reading before a tenant was deleted did not finish (${why}), subscriptions left: ${open ?? 'unknown'}`,
      ),
      { requestId: 'tenants.delete' },
    );
  }
  return { added, complete };
}
