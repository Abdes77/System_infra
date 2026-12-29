// The last reading of a company's paid invoices, before it is deleted (step TAB2S05e, rule M15).
// The daily reading finds a company by its subscription, and that row is about to go: what was paid
// since the last reading would count for nobody. Refunds and disputes are not read here: they find
// their person later through the stored rows of the invoice (M14).
//
// Best effort: it never throws, ends after `limitMs` whatever Stripe or the database does, and
// tries nothing twice. A write that is still under way then does no harm: `revenue_put` stores
// nothing for a company that is gone, and `deleteTenant` takes the company off what came before.
//
// Two callers, so every deletion has it: `deleteTenant` itself (tools, tests), in one go, and the
// deletion runner of the lifecycle tick (`../lifecycle/delete.ts`, staff's and automatic deletions)
// before its last phase calls `deleteTenant`, in slices (`storeRevenueSlice`): a slice may have less
// than the 10 seconds left, and its process may be killed.
import { authDb, type PlatformApi, type SqlRunner } from '@erp/db';
import { throttledReport } from '@erp/jobs';
import { putInvoiceRevenue, reportError, type StripeClient } from '@erp/server';
import { stripeSubscriptionIds } from '../auth/tenant-data.ts';
import { fleetErrorCode } from '../fleet/budget.ts';
import { storedInvoices } from './stored.ts';

/** The time the whole reading has, in milliseconds. */
export const BEFORE_DELETE_MS = 10_000;
/** What a slice of the reading costs of `BEFORE_DELETE_MS` at least, so the slices come to an end. */
const SLICE_MIN_MS = 1_000;
/** A reading whose process ended this often is left out: the deletion goes on without it. */
const MAX_CUT = 2;
const PAGE = 100;
const OUT_OF_TIME = 'out_of_time';
const CUT_OFF = 'cut_off';

/**
 * How a last reading ended: a code and a number, nothing of a person or a company. The deletion
 * writes it into its `result` and its staff audit row.
 */
export type RevenueOutcome =
  | { complete: true }
  /** `subscriptionsLeft` null: not known. */
  | { complete: false; code: string; subscriptionsLeft: number | null };

export const unfinished = (code: string, subscriptionsLeft: number | null) =>
  ({ complete: false, code, subscriptionsLeft }) as const;

function reportUnfinished(why: string, open: number | null): void {
  throttledReport(
    reportError,
    `revenue:before-delete:${why}`,
    new Error(
      `revenue: the last reading before a tenant was deleted did not finish (${why}), subscriptions left: ${open ?? 'unknown'}`,
    ),
    { requestId: 'tenants.delete' },
  );
}

/**
 * Stores the paid invoices of every subscription of the tenant, ended ones too, that have no row
 * yet. `complete` is false when something could not be read or stored; that is reported, with a
 * code and the number of subscriptions left. `outOfTime` says that it was the time that ended; with
 * `goesOn` the caller reads on later, and that alone is not reported.
 */
export async function storeRevenueBeforeDelete(
  tenantId: string,
  deps: {
    stripe: StripeClient;
    platform: PlatformApi;
    db?: SqlRunner;
    limitMs?: number;
    goesOn?: boolean;
  },
): Promise<RevenueOutcome & { added: number; outOfTime?: true }> {
  const { stripe, platform, limitMs = BEFORE_DELETE_MS } = deps;
  // Not the wall clock, which may be set while this runs.
  const end = performance.now() + limitMs;
  const left = () => end - performance.now();
  let outOfTime = false;
  const isOver = () => {
    outOfTime ||= left() <= 0;
    return outOfTime;
  };
  /** For one call to Stripe: a little later than our own limit, it only closes the connection. */
  const callMs = () => Math.ceil(Math.max(left(), 0)) + 100;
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
      if (isOver()) return false;
      const page = await stripe.invoices.list(
        { subscription, status: 'paid', limit: PAGE, ...after },
        { timeout: callMs(), maxNetworkRetries: 0 },
      );
      const ids = page.data.map((invoice) => invoice.id);
      const stored = await storedInvoices(db, ids);
      for (const id of ids) {
        if (stored.has(id)) continue;
        if (isOver()) return false;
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
      if (isOver()) return;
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
    timer = setTimeout(() => {
      outOfTime = true;
      resolve();
    }, limitMs);
  });
  try {
    await Promise.race([readAll(), late]);
  } catch (error) {
    state.code ??= fleetErrorCode(error);
  } finally {
    clearTimeout(timer);
  }
  const { added, open, code } = state;
  if (open === 0) return { added, complete: true };
  const why = code ?? OUT_OF_TIME;
  if (!(outOfTime && deps.goesOn)) reportUnfinished(why, open);
  return { added, ...unfinished(why, open), ...(outOfTime ? { outOfTime } : {}) };
}

/** Where a reading in slices stands; the deletion keeps it in its cursor. */
export interface RevenueReading {
  /** What the slices so far took of `BEFORE_DELETE_MS`. */
  spentMs: number;
  /** The slices begun in a row whose end was never written: their process ended. */
  cut: number;
  done: boolean;
  /** How the last slice that came to its end left it. */
  outcome?: RevenueOutcome;
}

/**
 * One slice of the last reading, for at most `leftMs()` and what is left of `BEFORE_DELETE_MS` over
 * all slices; true when the deletion may go on. A slice that ran out of time is followed by another,
 * which passes over the invoices stored already; one that failed otherwise is not tried again.
 * `save` writes `reading` before and after, so a killed process costs one more slice, at most twice.
 * `reading.outcome` tells how it ended. Only `save` can throw.
 */
export async function storeRevenueSlice(
  tenantId: string,
  reading: RevenueReading,
  deps: {
    stripe: StripeClient;
    platform: PlatformApi;
    leftMs: () => number;
    save: () => Promise<void>;
  },
): Promise<boolean> {
  if (reading.done) return true;
  if (reading.cut >= MAX_CUT) {
    reportUnfinished(CUT_OFF, null);
    reading.outcome = unfinished(CUT_OFF, null);
    reading.done = true;
    await deps.save();
    return true;
  }
  reading.cut += 1;
  await deps.save();
  const limitMs = Math.max(0, Math.min(BEFORE_DELETE_MS - reading.spentMs, deps.leftMs()));
  const spentMs = reading.spentMs + Math.max(limitMs, SLICE_MIN_MS);
  const goesOn = spentMs < BEFORE_DELETE_MS;
  const { stripe, platform } = deps;
  const read = await storeRevenueBeforeDelete(tenantId, { stripe, platform, limitMs, goesOn });
  reading.cut = 0;
  reading.spentMs = spentMs;
  reading.done = !(read.outOfTime && goesOn);
  reading.outcome = read.complete
    ? { complete: true }
    : unfinished(read.code, read.subscriptionsLeft);
  await deps.save();
  return reading.done;
}
