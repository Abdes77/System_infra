// What companies paid before the webhook and the daily reading stored it (step TAB2S05e), for
// `pnpm billing:revenue`. Stripe keeps events 30 days, so this goes over its lists instead: the paid
// invoices, then the refunds, then the disputes, each newest first and through the functions of
// billing/revenue.ts. Rows are written once, so it may run again at any time.
import { authDb, type PlatformApi, type SqlRunner } from '@erp/db';
import {
  putChargeRefunds,
  putDisputeRevenue,
  putInvoiceRevenue,
  type RevenueResult,
  type StripeClient,
  stripeIdOf,
  subscriptionOfInvoice,
} from '@erp/server';
import { fleetErrorCode } from '../fleet/tick.ts';
import { storedInvoices } from './stored.ts';

const DAY_SECONDS = 86_400;
/** An invoice may be paid this long after it was made. */
const INVOICE_DAYS = 90;
/** The funds of a dispute may move this long after it was made. */
const DISPUTE_DAYS = 120;
const PAGE = 100;

const PARTS = ['invoices', 'refunds', 'disputes'] as const;
type Part = (typeof PARTS)[number];

export interface BackfillResult {
  done: boolean;
  /** Where the next call goes on; null when `done`. */
  resume: string | null;
  /** The invoices, refunds and disputes of the time asked for that were gone over. */
  read: number;
  /** The rows that are new. */
  added: number;
  /** Those of `read` that give no row: not a company's subscription, no money, not final. */
  skipped: number;
  /** Those that could not be stored: the id of the invoice, refund or dispute, and a code. */
  failed: { id: string; code: string }[];
}

/** An object of a list; `put` stores it, null when it is not of the time asked for. */
interface Item {
  id: string;
  put: (() => Promise<RevenueResult>) | null;
}

const ALREADY: RevenueResult = { added: 0, skipped: null };

/** `<part>` or `<part>:<id of the last object done>`. */
function placeOf(resume: string): { part: Part; last: string | null } {
  const [, name, last] = /^([a-z]+)(?::(\w+))?$/.exec(resume) ?? [];
  const part = PARTS.find((p) => p === name);
  if (!part) throw new RangeError('backfillRevenue: not a place to go on from');
  return { part, last: last ?? null };
}

/**
 * Goes over the lists from `resume` on until `budgetMs` is over; at least one object is done, so a
 * caller that repeats it with the answered `resume` (and the same `from` and `now`) gets to the
 * end. An object that fails is listed and passed over; a list that fails throws.
 */
export async function backfillRevenue(
  deps: { stripe: StripeClient; platform: PlatformApi; db?: SqlRunner },
  input: { from: Date; now: Date; budgetMs: number; resume?: string | null },
): Promise<BackfillResult> {
  const { stripe, platform } = deps;
  const revenue = { stripe, platform };
  const db = deps.db ?? authDb('admin');
  const end = performance.now() + input.budgetMs;
  const from = Math.floor(input.from.getTime() / 1000);
  const lte = Math.floor(input.now.getTime() / 1000);
  const made = (daysBefore: number) => ({ gte: from - daysBefore * DAY_SECONDS, lte });
  /** The charges whose refunds were read: one reading stores all of a charge. */
  const charges = new Set<string>();

  type After = { starting_after?: string };
  const pages: Record<Part, (after: After) => Promise<{ items: Item[]; more: boolean }>> = {
    async invoices(after) {
      const page = await stripe.invoices.list({
        status: 'paid',
        created: made(INVOICE_DAYS),
        limit: PAGE,
        ...after,
      });
      const stored = await storedInvoices(
        db,
        page.data.map((invoice) => invoice.id),
      );
      const items = page.data.map((invoice): Item => {
        const { id } = invoice;
        if ((invoice.status_transitions.paid_at ?? invoice.created) < from)
          return { id, put: null };
        if (stored.has(id)) return { id, put: async () => ALREADY };
        if (!subscriptionOfInvoice(invoice)) {
          return { id, put: async () => ({ added: 0, skipped: 'no_subscription' }) };
        }
        return { id, put: () => putInvoiceRevenue(revenue, id) };
      });
      return { items, more: page.has_more };
    },
    async refunds(after) {
      const page = await stripe.refunds.list({ created: made(0), limit: PAGE, ...after });
      const items = page.data.map(({ id, charge }): Item => {
        const chargeId = stripeIdOf(charge);
        return {
          id,
          async put() {
            if (!chargeId) return { added: 0, skipped: 'no_invoice' };
            if (charges.has(chargeId)) return ALREADY;
            charges.add(chargeId);
            return putChargeRefunds(revenue, chargeId);
          },
        };
      });
      return { items, more: page.has_more };
    },
    async disputes(after) {
      const page = await stripe.disputes.list({
        created: made(DISPUTE_DAYS),
        limit: PAGE,
        ...after,
      });
      const items = page.data.map(
        ({ id }): Item => ({ id, put: () => putDisputeRevenue(revenue, id) }),
      );
      return { items, more: page.has_more };
    },
  };

  const result: BackfillResult = {
    done: false,
    resume: null,
    read: 0,
    added: 0,
    skipped: 0,
    failed: [],
  };
  let moved = false;
  const start = placeOf(input.resume ?? PARTS[0]);
  for (const part of PARTS.slice(PARTS.indexOf(start.part))) {
    let last = part === start.part ? start.last : null;
    let more = true;
    while (more) {
      const stop = () => moved && performance.now() >= end;
      const pause = () => ({ ...result, resume: last ? `${part}:${last}` : part });
      if (stop()) return pause();
      const page = await pages[part](last ? { starting_after: last } : {});
      for (const { id, put } of page.items) {
        if (put) {
          if (stop()) return pause();
          result.read++;
          try {
            const { added, skipped } = await put();
            result.added += added;
            if (skipped !== null) result.skipped++;
          } catch (error) {
            result.failed.push({ id, code: fleetErrorCode(error) });
          }
        }
        last = id;
        moved = true;
      }
      more = page.more && page.items.length > 0;
    }
    moved = true;
  }
  return { ...result, done: true };
}
