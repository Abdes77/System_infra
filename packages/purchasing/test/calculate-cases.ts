// Fixed cases of `calculatePurchase`, `applyStatedTax` and `allocate` (design part 17, D17, section
// 4.1 rule 5). The codes are fictitious fixtures; every row and total is derived by hand (the
// comment of each case shows the arithmetic). `vat-run.ts` runs every case in happy-dom and in node.
import type {
  PurchaseCalcLine,
  PurchaseCalculation,
  PurchaseCode,
  PurchaseKind,
  PurchaseRow,
} from '../src/index.ts';
import type { BasicsCase } from './math-cases.ts';

function mk(
  id: string,
  code: string,
  category: string,
  rateClass: string,
  rate: string,
  kind: PurchaseKind | null,
): PurchaseCode {
  return { id, code, category, rateClass, rate, kind };
}

const S25 = mk('s25', 'S25', 'S', 'standard', '25', null);
const S25B = mk('a1', 'S25', 'S', 'standard', '25', null); // same code text, another id
const A25 = mk('a25', 'A25', 'S', 'standard', '25', null);
const S12 = mk('s12', 'S12', 'S', 'reduced', '12', null);
const T5 = mk('t5', 'T5', 'S', 'low', '5', null);
const LOWER6 = mk('s6', 's6', 'S', 'low', '6', null);
const Z0 = mk('z0', 'Z0', 'Z', 'zero', '0', null);
const PEG25 = mk('peg25', 'PEG25', 'AE', 'standard', '0', 'eu_goods');
const PES25 = mk('pes25', 'PES25', 'AE', 'standard', '0', 'eu_services');

function L(net: bigint, code: PurchaseCode, selfRate: string | null = null): PurchaseCalcLine {
  return { net, code, selfRate };
}

function row(
  c: PurchaseCode,
  selfRate: string | null,
  taxable: bigint,
  tax: bigint,
  selfTax: bigint,
): PurchaseRow {
  return {
    codeId: c.id,
    code: c.code,
    category: c.category,
    rate: c.rate,
    kind: c.kind,
    selfRate,
    taxable,
    tax,
    selfTax,
  };
}

function calc(
  rows: PurchaseRow[],
  netTotal: bigint,
  taxTotal: bigint,
  selfTaxTotal: bigint,
  total: bigint,
): PurchaseCalculation {
  return { rows, netTotal, taxTotal, selfTaxTotal, total };
}

// Four lines: S25 1000 + 500 = 1500 → 375; S12 333 × 12 % = 39.96 → 40; PEG25 200 self 25 % → 50.
const BASE_LINES = [L(1000n, S25), L(333n, S12), L(500n, S25), L(200n, PEG25, '25')];
function base(s25Tax: bigint): PurchaseCalculation {
  return calc(
    [
      row(PEG25, '25', 200n, 0n, 50n),
      row(S12, null, 333n, 40n, 0n),
      row(S25, null, 1500n, s25Tax, 0n),
    ],
    2033n,
    40n + s25Tax,
    50n,
    2033n + 40n + s25Tax,
  );
}
const BASE = base(375n); // tax 415, total 2448

// A credit note: A25 40 → 10; S12 −100 → −12; S25 −1000 → −250. Tax −252, total −1312.
const NEG_LINES = [L(-1000n, S25), L(-100n, S12), L(40n, A25)];
function neg(s25Tax: bigint): PurchaseCalculation {
  return calc(
    [
      row(A25, null, 40n, 10n, 0n),
      row(S12, null, -100n, -12n, 0n),
      row(S25, null, -1000n, s25Tax, 0n),
    ],
    -1060n,
    -2n + s25Tax,
    0n,
    -1060n - 2n + s25Tax,
  );
}
const NEG = neg(-250n);

// Only self-assessed VAT: PEG25 200 → self 50, nothing owed to the supplier.
const SELF_ONLY = calc([row(PEG25, '25', 200n, 0n, 50n)], 200n, 0n, 50n, 200n);
// Only a zero-rate row.
const ZERO_ONLY = calc([row(Z0, null, 200n, 0n, 0n)], 200n, 0n, 0n, 200n);
// Two domestic rows with equal VAT: A25 100 → 25 and S25 100 → 25.
const TIE = calc(
  [row(A25, null, 100n, 25n, 0n), row(S25, null, 100n, 25n, 0n)],
  200n,
  50n,
  0n,
  250n,
);

export const CALCULATE_CASES: readonly BasicsCase[] = [
  // calculatePurchase
  {
    why: 'calculatePurchase with no lines has no rows and every total 0',
    fn: 'calculatePurchase',
    args: [[]],
    expected: { value: calc([], 0n, 0n, 0n, 0n) },
  },
  {
    why: 'calculatePurchase sums lines per code, rows ordered by code, self VAT not in total',
    fn: 'calculatePurchase',
    args: [BASE_LINES],
    expected: { value: BASE },
  },
  {
    why: 'calculatePurchase rounds each row, not each line: S25 2 + 2 is 4 → 1, S12 4 → 0.48 → 0',
    fn: 'calculatePurchase',
    args: [[L(2n, S25), L(2n, S25), L(4n, S12)]],
    expected: {
      value: calc([row(S12, null, 4n, 0n, 0n), row(S25, null, 4n, 1n, 0n)], 8n, 1n, 0n, 9n),
    },
  },
  {
    why: 'calculatePurchase rounds a negative net half away from zero: S25 −2 → −0.5 → −1',
    fn: 'calculatePurchase',
    args: [[L(-2n, S25)]],
    expected: { value: calc([row(S25, null, -2n, -1n, 0n)], -2n, -1n, 0n, -3n) },
  },
  {
    why: 'calculatePurchase of a credit note gives negative rows and totals',
    fn: 'calculatePurchase',
    args: [NEG_LINES],
    expected: { value: NEG },
  },
  {
    why: 'calculatePurchase of a self-assessed row: PES25 1001 × 25 % = 250.25 → self 250, tax 0',
    fn: 'calculatePurchase',
    args: [[L(1001n, PES25, '25'), L(100n, S25)]],
    expected: {
      value: calc(
        [row(PES25, '25', 1001n, 0n, 250n), row(S25, null, 100n, 25n, 0n)],
        1101n,
        25n,
        250n,
        1126n,
      ),
    },
  },
  {
    why: 'calculatePurchase keeps two ids of the same code text apart, ordered by code id',
    fn: 'calculatePurchase',
    args: [[L(100n, S25), L(200n, S25B)]],
    expected: {
      value: calc(
        [row(S25B, null, 200n, 50n, 0n), row(S25, null, 100n, 25n, 0n)],
        300n,
        75n,
        0n,
        375n,
      ),
    },
  },
  {
    why: 'calculatePurchase orders codes by plain comparison: T5 before s6 (T is below s)',
    fn: 'calculatePurchase',
    args: [[L(100n, LOWER6), L(100n, T5)]],
    expected: {
      value: calc(
        [row(T5, null, 100n, 5n, 0n), row(LOWER6, null, 100n, 6n, 0n)],
        200n,
        11n,
        0n,
        211n,
      ),
    },
  },
  {
    why: 'calculatePurchase of a zero-rate row has no VAT',
    fn: 'calculatePurchase',
    args: [[L(200n, Z0)]],
    expected: { value: ZERO_ONLY },
  },
  {
    why: 'calculatePurchase of a self-assessed line without a self rate throws not_a_number',
    fn: 'calculatePurchase',
    args: [[L(1n, PEG25, null)]],
    expected: { throws: 'not_a_number' },
  },
  {
    why: 'calculatePurchase with two self rates for one code throws out_of_range',
    fn: 'calculatePurchase',
    args: [[L(1n, PEG25, '25'), L(1n, PEG25, '12')]],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'calculatePurchase with a rate of five decimals throws too_precise',
    fn: 'calculatePurchase',
    args: [[L(1n, mk('x', 'X', 'S', 'standard', '25.12345', null))]],
    expected: { throws: 'too_precise' },
  },
  {
    why: 'calculatePurchase with a rate that is not a number throws not_a_number',
    fn: 'calculatePurchase',
    args: [[L(1n, mk('y', 'Y', 'S', 'standard', '25%', null))]],
    expected: { throws: 'not_a_number' },
  },
  // applyStatedTax: tolerance max(1, lineCount) onto the domestic row with the largest |tax|.
  {
    why: 'applyStatedTax with the stated VAT equal to the computed 415 returns an equal copy',
    fn: 'applyStatedTax',
    args: [BASE, 415n, 4],
    expected: { value: { ok: true, calc: BASE } },
  },
  {
    why: 'applyStatedTax 417 of 415 on 4 lines is within: +2 onto S25 (375 → 377)',
    fn: 'applyStatedTax',
    args: [BASE, 417n, 4],
    expected: { value: { ok: true, calc: base(377n) } },
  },
  {
    why: 'applyStatedTax 419 of 415 on 4 lines is at the tolerance: +4 onto S25',
    fn: 'applyStatedTax',
    args: [BASE, 419n, 4],
    expected: { value: { ok: true, calc: base(379n) } },
  },
  {
    why: 'applyStatedTax 420 of 415 on 4 lines is beyond: tax_mismatch of 5',
    fn: 'applyStatedTax',
    args: [BASE, 420n, 4],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: 5n } },
  },
  {
    why: 'applyStatedTax 412 of 415 on 4 lines is within: −3 onto S25 (375 → 372)',
    fn: 'applyStatedTax',
    args: [BASE, 412n, 4],
    expected: { value: { ok: true, calc: base(372n) } },
  },
  {
    why: 'applyStatedTax 410 of 415 on 4 lines is beyond: tax_mismatch of −5',
    fn: 'applyStatedTax',
    args: [BASE, 410n, 4],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: -5n } },
  },
  {
    why: 'applyStatedTax with lineCount 0 still allows one unit: +1 onto S25',
    fn: 'applyStatedTax',
    args: [BASE, 416n, 0],
    expected: { value: { ok: true, calc: base(376n) } },
  },
  {
    why: 'applyStatedTax 417 of 415 on 1 line is beyond: tax_mismatch of 2',
    fn: 'applyStatedTax',
    args: [BASE, 417n, 1],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: 2n } },
  },
  {
    why: 'applyStatedTax with no domestic row refuses a difference of 1: tax_mismatch',
    fn: 'applyStatedTax',
    args: [SELF_ONLY, 1n, 3],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: 1n } },
  },
  {
    why: 'applyStatedTax with no domestic row accepts a stated VAT equal to 0',
    fn: 'applyStatedTax',
    args: [SELF_ONLY, 0n, 3],
    expected: { value: { ok: true, calc: SELF_ONLY } },
  },
  {
    why: 'applyStatedTax with only a zero-rate row refuses a difference of 1: tax_mismatch',
    fn: 'applyStatedTax',
    args: [ZERO_ONLY, 1n, 3],
    expected: { value: { ok: false, code: 'tax_mismatch', difference: 1n } },
  },
  {
    why: 'applyStatedTax on a tie of 25 and 25 puts the difference on the first row, A25',
    fn: 'applyStatedTax',
    args: [TIE, 51n, 2],
    expected: {
      value: {
        ok: true,
        calc: calc(
          [row(A25, null, 100n, 26n, 0n), row(S25, null, 100n, 25n, 0n)],
          200n,
          51n,
          0n,
          251n,
        ),
      },
    },
  },
  {
    why: 'applyStatedTax on a credit note puts −1 on the largest absolute row, S25 −250 → −251',
    fn: 'applyStatedTax',
    args: [NEG, -253n, 3],
    expected: { value: { ok: true, calc: neg(-251n) } },
  },
  {
    why: 'applyStatedTax on a credit note puts +2 on S25 −250 → −248, not on A25 with tax 10',
    fn: 'applyStatedTax',
    args: [NEG, -250n, 3],
    expected: { value: { ok: true, calc: neg(-248n) } },
  },
  {
    why: 'applyStatedTax with a negative lineCount throws out_of_range',
    fn: 'applyStatedTax',
    args: [BASE, 415n, -1],
    expected: { throws: 'out_of_range' },
  },
  {
    why: 'applyStatedTax with a fractional lineCount throws out_of_range, also for an equal VAT',
    fn: 'applyStatedTax',
    args: [BASE, 415n, 1.5],
    expected: { throws: 'out_of_range' },
  },
  // allocate
  {
    why: 'allocate with parts already summing to the target returns them unchanged',
    fn: 'allocate',
    args: [[100n, -300n, 200n], 0n],
    expected: { value: [100n, -300n, 200n] },
  },
  {
    why: 'allocate adds 5 to the part with the largest absolute value, −300 → −295',
    fn: 'allocate',
    args: [[100n, -300n, 200n], 5n],
    expected: { value: [100n, -295n, 200n] },
  },
  {
    why: 'allocate takes away 1 from the largest part, 334 → 333',
    fn: 'allocate',
    args: [[333n, 333n, 334n], 999n],
    expected: { value: [333n, 333n, 333n] },
  },
  {
    why: 'allocate on a tie of equal parts adds to the first',
    fn: 'allocate',
    args: [[100n, 100n], 201n],
    expected: { value: [101n, 100n] },
  },
  {
    why: 'allocate on a tie of absolute values −5 and 5 adds to the first, −5 → −3',
    fn: 'allocate',
    args: [[-5n, 5n], 2n],
    expected: { value: [-3n, 5n] },
  },
  {
    why: 'allocate of no parts to target 0 gives no parts',
    fn: 'allocate',
    args: [[], 0n],
    expected: { value: [] },
  },
  {
    why: 'allocate of no parts to a target of 1 throws out_of_range',
    fn: 'allocate',
    args: [[], 1n],
    expected: { throws: 'out_of_range' },
  },
];
