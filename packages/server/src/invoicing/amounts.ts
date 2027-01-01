// The money rules of posting, crediting and paying an invoice that need no database (design part
// 15, D14 and section 4.6). Amounts are whole minor units as safe integers; sums are taken in
// `BigInt` and a result outside the safe range throws `RangeError`. `paymentStateOf` and
// `checkPayment` keep the codes of `@erp/purchasing`, which no package may import yet
// (`docs/ARCHITECTURE.md`, `.dependency-cruiser.cjs`).

import { convertAmount, isRate, normalizeRate } from '@erp/money';

function big(value: number): bigint {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`the amount ${String(value)} is not a safe integer`);
  }
  return BigInt(value);
}

function safe(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new RangeError('the result is not a safe integer');
  return result;
}

function sum(values: readonly number[]): bigint {
  return values.reduce((total, value) => total + big(value), 0n);
}

/** The exact sum of amounts; `RangeError` when it is no safe integer. */
export const amountSum = (values: readonly number[]): number => safe(sum(values));

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

/** The key of a tax row: one row per category and rate. Rates are compared as written. */
const rowKey = (row: { category: string; rate: string }): string => `${row.category}|${row.rate}`;

function byRow<T extends { category: string; rate: string }>(rows: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (map.has(rowKey(row))) throw new RangeError(`two tax rows ${rowKey(row)}`);
    map.set(rowKey(row), row);
  }
  return map;
}

export interface AmountLine {
  lineId: string;
  net: number;
  category: string;
  rate: string;
}

export interface AmountRow {
  category: string;
  rate: string;
  taxable: number;
  tax: number;
  /** Given base amounts, taken in place of a conversion (the credit that uses a row up). */
  taxableBase?: number;
  taxBase?: number;
  /** What a conversion may come to at most, with the sign of the row or 0 (an earlier credit). */
  taxableBaseLeft?: number;
  taxBaseLeft?: number;
}

export interface BaseAmounts {
  lines: { lineId: string; netBase: number }[];
  rows: { category: string; rate: string; taxableBase: number; taxBase: number }[];
  netTotalBase: number;
  taxTotalBase: number;
  totalBase: number;
}

/** `value`, but no further from 0 than `left`, when that is given. */
const upTo = (value: number, left: number | undefined): number =>
  left !== undefined && abs(big(value)) > abs(big(left)) ? left : value;

/**
 * The amounts of a document in the base currency (D14): each row's taxable and tax amount and each
 * line's net are converted, then the difference between a row's base taxable amount and the sum of
 * its lines' base nets is put on the row's largest line by absolute net (the first of equals). The
 * totals are sums of the rows. Throws `RangeError` for a line without a row, a row without a line,
 * two rows of one category and rate, and a rate other than 1 between one currency and itself.
 */
export function baseAmounts(input: {
  lines: readonly AmountLine[];
  rows: readonly AmountRow[];
  from: string;
  to: string;
  exchangeRate: string;
}): BaseAmounts {
  const { from, to, exchangeRate } = input;
  if (from === to && !(isRate(exchangeRate) && normalizeRate(exchangeRate) === '1')) {
    throw new RangeError('the rate from a currency to itself is 1');
  }
  const convert = (amount: number): number => convertAmount(amount, from, to, exchangeRate);

  const known = byRow(input.rows);
  const members = new Map<string, number[]>();
  const lines = input.lines.map((line, index) => {
    const key = rowKey(line);
    if (!known.has(key)) throw new RangeError(`the line ${line.lineId} has no tax row ${key}`);
    const list = members.get(key);
    if (list === undefined) members.set(key, [index]);
    else list.push(index);
    return { lineId: line.lineId, netBase: convert(line.net) };
  });

  const rows = input.rows.map((row) => {
    const key = rowKey(row);
    const indexes = members.get(key);
    if (indexes === undefined) throw new RangeError(`the tax row ${key} has no line`);
    const taxableBase = row.taxableBase ?? upTo(convert(row.taxable), row.taxableBaseLeft);
    const taxBase = row.taxBase ?? upTo(convert(row.tax), row.taxBaseLeft);
    let largest = indexes[0] as number;
    for (const index of indexes) {
      const net = abs(big((input.lines[index] as AmountLine).net));
      if (net > abs(big((input.lines[largest] as AmountLine).net))) largest = index;
    }
    const difference = big(taxableBase) - sum(indexes.map((i) => lines[i]?.netBase as number));
    const line = lines[largest] as { netBase: number };
    line.netBase = safe(big(line.netBase) + difference);
    return { category: row.category, rate: row.rate, taxableBase, taxBase: safe(big(taxBase)) };
  });

  const netTotal = sum(rows.map((row) => row.taxableBase));
  const taxTotal = sum(rows.map((row) => row.taxBase));
  return {
    lines,
    rows,
    netTotalBase: safe(netTotal),
    taxTotalBase: safe(taxTotal),
    totalBase: safe(netTotal + taxTotal),
  };
}

/** What is still to pay: `total - credited - paid`. */
export function openAmount(input: { total: number; credited: number; paid: number }): number {
  return safe(big(input.total) - big(input.credited) - big(input.paid));
}

export type PaymentState = 'open' | 'partial' | 'paid';

/**
 * The payment state of a posted invoice. `total` is what was owed before any payment: the invoice's
 * total minus its credits, so a credit alone does not make an invoice `'partial'`. A negative `open`
 * is money owed back to the buyer and counts as `'paid'`.
 */
export function paymentStateOf(total: number, open: number): PaymentState {
  if (open <= 0) return 'paid';
  if (open >= total) return 'open';
  return 'partial';
}

export type PaymentCheck =
  | { ok: true; openAfter: number }
  | { ok: false; code: 'amount_zero' | 'overpayment' | 'refund_exceeds' };

/**
 * Checks a payment (`amount > 0`) or a refund (`amount < 0`) against the open amount. A payment may
 * not make the open amount negative; a refund may not make it positive.
 */
export function checkPayment(open: number, amount: number): PaymentCheck {
  const before = big(open);
  const paid = big(amount);
  if (paid === 0n) return { ok: false, code: 'amount_zero' };
  const after = before - paid;
  if (paid > 0n && after < 0n) return { ok: false, code: 'overpayment' };
  if (paid < 0n && after > 0n) return { ok: false, code: 'refund_exceeds' };
  return { ok: true, openAfter: safe(after) };
}

export interface CreditRow {
  category: string;
  rate: string;
  taxable: number;
  tax: number;
}

export interface CreditedRow extends CreditRow {
  taxableBase: number;
  taxBase: number;
}

export interface CreditIssue {
  /** `null`, as `rate`, for an issue of the whole credit: its total, or the VAT it leaves. */
  category: string | null;
  rate: string | null;
  code: 'credit_exceeds' | 'credit_not_positive' | 'vat_uncredited';
}

export type CreditAmounts =
  | {
      ok: true;
      /** The credit's rows; base amounts on a row it uses up, else what is left of them. */
      rows: AmountRow[];
      /** Every row of the invoice is used up. */
      complete: boolean;
    }
  | { ok: false; issues: CreditIssue[] };

/**
 * The tax rows of a credit of an invoice. VAT is rounded per tax row, so credits rounded each for
 * itself could miss the invoice's amounts by a cent: the credit that uses up a row takes the row's
 * remaining tax and base amounts, and an earlier part takes its own, at most what remains.
 * All credits together are at most the invoice's total: a row can hold more than that when another
 * row is a discount, and its credit alone would give back money and VAT that were never charged.
 * For the same reason parts of one row can reach that total while VAT of a row is left. Nothing could
 * credit it afterwards, so the credit that would do so is refused (`vat_uncredited`); all that is
 * left, credited together, always passes.
 * `original` holds the invoice's rows, `earlier` the rows of all earlier credits (several per
 * category and rate are added up), `credit` the freshly calculated rows of this one. All three use
 * the same signs: a credit of a positive row is positive.
 */
export function creditAmounts(input: {
  original: readonly CreditedRow[];
  earlier: readonly CreditedRow[];
  credit: readonly CreditRow[];
}): CreditAmounts {
  const original = byRow(input.original);
  const credit = byRow(input.credit);

  const used = new Map<
    string,
    { taxable: bigint; tax: bigint; taxableBase: bigint; taxBase: bigint }
  >();
  for (const row of input.earlier) {
    const key = rowKey(row);
    const total = used.get(key) ?? { taxable: 0n, tax: 0n, taxableBase: 0n, taxBase: 0n };
    total.taxable += big(row.taxable);
    total.tax += big(row.tax);
    total.taxableBase += big(row.taxableBase);
    total.taxBase += big(row.taxBase);
    used.set(key, total);
  }

  const issues: CreditIssue[] = [];
  const rows: AmountRow[] = [];
  let creditTotal = 0n;
  for (const [key, row] of credit) {
    const { category, rate } = row;
    const taxable = big(row.taxable);
    let tax = big(row.tax);
    const full = original.get(key);
    const before = used.get(key);
    const whole = full === undefined ? 0n : big(full.taxable);
    const after = (before?.taxable ?? 0n) + taxable;
    const wrongSign = (value: bigint) => value !== 0n && value > 0n !== whole > 0n;
    if (
      full === undefined ||
      (taxable !== 0n && (whole === 0n || wrongSign(taxable))) ||
      abs(after) > abs(whole)
    ) {
      issues.push({ category, rate, code: 'credit_exceeds' });
      continue;
    }
    const taxLeft = big(full.tax) - (before?.tax ?? 0n);
    const result: AmountRow = { category, rate, taxable: row.taxable, tax: 0 };
    const taxableBaseLeft = big(full.taxableBase) - (before?.taxableBase ?? 0n);
    const taxBaseLeft = big(full.taxBase) - (before?.taxBase ?? 0n);
    if (after === whole) {
      tax = taxLeft;
      result.taxableBase = safe(taxableBaseLeft);
      result.taxBase = safe(taxBaseLeft);
    } else {
      if (whole > 0n ? tax > taxLeft : tax < taxLeft) tax = taxLeft;
      // Never below nothing: credits posted before this rule may have passed the invoice's.
      const orNone = (left: bigint) => safe(left !== 0n && left > 0n !== whole > 0n ? 0n : left);
      result.taxableBaseLeft = orNone(taxableBaseLeft);
      result.taxBaseLeft = orNone(taxBaseLeft);
    }
    result.tax = safe(tax);
    creditTotal += taxable + tax;
    rows.push(result);
  }
  if (issues.length > 0) return { ok: false, issues };

  const invoiceTotal = sum(input.original.flatMap((row) => [row.taxable, row.tax]));
  if (!(creditTotal > 0n || (creditTotal === 0n && invoiceTotal === 0n))) {
    return { ok: false, issues: [{ category: null, rate: null, code: 'credit_not_positive' }] };
  }
  const creditedBefore = sum(input.earlier.flatMap((row) => [row.taxable, row.tax]));
  if (creditedBefore + creditTotal > invoiceTotal) {
    return { ok: false, issues: [{ category: null, rate: null, code: 'credit_exceeds' }] };
  }
  const complete = [...original].every(
    ([key, row]) =>
      (used.get(key)?.taxable ?? 0n) + big(credit.get(key)?.taxable ?? 0) === big(row.taxable),
  );
  const taxOf = new Map(rows.map((row) => [rowKey(row), big(row.tax)]));
  const taxLeft = [...original].some(
    ([key, row]) => (used.get(key)?.tax ?? 0n) + (taxOf.get(key) ?? 0n) !== big(row.tax),
  );
  // An invoice of 0 is at its total from the start: a part of it closes nothing.
  if (invoiceTotal !== 0n && creditedBefore + creditTotal === invoiceTotal && taxLeft) {
    return { ok: false, issues: [{ category: null, rate: null, code: 'vat_uncredited' }] };
  }
  return { ok: true, rows, complete };
}
