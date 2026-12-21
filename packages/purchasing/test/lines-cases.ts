// Fixed cases of `lines.ts` (design part 17, section 4.1, rule 1). Each expected value is derived
// by hand. Quantities are scaled by 10^6. `basics-run.ts` runs every case in happy-dom and in node.
import type { BasicsCase } from './math-cases.ts';

const Q = 1_000_000n;

/** 10 ordered, 2 cancelled, 3 received, 1 invoiced: 5 open. */
const L = { ordered: 10n * Q, cancelled: 2n * Q, received: 3n * Q, invoiced: 1n * Q };
/** Received in full: 10 ordered, 2 cancelled, 8 received. */
const F = { ordered: 10n * Q, cancelled: 2n * Q, received: 8n * Q, invoiced: 0n };
/** Nothing received yet. */
const Z = { ordered: 10n * Q, cancelled: 0n, received: 0n, invoiced: 0n };
/** Cancelled in full. */
const C = { ordered: 10n * Q, cancelled: 10n * Q, received: 0n, invoiced: 0n };
/** Received beyond what was ordered (allowed by an earlier rule or a correction). */
const O = { ordered: 10n * Q, cancelled: 0n, received: 12n * Q, invoiced: 0n };

export const LINES_CASES: readonly BasicsCase[] = [
  // openQuantity
  {
    why: 'openQuantity is ordered - cancelled - received',
    fn: 'openQuantity',
    args: [L],
    expected: { value: 5n * Q },
  },
  {
    why: 'openQuantity of an over-received line is 0, never below',
    fn: 'openQuantity',
    args: [O],
    expected: { value: 0n },
  },
  {
    why: 'openQuantity of a line cancelled in full is 0',
    fn: 'openQuantity',
    args: [C],
    expected: { value: 0n },
  },
  {
    why: 'openQuantity keeps fractions: 2.5 ordered, 1.25 received is 1.25',
    fn: 'openQuantity',
    args: [{ ordered: 2_500_000n, cancelled: 0n, received: 1_250_000n, invoiced: 0n }],
    expected: { value: 1_250_000n },
  },
  // checkReceipt
  {
    why: 'checkReceipt of the whole open quantity is ok',
    fn: 'checkReceipt',
    args: [L, 5n * Q],
    expected: { value: { ok: true, after: { ...L, received: 8n * Q } } },
  },
  {
    why: 'checkReceipt of the smallest step is ok',
    fn: 'checkReceipt',
    args: [L, 1n],
    expected: { value: { ok: true, after: { ...L, received: 3n * Q + 1n } } },
  },
  {
    why: 'checkReceipt one step beyond the open quantity is over_receipt with available',
    fn: 'checkReceipt',
    args: [L, 5n * Q + 1n],
    expected: { value: { ok: false, code: 'over_receipt', available: 5n * Q } },
  },
  {
    why: 'checkReceipt of 0 is quantity_positive with available',
    fn: 'checkReceipt',
    args: [L, 0n],
    expected: { value: { ok: false, code: 'quantity_positive', available: 5n * Q } },
  },
  {
    why: 'checkReceipt of a negative quantity is quantity_positive',
    fn: 'checkReceipt',
    args: [L, -1n],
    expected: { value: { ok: false, code: 'quantity_positive', available: 5n * Q } },
  },
  {
    why: 'checkReceipt on an over-received line is over_receipt, available below 0',
    fn: 'checkReceipt',
    args: [O, 1n],
    expected: { value: { ok: false, code: 'over_receipt', available: -2n * Q } },
  },
  {
    why: 'checkReceipt on a line cancelled in full is over_receipt with available 0',
    fn: 'checkReceipt',
    args: [C, 1n],
    expected: { value: { ok: false, code: 'over_receipt', available: 0n } },
  },
  // checkReceiptReversal
  {
    why: 'checkReceiptReversal down to the invoiced quantity is ok',
    fn: 'checkReceiptReversal',
    args: [L, 2n * Q],
    expected: { value: { ok: true, after: { ...L, received: 1n * Q } } },
  },
  {
    why: 'checkReceiptReversal below the invoiced quantity is already_invoiced with available',
    fn: 'checkReceiptReversal',
    args: [L, 2n * Q + 1n],
    expected: { value: { ok: false, code: 'already_invoiced', available: 2n * Q } },
  },
  {
    why: 'checkReceiptReversal of everything on a line not invoiced is ok',
    fn: 'checkReceiptReversal',
    args: [F, 8n * Q],
    expected: { value: { ok: true, after: { ...F, received: 0n } } },
  },
  {
    why: 'checkReceiptReversal of 0 is out_of_range',
    fn: 'checkReceiptReversal',
    args: [L, 0n],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'checkReceiptReversal of a negative quantity is out_of_range',
    fn: 'checkReceiptReversal',
    args: [L, -1n * Q],
    expected: { throws: 'out_of_range' },
  },
  // closeLine
  {
    why: 'closeLine cancels the open quantity',
    fn: 'closeLine',
    args: [L],
    expected: { value: { ...L, cancelled: 7n * Q } },
  },
  {
    why: 'closeLine of an untouched line cancels everything',
    fn: 'closeLine',
    args: [Z],
    expected: { value: { ...Z, cancelled: 10n * Q } },
  },
  {
    why: 'closeLine of an over-received line changes nothing',
    fn: 'closeLine',
    args: [O],
    expected: { value: { ...O } },
  },
  // receiptStateOf
  {
    why: 'receiptStateOf of no lines is none',
    fn: 'receiptStateOf',
    args: [[]],
    expected: { value: 'none' },
  },
  {
    why: 'receiptStateOf with nothing received is none',
    fn: 'receiptStateOf',
    args: [[Z, C]],
    expected: { value: 'none' },
  },
  {
    why: 'receiptStateOf of a line received in part is partial',
    fn: 'receiptStateOf',
    args: [[L]],
    expected: { value: 'partial' },
  },
  {
    why: 'receiptStateOf of a line received in full is full',
    fn: 'receiptStateOf',
    args: [[F]],
    expected: { value: 'full' },
  },
  {
    why: 'receiptStateOf with one line received and one not is partial',
    fn: 'receiptStateOf',
    args: [[F, Z]],
    expected: { value: 'partial' },
  },
  {
    why: 'receiptStateOf ignores a line cancelled in full: full',
    fn: 'receiptStateOf',
    args: [[F, C]],
    expected: { value: 'full' },
  },
  {
    why: 'receiptStateOf of an over-received line is full',
    fn: 'receiptStateOf',
    args: [[O]],
    expected: { value: 'full' },
  },
  // invoiceStateOf (three-way view)
  {
    why: 'invoiceStateOf of no lines is none',
    fn: 'invoiceStateOf',
    args: [[]],
    expected: { value: 'none' },
  },
  {
    why: 'invoiceStateOf of a line received but not invoiced is none',
    fn: 'invoiceStateOf',
    args: [[F]],
    expected: { value: 'none' },
  },
  {
    why: 'invoiceStateOf of a line invoiced in part is partial',
    fn: 'invoiceStateOf',
    args: [[L]],
    expected: { value: 'partial' },
  },
  {
    why: 'invoiceStateOf with everything received invoiced is full',
    fn: 'invoiceStateOf',
    args: [[{ ...F, invoiced: 8n * Q }]],
    expected: { value: 'full' },
  },
  {
    why: 'invoiceStateOf is full when the other line has nothing received nor invoiced',
    fn: 'invoiceStateOf',
    args: [[Z, { ...F, invoiced: 8n * Q }]],
    expected: { value: 'full' },
  },
  {
    why: 'invoiceStateOf of a line invoiced beyond received is full',
    fn: 'invoiceStateOf',
    args: [[{ ...F, invoiced: 9n * Q }]],
    expected: { value: 'full' },
  },
  {
    why: 'invoiceStateOf with one line full and one in part is partial',
    fn: 'invoiceStateOf',
    args: [[{ ...F, invoiced: 8n * Q }, L]],
    expected: { value: 'partial' },
  },
  // toInvoice
  {
    why: 'toInvoice three_way is received - invoiced',
    fn: 'toInvoice',
    args: [L, 'three_way'],
    expected: { value: 2n * Q },
  },
  {
    why: 'toInvoice two_way is ordered - cancelled - invoiced',
    fn: 'toInvoice',
    args: [L, 'two_way'],
    expected: { value: 7n * Q },
  },
  {
    why: 'toInvoice three_way never goes below 0',
    fn: 'toInvoice',
    args: [{ ordered: 5n, cancelled: 0n, received: 1n, invoiced: 3n }, 'three_way'],
    expected: { value: 0n },
  },
  {
    why: 'toInvoice two_way never goes below 0',
    fn: 'toInvoice',
    args: [{ ordered: 5n, cancelled: 3n, received: 1n, invoiced: 3n }, 'two_way'],
    expected: { value: 0n },
  },
  {
    why: 'toInvoice of an unknown policy is out_of_range',
    fn: 'toInvoice',
    args: [L, 'one_way'],
    expected: { throws: 'out_of_range' },
  },
];
