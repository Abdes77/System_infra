// The margin of a unit, and who says how much of a price is tax (design part 48, D22). The signatures are
// final (TIP9S01); TIP9S06 writes the rules.
import { pending } from './pending.ts';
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

/** The price without tax, by the readers there are. */
export function netOf<C>(
  readers: Partial<Record<SaleScheme, SaleNetReader<C>>>,
  ctx: C,
  sale: { unitId: string; gross: Money; onDate: string },
): Promise<NetAnswer> {
  return pending('TIP9S06', readers, ctx, sale);
}

export function marginOf(i: {
  holdingId: string;
  periodId: string | null;
  currency: string;
  net: NetAnswer;
  costs: readonly UnitCostEntry[];
}): UnitMargin {
  return pending('TIP9S06', i);
}
