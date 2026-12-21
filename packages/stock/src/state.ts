// The state of one product in one warehouse and the moving-average rules that change it (design
// part 16, D5, D7 to D9 and section 4.1, rules 1 to 3 and 5; spec Q16.4). A state is the quantity
// (scaled by 10^6), the value (whole minor units) and the last rate (scaled by 10^12, or `null`
// before any is known). Every function here is pure: it never mutates its input, reads no clock,
// and works in signed `BigInt` arithmetic throughout. `planMove` and `planReversal` (T16VS04B)
// are built from these functions only.
import { rateOf, roundDiv, valueAtRate, valueOf as valueOfQty } from './cost.ts';
import { QTY_LIMIT } from './quantity.ts';

/** One product in one warehouse: quantity (10^6), value (minor units), last rate (10^12) or `null`. */
export interface StockState {
  qty: bigint;
  value: bigint;
  rate: bigint | null;
}

/** The largest value a state or an entry may carry in size: `Number.MAX_SAFE_INTEGER` minor units (rule 5). */
export const MAX_VALUE = BigInt(Number.MAX_SAFE_INTEGER);

/** A fresh state of nothing: `{ qty: 0n, value: 0n, rate: null }`, a new object on every call. */
export function emptyState(): StockState {
  return { qty: 0n, value: 0n, rate: null };
}

/**
 * The key of one product in one warehouse (Q16.4): `${warehouse}|${product}`. An id that is not a
 * string, or that contains `|`, throws `RangeError` (T16VS06): with a `|` in an id two different
 * pairs would share one key (`'a|b' + 'c'` and `'a' + 'b|c'`), and ids are uuids, so such an id is
 * a programming error, never data.
 */
export function stockKey(warehouse: string, product: string): string {
  if (typeof warehouse !== 'string' || typeof product !== 'string')
    throw new RangeError('stockKey: the warehouse and the product must be strings');
  if (warehouse.includes('|') || product.includes('|'))
    throw new RangeError('stockKey: a warehouse or product id may not contain "|"');
  return `${warehouse}|${product}`;
}

export type OutResult =
  | { ok: true; value: bigint }
  | { ok: false; code: 'insufficient_stock'; available: bigint }
  | { ok: false; code: 'no_cost' };

/**
 * Rule 1, the value of `q` going out of `s = (Q, V, r)` (an issue, a transfer at its source, an
 * adjustment or count with a negative delta). `q` must be positive, else `RangeError`.
 *
 * - `q > Q` and not `allowNegative`: `insufficient_stock` with `available = Q` as it is, even when
 *   `Q` is negative or 0. This is checked before any cost, so a refused line never says `no_cost`.
 * - `q === Q` (so `Q > 0`): the whole value `V`, so the last unit takes all that remains (D5).
 * - `q < Q`: `roundDiv(q × V, Q)`, rounded half away from zero on either sign of `V`.
 * - `q > Q` (allowed): the `Q` on hand at `V` when `Q > 0` (nothing when `Q <= 0`), plus the rest,
 *   `q − max(Q, 0)`, at `valueAtRate(rest, rate)`, where `rate` is `r`, else `fallbackRate`
 *   (the product's `standard_cost` as a rate, D8), else `no_cost`.
 *
 * The returned `value` is a magnitude: the caller writes the entry `(−q, −value)`. It is signed
 * arithmetic, so a negative `V` (after a receipt of value 0 into negative stock) gives a negative
 * `value` and the entry then adds value.
 */
export function outValue(
  s: StockState,
  q: bigint,
  allowNegative: boolean,
  fallbackRate: bigint | null,
): OutResult {
  if (q <= 0n) throw new RangeError('outValue: the quantity going out must be positive');
  const { qty: Q, value: V } = s;
  if (q > Q && !allowNegative) return { ok: false, code: 'insufficient_stock', available: Q };
  if (q === Q) return { ok: true, value: V };
  if (q < Q) return { ok: true, value: roundDiv(q * V, Q) };
  const rate = s.rate ?? fallbackRate;
  if (rate === null) return { ok: false, code: 'no_cost' };
  const onHand = Q > 0n ? Q : 0n;
  return { ok: true, value: (Q > 0n ? V : 0n) + valueAtRate(q - onHand, rate) };
}

export type InResult = { ok: true; value: bigint } | { ok: false; code: 'no_cost' };

/**
 * Rule 2, the value of `q` coming in without a value of its own (an adjustment or a count that adds
 * stock, D9). `q` must be positive, else `RangeError`. `unitCost` given (anything but `null` or
 * `undefined`, so `0n` counts): `valueOf(q, unitCost)`; else the state's rate `r`:
 * `valueAtRate(q, r)`; else `fallbackRate`: `valueAtRate(q, fallbackRate)`; else `no_cost`.
 * Receipts and transfer destinations do not call this: their value is given.
 */
export function inValue(
  s: StockState,
  q: bigint,
  unitCost: bigint | null | undefined,
  fallbackRate: bigint | null,
): InResult {
  if (q <= 0n) throw new RangeError('inValue: the quantity coming in must be positive');
  if (unitCost !== null && unitCost !== undefined)
    return { ok: true, value: valueOfQty(q, unitCost) };
  const rate = s.rate ?? fallbackRate;
  if (rate === null) return { ok: false, code: 'no_cost' };
  return { ok: true, value: valueAtRate(q, rate) };
}

/**
 * Rule 3, applying the entry `(q, v)` to `s` with the rate rule (the zero rule is `zeroRule`, apart):
 * `Q' = Q + q`, `V' = V + v`. Rate: `Q' > 0`: `rateOf(V', Q')`; else after an in-entry (`q > 0n`,
 * stock still at or below 0): the entry's own `rateOf(v, q)`; else (an out-entry, or a quantity-0
 * entry such as a revaluation) the rate is unchanged. Returns a new state; `s` is never mutated.
 */
export function applyEntry(s: StockState, q: bigint, v: bigint): StockState {
  const qty = s.qty + q;
  const value = s.value + v;
  let rate = s.rate;
  if (qty > 0n) rate = rateOf(value, qty);
  else if (q > 0n) rate = rateOf(v, q);
  return { qty, value, rate };
}

/**
 * The zero rule of rule 3 (D7): a state of quantity 0 with a value that is not 0 is brought to
 * value 0. Returns the new state, rate kept, and `revaluation = −V`; the caller writes the entry
 * `(0, −V)` of type `revaluation` with line `null`. Any other state comes back as it is (the same
 * object) with `revaluation: null`.
 */
export function zeroRule(s: StockState): { state: StockState; revaluation: bigint | null } {
  if (s.qty === 0n && s.value !== 0n) {
    return { state: { qty: 0n, value: 0n, rate: s.rate }, revaluation: -s.value };
  }
  return { state: s, revaluation: null };
}

/** Rule 5, the bounds: `|Q| < QTY_LIMIT` and `|V| <= MAX_VALUE`; else the caller says `out_of_range`. */
export function withinBounds(s: StockState): boolean {
  const q = s.qty < 0n ? -s.qty : s.qty;
  const v = s.value < 0n ? -s.value : s.value;
  return q < QTY_LIMIT && v <= MAX_VALUE;
}
