// The margin of a unit, and who says how much of a price is tax (design part 48, D22). Nothing is converted
// here: the caller brings the price into the currency of the holding's legal entity before it asks.
import { exactAmount, exactMoney, expectedCosts, totalsOf } from './costs.ts';
import type { Money, UnitCostEntry, UnitMargin } from './types.ts';

/** The one order in which the readers are asked. The first answer that is not `null` counts. */
export const SALE_NET_ORDER = Object.freeze(['margin', 'consignment', 'ordinary'] as const);
export type SaleScheme = (typeof SALE_NET_ORDER)[number];

/** `posted_invoice`: the scheme was read from the posted invoice of this very sale. */
export type SaleNet = { net: Money; scheme: string; from: 'rules' | 'posted_invoice' };
/** Answers `null` for a sale that is not its own. `C` is the server's context. */
export type SaleNetReader<C = unknown> = (
  ctx: C,
  sale: { unitId: string; gross: Money; onDate: string },
) => Promise<SaleNet | null>;
/** With `taxOpen` the net price is the whole price. */
export type NetAnswer = { net: Money; scheme: string | null; taxOpen: boolean };

type Sale = { unitId: string; gross: Money; onDate: string };

async function ask<C>(
  readers: Partial<Record<SaleScheme, SaleNetReader<C>>>,
  ctx: C,
  sale: Sale,
): Promise<NetAnswer> {
  const taxOpen = { net: sale.gross, scheme: null, taxOpen: true };
  let earlierMissing = false;
  for (const scheme of SALE_NET_ORDER) {
    const reader = readers[scheme];
    if (!reader) {
      earlierMissing = true;
      continue;
    }
    let answer: SaleNet | null;
    try {
      answer = await reader(ctx, sale);
    } catch {
      // Never the next one's answer. The figure says that tax is open.
      return taxOpen;
    }
    if (answer === null) continue;
    // A scheme nobody can ask about yet might own this sale, unless the invoice has said.
    if (earlierMissing && answer.from !== 'posted_invoice') return taxOpen;
    return { net: answer.net, scheme: answer.scheme, taxOpen: false };
  }
  return taxOpen;
}

/** The price without tax, by the readers there are. A scheme that is not in the list is a `RangeError`. */
export function netOf<C>(
  readers: Partial<Record<SaleScheme, SaleNetReader<C>>>,
  ctx: C,
  sale: Sale,
): Promise<NetAnswer> {
  const known: readonly string[] = SALE_NET_ORDER;
  const unknown = Object.keys(readers).find((key) => !known.includes(key));
  if (unknown !== undefined) throw new RangeError(`netOf: no sale scheme "${unknown}"`);
  return ask(readers, ctx, sale);
}

/**
 * The margin of one holding: the entries of others are left out. `incomplete` has no margin, and no net price
 * when the price is what has no rate. `UnitRefusal`: as `totalsOf`.
 */
export function marginOf(i: {
  holdingId: string;
  periodId: string | null;
  currency: string;
  net: NetAnswer;
  costs: readonly UnitCostEntry[];
}): UnitMargin {
  const { holdingId, periodId, currency } = i;
  const totals = totalsOf(i.costs, currency, holdingId);
  const price = i.net.net.currency === currency ? exactAmount(i.net.net.amount) : null;
  const incomplete = price === null || totals.incomplete;
  const left = (costs: Money): Money | null =>
    incomplete ? null : exactMoney((price as bigint) - exactAmount(costs.amount), currency);
  const outlook = expectedCosts(totals);
  return {
    holdingId,
    periodId,
    state: incomplete ? 'incomplete' : i.net.taxOpen ? 'tax_open' : 'complete',
    scheme: i.net.scheme,
    net: price === null ? null : exactMoney(price, currency),
    costs: totals.total,
    margin: left(totals.total),
    expected: outlook && { costs: outlook, margin: left(outlook) },
  };
}
