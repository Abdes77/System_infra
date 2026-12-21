// Edge cases of @erp/purchasing (design part 17, section 4.1; T17PS07): the bounds, lines, matching,
// GRNI and VAT corners no earlier case reached. Each expected value is derived by hand (the comment
// shows the arithmetic). `edge-run.ts` runs every case in happy-dom and in node, and checks that
// every result is a new object (no object shared with the input or with a second call's result).
import type { DeterminePurchaseInput, PurchaseCode, PurchaseKind } from '../src/index.ts';
import type { BasicsCase } from './math-cases.ts';

/**
 * One edge case: a `BasicsCase`, plus, for `determinePurchaseTax`, the calls its `find` and
 * `selfRate` closures must receive during one call (the runner empties `log` before the call).
 */
export type EdgeCase = BasicsCase & { calls?: { log: string[]; want: readonly string[] } };

const Q = 1_000_000n;
/** 2^64 and 2^70: values beyond 64 bits. */
const P64 = 18446744073709551616n;
const P70 = 1180591620717411303424n;

function line(ordered: bigint, cancelled: bigint, received: bigint, invoiced: bigint) {
  return { ordered, cancelled, received, invoiced };
}

/** A three-way, non-stock match input at equal prices without tolerances, changed by `o`. */
function mk(o: Record<string, unknown>) {
  return {
    policy: 'three_way',
    stock: false,
    line: line(10n * Q, 0n, 6n * Q, 0n),
    qty: 6n * Q,
    orderUnitPrice: 1000n,
    orderDiscount: null,
    unitPrice: 1000n,
    discount: null,
    quantityTolerance: '0',
    priceTolerance: '0',
    ...o,
  };
}

function grni(o: Record<string, bigint>) {
  return {
    receivedQty: 3n * Q,
    receivedValue: 1000n,
    invoicedBefore: 0n,
    clearedBefore: 0n,
    qty: 1n * Q,
    netBase: 0n,
    ...o,
  };
}

function code(
  id: string,
  category: string,
  rateClass: string,
  rate: string,
  kind: PurchaseKind | null,
): PurchaseCode {
  return { id, code: id.toUpperCase(), category, rateClass, rate, kind };
}

const S25 = code('s25', 'S', 'standard', '25', null);
const S12 = code('s12', 'S', 'reduced', '12', null);
const A25 = code('a25', 'S', 'standard', '25', null);
const Z0 = code('z0', 'Z', 'zero', '0', null);
const RG25 = code('rg25', 'AE', 'standard', '0', 'domestic_reverse_goods');
const EG12 = code('eg12', 'AE', 'reduced', '0', 'eu_goods');
const IM25 = code('im25', 'AE', 'standard', '0', 'import');
const NS25 = code('ns25', 'AE', 'standard', '0', 'non_eu_services');

/**
 * A determine input whose `find` always returns `found` and whose `selfRate` always returns `rate`;
 * every call is written to `log` as `find <kind> <rateClass>` or `selfRate <rateClass>`.
 */
function lookups(
  supplier: DeterminePurchaseInput['supplier'],
  supply: 'goods' | 'services',
  chosen: PurchaseCode,
  found: PurchaseCode | null,
  rate: string | null,
  want: readonly string[],
): { args: [DeterminePurchaseInput]; calls: { log: string[]; want: readonly string[] } } {
  const log: string[] = [];
  const input: DeterminePurchaseInput = {
    supplier,
    supply,
    chosen,
    find(kind, rateClass) {
      log.push(`find ${kind} ${rateClass}`);
      return found;
    },
    selfRate(rateClass) {
      log.push(`selfRate ${rateClass}`);
      return rate;
    },
  };
  return { args: [input], calls: { log, want } };
}

/** A row of `calculatePurchase` for a domestic code. */
function row(c: PurchaseCode, taxable: bigint, tax: bigint) {
  return {
    codeId: c.id,
    code: c.code,
    category: c.category,
    rate: c.rate,
    kind: c.kind,
    selfRate: null,
    taxable,
    tax,
    selfTax: 0n,
  };
}

// A credit note whose rows are all negative: S12 −100 × 12 % = −12, S25 −1000 × 25 % = −250.
const CREDIT_CALC = {
  rows: [row(S12, -100n, -12n), row(S25, -1000n, -250n)],
  netTotal: -1100n,
  taxTotal: -262n,
  selfTaxTotal: 0n,
  total: -1362n,
};

// Two rows with equal absolute tax: A25 −1000 → −250 and S25 1000 → 250 (A25 sorts first).
const TIE_CALC = {
  rows: [row(A25, -1000n, -250n), row(S25, 1000n, 250n)],
  netTotal: 0n,
  taxTotal: 0n,
  selfTaxTotal: 0n,
  total: 0n,
};

export const EDGE_CASES: readonly EdgeCase[] = [
  // roundDiv: beyond 64 bits, negative divisors and negative halves.
  {
    why: 'edge roundDiv (2^70 + 1) / 2 is 2^69 + 0.5, rounded up to 2^69 + 1',
    fn: 'roundDiv',
    args: [P70 + 1n, 2n],
    expected: { value: 590295810358705651713n },
  },
  {
    why: 'edge roundDiv -(2^70 + 1) / 2 rounds away from zero to -(2^69 + 1)',
    fn: 'roundDiv',
    args: [-(P70 + 1n), 2n],
    expected: { value: -590295810358705651713n },
  },
  {
    why: 'edge roundDiv (3 * 2^64 + 2^63) / 2^64 is 3.5, rounded to 4',
    fn: 'roundDiv',
    args: [3n * P64 + P64 / 2n, P64],
    expected: { value: 4n },
  },
  {
    why: 'edge roundDiv 7 / -2 is -3.5 with a negative divisor, rounded to -4',
    fn: 'roundDiv',
    args: [7n, -2n],
    expected: { value: -4n },
  },
  {
    why: 'edge roundDiv -1 / 2 is the negative half -0.5, rounded to -1',
    fn: 'roundDiv',
    args: [-1n, 2n],
    expected: { value: -1n },
  },
  {
    why: 'edge roundDiv 1 / -2 is the negative half with a negative divisor, rounded to -1',
    fn: 'roundDiv',
    args: [1n, -2n],
    expected: { value: -1n },
  },
  {
    why: 'edge roundDiv -1 / -3 is 0.33, rounded to 0',
    fn: 'roundDiv',
    args: [-1n, -3n],
    expected: { value: 0n },
  },
  {
    why: 'edge roundDiv of 2^70 by 0 is out_of_range',
    fn: 'roundDiv',
    args: [P70, 0n],
    expected: { throws: 'out_of_range' },
  },
  // applyPercent beyond 64 bits.
  {
    why: 'edge applyPercent 25 % of 2^70 is 2^68 exactly',
    fn: 'applyPercent',
    args: [P70, '25'],
    expected: { value: 295147905179352825856n },
  },
  {
    why: 'edge applyPercent 12.5 % of -(2^70 + 2) is -(2^67 + 0.25), rounded to -2^67',
    fn: 'applyPercent',
    args: [-(P70 + 2n), '12.5'],
    expected: { value: -147573952589676412928n },
  },
  // parsePercent at its bounds.
  {
    why: "edge parsePercent '100' is 1000000",
    fn: 'parsePercent',
    args: ['100'],
    expected: { value: 1_000_000n },
  },
  {
    why: "edge parsePercent '100.0000' (zeros after 100) is 1000000",
    fn: 'parsePercent',
    args: ['100.0000'],
    expected: { value: 1_000_000n },
  },
  {
    why: "edge parsePercent '0.0001' is 1",
    fn: 'parsePercent',
    args: ['0.0001'],
    expected: { value: 1n },
  },
  { why: "edge parsePercent '-0' is 0", fn: 'parsePercent', args: ['-0'], expected: { value: 0n } },
  {
    why: "edge parsePercent '-0.0000' is 0",
    fn: 'parsePercent',
    args: ['-0.0000'],
    expected: { value: 0n },
  },
  {
    why: "edge parsePercent '0000012.5' with leading zeros is 125000",
    fn: 'parsePercent',
    args: ['0000012.5'],
    expected: { value: 125_000n },
  },
  {
    why: 'edge parsePercent of a 30-digit integer part is out_of_range',
    fn: 'parsePercent',
    args: ['123456789012345678901234567890'],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'edge parsePercent of the number 12.5 (not a string) is not_a_number',
    fn: 'parsePercent',
    args: [12.5],
    expected: { throws: 'not_a_number' },
  },
  {
    why: "edge parsePercent '1e2' (exponent) is not_a_number",
    fn: 'parsePercent',
    args: ['1e2'],
    expected: { throws: 'not_a_number' },
  },
  // Lines.
  {
    why: 'edge checkReceipt on a fully cancelled line is over_receipt with available 0',
    fn: 'checkReceipt',
    args: [line(5n * Q, 5n * Q, 0n, 0n), 1n],
    expected: { value: { ok: false, code: 'over_receipt', available: 0n } },
  },
  {
    why: 'edge checkReceipt on an over-received line refuses with a negative available (5 - 2 - 4)',
    fn: 'checkReceipt',
    args: [line(5n * Q, 2n * Q, 4n * Q, 0n), 1n],
    expected: { value: { ok: false, code: 'over_receipt', available: -1n * Q } },
  },
  {
    why: 'edge checkReceipt of 2^70 on a line ordered 2^70 is accepted',
    fn: 'checkReceipt',
    args: [line(P70, 0n, 0n, 0n), P70],
    expected: { value: { ok: true, after: line(P70, 0n, P70, 0n) } },
  },
  {
    why: 'edge closeLine on a line already closed (closed twice) changes nothing',
    fn: 'closeLine',
    args: [line(10n * Q, 4n * Q, 6n * Q, 2n * Q)],
    expected: { value: line(10n * Q, 4n * Q, 6n * Q, 2n * Q) },
  },
  {
    why: 'edge closeLine on an over-received line cancels nothing (open is 0)',
    fn: 'closeLine',
    args: [line(5n * Q, 0n, 7n * Q, 0n)],
    expected: { value: line(5n * Q, 0n, 7n * Q, 0n) },
  },
  {
    why: 'edge receiptStateOf with an over-received line and a full line is full',
    fn: 'receiptStateOf',
    args: [[line(5n * Q, 0n, 7n * Q, 0n), line(3n * Q, 1n * Q, 2n * Q, 0n)]],
    expected: { value: 'full' },
  },
  {
    why: 'edge invoiceStateOf with a line invoiced beyond received is full',
    fn: 'invoiceStateOf',
    args: [[line(5n * Q, 0n, 2n * Q, 4n * Q)]],
    expected: { value: 'full' },
  },
  {
    why: 'edge toInvoice two_way on a line invoiced beyond ordered (5 - 1 - 6) is 0',
    fn: 'toInvoice',
    args: [line(5n * Q, 1n * Q, 0n, 6n * Q), 'two_way'],
    expected: { value: 0n },
  },
  {
    why: 'edge toInvoice two_way on a fully cancelled line is 0',
    fn: 'toInvoice',
    args: [line(5n * Q, 5n * Q, 0n, 0n), 'two_way'],
    expected: { value: 0n },
  },
  // Matching.
  {
    why: 'edge matchLine two_way with ordered - cancelled = 0 and an invoice is a quantity issue',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', line: line(2n * Q, 2n * Q, 0n, 0n), qty: 1n * Q })],
    expected: { value: { ok: true, issue: 'quantity', after: line(2n * Q, 2n * Q, 0n, 1n * Q) } },
  },
  {
    why: 'edge matchLine two_way with ordered - cancelled = 0 and a zero quantity has no issue',
    fn: 'matchLine',
    args: [mk({ policy: 'two_way', line: line(2n * Q, 2n * Q, 0n, 0n), qty: 0n })],
    expected: { value: { ok: true, issue: null, after: line(2n * Q, 2n * Q, 0n, 0n) } },
  },
  {
    why: "edge matchLine tolerance '100' accepts exactly twice the received quantity (12 of 6)",
    fn: 'matchLine',
    args: [mk({ qty: 12n * Q, quantityTolerance: '100' })],
    expected: { value: { ok: true, issue: null, after: line(10n * Q, 0n, 6n * Q, 12n * Q) } },
  },
  {
    why: "edge matchLine tolerance '100' flags one millionth beyond twice the received quantity",
    fn: 'matchLine',
    args: [mk({ qty: 12n * Q + 1n, quantityTolerance: '100' })],
    expected: {
      value: { ok: true, issue: 'quantity', after: line(10n * Q, 0n, 6n * Q, 12n * Q + 1n) },
    },
  },
  {
    why: "edge matchLine discount '100' on both sides makes both net prices 0: no issue",
    fn: 'matchLine',
    args: [mk({ unitPrice: 5000n, orderDiscount: '100', discount: '100' })],
    expected: { value: { ok: true, issue: null, after: line(10n * Q, 0n, 6n * Q, 6n * Q) } },
  },
  {
    why: "edge matchLine discount '100' on the invoice only is a price issue (0 against 1000)",
    fn: 'matchLine',
    args: [mk({ discount: '100' })],
    expected: { value: { ok: true, issue: 'price', after: line(10n * Q, 0n, 6n * Q, 6n * Q) } },
  },
  {
    why: 'edge matchLine a zero-quantity line on a stock line changes nothing and has no issue',
    fn: 'matchLine',
    args: [mk({ stock: true, line: line(10n * Q, 0n, 6n * Q, 2n * Q), qty: 0n })],
    expected: { value: { ok: true, issue: null, after: line(10n * Q, 0n, 6n * Q, 2n * Q) } },
  },
  {
    why: 'edge matchLine a credit on a stock line with nothing invoiced stays at 0, no issue',
    fn: 'matchLine',
    args: [mk({ stock: true, qty: -3n * Q, unitPrice: 9000n })],
    expected: { value: { ok: true, issue: null, after: line(10n * Q, 0n, 6n * Q, 0n) } },
  },
  {
    why: 'edge matchLine with quantities of 2^70 and prices of 2^64 is exact, no issue',
    fn: 'matchLine',
    args: [
      mk({
        stock: true,
        line: line(P70, 0n, P70, 0n),
        qty: P70,
        orderUnitPrice: P64,
        unitPrice: P64,
      }),
    ],
    expected: { value: { ok: true, issue: null, after: line(P70, 0n, P70, P70) } },
  },
  {
    why: 'edge matchLine with a price of 2^64 + 1 against 2^64 and no tolerance is a price issue',
    fn: 'matchLine',
    args: [mk({ orderUnitPrice: P64, unitPrice: P64 + 1n })],
    expected: { value: { ok: true, issue: 'price', after: line(10n * Q, 0n, 6n * Q, 6n * Q) } },
  },
  {
    why: "edge matchLine with an unknown policy 'one_way' is out_of_range, as toInvoice",
    fn: 'matchLine',
    args: [mk({ policy: 'one_way' })],
    expected: { throws: 'out_of_range' },
  },
  // GRNI.
  {
    why: 'edge grniClearing with a zero received value clears 0; the whole net is variance',
    fn: 'grniClearing',
    args: [grni({ receivedValue: 0n, qty: 3n * Q, netBase: 900n })],
    expected: { value: { clearedAfter: 0n, grni: 0n, variance: 900n } },
  },
  {
    // Average moved to 250 a unit after 900 was cleared on 2 units; the credit takes both back.
    why: 'edge grniClearing a credit back to 0 after a moved average takes back all 900',
    fn: 'grniClearing',
    args: [
      grni({
        receivedQty: 4n * Q,
        invoicedBefore: 2n * Q,
        clearedBefore: 900n,
        qty: -2n * Q,
        netBase: -500n,
      }),
    ],
    expected: { value: { clearedAfter: 0n, grni: -900n, variance: 400n } },
  },
  {
    why: 'edge grniClearing with receivedQty 0 and nothing invoiced clears nothing',
    fn: 'grniClearing',
    args: [grni({ receivedQty: 0n, receivedValue: 0n, qty: 0n })],
    expected: { value: { clearedAfter: 0n, grni: 0n, variance: 0n } },
  },
  {
    why: 'edge grniClearing an invoice on a line with receivedQty 0 is out_of_range',
    fn: 'grniClearing',
    args: [grni({ receivedQty: 0n, receivedValue: 0n, qty: 1n })],
    expected: { throws: 'out_of_range' },
  },
  {
    // 8 of 9 units cleared roundDiv(8 × 1000, 9) = 889; the last unit clears the rest, 111.
    why: 'edge grniClearing the last unit after eight ninths clears the rest, 111',
    fn: 'grniClearing',
    args: [
      grni({
        receivedQty: 9n * Q,
        invoicedBefore: 8n * Q,
        clearedBefore: 889n,
        qty: 1n * Q,
        netBase: 120n,
      }),
    ],
    expected: { value: { clearedAfter: 1000n, grni: 111n, variance: 9n } },
  },
  {
    // Received 4 for 1000, 1 invoiced (250 cleared); 1 reversed at 400 leaves 3 for 600: 200 a unit.
    why: 'edge grniClearing re-averaged with qty 0n after a reversal moves 250 to 200',
    fn: 'grniClearing',
    args: [
      grni({
        receivedValue: 600n,
        invoicedBefore: 1n * Q,
        clearedBefore: 250n,
        qty: 0n,
        netBase: 0n,
      }),
    ],
    expected: { value: { clearedAfter: 200n, grni: -50n, variance: 50n } },
  },
  {
    // roundDiv(2^64 × 2^70, 3 × 2^64) = 2^70 / 3 = 393530540239137101141.33, rounded down.
    why: 'edge grniClearing beyond 64 bits clears a third of 2^70',
    fn: 'grniClearing',
    args: [grni({ receivedQty: 3n * P64, receivedValue: P70, qty: P64, netBase: 0n })],
    expected: {
      value: {
        clearedAfter: 393530540239137101141n,
        grni: 393530540239137101141n,
        variance: -393530540239137101141n,
      },
    },
  },
  // VAT determination: `find` and `selfRate` only when a rule needs them, with the code's rate class.
  {
    why: 'edge determinePurchaseTax domestic supplier calls neither find nor selfRate',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: true, inEu: true }, 'goods', S25, EG12, '25', []),
    expected: { value: { ok: true, code: S25, selfRate: null, reason: 'domestic' } },
  },
  {
    why: 'edge determinePurchaseTax EU goods calls find and selfRate once each with reduced',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: false, inEu: true }, 'goods', S12, EG12, '12', [
      'find eu_goods reduced',
      'selfRate reduced',
    ]),
    expected: { value: { ok: true, code: EG12, selfRate: '12', reason: 'eu_goods' } },
  },
  {
    why: 'edge determinePurchaseTax a kept domestic_reverse_goods code calls only selfRate',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: null, inEu: null }, 'goods', RG25, IM25, '25', ['selfRate standard']),
    expected: { value: { ok: true, code: RG25, selfRate: '25', reason: 'chosen' } },
  },
  {
    why: 'edge determinePurchaseTax a kept zero-rated code with an unknown country calls nothing',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: null, inEu: null }, 'services', Z0, NS25, '25', []),
    expected: { value: { ok: true, code: Z0, selfRate: null, reason: 'chosen' } },
  },
  {
    why: 'edge determinePurchaseTax an S code and an unknown country calls nothing',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: null, inEu: null }, 'goods', S25, IM25, '25', []),
    expected: { value: { ok: false, issue: 'supplier_country_required' } },
  },
  {
    why: 'edge determinePurchaseTax with no import code calls find only',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: false, inEu: false }, 'goods', S25, null, '25', [
      'find import standard',
    ]),
    expected: { value: { ok: false, issue: 'no_code_for_kind' } },
  },
  {
    why: 'edge determinePurchaseTax non-EU services without a self rate calls find then selfRate',
    fn: 'determinePurchaseTax',
    ...lookups({ sameCountry: false, inEu: false }, 'services', S25, NS25, null, [
      'find non_eu_services standard',
      'selfRate standard',
    ]),
    expected: { value: { ok: false, issue: 'no_self_rate' } },
  },
  // VAT calculation.
  {
    why: 'edge calculatePurchase a net of 2^70 at 25 % has a tax of 2^68',
    fn: 'calculatePurchase',
    args: [[{ net: P70, code: S25, selfRate: null }]],
    expected: {
      value: {
        rows: [row(S25, P70, 295147905179352825856n)],
        netTotal: P70,
        taxTotal: 295147905179352825856n,
        selfTaxTotal: 0n,
        total: 1475739525896764129280n,
      },
    },
  },
  {
    why: 'edge calculatePurchase a credit note with all rows negative',
    fn: 'calculatePurchase',
    args: [
      [
        { net: -1000n, code: S25, selfRate: null },
        { net: -100n, code: S12, selfRate: null },
      ],
    ],
    expected: { value: CREDIT_CALC },
  },
  {
    why: 'edge calculatePurchase nets of one code summing to 0 give a row with tax 0',
    fn: 'calculatePurchase',
    args: [
      [
        { net: 999n, code: S25, selfRate: null },
        { net: -999n, code: S25, selfRate: null },
      ],
    ],
    expected: {
      value: { rows: [row(S25, 0n, 0n)], netTotal: 0n, taxTotal: 0n, selfTaxTotal: 0n, total: 0n },
    },
  },
  {
    why: "edge calculatePurchase a self-assessed line with selfRate 'x' is not_a_number",
    fn: 'calculatePurchase',
    args: [[{ net: 100n, code: EG12, selfRate: 'x' }]],
    expected: { throws: 'not_a_number' },
  },
  // Stated VAT.
  {
    why: 'edge applyStatedTax credit stated -263 against -262 goes to S25: [-12, -251]',
    fn: 'applyStatedTax',
    args: [CREDIT_CALC, -263n, 2],
    expected: {
      value: {
        ok: true,
        calc: {
          rows: [row(S12, -100n, -12n), row(S25, -1000n, -251n)],
          netTotal: -1100n,
          taxTotal: -263n,
          selfTaxTotal: 0n,
          total: -1363n,
        },
      },
    },
  },
  {
    why: 'edge applyStatedTax equal absolute taxes -250 and 250: the first row takes the difference',
    fn: 'applyStatedTax',
    args: [TIE_CALC, 1n, 2],
    expected: {
      value: {
        ok: true,
        calc: {
          rows: [row(A25, -1000n, -249n), row(S25, 1000n, 250n)],
          netTotal: 0n,
          taxTotal: 1n,
          selfTaxTotal: 0n,
          total: 1n,
        },
      },
    },
  },
  {
    why: 'edge applyStatedTax lineCount 0 still allows a difference of 1',
    fn: 'applyStatedTax',
    args: [CREDIT_CALC, -261n, 0],
    expected: {
      value: {
        ok: true,
        calc: {
          rows: [row(S12, -100n, -12n), row(S25, -1000n, -249n)],
          netTotal: -1100n,
          taxTotal: -261n,
          selfTaxTotal: 0n,
          total: -1361n,
        },
      },
    },
  },
  {
    why: 'edge applyStatedTax a difference of 3 on a credit of 2 lines is tax_mismatch',
    fn: 'applyStatedTax',
    args: [CREDIT_CALC, -265n, 2],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: -3n } },
  },
  {
    why: 'edge applyStatedTax lineCount 1.5 is out_of_range',
    fn: 'applyStatedTax',
    args: [CREDIT_CALC, -262n, 1.5],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'edge applyStatedTax lineCount -1 is out_of_range',
    fn: 'applyStatedTax',
    args: [CREDIT_CALC, -262n, -1],
    expected: { throws: 'out_of_range' },
  },
  // allocate.
  {
    // Σ = 2^70 − 2^71 = −2^70; target −2^70 + 5: the 5 goes to −2^71, the largest absolute part.
    why: 'edge allocate beyond 64 bits adds 5 to -2^71',
    fn: 'allocate',
    args: [[P70, -2n * P70], -P70 + 5n],
    expected: { value: [P70, -2361183241434822606843n] },
  },
  {
    why: 'edge allocate equal absolute parts -5 and 5: the first takes the difference',
    fn: 'allocate',
    args: [[-5n, 5n], 1n],
    expected: { value: [-4n, 5n] },
  },
  {
    why: 'edge allocate all zero parts: the first takes the target',
    fn: 'allocate',
    args: [[0n, 0n, 0n], 3n],
    expected: { value: [3n, 0n, 0n] },
  },
];
