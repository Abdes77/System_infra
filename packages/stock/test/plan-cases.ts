// The fixed cases of `planMove` and `planReversal` (design part 16, section 4.1, rules 1 to 6; spec
// Q16.5 to Q16.7), with the rules settled in autobuild/steps/T16VS04.md, "Interfaces". Every
// expected value is worked by hand in the comment beside it, from `outValue`, `inValue`,
// `applyEntry`, `zeroRule` and `withinBounds` of `src/state.ts`. Quantities are scaled by 10^6
// (`U` is one unit), rates by 10^12 (`RU` is one minor unit per unit), values are minor units.
// `plan-run.ts` runs each case in happy-dom and in node; the plan's check
// `autobuild/checks/t16v-cases.mjs` loads this file with plain `node`, so it uses only
// `import type` from `src` and erasable TypeScript.
import type {
  MoveKind,
  PlanEntry,
  PlanInput,
  PlanLine,
  PlanResult,
  planReversal,
  StockState,
} from '../src/index.ts';

export type ReversalInput = Parameters<typeof planReversal>[0];
export type PlanCase =
  | { name: string; tags: string[]; move: PlanInput; expected: PlanResult }
  | { name: string; tags: string[]; reversal: ReversalInput; expected: PlanResult };
type GivenEntry = ReversalInput['entries'][number];

const U = 1_000_000n; // one unit of quantity
const RU = 1_000_000_000_000n; // one minor unit per unit, as a rate
const L = 10n ** 15n; // QTY_LIMIT
const MAX = 9_007_199_254_740_991n; // MAX_VALUE = Number.MAX_SAFE_INTEGER
// rateOf(1000, 3 units) = roundDiv(1000 × 10^18, 3 × 10^6) = 333333333333333.33… → 333333333333333
const R = 333_333_333_333_333n;
// rateOf(667, 2 units) = 333.5 per unit
const R2 = 333_500_000_000_000n;
const FB = 50n * RU; // a fallback (standard cost) of 50 per unit

const st = (qty: bigint, value: bigint, rate: bigint | null): StockState => ({ qty, value, rate });
/** 3 units worth 1000 at their average R. */
const S = (): StockState => st(3n * U, 1000n, R);
/** 2 units short worth −667 (an issue of 5 from S with negative stock allowed). */
const NEG = (): StockState => st(-2n * U, -667n, R);
const EMPTY = (): StockState => st(0n, 0n, null);

function move(kind: MoveKind, lines: PlanLine[], extra: Partial<PlanInput> = {}): PlanInput {
  return {
    kind,
    warehouse: 'W',
    lines,
    balances: {},
    allowNegative: {},
    fallbackRate: {},
    ...extra,
  };
}

/** A move entry of `line` at `warehouse|product`, with the key's state after it. */
function ent(
  line: string,
  warehouse: string,
  product: string,
  qty: bigint,
  value: bigint,
  qtyAfter: bigint,
  valueAfter: bigint,
): PlanEntry {
  return { line, warehouse, product, qty, value, type: 'move', qtyAfter, valueAfter };
}

/** A revaluation entry (quantity 0, line null) at `warehouse|product`. */
function reval(
  warehouse: string,
  product: string,
  value: bigint,
  qtyAfter: bigint,
  valueAfter: bigint,
): PlanEntry {
  return {
    line: null,
    warehouse,
    product,
    qty: 0n,
    value,
    type: 'revaluation',
    qtyAfter,
    valueAfter,
  };
}

/** A posted entry handed to `planReversal`. */
function given(
  line: string | null,
  warehouse: string,
  product: string,
  qty: bigint,
  value: bigint,
  type: PlanEntry['type'] = 'move',
): GivenEntry {
  return { line, warehouse, product, qty, value, type };
}

function result(r: Partial<PlanResult>): PlanResult {
  return { entries: [], balances: {}, lines: {}, total: 0n, issues: [], ...r };
}

const RECEIPTS: PlanCase[] = [
  {
    name: 'receipt of 3 worth 1000 into nothing',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: 3n * U, value: 1000n }]),
    // (0, 0) + (3, 1000) = (3, 1000), rate 1000 / 3 = R
    expected: result({
      entries: [ent('l1', 'W', 'P', 3n * U, 1000n, 3n * U, 1000n)],
      balances: { 'W|P': S() },
      lines: { l1: { delta: 3n * U, value: 1000n } },
      total: 1000n,
    }),
  },
  {
    name: 'receipt onto stock recomputes the average',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: U, value: 500n }], {
      balances: { 'W|P': S() },
    }),
    // (3, 1000) + (1, 500) = (4, 1500), rate 1500 / 4 = 375
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 500n, 4n * U, 1500n)],
      balances: { 'W|P': st(4n * U, 1500n, 375n * RU) },
      lines: { l1: { delta: U, value: 500n } },
      total: 500n,
    }),
  },
  {
    name: 'receipt into negative stock reaching exactly 0 writes a downward revaluation',
    tags: ['receipt_to_zero'],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: 2n * U, value: 700n }], {
      balances: { 'W|P': NEG() },
    }),
    // (−2, −667) + (2, 700) = (0, 33); Q' = 0 after an in-entry: rate 700 / 2 = 350
    // zero rule: (0, −33) → (0, 0); total 700 − 33 = 667
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 700n, 0n, 33n), reval('W', 'P', -33n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 350n * RU) },
      lines: { l1: { delta: 2n * U, value: 700n } },
      total: 667n,
    }),
  },
  {
    name: 'cheap receipt into negative stock reaching exactly 0 writes an upward revaluation',
    tags: ['receipt_to_zero'],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: 2n * U, value: 600n }], {
      balances: { 'W|P': NEG() },
    }),
    // (−2, −667) + (2, 600) = (0, −67), rate 600 / 2 = 300; zero rule (0, +67); total 600 + 67 = 667
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 600n, 0n, -67n), reval('W', 'P', 67n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 300n * RU) },
      lines: { l1: { delta: 2n * U, value: 600n } },
      total: 667n,
    }),
  },
  {
    name: 'receipt into negative stock that stays negative takes the entry rate',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: U, value: 350n }], {
      balances: { 'W|P': NEG() },
    }),
    // (−2, −667) + (1, 350) = (−1, −317); Q' ≤ 0 after an in-entry: rate 350 / 1 = 350; no zero rule
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 350n, -U, -317n)],
      balances: { 'W|P': st(-U, -317n, 350n * RU) },
      lines: { l1: { delta: U, value: 350n } },
      total: 350n,
    }),
  },
  {
    name: 'receipt of value 0 past zero leaves a negative value and rate',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: 3n * U, value: 0n }], {
      balances: { 'W|P': NEG() },
    }),
    // (−2, −667) + (3, 0) = (1, −667); Q' > 0: rate −667 / 1 = −667; Q' ≠ 0: no revaluation
    expected: result({
      entries: [ent('l1', 'W', 'P', 3n * U, 0n, U, -667n)],
      balances: { 'W|P': st(U, -667n, -667n * RU) },
      lines: { l1: { delta: 3n * U, value: 0n } },
      total: 0n,
    }),
  },
  {
    name: 'receipt lines report every input issue at once, the good line still planned',
    tags: ['all_issues', 'bounds'],
    move: move('receipt', [
      { key: 'l1', product: 'P' }, // no qty: quantity_required
      { key: 'l2', product: 'P', qty: 0n }, // qty 0: quantity_positive (before cost_required)
      { key: 'l3', product: 'P', qty: -U, value: 5n }, // qty < 0: quantity_positive
      { key: 'l4', product: 'P', qty: L }, // qty = QTY_LIMIT: out_of_range (before cost_required)
      { key: 'l5', product: 'P', qty: U }, // no value: cost_required
      { key: 'l6', product: 'P', qty: U, value: -1n }, // value < 0: out_of_range
      { key: 'l7', product: 'P', qty: U, value: MAX + 1n }, // value > MAX_VALUE: out_of_range
      { key: 'l8', product: 'P', qty: 2n * U, value: 10n }, // good
    ]),
    // only l8 applies: (0, 0) + (2, 10) = (2, 10), rate 10 / 2 = 5
    expected: result({
      entries: [ent('l8', 'W', 'P', 2n * U, 10n, 2n * U, 10n)],
      balances: { 'W|P': st(2n * U, 10n, 5n * RU) },
      lines: { l8: { delta: 2n * U, value: 10n } },
      total: 10n,
      issues: [
        { line: 'l1', code: 'quantity_required' },
        { line: 'l2', code: 'quantity_positive' },
        { line: 'l3', code: 'quantity_positive' },
        { line: 'l4', code: 'out_of_range' },
        { line: 'l5', code: 'cost_required' },
        { line: 'l6', code: 'out_of_range' },
        { line: 'l7', code: 'out_of_range' },
      ],
    }),
  },
  {
    name: 'receipt ignores the fields it does not use',
    tags: [],
    move: move('receipt', [
      { key: 'l1', product: 'P', qty: U, value: 7n, unitCost: -1n, counted: -5n },
    ]),
    // unitCost and counted are not a receipt's: (0, 0) + (1, 7) = (1, 7), rate 7
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 7n, U, 7n)],
      balances: { 'W|P': st(U, 7n, 7n * RU) },
      lines: { l1: { delta: U, value: 7n } },
      total: 7n,
    }),
  },
  {
    name: 'two receipts of one product: the second sees the first',
    tags: ['same_key_lines'],
    move: move('receipt', [
      { key: 'l1', product: 'P', qty: U, value: 100n },
      { key: 'l2', product: 'P', qty: U, value: 201n },
    ]),
    // l1: (1, 100), rate 100; l2: (2, 301), rate 301 / 2 = 150.5; total 301
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 100n, U, 100n), ent('l2', 'W', 'P', U, 201n, 2n * U, 301n)],
      balances: { 'W|P': st(2n * U, 301n, 150_500_000_000_000n) },
      lines: { l1: { delta: U, value: 100n }, l2: { delta: U, value: 201n } },
      total: 301n,
    }),
  },
  {
    name: 'receipt taking the stock to the quantity limit is out of range',
    tags: ['bounds'],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: 1n, value: 0n }], {
      balances: { 'W|P': st(L - 1n, 0n, 0n) },
    }),
    // Q' = 10^15 − 1 + 1 = QTY_LIMIT: the state is not within bounds; the line changes nothing
    expected: result({ issues: [{ line: 'l1', code: 'out_of_range' }] }),
  },
  {
    name: 'receipt of exactly MAX_VALUE is accepted',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: U, value: MAX }]),
    // |value| = MAX ≤ MAX_VALUE, |total| = MAX; rate MAX × 10^18 / 10^6 = MAX × 10^12 exactly
    expected: result({
      entries: [ent('l1', 'W', 'P', U, MAX, U, MAX)],
      balances: { 'W|P': st(U, MAX, MAX * RU) },
      lines: { l1: { delta: U, value: MAX } },
      total: MAX,
    }),
  },
  {
    name: 'receipt whose running total passes MAX_VALUE is out of range',
    tags: ['bounds'],
    move: move('receipt', [
      { key: 'l1', product: 'P', qty: U, value: MAX },
      { key: 'l2', product: 'P2', qty: U, value: 1n },
    ]),
    // l1 as above, total MAX; l2: entry (1, 1) and state (1, 1) are in bounds, but the running
    // total MAX + 1 > MAX_VALUE: out_of_range, l2 changes nothing (W|P2 absent)
    expected: result({
      entries: [ent('l1', 'W', 'P', U, MAX, U, MAX)],
      balances: { 'W|P': st(U, MAX, MAX * RU) },
      lines: { l1: { delta: U, value: MAX } },
      total: MAX,
      issues: [{ line: 'l2', code: 'out_of_range' }],
    }),
  },
  {
    name: 'receipt taking the stock value past MAX_VALUE is out of range',
    tags: ['bounds'],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: U, value: 1n }], {
      balances: { 'W|P': st(U, MAX, MAX * RU) },
    }),
    // V' = MAX + 1 > MAX_VALUE: the state is not within bounds
    expected: result({ issues: [{ line: 'l1', code: 'out_of_range' }] }),
  },
  {
    name: 'receipt of one step under the quantity limit is accepted',
    tags: [],
    move: move('receipt', [{ key: 'l1', product: 'P', qty: L - 1n, value: 1n }]),
    // |q| = 10^15 − 1 < QTY_LIMIT; rate roundDiv(1 × 10^18, 10^15 − 1) = 1000.000000000001 → 1000
    expected: result({
      entries: [ent('l1', 'W', 'P', L - 1n, 1n, L - 1n, 1n)],
      balances: { 'W|P': st(L - 1n, 1n, 1000n) },
      lines: { l1: { delta: L - 1n, value: 1n } },
      total: 1n,
    }),
  },
  {
    name: 'receipt without a value needs a cost; a receipt of value 0 is planned',
    tags: ['all_issues'],
    move: move('receipt', [
      { key: 'l1', product: 'P', qty: U }, // cost_required
      { key: 'l2', product: 'P', qty: U, value: 0n }, // good: value 0 is given
      { key: 'l3', product: 'P', qty: -1n }, // quantity_positive (no value: the qty check is first)
    ]),
    // l2: (0, 0) + (1, 0) = (1, 0), rate 0 / 1 = 0
    expected: result({
      entries: [ent('l2', 'W', 'P', U, 0n, U, 0n)],
      balances: { 'W|P': st(U, 0n, 0n) },
      lines: { l2: { delta: U, value: 0n } },
      total: 0n,
      issues: [
        { line: 'l1', code: 'cost_required' },
        { line: 'l3', code: 'quantity_positive' },
      ],
    }),
  },
];

const ISSUES: PlanCase[] = [
  {
    name: 'full issue takes the whole value and leaves value 0',
    tags: ['full_issue'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: 3n * U }], { balances: { 'W|P': S() } }),
    // q = Q = 3: value V = 1000; (3, 1000) + (−3, −1000) = (0, 0), rate unchanged R (out, Q' = 0)
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -1000n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, R) },
      lines: { l1: { delta: -3n * U, value: -1000n } },
      total: -1000n,
    }),
  },
  {
    name: 'partial issue at the average, rounded',
    tags: ['partial_issue'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }], { balances: { 'W|P': S() } }),
    // 1 × 1000 / 3 = 333.33 → 333; (2, 667), rate 667 / 2 = 333.5
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      lines: { l1: { delta: -U, value: -333n } },
      total: -333n,
    }),
  },
  {
    name: 'two issues empty the stock; the second sees the first',
    tags: ['full_issue', 'partial_issue', 'same_key_lines'],
    move: move(
      'issue',
      [
        { key: 'l1', product: 'P', qty: U },
        { key: 'l2', product: 'P', qty: 2n * U },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: 333 → (2, 667), rate 333.5; l2: q = Q = 2 → 667 → (0, 0), rate unchanged 333.5
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n),
        ent('l2', 'W', 'P', -2n * U, -667n, 0n, 0n),
      ],
      balances: { 'W|P': st(0n, 0n, R2) },
      lines: { l1: { delta: -U, value: -333n }, l2: { delta: -2n * U, value: -667n } },
      total: -1000n,
    }),
  },
  {
    name: 'issue beyond the stock is refused',
    tags: ['negative_refused'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: 5n * U }], { balances: { 'W|P': S() } }),
    // 5 > 3, W does not allow negative stock: insufficient_stock, available 3
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 3n * U }] }),
  },
  {
    name: 'issue beyond the stock is allowed: the stock on hand at its value, the rest at the rate',
    tags: ['negative_allowed'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: 5n * U }], {
      balances: { 'W|P': S() },
      allowNegative: { W: true },
    }),
    // 1000 + valueAtRate(2, R) = 1000 + 666.67 → 1667; (−2, −667), rate unchanged R
    expected: result({
      entries: [ent('l1', 'W', 'P', -5n * U, -1667n, -2n * U, -667n)],
      balances: { 'W|P': NEG() },
      lines: { l1: { delta: -5n * U, value: -1667n } },
      total: -1667n,
    }),
  },
  {
    name: 'issue from nothing at the fallback rate',
    tags: ['negative_allowed', 'cost_fallback'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: 2n * U }], {
      allowNegative: { W: true },
      fallbackRate: { P: FB },
    }),
    // no rate: valueAtRate(2, 50) = 100; (0, 0) + (−2, −100) = (−2, −100), rate unchanged null
    expected: result({
      entries: [ent('l1', 'W', 'P', -2n * U, -100n, -2n * U, -100n)],
      balances: { 'W|P': st(-2n * U, -100n, null) },
      lines: { l1: { delta: -2n * U, value: -100n } },
      total: -100n,
    }),
  },
  {
    name: 'issue from nothing without a rate or fallback has no cost',
    tags: ['cost_none'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }], { allowNegative: { W: true } }),
    // allowed, but no r and no fallback: no_cost
    expected: result({ issues: [{ line: 'l1', code: 'no_cost' }] }),
  },
  {
    name: 'issue from nothing where negative stock is refused says insufficient, not no_cost',
    tags: ['negative_refused'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }]),
    // 1 > 0, not allowed: insufficient_stock with available 0, checked before any cost
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 0n }] }),
  },
  {
    name: 'issue lines report every input issue at once',
    tags: ['all_issues', 'bounds'],
    move: move(
      'issue',
      [
        { key: 'l1', product: 'P' }, // quantity_required
        { key: 'l2', product: 'P', qty: 0n }, // quantity_positive
        { key: 'l3', product: 'P', qty: L }, // out_of_range
        { key: 'l4', product: 'P', qty: -L }, // quantity_positive (checked before the size)
        { key: 'l5', product: 'P', qty: U, value: 999n }, // good; value is not an issue's
      ],
      { balances: { 'W|P': S() } },
    ),
    // l5: 1 × 1000 / 3 → 333; (2, 667), rate 333.5
    expected: result({
      entries: [ent('l5', 'W', 'P', -U, -333n, 2n * U, 667n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      lines: { l5: { delta: -U, value: -333n } },
      total: -333n,
      issues: [
        { line: 'l1', code: 'quantity_required' },
        { line: 'l2', code: 'quantity_positive' },
        { line: 'l3', code: 'out_of_range' },
        { line: 'l4', code: 'quantity_positive' },
      ],
    }),
  },
  {
    name: 'issue beyond a stock without a rate: the stock on hand, the rest at the fallback',
    tags: ['negative_allowed', 'cost_fallback'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: 3n * U }], {
      balances: { 'W|P': st(2n * U, 90n, null) },
      allowNegative: { W: true },
      fallbackRate: { P: FB },
    }),
    // 90 for the 2 on hand + valueAtRate(1, 50) = 140; (2, 90) + (−3, −140) = (−1, −50), rate null
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -140n, -U, -50n)],
      balances: { 'W|P': st(-U, -50n, null) },
      lines: { l1: { delta: -3n * U, value: -140n } },
      total: -140n,
    }),
  },
  {
    name: 'issue from negative stock uses the rate before the fallback',
    tags: ['negative_allowed'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }], {
      balances: { 'W|P': NEG() },
      allowNegative: { W: true },
      fallbackRate: { P: FB },
    }),
    // Q = −2: nothing on hand; valueAtRate(1, R) = 333.33 → 333; (−3, −1000), rate unchanged R
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -333n, -3n * U, -1000n)],
      balances: { 'W|P': st(-3n * U, -1000n, R) },
      lines: { l1: { delta: -U, value: -333n } },
      total: -333n,
    }),
  },
  {
    name: 'second issue is refused on what the first left',
    tags: ['same_key_lines', 'partial_issue', 'negative_refused'],
    move: move(
      'issue',
      [
        { key: 'l1', product: 'P', qty: 2n * U },
        { key: 'l2', product: 'P', qty: 2n * U },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: 2 × 1000 / 3 = 666.67 → 667; (1, 333), rate 333; l2: 2 > 1, refused, available 1
    expected: result({
      entries: [ent('l1', 'W', 'P', -2n * U, -667n, U, 333n)],
      balances: { 'W|P': st(U, 333n, 333n * RU) },
      lines: { l1: { delta: -2n * U, value: -667n } },
      total: -667n,
      issues: [{ line: 'l2', code: 'insufficient_stock', available: U }],
    }),
  },
  {
    name: 'full issue of a stock with a negative value adds value',
    tags: ['full_issue'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }], {
      balances: { 'W|P': st(U, -667n, -667n * RU) },
    }),
    // q = Q: value V = −667; entry (−1, +667) → (0, 0), rate unchanged −667
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, 667n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, -667n * RU) },
      lines: { l1: { delta: -U, value: 667n } },
      total: 667n,
    }),
  },
  {
    name: 'partial issue rounds a half away from zero',
    tags: ['partial_issue'],
    move: move('issue', [{ key: 'l1', product: 'P', qty: U }], {
      balances: { 'W|P': st(2n * U, 5n, 2_500_000_000_000n) },
    }),
    // 1 × 5 / 2 = 2.5 → 3; (2, 5) + (−1, −3) = (1, 2), rate 2
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -3n, U, 2n)],
      balances: { 'W|P': st(U, 2n, 2n * RU) },
      lines: { l1: { delta: -U, value: -3n } },
      total: -3n,
    }),
  },
];

const TRANSFERS: PlanCase[] = [
  {
    name: 'transfer carries the source value to the destination',
    tags: ['transfer'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S() },
    }),
    // W: 333 out → (2, 667), rate 333.5; X: (0, 0) + (1, 333) = (1, 333), rate 333; total 0
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n),
        ent('l1', 'X', 'P', U, 333n, U, 333n),
      ],
      balances: { 'W|P': st(2n * U, 667n, R2), 'X|P': st(U, 333n, 333n * RU) },
      lines: { l1: { delta: -U, value: -333n } },
      total: 0n,
    }),
  },
  {
    name: 'transfer of the whole stock onto stock at the destination',
    tags: ['transfer'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: 3n * U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S(), 'X|P': st(U, 400n, 400n * RU) },
    }),
    // W: q = Q → 1000, (0, 0), rate unchanged R; X: (1, 400) + (3, 1000) = (4, 1400), rate 350
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -3n * U, -1000n, 0n, 0n),
        ent('l1', 'X', 'P', 3n * U, 1000n, 4n * U, 1400n),
      ],
      balances: { 'W|P': st(0n, 0n, R), 'X|P': st(4n * U, 1400n, 350n * RU) },
      lines: { l1: { delta: -3n * U, value: -1000n } },
      total: 0n,
    }),
  },
  {
    name: 'transfer into a negative destination reaching 0 revalues the destination',
    tags: ['transfer'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S(), 'X|P': st(-U, -400n, 400n * RU) },
    }),
    // W: 333 out → (2, 667), rate 333.5
    // X: (−1, −400) + (1, 333) = (0, −67); Q' = 0 after an in-entry: rate 333; zero rule (0, +67)
    // total −333 + 333 + 67 = 67
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n),
        ent('l1', 'X', 'P', U, 333n, 0n, -67n),
        reval('X', 'P', 67n, 0n, 0n),
      ],
      balances: { 'W|P': st(2n * U, 667n, R2), 'X|P': st(0n, 0n, 333n * RU) },
      lines: { l1: { delta: -U, value: -333n } },
      total: 67n,
    }),
  },
  {
    name: 'transfer beyond the source stock is refused',
    tags: ['negative_refused'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: 5n * U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S() },
    }),
    // 5 > 3 at W, not allowed: available 3; nothing at X either
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 3n * U }] }),
  },
  {
    name: 'transfer beyond the source stock where it is allowed',
    tags: ['transfer', 'negative_allowed'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: 4n * U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S() },
      allowNegative: { W: true },
    }),
    // W: 1000 + valueAtRate(1, R) = 1333 → (−1, −333), rate unchanged R
    // X: (4, 1333), rate 1333 / 4 = 333.25
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -4n * U, -1333n, -U, -333n),
        ent('l1', 'X', 'P', 4n * U, 1333n, 4n * U, 1333n),
      ],
      balances: { 'W|P': st(-U, -333n, R), 'X|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l1: { delta: -4n * U, value: -1333n } },
      total: 0n,
    }),
  },
  {
    name: 'transfer without a destination still checks its lines',
    tags: ['all_issues'],
    move: move(
      'transfer',
      [
        { key: 'l1', product: 'P', qty: U },
        { key: 'l2', product: 'P' },
      ],
      { balances: { 'W|P': S() } },
    ),
    // move issue first; l2 has no qty; no state rule runs
    expected: result({
      issues: [
        { line: '', code: 'to_warehouse_required' },
        { line: 'l2', code: 'quantity_required' },
      ],
    }),
  },
  {
    name: 'transfer to an empty destination name',
    tags: [],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: '',
      balances: { 'W|P': S() },
    }),
    // '' counts as absent: to_warehouse_required; nothing planned
    expected: result({ issues: [{ line: '', code: 'to_warehouse_required' }] }),
  },
  {
    name: 'transfer to its own warehouse',
    tags: [],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: 'W',
      balances: { 'W|P': S() },
    }),
    // toWarehouse = warehouse: same_warehouse; nothing planned
    expected: result({ issues: [{ line: '', code: 'same_warehouse' }] }),
  },
  {
    name: 'transfer to its own warehouse with line issues lists them all',
    tags: ['all_issues', 'bounds'],
    move: move(
      'transfer',
      [
        { key: 'l1', product: 'P', qty: 0n },
        { key: 'l2', product: 'P', qty: L },
        { key: 'l3', product: 'P', qty: U },
      ],
      { toWarehouse: 'W', balances: { 'W|P': S() } },
    ),
    // same_warehouse, then l1 quantity_positive, l2 out_of_range; l3 is fine but nothing is planned
    expected: result({
      issues: [
        { line: '', code: 'same_warehouse' },
        { line: 'l1', code: 'quantity_positive' },
        { line: 'l2', code: 'out_of_range' },
      ],
    }),
  },
  {
    name: 'two transfer lines of one product: the second sees the first at both ends',
    tags: ['transfer', 'same_key_lines'],
    move: move(
      'transfer',
      [
        { key: 'l1', product: 'P', qty: U },
        { key: 'l2', product: 'P', qty: U },
      ],
      { toWarehouse: 'X', balances: { 'W|P': S() } },
    ),
    // l1: W 333 out → (2, 667), rate 333.5; X (1, 333), rate 333
    // l2: W 1 × 667 / 2 = 333.5 → 334 out → (1, 333), rate 333; X (2, 667), rate 333.5
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n),
        ent('l1', 'X', 'P', U, 333n, U, 333n),
        ent('l2', 'W', 'P', -U, -334n, U, 333n),
        ent('l2', 'X', 'P', U, 334n, 2n * U, 667n),
      ],
      balances: { 'W|P': st(U, 333n, 333n * RU), 'X|P': st(2n * U, 667n, R2) },
      lines: { l1: { delta: -U, value: -333n }, l2: { delta: -U, value: -334n } },
      total: 0n,
    }),
  },
  {
    name: 'transfer from nothing without a rate or fallback has no cost',
    tags: ['cost_none'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: 'X',
      allowNegative: { W: true },
    }),
    // allowed at W, but no r and no fallback: no_cost
    expected: result({ issues: [{ line: 'l1', code: 'no_cost' }] }),
  },
  {
    name: 'transfer from nothing at the fallback rate',
    tags: ['transfer', 'cost_fallback', 'negative_allowed'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: 2n * U }], {
      toWarehouse: 'X',
      allowNegative: { W: true },
      fallbackRate: { P: FB },
    }),
    // W: valueAtRate(2, 50) = 100 → (−2, −100), rate null; X: (2, 100), rate 50
    expected: result({
      entries: [
        ent('l1', 'W', 'P', -2n * U, -100n, -2n * U, -100n),
        ent('l1', 'X', 'P', 2n * U, 100n, 2n * U, 100n),
      ],
      balances: { 'W|P': st(-2n * U, -100n, null), 'X|P': st(2n * U, 100n, FB) },
      lines: { l1: { delta: -2n * U, value: -100n } },
      total: 0n,
    }),
  },
  {
    name: 'transfer taking the destination value past MAX_VALUE is out of range',
    tags: ['bounds'],
    move: move('transfer', [{ key: 'l1', product: 'P', qty: U }], {
      toWarehouse: 'X',
      balances: { 'W|P': S(), 'X|P': st(U, MAX, MAX * RU) },
    }),
    // X: MAX + 333 > MAX_VALUE: out_of_range; the line changes nothing at W either
    expected: result({ issues: [{ line: 'l1', code: 'out_of_range' }] }),
  },
];

const ADJUSTMENTS: PlanCase[] = [
  {
    name: 'adjustment up at the line cost',
    tags: ['cost_line'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: 2n * U, unitCost: 25n }]),
    // valueOf(2, 25) = 50; (2, 50), rate 25
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 50n, 2n * U, 50n)],
      balances: { 'W|P': st(2n * U, 50n, 25n * RU) },
      lines: { l1: { delta: 2n * U, value: 50n } },
      total: 50n,
    }),
  },
  {
    name: 'adjustment up at the rate',
    tags: ['cost_rate'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: U }], { balances: { 'W|P': S() } }),
    // valueAtRate(1, R) = 333; (4, 1333), rate 333.25
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 333n, 4n * U, 1333n)],
      balances: { 'W|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l1: { delta: U, value: 333n } },
      total: 333n,
    }),
  },
  {
    name: 'adjustment up at the fallback rate',
    tags: ['cost_fallback'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: 2n * U }], {
      fallbackRate: { P: FB },
    }),
    // no unit cost, no rate: valueAtRate(2, 50) = 100; (2, 100), rate 50
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 100n, 2n * U, 100n)],
      balances: { 'W|P': st(2n * U, 100n, FB) },
      lines: { l1: { delta: 2n * U, value: 100n } },
      total: 100n,
    }),
  },
  {
    name: 'adjustment up without any cost',
    tags: ['cost_none'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: U }]),
    // no unit cost, no rate, no fallback: no_cost
    expected: result({ issues: [{ line: 'l1', code: 'no_cost' }] }),
  },
  {
    name: 'adjustment down at the average',
    tags: [],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: -U }], { balances: { 'W|P': S() } }),
    // out 1: 333 → (2, 667), rate 333.5
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      lines: { l1: { delta: -U, value: -333n } },
      total: -333n,
    }),
  },
  {
    name: 'adjustment down beyond the stock is refused',
    tags: ['negative_refused'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: -4n * U }], {
      balances: { 'W|P': S() },
    }),
    // out 4 > 3, not allowed: available 3
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 3n * U }] }),
  },
  {
    name: 'adjustment lines report every input issue at once',
    tags: ['all_issues', 'bounds'],
    move: move(
      'adjustment',
      [
        { key: 'l1', product: 'P' }, // quantity_required
        { key: 'l2', product: 'P', qty: 0n }, // quantity_nonzero
        { key: 'l3', product: 'P', qty: L }, // |qty| = QTY_LIMIT: out_of_range
        { key: 'l4', product: 'P', qty: -L }, // |qty| = QTY_LIMIT: out_of_range
        { key: 'l5', product: 'P', qty: U, unitCost: -1n }, // unitCost < 0: out_of_range
        { key: 'l6', product: 'P', qty: U, unitCost: MAX + 1n }, // unitCost > MAX_VALUE: out_of_range
        { key: 'l7', product: 'P', qty: U, unitCost: null, value: -5n }, // good; value ignored
      ],
      { balances: { 'W|P': S() } },
    ),
    // l7: null unit cost is absent, so the rate: 333; (4, 1333), rate 333.25
    expected: result({
      entries: [ent('l7', 'W', 'P', U, 333n, 4n * U, 1333n)],
      balances: { 'W|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l7: { delta: U, value: 333n } },
      total: 333n,
      issues: [
        { line: 'l1', code: 'quantity_required' },
        { line: 'l2', code: 'quantity_nonzero' },
        { line: 'l3', code: 'out_of_range' },
        { line: 'l4', code: 'out_of_range' },
        { line: 'l5', code: 'out_of_range' },
        { line: 'l6', code: 'out_of_range' },
      ],
    }),
  },
  {
    name: 'adjustment of 0 is refused while a unit cost of 0 is taken as given',
    tags: [],
    move: move(
      'adjustment',
      [
        { key: 'l1', product: 'P', qty: 0n },
        { key: 'l2', product: 'P', qty: U, unitCost: 0n },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: quantity_nonzero; l2: valueOf(1, 0) = 0; (4, 1000), rate 250
    expected: result({
      entries: [ent('l2', 'W', 'P', U, 0n, 4n * U, 1000n)],
      balances: { 'W|P': st(4n * U, 1000n, 250n * RU) },
      lines: { l2: { delta: U, value: 0n } },
      total: 0n,
      issues: [{ line: 'l1', code: 'quantity_nonzero' }],
    }),
  },
  {
    name: 'adjustment up at a unit cost of 0, not the rate',
    tags: ['cost_line'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: 2n * U, unitCost: 0n }], {
      balances: { 'W|P': S() },
    }),
    // valueOf(2, 0) = 0; (5, 1000), rate 200
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 0n, 5n * U, 1000n)],
      balances: { 'W|P': st(5n * U, 1000n, 200n * RU) },
      lines: { l1: { delta: 2n * U, value: 0n } },
      total: 0n,
    }),
  },
  {
    name: 'adjustment up takes the line cost before the rate and the fallback',
    tags: ['cost_line'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: U, unitCost: 7n }], {
      balances: { 'W|P': S() },
      fallbackRate: { P: FB },
    }),
    // valueOf(1, 7) = 7; (4, 1007), rate 1007 / 4 = 251.75
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 7n, 4n * U, 1007n)],
      balances: { 'W|P': st(4n * U, 1007n, 251_750_000_000_000n) },
      lines: { l1: { delta: U, value: 7n } },
      total: 7n,
    }),
  },
  {
    name: 'adjustment down beyond the stock where it is allowed',
    tags: ['negative_allowed'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: -5n * U }], {
      balances: { 'W|P': S() },
      allowNegative: { W: true },
    }),
    // 1000 + valueAtRate(2, R) = 1667; (−2, −667), rate unchanged R
    expected: result({
      entries: [ent('l1', 'W', 'P', -5n * U, -1667n, -2n * U, -667n)],
      balances: { 'W|P': NEG() },
      lines: { l1: { delta: -5n * U, value: -1667n } },
      total: -1667n,
    }),
  },
  {
    name: 'adjustment up from negative stock to exactly 0 revalues',
    tags: ['cost_line'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: 2n * U, unitCost: 300n }], {
      balances: { 'W|P': NEG() },
    }),
    // valueOf(2, 300) = 600; (−2, −667) + (2, 600) = (0, −67), rate 600 / 2 = 300
    // zero rule (0, +67); total 600 + 67 = 667
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 600n, 0n, -67n), reval('W', 'P', 67n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 300n * RU) },
      lines: { l1: { delta: 2n * U, value: 600n } },
      total: 667n,
    }),
  },
  {
    name: 'adjustment down beyond a stock without a rate at the fallback',
    tags: ['cost_fallback', 'negative_allowed'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: -3n * U }], {
      balances: { 'W|P': st(2n * U, 90n, null) },
      allowNegative: { W: true },
      fallbackRate: { P: FB },
    }),
    // 90 + valueAtRate(1, 50) = 140; (−1, −50), rate null
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -140n, -U, -50n)],
      balances: { 'W|P': st(-U, -50n, null) },
      lines: { l1: { delta: -3n * U, value: -140n } },
      total: -140n,
    }),
  },
  {
    name: 'adjustment up takes the rate before the fallback',
    tags: ['cost_rate'],
    move: move('adjustment', [{ key: 'l1', product: 'P', qty: U }], {
      balances: { 'W|P': S() },
      fallbackRate: { P: FB },
    }),
    // valueAtRate(1, R) = 333, not 50; (4, 1333), rate 333.25
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 333n, 4n * U, 1333n)],
      balances: { 'W|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l1: { delta: U, value: 333n } },
      total: 333n,
    }),
  },
  {
    name: 'five adjustment lines of one product, each on the state the earlier left',
    tags: ['same_key_lines', 'cost_line', 'cost_rate'],
    move: move(
      'adjustment',
      [
        { key: 'l1', product: 'P', qty: U, unitCost: 100n },
        { key: 'l2', product: 'P', qty: -2n * U },
        { key: 'l3', product: 'P', qty: U },
        { key: 'l4', product: 'P', qty: -3n * U },
        { key: 'l5', product: 'P', qty: U },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: valueOf(1, 100) = 100 → (4, 1100), rate 275
    // l2: 2 × 1100 / 4 = 550 → (2, 550), rate 275
    // l3: valueAtRate(1, 275) = 275 → (3, 825), rate 275
    // l4: q = Q → 825 → (0, 0), rate unchanged 275
    // l5: valueAtRate(1, 275) = 275 → (1, 275), rate 275
    // total 100 − 550 + 275 − 825 + 275 = −725 = 275 − 1000
    expected: result({
      entries: [
        ent('l1', 'W', 'P', U, 100n, 4n * U, 1100n),
        ent('l2', 'W', 'P', -2n * U, -550n, 2n * U, 550n),
        ent('l3', 'W', 'P', U, 275n, 3n * U, 825n),
        ent('l4', 'W', 'P', -3n * U, -825n, 0n, 0n),
        ent('l5', 'W', 'P', U, 275n, U, 275n),
      ],
      balances: { 'W|P': st(U, 275n, 275n * RU) },
      lines: {
        l1: { delta: U, value: 100n },
        l2: { delta: -2n * U, value: -550n },
        l3: { delta: U, value: 275n },
        l4: { delta: -3n * U, value: -825n },
        l5: { delta: U, value: 275n },
      },
      total: -725n,
    }),
  },
];

const COUNTS: PlanCase[] = [
  {
    name: 'count down',
    tags: ['count_down'],
    move: move('count', [{ key: 'l1', product: 'P', counted: U }], { balances: { 'W|P': S() } }),
    // delta 1 − 3 = −2; out 2 × 1000 / 3 = 666.67 → 667 → (1, 333), rate 333; expected 3
    expected: result({
      entries: [ent('l1', 'W', 'P', -2n * U, -667n, U, 333n)],
      balances: { 'W|P': st(U, 333n, 333n * RU) },
      lines: { l1: { delta: -2n * U, value: -667n, expected: 3n * U } },
      total: -667n,
    }),
  },
  {
    name: 'count up at the rate',
    tags: ['count_up', 'cost_rate'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 4n * U }], {
      balances: { 'W|P': S() },
    }),
    // delta 4 − 3 = 1; valueAtRate(1, R) = 333 → (4, 1333), rate 333.25; expected 3
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 333n, 4n * U, 1333n)],
      balances: { 'W|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l1: { delta: U, value: 333n, expected: 3n * U } },
      total: 333n,
    }),
  },
  {
    name: 'count equal writes no entry',
    tags: ['count_equal'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 3n * U }], {
      balances: { 'W|P': S() },
    }),
    // delta 0: no entry; the key is read, so it is listed unchanged; value 0, expected 3
    expected: result({
      balances: { 'W|P': S() },
      lines: { l1: { delta: 0n, value: 0n, expected: 3n * U } },
    }),
  },
  {
    name: 'count of 0 where nothing is held lists the empty state',
    tags: ['count_equal'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 0n }]),
    // absent balance = (0, 0, null); delta 0: no entry, expected 0
    expected: result({
      balances: { 'W|P': EMPTY() },
      lines: { l1: { delta: 0n, value: 0n, expected: 0n } },
    }),
  },
  {
    name: 'count up from nothing at the line cost',
    tags: ['count_up', 'cost_line'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 2n * U, unitCost: 25n }]),
    // delta 2; valueOf(2, 25) = 50 → (2, 50), rate 25; expected 0
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 50n, 2n * U, 50n)],
      balances: { 'W|P': st(2n * U, 50n, 25n * RU) },
      lines: { l1: { delta: 2n * U, value: 50n, expected: 0n } },
      total: 50n,
    }),
  },
  {
    name: 'count up from nothing at the fallback rate',
    tags: ['count_up', 'cost_fallback'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 2n * U }], {
      fallbackRate: { P: FB },
    }),
    // delta 2; valueAtRate(2, 50) = 100 → (2, 100), rate 50; expected 0
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 100n, 2n * U, 100n)],
      balances: { 'W|P': st(2n * U, 100n, FB) },
      lines: { l1: { delta: 2n * U, value: 100n, expected: 0n } },
      total: 100n,
    }),
  },
  {
    name: 'count up from nothing without any cost',
    tags: ['cost_none'],
    move: move('count', [{ key: 'l1', product: 'P', counted: U }]),
    // delta 1; no unit cost, no rate, no fallback: no_cost
    expected: result({ issues: [{ line: 'l1', code: 'no_cost' }] }),
  },
  {
    name: 'count of 0 takes the whole value',
    tags: ['count_down'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 0n }], { balances: { 'W|P': S() } }),
    // delta −3; q = Q → 1000 → (0, 0), rate unchanged R; expected 3
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -1000n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, R) },
      lines: { l1: { delta: -3n * U, value: -1000n, expected: 3n * U } },
      total: -1000n,
    }),
  },
  {
    name: 'count of 0 on negative stock comes in and revalues',
    tags: ['count_up', 'cost_line'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 0n, unitCost: 300n }], {
      balances: { 'W|P': NEG() },
    }),
    // delta 0 − (−2) = 2; valueOf(2, 300) = 600; (0, −67), rate 300; zero rule (0, +67)
    // expected −2; total 667
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 600n, 0n, -67n), reval('W', 'P', 67n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 300n * RU) },
      lines: { l1: { delta: 2n * U, value: 600n, expected: -2n * U } },
      total: 667n,
    }),
  },
  {
    name: 'count lines report every input issue at once',
    tags: ['all_issues', 'bounds', 'count_up'],
    move: move(
      'count',
      [
        { key: 'l1', product: 'P', qty: 3n * U }, // no counted (qty is not a count's): counted_required
        { key: 'l2', product: 'P', counted: -1n }, // counted < 0: out_of_range
        { key: 'l3', product: 'P', counted: L }, // counted = QTY_LIMIT: out_of_range
        { key: 'l4', product: 'P', counted: U, unitCost: -1n }, // unitCost < 0: out_of_range
        { key: 'l5', product: 'P', counted: 4n * U, qty: 7n }, // good; qty ignored
      ],
      { balances: { 'W|P': S() } },
    ),
    // l5: delta 1; 333 at the rate → (4, 1333), rate 333.25; expected 3
    expected: result({
      entries: [ent('l5', 'W', 'P', U, 333n, 4n * U, 1333n)],
      balances: { 'W|P': st(4n * U, 1333n, 333_250_000_000_000n) },
      lines: { l5: { delta: U, value: 333n, expected: 3n * U } },
      total: 333n,
      issues: [
        { line: 'l1', code: 'counted_required' },
        { line: 'l2', code: 'out_of_range' },
        { line: 'l3', code: 'out_of_range' },
        { line: 'l4', code: 'out_of_range' },
      ],
    }),
  },
  {
    name: 'count whose delta passes the quantity limit is out of range',
    tags: ['bounds'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 999_999_999n * U }], {
      balances: { 'W|P': st(-999_999_999n * U, -1000n, R) },
      allowNegative: { W: true },
    }),
    // delta 999,999,999 + 999,999,999 = 1,999,999,998 ≥ 10^9: the entry is out of range, although
    // the state after it (999,999,999) would be within bounds
    expected: result({ issues: [{ line: 'l1', code: 'out_of_range' }] }),
  },
  {
    name: 'two counts of one product: the second sees the first',
    tags: ['same_key_lines', 'count_down'],
    move: move(
      'count',
      [
        { key: 'l1', product: 'P', counted: 2n * U },
        { key: 'l2', product: 'P', counted: 2n * U },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: delta −1, 333 out → (2, 667), rate 333.5, expected 3
    // l2: delta 2 − 2 = 0, no entry, expected 2
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      lines: {
        l1: { delta: -U, value: -333n, expected: 3n * U },
        l2: { delta: 0n, value: 0n, expected: 2n * U },
      },
      total: -333n,
    }),
  },
  {
    name: 'count down on a negative value rounds away from zero',
    tags: ['count_down'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 2n * U }], {
      balances: { 'W|P': st(3n * U, -1000n, -R) },
    }),
    // delta −1; out 1 × (−1000) / 3 = −333.33 → −333: entry (−1, +333) → (2, −667), rate −333.5
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, 333n, 2n * U, -667n)],
      balances: { 'W|P': st(2n * U, -667n, -R2) },
      lines: { l1: { delta: -U, value: 333n, expected: 3n * U } },
      total: 333n,
    }),
  },
  {
    name: 'count down ignores its unit cost for the value going out',
    tags: ['count_down'],
    move: move('count', [{ key: 'l1', product: 'P', counted: 2n * U, unitCost: 5n }], {
      balances: { 'W|P': S() },
    }),
    // delta −1: out at the average, 333 (not 5) → (2, 667), rate 333.5; expected 3
    expected: result({
      entries: [ent('l1', 'W', 'P', -U, -333n, 2n * U, 667n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      lines: { l1: { delta: -U, value: -333n, expected: 3n * U } },
      total: -333n,
    }),
  },
  {
    name: 'counts of two products, both equal',
    tags: ['count_equal'],
    move: move(
      'count',
      [
        { key: 'l1', product: 'P', counted: 3n * U },
        { key: 'l2', product: 'P2', counted: 0n },
      ],
      { balances: { 'W|P': S() } },
    ),
    // both deltas 0: no entry; W|P as it was, W|P2 the empty state
    expected: result({
      balances: { 'W|P': S(), 'W|P2': EMPTY() },
      lines: {
        l1: { delta: 0n, value: 0n, expected: 3n * U },
        l2: { delta: 0n, value: 0n, expected: 0n },
      },
    }),
  },
  {
    name: 'count without a counted quantity says counted_required before its unit cost',
    tags: ['count_equal'],
    move: move(
      'count',
      [
        { key: 'l1', product: 'P', unitCost: -1n },
        { key: 'l2', product: 'P', counted: 3n * U },
      ],
      { balances: { 'W|P': S() } },
    ),
    // l1: counted absent is the first failing check; l2: delta 0, no entry, expected 3
    expected: result({
      balances: { 'W|P': S() },
      lines: { l2: { delta: 0n, value: 0n, expected: 3n * U } },
      issues: [{ line: 'l1', code: 'counted_required' }],
    }),
  },
];

const REVERSALS: PlanCase[] = [
  {
    name: 'reversal of nothing',
    tags: ['reversal'],
    reversal: { entries: [], balances: {}, allowNegative: {} },
    // an empty list: an empty plan with no issue
    expected: result({}),
  },
  {
    name: 'reversal of a receipt',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', 3n * U, 1000n)],
      balances: { 'W|P': S() },
      allowNegative: {},
    },
    // turned (−3, −1000): (0, 0), rate unchanged R; final Q = 0 is not below 0; no revaluation
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -1000n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, R) },
      lines: { l1: { delta: -3n * U, value: -1000n } },
      total: -1000n,
    }),
  },
  {
    name: 'reversal with a revaluation returns to the state before the move',
    tags: ['reversal', 'reversal_revaluation'],
    reversal: {
      entries: [
        given('l1', 'W', 'P', 2n * U, 700n),
        given(null, 'W', 'P', 0n, -33n, 'revaluation'),
      ],
      balances: { 'W|P': st(0n, 0n, 350n * RU) },
      allowNegative: { W: true },
    },
    // last first: (0, +33) → (0, 33), rate unchanged; (−2, −700) → (−2, −667), rate unchanged
    // the zero rule runs only at the end: Q = −2, none; total 33 − 700 = −667
    expected: result({
      entries: [reval('W', 'P', 33n, 0n, 33n), ent('l1', 'W', 'P', -2n * U, -700n, -2n * U, -667n)],
      balances: { 'W|P': st(-2n * U, -667n, 350n * RU) },
      lines: { l1: { delta: -2n * U, value: -700n } },
      total: -667n,
    }),
  },
  {
    name: 'reversal with a revaluation below zero is refused',
    tags: ['reversal', 'reversal_revaluation', 'negative_refused'],
    reversal: {
      entries: [
        given('l1', 'W', 'P', 2n * U, 700n),
        given(null, 'W', 'P', 0n, -33n, 'revaluation'),
      ],
      balances: { 'W|P': st(0n, 0n, 350n * RU) },
      allowNegative: {},
    },
    // net −2, final −2 < 0, W not allowed: available = Q before = 0; line = first non-null, l1
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 0n }] }),
  },
  {
    name: 'reversal of a transfer',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', -U, -333n), given('l1', 'X', 'P', U, 333n)],
      balances: { 'W|P': st(2n * U, 667n, R2), 'X|P': st(U, 333n, 333n * RU) },
      allowNegative: {},
    },
    // last first: X (−1, −333) → (0, 0), rate unchanged 333; W (1, 333) → (3, 1000), rate R
    // lines.l1 at W, the warehouse of l1's first given entry; total 0
    expected: result({
      entries: [
        ent('l1', 'X', 'P', -U, -333n, 0n, 0n),
        ent('l1', 'W', 'P', U, 333n, 3n * U, 1000n),
      ],
      balances: { 'X|P': st(0n, 0n, 333n * RU), 'W|P': S() },
      lines: { l1: { delta: U, value: 333n } },
      total: 0n,
    }),
  },
  {
    name: 'reversal of an issue',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', -U, -333n)],
      balances: { 'W|P': st(2n * U, 667n, R2) },
      allowNegative: {},
    },
    // turned (1, 333): (3, 1000), rate R; net +1, no check
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 333n, 3n * U, 1000n)],
      balances: { 'W|P': S() },
      lines: { l1: { delta: U, value: 333n } },
      total: 333n,
    }),
  },
  {
    name: 'reversal of a transfer that revalued its destination',
    tags: ['reversal', 'reversal_revaluation'],
    reversal: {
      entries: [
        given('l1', 'W', 'P', -U, -333n),
        given('l1', 'X', 'P', U, 333n),
        given(null, 'X', 'P', 0n, 67n, 'revaluation'),
      ],
      balances: { 'W|P': st(2n * U, 667n, R2), 'X|P': st(0n, 0n, 333n * RU) },
      allowNegative: { X: true },
    },
    // last first: X (0, −67) → (0, −67), rate unchanged; X (−1, −333) → (−1, −400), rate unchanged
    // W (1, 333) → (3, 1000), rate R. Keys X then W: X net −1, final −1 < 0, allowed; no zero rule
    // total −67 − 333 + 333 = −67
    expected: result({
      entries: [
        reval('X', 'P', -67n, 0n, -67n),
        ent('l1', 'X', 'P', -U, -333n, -U, -400n),
        ent('l1', 'W', 'P', U, 333n, 3n * U, 1000n),
      ],
      balances: { 'X|P': st(-U, -400n, 333n * RU), 'W|P': S() },
      lines: { l1: { delta: U, value: 333n } },
      total: -67n,
    }),
  },
  {
    name: 'reversal of a transfer that revalued its destination, refused there',
    tags: ['reversal', 'reversal_revaluation', 'negative_refused'],
    reversal: {
      entries: [
        given('l1', 'W', 'P', -U, -333n),
        given('l1', 'X', 'P', U, 333n),
        given(null, 'X', 'P', 0n, 67n, 'revaluation'),
      ],
      balances: { 'W|P': st(2n * U, 667n, R2), 'X|P': st(0n, 0n, 333n * RU) },
      allowNegative: {},
    },
    // X: net −1, final −1 < 0, not allowed: available = Q before = 0; line = first non-null at X, l1
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: 0n }] }),
  },
  {
    name: 'reversal that leaves a value at quantity 0 writes a new revaluation at the end',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', 3n * U, 1000n)],
      balances: { 'W|P': st(3n * U, 1003n, 334_333_333_333_333n) },
      allowNegative: {},
    },
    // turned (−3, −1000): (0, 3), rate unchanged (1003 / 3 = 334.333…); zero rule (0, −3) → (0, 0)
    // total −1000 − 3 = −1003
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -1000n, 0n, 3n), reval('W', 'P', -3n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 334_333_333_333_333n) },
      lines: { l1: { delta: -3n * U, value: -1000n } },
      total: -1003n,
    }),
  },
  {
    name: 'reversal of a receipt after the stock was issued is refused',
    tags: ['reversal', 'negative_refused'],
    reversal: {
      entries: [given('l1', 'W', 'P', 3n * U, 1000n)],
      balances: { 'W|P': st(U, 333n, 333n * RU) },
      allowNegative: {},
    },
    // (1, 333) + (−3, −1000) = (−2, −667); net −3, final −2 < 0, not allowed: available 1
    expected: result({ issues: [{ line: 'l1', code: 'insufficient_stock', available: U }] }),
  },
  {
    name: 'reversal of a receipt after the stock was issued, negative stock allowed',
    tags: ['reversal', 'negative_allowed'],
    reversal: {
      entries: [given('l1', 'W', 'P', 3n * U, 1000n)],
      balances: { 'W|P': st(U, 333n, 333n * RU) },
      allowNegative: { W: true },
    },
    // (−2, −667), rate unchanged 333 (out-entry, Q' ≤ 0)
    expected: result({
      entries: [ent('l1', 'W', 'P', -3n * U, -1000n, -2n * U, -667n)],
      balances: { 'W|P': st(-2n * U, -667n, 333n * RU) },
      lines: { l1: { delta: -3n * U, value: -1000n } },
      total: -1000n,
    }),
  },
  {
    name: 'reversal taking the value past MAX_VALUE is out of range',
    tags: ['reversal', 'bounds'],
    reversal: {
      entries: [given('l1', 'W', 'P', -U, -333n)],
      balances: { 'W|P': st(U, MAX, MAX * RU) },
      allowNegative: {},
    },
    // turned (1, 333): (2, MAX + 333), not within bounds: out_of_range, line l1
    expected: result({ issues: [{ line: 'l1', code: 'out_of_range' }] }),
  },
  {
    name: 'reversal of a receipt of three lines, last first',
    tags: ['reversal'],
    reversal: {
      entries: [
        given('l1', 'W', 'P', 2n * U, 100n),
        given('l2', 'W', 'P2', U, 50n),
        given('l3', 'W', 'P', U, 60n),
      ],
      balances: { 'W|P': st(3n * U, 160n, 53_333_333_333_333n), 'W|P2': st(U, 50n, FB) },
      allowNegative: {},
    },
    // l3: W|P (−1, −60) → (2, 100), rate 50; l2: W|P2 (−1, −50) → (0, 0), rate unchanged 50
    // l1: W|P (−2, −100) → (0, 0), rate unchanged 50; no key below 0, no revaluation; total −210
    expected: result({
      entries: [
        ent('l3', 'W', 'P', -U, -60n, 2n * U, 100n),
        ent('l2', 'W', 'P2', -U, -50n, 0n, 0n),
        ent('l1', 'W', 'P', -2n * U, -100n, 0n, 0n),
      ],
      balances: { 'W|P': st(0n, 0n, FB), 'W|P2': st(0n, 0n, FB) },
      lines: {
        l1: { delta: -2n * U, value: -100n },
        l2: { delta: -U, value: -50n },
        l3: { delta: -U, value: -60n },
      },
      total: -210n,
    }),
  },
  {
    name: 'reversal refused at two keys lists both in the order they were reached',
    tags: ['reversal', 'negative_refused', 'all_issues'],
    reversal: {
      entries: [given('l1', 'W', 'P', 2n * U, 100n), given('l2', 'W', 'P2', U, 50n)],
      balances: { 'W|P': st(U, 50n, FB) },
      allowNegative: {},
    },
    // last first: W|P2 (absent: 0, 0) → (−1, −50); W|P (1, 50) → (−1, −50)
    // W|P2 first: available 0, line l2; then W|P: available 1, line l1
    expected: result({
      issues: [
        { line: 'l2', code: 'insufficient_stock', available: 0n },
        { line: 'l1', code: 'insufficient_stock', available: U },
      ],
    }),
  },
  {
    name: 'reversal of a lone revaluation writes it again at the end',
    tags: ['reversal', 'reversal_revaluation'],
    reversal: {
      entries: [given(null, 'W', 'P', 0n, -33n, 'revaluation')],
      balances: { 'W|P': st(0n, 0n, 350n * RU) },
      allowNegative: {},
    },
    // turned (0, +33): (0, 33), rate unchanged; net 0, no check; zero rule (0, −33) → (0, 0)
    // no line carries a key: lines {}; total 0
    expected: result({
      entries: [reval('W', 'P', 33n, 0n, 33n), reval('W', 'P', -33n, 0n, 0n)],
      balances: { 'W|P': st(0n, 0n, 350n * RU) },
      total: 0n,
    }),
  },
  {
    name: 'reversal of a lone revaluation out of range names no line',
    tags: ['reversal', 'reversal_revaluation', 'bounds'],
    reversal: {
      entries: [given(null, 'W', 'P', 0n, -33n, 'revaluation')],
      balances: { 'W|P': st(U, MAX, MAX * RU) },
      allowNegative: {},
    },
    // turned (0, +33): (1, MAX + 33), not within bounds; no non-null line at the key: line ''
    expected: result({ issues: [{ line: '', code: 'out_of_range' }] }),
  },
  {
    name: 'reversal of a count down',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', -2n * U, -667n)],
      balances: { 'W|P': st(U, 333n, 333n * RU) },
      allowNegative: {},
    },
    // turned (2, 667): (3, 1000), rate R; a reversal's lines carry no expected
    expected: result({
      entries: [ent('l1', 'W', 'P', 2n * U, 667n, 3n * U, 1000n)],
      balances: { 'W|P': S() },
      lines: { l1: { delta: 2n * U, value: 667n } },
      total: 667n,
    }),
  },
  {
    name: 'reversal of an issue that went negative',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', -5n * U, -1667n)],
      balances: { 'W|P': NEG() },
      allowNegative: {},
    },
    // turned (5, 1667): (−2, −667) + (5, 1667) = (3, 1000), rate R
    expected: result({
      entries: [ent('l1', 'W', 'P', 5n * U, 1667n, 3n * U, 1000n)],
      balances: { 'W|P': S() },
      lines: { l1: { delta: 5n * U, value: 1667n } },
      total: 1667n,
    }),
  },
  {
    name: 'reversal of an issue on negative stock that stays negative takes the entry rate',
    tags: ['reversal'],
    reversal: {
      entries: [given('l1', 'W', 'P', -U, -333n)],
      balances: { 'W|P': st(-3n * U, -1000n, R) },
      allowNegative: {},
    },
    // turned (1, 333): (−2, −667); Q' ≤ 0 after an in-entry: rate 333 / 1 = 333; net +1, no check
    expected: result({
      entries: [ent('l1', 'W', 'P', U, 333n, -2n * U, -667n)],
      balances: { 'W|P': st(-2n * U, -667n, 333n * RU) },
      lines: { l1: { delta: U, value: 333n } },
      total: 333n,
    }),
  },
  {
    name: 'reversal of a count that revalued, negative stock allowed',
    tags: ['reversal', 'reversal_revaluation', 'negative_allowed'],
    reversal: {
      entries: [given('l1', 'W', 'P', 2n * U, 600n), given(null, 'W', 'P', 0n, 67n, 'revaluation')],
      balances: { 'W|P': st(0n, 0n, 300n * RU) },
      allowNegative: { W: true },
    },
    // last first: (0, −67) → (0, −67), rate unchanged; (−2, −600) → (−2, −667), rate unchanged 300
    // final −2 < 0, allowed; no zero rule; total −67 − 600 = −667
    expected: result({
      entries: [
        reval('W', 'P', -67n, 0n, -67n),
        ent('l1', 'W', 'P', -2n * U, -600n, -2n * U, -667n),
      ],
      balances: { 'W|P': st(-2n * U, -667n, 300n * RU) },
      lines: { l1: { delta: -2n * U, value: -600n } },
      total: -667n,
    }),
  },
];

/** The fixed cases: moves of each kind, then reversals. */
export const PLAN_CASES: PlanCase[] = [
  ...RECEIPTS,
  ...ISSUES,
  ...TRANSFERS,
  ...ADJUSTMENTS,
  ...COUNTS,
  ...REVERSALS,
];
