// The slow reference for `calculateDocument` (design part 15, D14): the same arithmetic done on
// decimal strings, digit by digit, the way it is done on paper. It uses no big-integer type and
// imports nothing, so it cannot share a mistake with the code under test. The digit helpers are
// adapted from `packages/money/test/reference.ts`.
//
// The rules (T15TS05 implements exactly these):
//
// - A line is `{ quantity: number; unitPrice: number; discountPercent?: number | null; category;
//   rate: string }`.
//   - `quantity`: not finite → `out_of_range`; more than 6 decimals in JavaScript's shortest
//     round-trip text (`String(n)`, exponent expanded) → `too_precise`. Negative allowed.
//   - `unitPrice`: whole minor units; not a safe integer → `out_of_range`. Negative allowed.
//   - `discountPercent`: `null`/absent is 0; not finite or outside 0 to 100 → `out_of_range`;
//     more than 4 decimals → `too_precise`.
//   - `rate`: a decimal text `^\d+(\.\d+)?$` from 0 to 100, else `out_of_range`; more than 4
//     decimals once trailing zeros are dropped → `too_precise`. `'25'`, `'25.0'` and `'25.00'`
//     are one rate, written `'25'` (no trailing zeros, no trailing point, no leading zeros) in
//     the breakdown.
//   - `category`: one of `S Z E AE K G O L M`, else `out_of_range`.
// - net = quantity × unitPrice × (100 − discount) / 100, rounded half away from zero to a whole
//   number; never `-0`.
// - Breakdown: one row per category and normalized rate; `taxable` = Σ nets of its lines; `tax` =
//   taxable × rate / 100 rounded half away from zero (EN 16931 BR-CO-17: per row, not per line);
//   rows ordered by category text (`AE`, `E`, `G`, `K`, `L`, `M`, `O`, `S`, `Z`), then by rate as
//   a number, ascending. `netTotal` = Σ nets, `taxTotal` = Σ tax, `total` = their sum. `lines`
//   keeps the input order.
// - Errors, in this order: an empty list → `empty`; then every line is validated, in line order,
//   fields in the order above, and the first failing field of the first failing line wins (with
//   that line's index); then nets in line order: a net that is not a safe integer →
//   `out_of_range` with its line; then rows in breakdown order, then the three totals: not a safe
//   integer → `out_of_range` with no line (`null`).

export type RefCode = 'empty' | 'too_precise' | 'out_of_range';

export type RefLine = {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  category: string;
  rate: string;
};

export type RefError = { error: RefCode; line: number | null };

export type RefRow = { category: string; rate: string; taxable: string; tax: string };

export type RefResult = {
  lines: { net: string }[];
  breakdown: RefRow[];
  netTotal: string;
  taxTotal: string;
  total: string;
};

export const REF_CATEGORIES: readonly string[] = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M'];

const MAX_SAFE_TEXT = '9007199254740991';
const RATE_PATTERN = /^(\d+)(?:\.(\d+))?$/;
const HUNDRED_AT_FOUR = '1000000';

/** Digits without leading zeros; `'0'` for nothing or only zeros. */
function stripZeros(digits: string): string {
  const s = digits.replace(/^0+/, '');
  return s === '' ? '0' : s;
}

/** True when the digit string `a` is at most `b` (both without leading zeros). */
function atMost(a: string, b: string): boolean {
  return a.length !== b.length ? a.length < b.length : a <= b;
}

/** Schoolbook multiplication of two digit strings. */
function multiplyDigits(a: string, b: string): string {
  const out: number[] = new Array(a.length + b.length).fill(0);
  for (let i = a.length - 1; i >= 0; i--) {
    const x = a.charCodeAt(i) - 48;
    for (let j = b.length - 1; j >= 0; j--) {
      const pos = i + j + 1;
      const sum = (out[pos] as number) + x * (b.charCodeAt(j) - 48);
      out[pos] = sum % 10;
      out[pos - 1] = (out[pos - 1] as number) + Math.floor(sum / 10);
    }
  }
  return stripZeros(out.join(''));
}

/** Adds one to a digit string. */
function addOne(digits: string): string {
  const out = digits.split('');
  let i = out.length - 1;
  while (i >= 0 && out[i] === '9') {
    out[i] = '0';
    i--;
  }
  if (i < 0) return `1${out.join('')}`;
  out[i] = String.fromCharCode((out[i] as string).charCodeAt(0) + 1);
  return out.join('');
}

/** Column addition of two digit strings. */
function addDigits(a: string, b: string): string {
  const width = Math.max(a.length, b.length);
  const x = a.padStart(width, '0');
  const y = b.padStart(width, '0');
  let carry = 0;
  let out = '';
  for (let i = width - 1; i >= 0; i--) {
    const sum = x.charCodeAt(i) - 48 + (y.charCodeAt(i) - 48) + carry;
    out = String(sum % 10) + out;
    carry = sum >= 10 ? 1 : 0;
  }
  return stripZeros(carry ? `1${out}` : out);
}

/** Column subtraction `a − b` of two digit strings where `b` is at most `a`. */
function subtractDigits(a: string, b: string): string {
  const y = b.padStart(a.length, '0');
  let borrow = 0;
  let out = '';
  for (let i = a.length - 1; i >= 0; i--) {
    let diff = a.charCodeAt(i) - 48 - (y.charCodeAt(i) - 48) - borrow;
    borrow = diff < 0 ? 1 : 0;
    if (diff < 0) diff += 10;
    out = String(diff) + out;
  }
  return stripZeros(out);
}

/**
 * `digits × 10^(−dropped)` rounded half away from zero (on a magnitude, "half up" is "half away
 * from zero" on the signed value).
 */
function roundDropped(digits: string, dropped: number): string {
  if (dropped <= 0) return stripZeros(digits + '0'.repeat(-dropped));
  const padded = digits.padStart(dropped + 1, '0');
  const kept = padded.slice(0, padded.length - dropped);
  const firstDropped = padded.charAt(padded.length - dropped);
  return stripZeros(firstDropped >= '5' ? addOne(kept) : kept);
}

/** A signed decimal integer: `'-12'`, `'0'`, `'7'`. */
function signed(negative: boolean, magnitude: string): string {
  return negative && magnitude !== '0' ? `-${magnitude}` : magnitude;
}

function magnitudeOf(value: string): string {
  return value.startsWith('-') ? value.slice(1) : value;
}

/** The sum of two signed decimal integers. */
function addSigned(a: string, b: string): string {
  const aNegative = a.startsWith('-');
  const bNegative = b.startsWith('-');
  const x = magnitudeOf(a);
  const y = magnitudeOf(b);
  if (aNegative === bNegative) return signed(aNegative, addDigits(x, y));
  if (atMost(y, x)) return signed(aNegative, subtractDigits(x, y));
  return signed(bNegative, subtractDigits(y, x));
}

function isSafe(value: string): boolean {
  return atMost(magnitudeOf(value), MAX_SAFE_TEXT);
}

/**
 * The plain decimal text of a finite number's magnitude: JavaScript's shortest round-trip text
 * (`String(n)`) with any exponent written out. Returns the integer and fraction digits.
 */
function plainDigits(n: number): { integer: string; fraction: string } {
  const text = String(Math.abs(n));
  const e = text.indexOf('e');
  if (e < 0) {
    const point = text.indexOf('.');
    return point < 0
      ? { integer: text, fraction: '' }
      : { integer: text.slice(0, point), fraction: text.slice(point + 1) };
  }
  const mantissa = text.slice(0, e);
  const exponent = Number(text.slice(e + 1));
  const point = mantissa.indexOf('.');
  const digits = point < 0 ? mantissa : mantissa.slice(0, point) + mantissa.slice(point + 1);
  const at = (point < 0 ? mantissa.length : point) + exponent;
  if (at <= 0) return { integer: '0', fraction: '0'.repeat(-at) + digits };
  if (at >= digits.length)
    return { integer: digits + '0'.repeat(at - digits.length), fraction: '' };
  return { integer: digits.slice(0, at), fraction: digits.slice(at) };
}

/** A checked line: its exact factors as digit strings. */
type Checked = {
  negative: boolean;
  quantity: string;
  quantityScale: number;
  price: string;
  keepAtFour: string;
  category: string;
  rate: string;
};

/** The normalized rate text, or the error code of a rate that is not one. */
function normalizeRate(rate: unknown): string | RefCode {
  if (typeof rate !== 'string') return 'out_of_range';
  const parts = RATE_PATTERN.exec(rate);
  if (parts === null) return 'out_of_range';
  const integer = stripZeros(parts[1] as string);
  const fraction = (parts[2] ?? '').replace(/0+$/, '');
  if (!atMost(integer, '100') || (integer === '100' && fraction !== '')) return 'out_of_range';
  if (fraction.length > 4) return 'too_precise';
  return fraction === '' ? integer : `${integer}.${fraction}`;
}

function checkLine(line: RefLine): Checked | RefCode {
  const { quantity, unitPrice, category } = line;
  if (typeof quantity !== 'number' || !Number.isFinite(quantity)) return 'out_of_range';
  const q = plainDigits(quantity);
  if (q.fraction.length > 6) return 'too_precise';

  if (typeof unitPrice !== 'number' || !Number.isSafeInteger(unitPrice)) return 'out_of_range';

  const discount = line.discountPercent ?? 0;
  if (typeof discount !== 'number' || !Number.isFinite(discount)) return 'out_of_range';
  if (discount < 0 || discount > 100) return 'out_of_range';
  const d = plainDigits(discount);
  if (d.fraction.length > 4) return 'too_precise';

  const rate = normalizeRate(line.rate);
  if (rate === 'out_of_range' || rate === 'too_precise') return rate;

  if (typeof category !== 'string' || !REF_CATEGORIES.includes(category)) return 'out_of_range';

  const discountAtFour = stripZeros(d.integer + d.fraction.padEnd(4, '0'));
  return {
    negative: quantity < 0 !== unitPrice < 0,
    quantity: stripZeros(q.integer + q.fraction),
    quantityScale: q.fraction.length,
    price: String(Math.abs(unitPrice)),
    keepAtFour: subtractDigits(HUNDRED_AT_FOUR, discountAtFour),
    category,
    rate,
  };
}

/** The line's net: quantity × price × keep / 10^(quantity scale + 4 + 2), rounded. */
function netOf(line: Checked): string {
  const exact = multiplyDigits(multiplyDigits(line.quantity, line.price), line.keepAtFour);
  return signed(line.negative, roundDropped(exact, line.quantityScale + 6));
}

/** taxable × rate / 100, rounded. */
function taxOf(taxable: string, rate: string): string {
  const point = rate.indexOf('.');
  const rateDigits = point < 0 ? rate : rate.slice(0, point) + rate.slice(point + 1);
  const scale = point < 0 ? 0 : rate.length - point - 1;
  const exact = multiplyDigits(magnitudeOf(taxable), stripZeros(rateDigits));
  return signed(taxable.startsWith('-'), roundDropped(exact, scale + 2));
}

/** Compares two normalized rates as numbers: negative, zero or positive. */
function compareRates(a: string, b: string): number {
  const [ai = '0', af = ''] = a.split('.');
  const [bi = '0', bf = ''] = b.split('.');
  if (ai !== bi) return atMost(ai, bi) ? -1 : 1;
  const x = af.padEnd(4, '0');
  const y = bf.padEnd(4, '0');
  return x === y ? 0 : x < y ? -1 : 1;
}

export function refCalculate(lines: readonly RefLine[]): RefError | RefResult {
  if (lines.length === 0) return { error: 'empty', line: null };

  const checked: Checked[] = [];
  for (let i = 0; i < lines.length; i++) {
    const result = checkLine(lines[i] as RefLine);
    if (typeof result === 'string') return { error: result, line: i };
    checked.push(result);
  }

  const nets: string[] = [];
  for (let i = 0; i < checked.length; i++) {
    const net = netOf(checked[i] as Checked);
    if (!isSafe(net)) return { error: 'out_of_range', line: i };
    nets.push(net);
  }

  const rows: RefRow[] = [];
  for (let i = 0; i < checked.length; i++) {
    const { category, rate } = checked[i] as Checked;
    let row = rows.find((r) => r.category === category && r.rate === rate);
    if (row === undefined) {
      row = { category, rate, taxable: '0', tax: '0' };
      rows.push(row);
    }
    row.taxable = addSigned(row.taxable, nets[i] as string);
  }
  rows.sort((a, b) =>
    a.category !== b.category ? (a.category < b.category ? -1 : 1) : compareRates(a.rate, b.rate),
  );

  let netTotal = '0';
  let taxTotal = '0';
  for (const row of rows) {
    if (!isSafe(row.taxable)) return { error: 'out_of_range', line: null };
    row.tax = taxOf(row.taxable, row.rate);
    if (!isSafe(row.tax)) return { error: 'out_of_range', line: null };
    netTotal = addSigned(netTotal, row.taxable);
    taxTotal = addSigned(taxTotal, row.tax);
  }
  const total = addSigned(netTotal, taxTotal);
  if (!isSafe(netTotal) || !isSafe(taxTotal) || !isSafe(total)) {
    return { error: 'out_of_range', line: null };
  }

  return { lines: nets.map((net) => ({ net })), breakdown: rows, netTotal, taxTotal, total };
}
