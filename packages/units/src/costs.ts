// The costs of a holding (design part 48, D21). `amount` may be in any currency and is never added up;
// `base` is, in `BigInt`, so that no sum is ever rounded.
import { UnitRefusal } from './refusal.ts';
import type { Money, UnitCostEntry, UnitCostKind } from './types.ts';

/** `expected` and `over` are `null` while no expected entry stands. A kind is there when an entry of it does. */
export type UnitCostTotals = {
  total: Money;
  expected: Money | null;
  over: Money | null;
  incomplete: boolean;
  byKind: Partial<Record<UnitCostKind, { total: Money; expected: Money | null }>>;
};

/** An amount as `BigInt`. `UnitRefusal`: `amount_invalid`. */
export function exactAmount(amount: number): bigint {
  if (!Number.isSafeInteger(amount)) throw new UnitRefusal('amount_invalid');
  return BigInt(amount);
}

/** A result as money; `-0` cannot come out of a `BigInt`. `UnitRefusal`: `amount_too_large`. */
export function exactMoney(amount: bigint, currency: string): Money {
  const value = Number(amount);
  if (!Number.isSafeInteger(value)) throw new UnitRefusal('amount_too_large');
  return { amount: value, currency };
}

/** The sums of real and of expected entries, and which of the two have an entry that stands. */
type Sums = { real: bigint; expected: bigint; stands: boolean; expects: boolean };

const noSums = (): Sums => ({ real: 0n, expected: 0n, stands: false, expects: false });

function add(sums: Sums, entry: UnitCostEntry, base: bigint): void {
  if (entry.expected) sums.expected += base;
  else sums.real += base;
  if (stands(entry)) {
    sums.stands = true;
    if (entry.expected) sums.expects = true;
  }
}

/**
 * The totals of one holding. `UnitRefusal`: `mixed_holdings`, `other_currency`, `amount_invalid`,
 * `amount_too_large`.
 */
export function totalsOf(
  entries: readonly UnitCostEntry[],
  currency: string,
  holdingId?: string,
): UnitCostTotals {
  const own = holdingId === undefined ? entries : entries.filter((e) => e.holdingId === holdingId);
  if (own.some((e) => e.holdingId !== own[0]?.holdingId)) {
    throw new UnitRefusal('mixed_holdings');
  }

  const all = noSums();
  const kinds = new Map<UnitCostKind, Sums>();
  let incomplete = false;
  for (const entry of own) {
    if (entry.base !== null && entry.base.currency !== currency) {
      throw new UnitRefusal('other_currency');
    }
    if (entry.base === null && stands(entry)) incomplete = true;
    const base = entry.base === null ? 0n : exactAmount(entry.base.amount);
    const kind = kinds.get(entry.kind) ?? noSums();
    kinds.set(entry.kind, kind);
    add(all, entry, base);
    add(kind, entry, base);
  }

  const byKind: UnitCostTotals['byKind'] = {};
  for (const [kind, sums] of kinds) {
    if (!sums.stands) continue;
    byKind[kind] = {
      total: exactMoney(sums.real, currency),
      expected: sums.expects ? exactMoney(sums.expected, currency) : null,
    };
  }
  return {
    total: exactMoney(all.real, currency),
    expected: all.expects ? exactMoney(all.expected, currency) : null,
    over: all.expects ? exactMoney(all.real - all.expected, currency) : null,
    incomplete,
    byKind,
  };
}

/**
 * The outlook: the real total, and per kind something is expected of, what the expected sum exceeds the real
 * one by. It starts from `total`, so a taking back listed without its entry is in it too.
 */
export function expectedCosts(totals: UnitCostTotals): Money | null {
  if (totals.expected === null) return null;
  let sum = exactAmount(totals.total.amount);
  for (const { total, expected } of Object.values(totals.byKind)) {
    if (expected === null) continue;
    const excess = exactAmount(expected.amount) - exactAmount(total.amount);
    if (excess > 0n) sum += excess;
  }
  return exactMoney(sum, totals.total.currency);
}

/** Neither taken back nor a taking back. */
export function stands(entry: UnitCostEntry): boolean {
  return entry.reverses === null && !entry.reversed;
}

/** The same money with the opposite sign. */
function negated(money: Money): Money {
  return exactMoney(-exactAmount(money.amount), money.currency);
}

/**
 * The entry that takes `entry` back: everything a caller's row has besides, such as the rate and its day, is
 * copied. `UnitRefusal`: `is_reversal`, `already_reversed`, `amount_invalid`.
 */
export function reverseOf<T extends UnitCostEntry>(
  entry: T,
  i: { id: string; at: string; note?: string },
): T {
  if (entry.reverses !== null) throw new UnitRefusal('is_reversal');
  if (entry.reversed) throw new UnitRefusal('already_reversed');
  return {
    ...entry,
    id: i.id,
    at: i.at,
    note: i.note ?? null,
    amount: negated(entry.amount),
    base: entry.base === null ? null : negated(entry.base),
    reverses: entry.id,
    reversed: false,
  };
}
