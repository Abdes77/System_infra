// Exact document calculation (design part 15, D14 and section 4.1): line nets, the VAT breakdown
// per category and rate (EN 16931 BR-CO-17) and the totals, in whole minor units of one currency.
// All arithmetic is `BigInt`; every input number is first turned into its exact decimal text, so
// the browser (the line editor) and the server (the posting) give the same cent. The rules and the
// error order are the ones stated in `test/calc-reference.ts`. Pure: no clock, no I/O, inputs are
// never changed. Erasable TypeScript only (plain `node` loads this file).

import { TAX_CATEGORIES } from './categories.ts';
import type { TaxCategory } from './types.ts';

export interface CalcLine {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  category: TaxCategory;
  rate: string;
}

export interface Calculation {
  lines: { net: number }[];
  breakdown: { category: TaxCategory; rate: string; taxable: number; tax: number }[];
  netTotal: number;
  taxTotal: number;
  total: number;
}

export type TaxCalcErrorCode = 'too_precise' | 'out_of_range' | 'empty';

/** A refused calculation: `code` says why, `line` is the input index of the line, or `null`. */
export class TaxCalcError extends Error {
  readonly code: TaxCalcErrorCode;
  readonly line: number | null;

  constructor(code: TaxCalcErrorCode, line: number | null) {
    super(line === null ? `tax calculation: ${code}` : `tax calculation: ${code} on line ${line}`);
    this.name = 'TaxCalcError';
    this.code = code;
    this.line = line;
  }
}

const RATE_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
/** 10^6: the scale of a quantity, and 100 % at the scale of a discount (10^4). */
const MILLION = 1_000_000n;
/** 10^12: quantity scale (10^6) × percent scale (10^6). */
const NET_SCALE = 1_000_000_000_000n;
/** 10^6: 100 % at the scale of a rate (10^4). */
const RATE_SCALE = 1_000_000n;

/**
 * The plain decimal text of `n`: JavaScript's shortest round-trip text (`String(n)`) with any
 * exponent written out, no trailing zeros, no `+`, `-0` as `'0'`. `null` when `n` is not finite
 * or has more than `maxDigits` digits after the point, and when `maxDigits` is not a whole number
 * of zero or more.
 */
export function toDecimalString(n: number, maxDigits: number): string | null {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  if (typeof maxDigits !== 'number' || !Number.isSafeInteger(maxDigits) || maxDigits < 0) {
    return null;
  }
  if (n === 0) return '0';
  const negative = n < 0;
  const text = String(Math.abs(n));
  let integer: string;
  let fraction: string;
  const e = text.indexOf('e');
  if (e < 0) {
    const point = text.indexOf('.');
    integer = point < 0 ? text : text.slice(0, point);
    fraction = point < 0 ? '' : text.slice(point + 1);
  } else {
    const mantissa = text.slice(0, e);
    const exponent = Number(text.slice(e + 1));
    const point = mantissa.indexOf('.');
    const digits = point < 0 ? mantissa : mantissa.slice(0, point) + mantissa.slice(point + 1);
    const at = (point < 0 ? mantissa.length : point) + exponent;
    if (at <= 0) {
      integer = '0';
      fraction = '0'.repeat(-at) + digits;
    } else if (at >= digits.length) {
      integer = digits + '0'.repeat(at - digits.length);
      fraction = '';
    } else {
      integer = digits.slice(0, at);
      fraction = digits.slice(at);
    }
  }
  fraction = fraction.replace(/0+$/, '');
  if (fraction.length > maxDigits) return null;
  const body = fraction === '' ? integer : `${integer}.${fraction}`;
  return negative ? `-${body}` : body;
}

/** `text × 10^scale` as an exact integer; `text` is a plain decimal with at most `scale` decimals. */
function scaled(text: string, scale: number): bigint {
  const negative = text.startsWith('-');
  const magnitude = negative ? text.slice(1) : text;
  const point = magnitude.indexOf('.');
  const integer = point < 0 ? magnitude : magnitude.slice(0, point);
  const fraction = point < 0 ? '' : magnitude.slice(point + 1);
  const value = BigInt(integer + fraction.padEnd(scale, '0'));
  return negative ? -value : value;
}

/** `numerator / denominator` (denominator > 0) rounded half away from zero. */
function divideHalfAway(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  let quotient = magnitude / denominator;
  if ((magnitude % denominator) * 2n >= denominator) quotient += 1n;
  return negative ? -quotient : quotient;
}

function isSafe(value: bigint): boolean {
  return value <= MAX_SAFE && value >= -MAX_SAFE;
}

/** The exact factors of a line's net: quantity × 10^6, the price, (100 − discount) × 10^4. */
type NetFactors = { quantity: bigint; price: bigint; keep: bigint };

/** Validates quantity, unit price and discount, in that order; the error carries `line`. */
function netFactors(
  line: Pick<CalcLine, 'quantity' | 'unitPrice' | 'discountPercent'>,
  index: number | null,
): NetFactors {
  if (typeof line !== 'object' || line === null) throw new TaxCalcError('out_of_range', index);
  const { quantity, unitPrice } = line;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity)) {
    throw new TaxCalcError('out_of_range', index);
  }
  const quantityText = toDecimalString(quantity, 6);
  if (quantityText === null) throw new TaxCalcError('too_precise', index);

  if (typeof unitPrice !== 'number' || !Number.isSafeInteger(unitPrice)) {
    throw new TaxCalcError('out_of_range', index);
  }

  const discount = line.discountPercent ?? 0;
  if (typeof discount !== 'number' || !Number.isFinite(discount)) {
    throw new TaxCalcError('out_of_range', index);
  }
  if (discount < 0 || discount > 100) throw new TaxCalcError('out_of_range', index);
  const discountText = toDecimalString(discount, 4);
  if (discountText === null) throw new TaxCalcError('too_precise', index);

  return {
    quantity: scaled(quantityText, 6),
    price: BigInt(unitPrice),
    keep: MILLION - scaled(discountText, 4),
  };
}

/** The net of a line, rounded half away from zero to whole minor units. */
function netOf(factors: NetFactors): bigint {
  return divideHalfAway(factors.quantity * factors.price * factors.keep, NET_SCALE);
}

/** A rate written the normalized way and its value × 10^4. */
type NormalRate = { text: string; value: bigint };

function normalizeRate(rate: unknown, index: number): NormalRate {
  if (typeof rate !== 'string') throw new TaxCalcError('out_of_range', index);
  const parts = RATE_PATTERN.exec(rate);
  if (parts === null) throw new TaxCalcError('out_of_range', index);
  const integer = (parts[1] as string).replace(/^0+(?=\d)/, '');
  const fraction = (parts[2] ?? '').replace(/0+$/, '');
  const whole = BigInt(integer);
  if (whole > 100n || (whole === 100n && fraction !== '')) {
    throw new TaxCalcError('out_of_range', index);
  }
  if (fraction.length > 4) throw new TaxCalcError('too_precise', index);
  return {
    text: fraction === '' ? integer : `${integer}.${fraction}`,
    value: BigInt(integer + fraction.padEnd(4, '0')),
  };
}

/**
 * The net of one line from quantity, unit price and discount only (a line editor may ask before a
 * tax code is chosen). Throws `TaxCalcError` with `line: null` (`out_of_range` when `line` is not
 * an object).
 */
export function lineNet(
  line: Pick<CalcLine, 'quantity' | 'unitPrice' | 'discountPercent'>,
): number {
  const net = netOf(netFactors(line, null));
  if (!isSafe(net)) throw new TaxCalcError('out_of_range', null);
  return Number(net);
}

type Checked = { factors: NetFactors; category: TaxCategory; rate: NormalRate };
type Row = { category: TaxCategory; rate: NormalRate; taxable: bigint; tax: bigint };

/**
 * Line nets, the VAT breakdown (one row per category and rate, tax on the row's sum of nets) and
 * the totals. Throws `TaxCalcError`: `out_of_range` (line `null`) when `lines` is not an array;
 * `empty`; then the first failing field of the first failing line (fields in the order quantity,
 * unit price, discount, rate, category; a line that is not an object fails at once); then the
 * first net that is not a safe integer; then a row or total that is not one (`line: null`).
 */
export function calculateDocument(lines: readonly CalcLine[]): Calculation {
  if (!Array.isArray(lines)) throw new TaxCalcError('out_of_range', null);
  if (lines.length === 0) throw new TaxCalcError('empty', null);

  const checked: Checked[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as CalcLine;
    const factors = netFactors(line, i);
    const rate = normalizeRate(line.rate, i);
    const category = line.category;
    if (typeof category !== 'string' || !TAX_CATEGORIES.includes(category)) {
      throw new TaxCalcError('out_of_range', i);
    }
    checked.push({ factors, category, rate });
  }

  const nets: bigint[] = [];
  for (let i = 0; i < checked.length; i++) {
    const net = netOf((checked[i] as Checked).factors);
    if (!isSafe(net)) throw new TaxCalcError('out_of_range', i);
    nets.push(net);
  }

  const byKey = new Map<string, Row>();
  for (let i = 0; i < checked.length; i++) {
    const { category, rate } = checked[i] as Checked;
    const key = `${category}|${rate.text}`;
    let row = byKey.get(key);
    if (row === undefined) {
      row = { category, rate, taxable: 0n, tax: 0n };
      byKey.set(key, row);
    }
    row.taxable += nets[i] as bigint;
  }
  const rows = [...byKey.values()].sort((a, b) => {
    if (a.category !== b.category) return a.category < b.category ? -1 : 1;
    return a.rate.value === b.rate.value ? 0 : a.rate.value < b.rate.value ? -1 : 1;
  });

  let netTotal = 0n;
  let taxTotal = 0n;
  for (const row of rows) {
    if (!isSafe(row.taxable)) throw new TaxCalcError('out_of_range', null);
    row.tax = divideHalfAway(row.taxable * row.rate.value, RATE_SCALE);
    if (!isSafe(row.tax)) throw new TaxCalcError('out_of_range', null);
    netTotal += row.taxable;
    taxTotal += row.tax;
  }
  const total = netTotal + taxTotal;
  if (!isSafe(netTotal) || !isSafe(taxTotal) || !isSafe(total)) {
    throw new TaxCalcError('out_of_range', null);
  }

  return {
    lines: nets.map((net) => ({ net: Number(net) })),
    breakdown: rows.map((row) => ({
      category: row.category,
      rate: row.rate.text,
      taxable: Number(row.taxable),
      tax: Number(row.tax),
    })),
    netTotal: Number(netTotal),
    taxTotal: Number(taxTotal),
    total: Number(total),
  };
}
