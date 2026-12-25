// The costs of a holding (design part 48, D21). `amount` may be in any currency and is never added up;
// `base` is. The signatures are final (TIP9S01); TIP9S06 writes the rules.
import { pending } from './pending.ts';
import type { Money, UnitCostEntry, UnitCostKind } from './types.ts';

/** `expected` and `over` are `null` while no expected entry stands. A kind is there when an entry of it does. */
export type UnitCostTotals = {
  total: Money;
  expected: Money | null;
  over: Money | null;
  incomplete: boolean;
  byKind: Partial<Record<UnitCostKind, { total: Money; expected: Money | null }>>;
};

/**
 * The totals of one holding. `UnitRefusal`: `mixed_holdings`, `other_currency`, `amount_invalid`,
 * `amount_too_large`.
 */
export function totalsOf(
  entries: readonly UnitCostEntry[],
  currency: string,
  holdingId?: string,
): UnitCostTotals {
  return pending('TIP9S06', entries, currency, holdingId);
}

/** The outlook: each kind something is expected of with the larger of real and expected. */
export function expectedCosts(totals: UnitCostTotals): Money | null {
  return pending('TIP9S06', totals);
}

/** Neither taken back nor a taking back. */
export function stands(entry: UnitCostEntry): boolean {
  return pending('TIP9S06', entry);
}

/** The entry that takes `entry` back. `UnitRefusal`: `is_reversal`, `already_reversed`. */
export function reverseOf<T extends UnitCostEntry>(
  entry: T,
  i: { id: string; at: string; note?: string },
): T {
  return pending('TIP9S06', entry, i);
}
