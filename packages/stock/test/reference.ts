// The slow reference of `planMove` and `planReversal` (design part 16, section 4.1, rules 1 to 6;
// spec Q16.7, KPI KV1), written apart from `src` from the rules settled in
// autobuild/steps/T16VS03.md and T16VS04.md, "Interfaces". Every division is an exact `Fraction`
// (numerator and denominator as `BigInt`, reduced); each rounding half away from zero is done on
// the fraction by comparing twice the remainder with the denominator. A stored rate is the exact
// V/Q rounded to 12 decimals, as the code stores it; everything else stays exact until it is
// rounded to whole minor units. Only `import type` from `src`: plain `node` loads this file in the
// plan's check `autobuild/checks/t16v-generated.mjs`, so it uses erasable TypeScript only.
import type {
  PlanEntry,
  PlanInput,
  PlanIssue,
  PlanLine,
  PlanResult,
  planReversal,
  StockState,
} from '../src/index.ts';

type ReversalInput = Parameters<typeof planReversal>[0];
type IssueCode = PlanIssue['code'];

/** An exact rational number: `d > 0` and `gcd(|n|, d) = 1`. */
export interface Fraction {
  readonly n: bigint;
  readonly d: bigint;
}

const abs = (x: bigint): bigint => (x < 0n ? -x : x);

function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function frac(n: bigint, d = 1n): Fraction {
  if (d === 0n) throw new RangeError('fraction with denominator 0');
  const sign = d < 0n ? -1n : 1n;
  const g = gcd(n, d) || 1n;
  return { n: (sign * n) / g, d: (sign * d) / g };
}

const mul = (a: Fraction, b: Fraction): Fraction => frac(a.n * b.n, a.d * b.d);
const div = (a: Fraction, b: Fraction): Fraction => frac(a.n * b.d, a.d * b.n);

/** The whole number nearest to `f`, a half away from zero. */
function round(f: Fraction): bigint {
  const q = f.n / f.d; // truncated toward zero
  const r = abs(f.n - q * f.d);
  if (2n * r >= f.d) return f.n < 0n ? q - 1n : q + 1n;
  return q;
}

/** A quantity (scaled by 10^6) as the exact number of units. */
const units = (qty: bigint): Fraction => frac(qty, 1_000_000n);
/** A rate (scaled by 10^12) as the exact minor units per unit. */
const perUnit = (rate: bigint): Fraction => frac(rate, 1_000_000_000_000n);

const QTY_LIMIT = 10n ** 15n; // 10^9 units
const MAX = 9_007_199_254_740_991n; // Number.MAX_SAFE_INTEGER minor units

/** The stored rate of value `v` over quantity `q`: exact v / q per unit, rounded to 12 decimals. */
function storedRate(v: bigint, q: bigint): bigint {
  return round(mul(div(frac(v), units(q)), frac(1_000_000_000_000n)));
}

/** Whole minor units of `qty` at `rate`, exact until the final rounding. */
const atRate = (qty: bigint, rate: bigint): bigint => round(mul(units(qty), perUnit(rate)));

const empty = (): StockState => ({ qty: 0n, value: 0n, rate: null });
const copy = (s: StockState): StockState => ({ qty: s.qty, value: s.value, rate: s.rate });
const inBounds = (s: StockState): boolean => abs(s.qty) < QTY_LIMIT && abs(s.value) <= MAX;

type Priced =
  | { value: bigint }
  | { code: 'insufficient_stock'; available: bigint }
  | { code: 'no_cost' };

/** Rule 1: the value (a magnitude) of `q > 0` going out of `s`. */
function goingOut(
  s: StockState,
  q: bigint,
  allowNegative: boolean,
  fallback: bigint | null,
): Priced {
  if (q > s.qty && !allowNegative) return { code: 'insufficient_stock', available: s.qty };
  if (q === s.qty) return { value: s.value };
  if (q < s.qty) return { value: round(div(mul(frac(q), frac(s.value)), frac(s.qty))) };
  const onHand = s.qty > 0n ? s.qty : 0n;
  const rate = s.rate ?? fallback;
  if (rate === null) return { code: 'no_cost' };
  return { value: (s.qty > 0n ? s.value : 0n) + atRate(q - onHand, rate) };
}

/** Rule 2 for adjustments and counts: the value of `q > 0` coming in without a given value. */
function comingIn(
  s: StockState,
  q: bigint,
  unitCost: bigint | null | undefined,
  fallback: bigint | null,
): Priced {
  if (unitCost !== null && unitCost !== undefined)
    return { value: round(mul(units(q), frac(unitCost))) };
  const rate = s.rate ?? fallback;
  if (rate === null) return { code: 'no_cost' };
  return { value: atRate(q, rate) };
}

/** Rule 3, the rate rule (no zero rule). */
function apply(s: StockState, q: bigint, v: bigint): StockState {
  const qty = s.qty + q;
  const value = s.value + v;
  if (qty > 0n) return { qty, value, rate: storedRate(value, qty) };
  if (q > 0n) return { qty, value, rate: storedRate(v, q) };
  return { qty, value, rate: s.rate };
}

/** A member of a lookup only when it is the object's own (so `constructor` is not found). */
const own = <T>(o: Readonly<Record<string, T>>, k: string): T | undefined =>
  Object.hasOwn(o, k) ? o[k] : undefined;

const given = <T>(x: T | null | undefined): x is T => x !== null && x !== undefined;

/** The first failing input check of a line, or null. */
function inputIssue(kind: PlanInput['kind'], line: PlanLine): IssueCode | null {
  const costBad = given(line.unitCost) && (line.unitCost < 0n || line.unitCost > MAX);
  switch (kind) {
    case 'receipt':
    case 'issue':
    case 'transfer': {
      if (!given(line.qty)) return 'quantity_required';
      if (line.qty <= 0n) return 'quantity_positive';
      if (line.qty >= QTY_LIMIT) return 'out_of_range';
      if (kind !== 'receipt') return null;
      if (!given(line.value)) return 'cost_required';
      if (line.value < 0n || line.value > MAX) return 'out_of_range';
      return null;
    }
    case 'adjustment': {
      if (!given(line.qty)) return 'quantity_required';
      if (line.qty === 0n) return 'quantity_nonzero';
      if (abs(line.qty) >= QTY_LIMIT) return 'out_of_range';
      return costBad ? 'out_of_range' : null;
    }
    case 'count': {
      if (!given(line.counted)) return 'counted_required';
      if (line.counted < 0n || line.counted >= QTY_LIMIT) return 'out_of_range';
      return costBad ? 'out_of_range' : null;
    }
  }
}

const emptyPlan = (issues: PlanIssue[]): PlanResult => ({
  entries: [],
  balances: {},
  lines: {},
  total: 0n,
  issues,
});

export function refPlanMove(input: PlanInput): PlanResult {
  const seen = new Set<string>();
  for (const line of input.lines) {
    if (seen.has(line.key)) throw new RangeError(`two lines with the key ${line.key}`);
    seen.add(line.key);
  }
  const issues: PlanIssue[] = [];
  if (input.kind === 'transfer') {
    if (!input.toWarehouse) issues.push({ line: '', code: 'to_warehouse_required' });
    else if (input.toWarehouse === input.warehouse)
      issues.push({ line: '', code: 'same_warehouse' });
  }
  const moveIssue = issues.length > 0;

  const states = new Map<string, StockState>();
  const read = (key: string): StockState => {
    const had = states.get(key);
    if (had) return had;
    const b = own(input.balances, key);
    return b ? copy(b) : empty();
  };
  const entries: PlanEntry[] = [];
  const lines: PlanResult['lines'] = {};
  let total = 0n;

  for (const line of input.lines) {
    const code = inputIssue(input.kind, line);
    if (code) {
      issues.push({ line: line.key, code });
      continue;
    }
    if (moveIssue) continue;
    const w = input.warehouse;
    const allowNegative = own(input.allowNegative, w) ?? false;
    const fallback = own(input.fallbackRate, line.product) ?? null;
    const here = `${w}|${line.product}`;
    const s = read(here);
    // Each planned entry: the key, its quantity and value.
    const planned: { key: string; warehouse: string; qty: bigint; value: bigint }[] = [];
    let delta = 0n;
    let failed: PlanIssue | null = null;
    const priced = (p: Priced): bigint | null => {
      if ('value' in p) return p.value;
      failed =
        p.code === 'insufficient_stock'
          ? { line: line.key, code: p.code, available: p.available }
          : { line: line.key, code: p.code };
      return null;
    };
    if (input.kind === 'receipt') {
      delta = line.qty as bigint;
      planned.push({ key: here, warehouse: w, qty: delta, value: line.value as bigint });
    } else if (input.kind === 'issue' || input.kind === 'transfer') {
      const q = line.qty as bigint;
      delta = -q;
      const v = priced(goingOut(s, q, allowNegative, fallback));
      if (v !== null) {
        planned.push({ key: here, warehouse: w, qty: -q, value: -v });
        if (input.kind === 'transfer') {
          const to = input.toWarehouse as string;
          planned.push({ key: `${to}|${line.product}`, warehouse: to, qty: q, value: v });
        }
      }
    } else {
      delta = input.kind === 'adjustment' ? (line.qty as bigint) : (line.counted as bigint) - s.qty;
      if (delta > 0n) {
        const v = priced(comingIn(s, delta, line.unitCost, fallback));
        if (v !== null) planned.push({ key: here, warehouse: w, qty: delta, value: v });
      } else if (delta < 0n) {
        const v = priced(goingOut(s, -delta, allowNegative, fallback));
        if (v !== null) planned.push({ key: here, warehouse: w, qty: delta, value: -v });
      }
    }
    if (failed) {
      issues.push(failed);
      continue;
    }
    // Apply on a scratch copy; keep it only when every bound holds (rule 5).
    const scratch = new Map<string, StockState>();
    scratch.set(here, s);
    const made: PlanEntry[] = [];
    let ok = true;
    for (const p of planned) {
      const before = scratch.get(p.key) ?? read(p.key);
      const after = apply(before, p.qty, p.value);
      if (abs(p.qty) >= QTY_LIMIT || abs(p.value) > MAX || !inBounds(after)) ok = false;
      made.push({
        line: line.key,
        warehouse: p.warehouse,
        product: line.product,
        qty: p.qty,
        value: p.value,
        type: 'move',
        qtyAfter: after.qty,
        valueAfter: after.value,
      });
      let next = after;
      if (after.qty === 0n && after.value !== 0n) {
        made.push({
          line: null,
          warehouse: p.warehouse,
          product: line.product,
          qty: 0n,
          value: -after.value,
          type: 'revaluation',
          qtyAfter: 0n,
          valueAfter: 0n,
        });
        next = { qty: 0n, value: 0n, rate: after.rate };
      }
      scratch.set(p.key, next);
    }
    // the running total after every entry stays a safe integer (DECISIONS, T16VS04B)
    let running = total;
    for (const e of made) {
      running += e.value;
      if (abs(running) > MAX) ok = false;
    }
    const lineTotal = running - total;
    if (!ok) {
      issues.push({ line: line.key, code: 'out_of_range' });
      continue;
    }
    for (const [k, v] of scratch) states.set(k, v);
    entries.push(...made);
    total += lineTotal;
    const first = planned[0];
    lines[line.key] = {
      delta,
      value: first ? first.value : 0n,
      ...(input.kind === 'count' ? { expected: s.qty } : {}),
    };
  }

  if (moveIssue) return emptyPlan(issues);
  const balances: Record<string, StockState> = {};
  for (const [k, v] of states) balances[k] = copy(v);
  return { entries, balances, lines, total, issues };
}

export function refPlanReversal(input: ReversalInput): PlanResult {
  const keyOf = (e: { warehouse: string; product: string }): string =>
    `${e.warehouse}|${e.product}`;
  const order: string[] = [];
  const start = new Map<string, StockState>();
  const states = new Map<string, StockState>();
  const net = new Map<string, bigint>();
  const where = new Map<string, { warehouse: string; product: string }>();
  const entries: PlanEntry[] = [];

  for (let i = input.entries.length - 1; i >= 0; i -= 1) {
    const e = input.entries[i] as ReversalInput['entries'][number];
    const k = keyOf(e);
    if (!states.has(k)) {
      const b = own(input.balances, k);
      const s = b ? copy(b) : empty();
      order.push(k);
      start.set(k, s);
      states.set(k, s);
      net.set(k, 0n);
      where.set(k, { warehouse: e.warehouse, product: e.product });
    }
    const after = apply(states.get(k) as StockState, -e.qty, -e.value);
    states.set(k, after);
    net.set(k, (net.get(k) as bigint) - e.qty);
    entries.push({
      line: e.line,
      warehouse: e.warehouse,
      product: e.product,
      qty: -e.qty,
      value: -e.value,
      type: e.type,
      qtyAfter: after.qty,
      valueAfter: after.value,
    });
  }

  const issues: PlanIssue[] = [];
  for (const k of order) {
    const s = states.get(k) as StockState;
    const at = where.get(k) as { warehouse: string; product: string };
    const named = input.entries.find((e) => keyOf(e) === k && e.line !== null);
    const line = named?.line ?? '';
    const allowNegative = own(input.allowNegative, at.warehouse) ?? false;
    if ((net.get(k) as bigint) < 0n && s.qty < 0n && !allowNegative) {
      issues.push({
        line,
        code: 'insufficient_stock',
        available: (start.get(k) as StockState).qty,
      });
    } else if (!inBounds(s)) {
      issues.push({ line, code: 'out_of_range' });
    }
  }
  if (issues.length) return emptyPlan(issues);

  for (const k of order) {
    const s = states.get(k) as StockState;
    if (s.qty === 0n && s.value !== 0n) {
      const at = where.get(k) as { warehouse: string; product: string };
      entries.push({
        line: null,
        warehouse: at.warehouse,
        product: at.product,
        qty: 0n,
        value: -s.value,
        type: 'revaluation',
        qtyAfter: 0n,
        valueAfter: 0n,
      });
      states.set(k, { qty: 0n, value: 0n, rate: s.rate });
    }
  }

  const lines: PlanResult['lines'] = {};
  const lineAt = new Map<string, string>();
  for (const e of input.entries) {
    if (e.line !== null && !lineAt.has(e.line)) lineAt.set(e.line, e.warehouse);
  }
  for (const e of entries) {
    if (e.line === null) continue;
    if (lineAt.get(e.line) !== e.warehouse) continue;
    const had = own(lines, e.line) ?? { delta: 0n, value: 0n };
    lines[e.line] = { delta: had.delta + e.qty, value: had.value + e.value };
  }
  const balances: Record<string, StockState> = {};
  for (const k of order) balances[k] = copy(states.get(k) as StockState);
  const total = entries.reduce((x, e) => x + e.value, 0n);
  return { entries, balances, lines, total, issues };
}
