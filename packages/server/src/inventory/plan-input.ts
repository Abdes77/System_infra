// The arithmetic between a stock move's stored line values and `@erp/stock` (design part 16,
// section 4.4 and step 3 of 4.5), shared by preview, posting and reversal. Pure: no database, no
// record type, no clock; inputs are never mutated. What `planMove` checks itself (a missing or
// non-positive quantity, a missing cost, the bounds) is not repeated here.
import { convertAmount } from '@erp/money';
import {
  formatQty,
  formatRate,
  type MoveKind,
  type PlanIssue,
  type PlanLine,
  parseQty,
  roundDiv,
  StockMathError,
  type StockState,
  valueOf as valueOfQty,
} from '@erp/stock';

/** The stored values of one move line. */
export interface MoveLineValues {
  id: string;
  productId: string;
  quantity: number | string | null;
  countedQuantity: number | string | null;
  unitCost: { amount: number; currency: string } | null;
}

/** What of the move's header the lines are read with. */
export interface MoveTerms {
  kind: MoveKind;
  /** The move's currency; the caller passes `base` when the move has none. */
  currency: string;
  /** The base currency of the move's legal entity. */
  base: string;
  /** From `currency` to `base`; may be `null` only when the two are the same. */
  rate: string | null;
}

export interface LineIssue {
  path: string;
  code: string;
}

interface Money {
  amount: number;
  currency: string;
}

type Field = 'quantity' | 'counted_quantity' | 'unit_cost';

/** `cost_rate` carries 12 digits after the point. */
const RATE_FACTOR = 10n ** 12n;

const quantityField = (kind: MoveKind): Field =>
  kind === 'count' ? 'counted_quantity' : 'quantity';

const linePath = (line: string, field: Field): string => `lines.${line}.${field}`;

/** Why a stored amount of minor units cannot be computed with, or `null` when it can. */
function amountIssue(amount: number): StockMathError['code'] | null {
  if (!Number.isFinite(amount)) return 'not_a_number';
  if (!Number.isInteger(amount)) return 'too_precise';
  return Number.isSafeInteger(amount) ? null : 'out_of_range';
}

/**
 * The lines of a move as `planMove` takes them. A line with an issue is left out of `lines`; every
 * issue of every line is listed. A missing quantity, count or cost stays absent. A receipt's
 * `value` is its quantity at its unit cost, rounded in the move's currency and then, for a move in
 * another currency than the base one, converted as a whole. A move in another currency without a
 * rate is a programming error and throws.
 */
export function toPlanLines(
  lines: readonly MoveLineValues[],
  terms: MoveTerms,
): { lines: PlanLine[]; issues: LineIssue[] } {
  const { kind, currency, base, rate } = terms;
  if (currency !== base && rate === null)
    throw new Error(`toPlanLines: no rate from ${currency} to ${base}`);
  const planned: PlanLine[] = [];
  const issues: LineIssue[] = [];

  for (const line of lines) {
    const before = issues.length;
    const refuse = (field: Field, code: string) =>
      issues.push({ path: linePath(line.id, field), code });
    const plan: PlanLine = { key: line.id, product: line.productId };

    const stored = kind === 'count' ? line.countedQuantity : line.quantity;
    if (stored !== null) {
      try {
        const quantity = parseQty(stored);
        if (kind === 'count') plan.counted = quantity;
        else plan.qty = quantity;
      } catch (error) {
        if (!(error instanceof StockMathError)) throw error;
        refuse(quantityField(kind), error.code);
      }
    }

    const cost = line.unitCost;
    // An issue and a transfer take their value from the stock on hand: a unit cost is ignored.
    if (cost !== null && kind !== 'issue' && kind !== 'transfer') {
      const wanted = kind === 'receipt' ? currency : base;
      const bad = cost.currency === wanted ? amountIssue(cost.amount) : 'currency_mix';
      if (bad !== null) refuse('unit_cost', bad);
      // `planMove` sees a receipt's value only, and a small negative one may have rounded to zero.
      else if (kind === 'receipt' && cost.amount < 0) refuse('unit_cost', 'out_of_range');
      else if (kind !== 'receipt') plan.unitCost = BigInt(cost.amount);
      else if (plan.qty !== undefined) {
        const value = valueOfQty(plan.qty, BigInt(cost.amount));
        if (currency === base) plan.value = value;
        else {
          try {
            // A value past the safe integers stays past them as a number, so it is refused.
            plan.value = BigInt(convertAmount(Number(value), currency, base, rate as string));
          } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            refuse('unit_cost', 'out_of_range');
          }
        }
      }
    }

    if (issues.length === before) planned.push(plan);
  }
  return { lines: planned, issues };
}

/**
 * The field a plan issue belongs to: `lines.<line id>.<field key>`, the header's `to_warehouse`
 * for the two warehouse codes, and `lines` for an issue of no line (a reversal's total).
 */
export function planIssuePath(kind: MoveKind, issue: PlanIssue): string {
  if (issue.code === 'same_warehouse' || issue.code === 'to_warehouse_required')
    return 'to_warehouse';
  if (issue.line === '') return 'lines';
  if (issue.code === 'cost_required' || issue.code === 'no_cost')
    return linePath(issue.line, 'unit_cost');
  if (issue.code === 'counted_required') return linePath(issue.line, 'counted_quantity');
  return linePath(issue.line, quantityField(kind));
}

/**
 * A balance's state as the columns store it. `averageCost` is the rate rounded to whole minor
 * units, for display: `null` without stock, without a rate, or when it is past the safe integers
 * (`costRate` keeps the exact figure).
 */
export function storedState(
  state: StockState,
  base: string,
): { onHand: string; value: Money; averageCost: Money | null; costRate: string | null } {
  const average =
    state.qty > 0n && state.rate !== null ? Number(roundDiv(state.rate, RATE_FACTOR)) : null;
  return {
    onHand: formatQty(state.qty),
    value: { amount: Number(state.value), currency: base },
    averageCost:
      average !== null && Number.isSafeInteger(average)
        ? { amount: average, currency: base }
        : null,
    costRate: state.rate === null ? null : formatRate(state.rate),
  };
}

/** The reason a posted move gets when it names none; a transfer has none. */
export function defaultReason(kind: MoveKind): string | null {
  switch (kind) {
    case 'receipt':
      return 'purchase';
    case 'issue':
      return 'sale';
    case 'adjustment':
      return 'correction';
    case 'count':
      return 'count';
    case 'transfer':
      return null;
  }
}
