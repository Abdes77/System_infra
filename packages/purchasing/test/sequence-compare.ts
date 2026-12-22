// Runs the generated sequences of KP1 through an implementation of the purchasing rules and
// through the slow reference in lockstep, and compares them after every step (design part 17,
// section 9). `impl` is the package (or a copy with one function replaced, to prove the harness
// finds a planted fault). An exception from `impl` is a mismatch and ends its sequence; an
// exception from the reference is a defect of the harness and is rethrown.
import type {
  GrniClearing,
  GrniInput,
  LineQty,
  LineState,
  MatchInput,
  MatchPolicy,
  MatchResult,
  ReceiptCheck,
  ReceiptReversalCheck,
} from '../src/index.ts';
import { Frac } from './fraction.ts';
import type { Op, Qty, Sequence } from './sequence-generate.ts';
import { exactCleared, REFERENCE } from './sequence-reference.ts';

/** The functions of `@erp/purchasing` the sequences use. */
export interface PurchasingRules {
  checkReceipt: (l: LineQty, qty: bigint) => ReceiptCheck;
  checkReceiptReversal: (l: LineQty, qty: bigint) => ReceiptReversalCheck;
  matchLine: (m: MatchInput) => MatchResult;
  grniClearing: (i: GrniInput) => GrniClearing;
  openQuantity: (l: LineQty) => bigint;
  toInvoice: (l: LineQty, policy: MatchPolicy) => bigint;
  receiptStateOf: (lines: readonly LineQty[]) => LineState;
  invoiceStateOf: (lines: readonly LineQty[]) => LineState;
}

export interface Mismatch {
  /** The sequence's index in the generated list. */
  index: number;
  /** The op's index in the sequence. */
  step: number;
  what: string;
}

export interface RunResult {
  sequences: number;
  steps: number;
  mismatches: Mismatch[];
  counts: Record<string, number>;
}

export const COUNT_KEYS = [
  'three_way',
  'two_way',
  'stock',
  'non_stock',
  'receipt',
  'over_receipt',
  'quantity_positive',
  'reversal',
  'already_invoiced',
  'reversal_skipped',
  'reaveraged',
  'invoice',
  'credit',
  'invoice_skipped',
  'credit_skipped',
  'not_received',
  'issue_quantity',
  'issue_price',
  'credit_clamped',
  'cleared_in_full',
  'half_tie',
] as const;

interface State {
  line: LineQty;
  receivedValue: bigint;
  cleared: bigint;
  sumGrni: bigint;
  /** Accepted receipts not reversed, in posting order. */
  live: { qty: bigint; value: bigint }[];
}

type Event =
  | 'receipt'
  | 'reversal'
  | 'reversal_skipped'
  | 'invoice'
  | 'credit'
  | 'invoice_skipped'
  | 'credit_skipped';

interface Observation {
  event: Event;
  /** The resolved quantity the rules were called with (`null` for a skipped step). */
  qty: bigint | null;
  /** `ok`, `ok:<issue>`, `<code>:<available>` or `skipped`. */
  decision: string;
  /** An accepted reversal, invoice or credit. */
  accepted: boolean;
  grniInput: GrniInput | null;
  grni: GrniClearing | null;
  line: LineQty;
  open: bigint;
  toInvoiceThreeWay: bigint;
  toInvoiceTwoWay: bigint;
  receiptState: LineState;
  invoiceState: LineState;
}

const HALF = Frac.of(1n, 2n);

function text(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

function newState(s: Sequence): State {
  return {
    line: { ordered: s.ordered, cancelled: s.cancelled, received: 0n, invoiced: 0n },
    receivedValue: 0n,
    cleared: 0n,
    sumGrni: 0n,
    live: [],
  };
}

/** `{ rest: d }` at this step: receipt, invoice and credit each count from their own boundary. */
function resolve(qty: Qty, kind: Op['kind'], l: LineQty): bigint {
  if (typeof qty === 'bigint') return qty;
  if (kind === 'receipt') return l.ordered - l.cancelled - l.received + qty.rest;
  if (kind === 'invoice') return l.received - l.invoiced + qty.rest;
  return -(l.invoiced + qty.rest);
}

/** Applies one op to `state` through `rules` and observes the result. */
function apply(rules: PurchasingRules, s: Sequence, state: State, op: Op): Observation {
  let event: Event;
  let qty: bigint | null = null;
  let decision = 'skipped';
  let accepted = false;
  let grniInput: GrniInput | null = null;
  let grni: GrniClearing | null = null;

  if (op.kind === 'receipt') {
    event = 'receipt';
    qty = resolve(op.qty, op.kind, state.line);
    const r = rules.checkReceipt(state.line, qty);
    if (r.ok) {
      decision = 'ok';
      state.line = r.after;
      state.receivedValue += op.value;
      state.live.push({ qty, value: op.value });
    } else decision = `${r.code}:${r.available}`;
  } else if (op.kind === 'reversal') {
    if (state.live.length === 0) event = 'reversal_skipped';
    else {
      event = 'reversal';
      const at = op.pick % state.live.length;
      const receipt = state.live[at] as { qty: bigint; value: bigint };
      qty = receipt.qty;
      const r = rules.checkReceiptReversal(state.line, receipt.qty);
      if (r.ok) {
        decision = 'ok';
        accepted = true;
        state.line = r.after;
        state.receivedValue -= receipt.value;
        state.live.splice(at, 1);
        if (s.stock) {
          grniInput = {
            receivedQty: state.line.received,
            receivedValue: state.receivedValue,
            invoicedBefore: state.line.invoiced,
            clearedBefore: state.cleared,
            qty: 0n,
            netBase: 0n,
          };
          grni = rules.grniClearing(grniInput);
          state.cleared = grni.clearedAfter;
          state.sumGrni += grni.grni;
        }
      } else decision = `${r.code}:${r.available}`;
    }
  } else {
    const resolved = resolve(op.qty, op.kind, state.line);
    const skip = op.kind === 'invoice' ? resolved < 0n : resolved >= 0n;
    if (skip) event = op.kind === 'invoice' ? 'invoice_skipped' : 'credit_skipped';
    else {
      event = op.kind;
      qty = resolved;
      const r = rules.matchLine({
        policy: s.policy,
        stock: s.stock,
        line: state.line,
        qty,
        orderUnitPrice: s.orderUnitPrice,
        orderDiscount: s.orderDiscount,
        unitPrice: op.unitPrice,
        discount: op.discount,
        quantityTolerance: s.quantityTolerance,
        priceTolerance: s.priceTolerance,
      });
      if (r.ok) {
        decision = r.issue === null ? 'ok' : `ok:${r.issue}`;
        accepted = true;
        if (s.stock) {
          grniInput = {
            receivedQty: state.line.received,
            receivedValue: state.receivedValue,
            invoicedBefore: state.line.invoiced,
            clearedBefore: state.cleared,
            qty: r.after.invoiced - state.line.invoiced,
            netBase: op.netBase,
          };
          grni = rules.grniClearing(grniInput);
          state.cleared = grni.clearedAfter;
          state.sumGrni += grni.grni;
        }
        state.line = r.after;
      } else decision = `${r.code}:${r.available}`;
    }
  }

  return {
    event,
    qty,
    decision,
    accepted,
    grniInput,
    grni,
    line: { ...state.line },
    open: rules.openQuantity(state.line),
    toInvoiceThreeWay: rules.toInvoice(state.line, 'three_way'),
    toInvoiceTwoWay: rules.toInvoice(state.line, 'two_way'),
    receiptState: rules.receiptStateOf([state.line]),
    invoiceState: rules.invoiceStateOf([state.line]),
  };
}

/** The first difference between what `impl` and the reference observed, or `null`. */
function difference(got: Observation, want: Observation): string | null {
  const fields: [string, unknown, unknown][] = [
    ['decision', got.decision, want.decision],
    ['ordered', got.line.ordered, want.line.ordered],
    ['cancelled', got.line.cancelled, want.line.cancelled],
    ['received', got.line.received, want.line.received],
    ['invoiced', got.line.invoiced, want.line.invoiced],
    ['openQuantity', got.open, want.open],
    ['toInvoice three_way', got.toInvoiceThreeWay, want.toInvoiceThreeWay],
    ['toInvoice two_way', got.toInvoiceTwoWay, want.toInvoiceTwoWay],
    ['receiptStateOf', got.receiptState, want.receiptState],
    ['invoiceStateOf', got.invoiceState, want.invoiceState],
    ['grniClearing input', got.grniInput, want.grniInput],
    ['clearedAfter', got.grni?.clearedAfter ?? null, want.grni?.clearedAfter ?? null],
    ['grni', got.grni?.grni ?? null, want.grni?.grni ?? null],
    ['variance', got.grni?.variance ?? null, want.grni?.variance ?? null],
  ];
  for (const [name, a, b] of fields) {
    if (text(a) !== text(b)) return `${got.event} ${name}: got ${text(a)}, want ${text(b)}`;
  }
  return null;
}

/** The stock-line invariants of KP1 on the implementation's state, or `null` when they hold. */
function stockInvariant(o: Observation, state: State, reference: State): string | null {
  if (state.sumGrni !== state.cleared) {
    return `${o.event} sum of grni ${state.sumGrni} is not cleared ${state.cleared}`;
  }
  if (!o.accepted) return null;
  const left = state.receivedValue - state.cleared;
  const wantLeft = reference.receivedValue - reference.cleared;
  if (left !== wantLeft) return `${o.event} GRNI left: got ${left}, want ${wantLeft}`;
  const { received, invoiced } = state.line;
  const exact =
    received === 0n ? Frac.of(0n) : Frac.of((received - invoiced) * state.receivedValue, received);
  if (Frac.of(left).sub(exact).abs().cmp(HALF) > 0) {
    return `${o.event} GRNI left ${left} is more than one half from ${exact.toString()}`;
  }
  if (invoiced === received && left !== 0n) {
    return `${o.event} GRNI left ${left} on a line invoiced as received`;
  }
  return null;
}

function count(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** Counts what the reference observed at one step, so the minima prove the generator's reach. */
function countStep(counts: Record<string, number>, s: Sequence, before: LineQty, o: Observation) {
  count(counts, o.event);
  const code = o.decision.split(':')[0] as string;
  if (['over_receipt', 'quantity_positive', 'already_invoiced', 'not_received'].includes(code)) {
    count(counts, code);
  }
  if (o.decision === 'ok:quantity') count(counts, 'issue_quantity');
  if (o.decision === 'ok:price') count(counts, 'issue_price');
  if (o.event === 'reversal' && o.accepted && s.stock) count(counts, 'reaveraged');
  if (o.event === 'credit' && o.qty !== null && before.invoiced + o.qty < 0n) {
    count(counts, 'credit_clamped');
  }
  if (
    (o.event === 'invoice' || o.event === 'credit') &&
    o.accepted &&
    s.stock &&
    o.line.received > 0n &&
    o.line.invoiced === o.line.received
  ) {
    count(counts, 'cleared_in_full');
  }
  const g = o.grniInput;
  if (g !== null) {
    const after = g.invoicedBefore + g.qty;
    if (
      after > 0n &&
      after < g.receivedQty &&
      exactCleared(after, g.receivedValue, g.receivedQty).den === 2n
    ) {
      count(counts, 'half_tie');
    }
  }
}

/**
 * Runs every sequence through `impl` and the reference in lockstep. `firstIndex` is the index of
 * `sequences[0]` in the generated list (for the mismatch report of a slice).
 */
export function runSequences(
  impl: PurchasingRules,
  sequences: readonly Sequence[],
  firstIndex = 0,
): RunResult {
  const counts: Record<string, number> = {};
  for (const key of COUNT_KEYS) counts[key] = 0;
  const mismatches: Mismatch[] = [];
  let steps = 0;

  sequences.forEach((s, offset) => {
    const index = firstIndex + offset;
    count(counts, s.policy);
    count(counts, s.stock ? 'stock' : 'non_stock');
    const mine = newState(s);
    const theirs = newState(s);
    for (let step = 0; step < s.ops.length; step += 1) {
      const op = s.ops[step] as Op;
      steps += 1;
      const before = { ...theirs.line };
      const want = apply(REFERENCE, s, theirs, op);
      countStep(counts, s, before, want);
      let what: string | null;
      try {
        const got = apply(impl, s, mine, op);
        what = difference(got, want);
        if (what === null && s.stock) what = stockInvariant(got, mine, theirs);
      } catch (error) {
        what = `${want.event} threw ${error instanceof Error ? error.message : String(error)}`;
      }
      if (what !== null) {
        mismatches.push({ index, step, what });
        break;
      }
    }
  });

  return { sequences: sequences.length, steps, mismatches, counts };
}
