// The posting plan of a stock move and of its reversal (design part 16, section 4.1, rules 1 to 6;
// spec Q16.5, Q16.6), with the rules settled in autobuild/steps/T16VS04.md, "Interfaces". A plan
// lists the entries in application order, every touched balance after the move, each line's
// effect and every issue at once, so a preview shows all problems together and the posting writes
// exactly the plan (only when `issues` is empty). Pure: inputs are never mutated, every result is
// a fresh object, no clock, signed `BigInt` arithmetic throughout. Built only on `./state.ts`,
// `./cost.ts` and `./quantity.ts`.
import { QTY_LIMIT } from './quantity.ts';
import {
  applyEntry,
  emptyState,
  inValue,
  MAX_VALUE,
  outValue,
  type StockState,
  stockKey,
  withinBounds,
  zeroRule,
} from './state.ts';

export type MoveKind = 'receipt' | 'issue' | 'transfer' | 'adjustment' | 'count';

export interface PlanLine {
  key: string; // the line id
  product: string;
  qty?: bigint; // receipt, issue, transfer: > 0; adjustment: != 0
  counted?: bigint; // count: >= 0
  value?: bigint; // receipt: the line's value in base minor units (the caller converted it)
  unitCost?: bigint | null; // adjustment, count: base minor units per unit, when the line gives one
}

export interface PlanInput {
  kind: MoveKind;
  warehouse: string;
  toWarehouse?: string; // transfer
  lines: readonly PlanLine[];
  balances: Readonly<Record<string, StockState>>; // key `${warehouse}|${product}`; absent: { 0, 0, null }
  allowNegative: Readonly<Record<string, boolean>>; // by warehouse
  fallbackRate: Readonly<Record<string, bigint | null>>; // by product: standard cost as a rate, or null
}

export interface PlanEntry {
  line: string | null;
  warehouse: string;
  product: string;
  qty: bigint;
  value: bigint;
  type: 'move' | 'revaluation';
  qtyAfter: bigint;
  valueAfter: bigint;
}

export interface PlanIssue {
  line: string;
  code:
    | 'insufficient_stock'
    | 'no_cost'
    | 'quantity_required'
    | 'quantity_positive'
    | 'quantity_nonzero'
    | 'counted_required'
    | 'cost_required'
    | 'same_warehouse'
    | 'to_warehouse_required'
    | 'out_of_range';
  available?: bigint;
}

export interface PlanResult {
  entries: PlanEntry[]; // in application order
  balances: Record<string, StockState>; // every touched key, after the move
  lines: Record<string, { delta: bigint; value: bigint; expected?: bigint }>; // effect on `warehouse`
  total: bigint; // sum of entries' value
  issues: PlanIssue[]; // empty: the plan may be written
}

type IssueCode = PlanIssue['code'];
type GivenEntry = Omit<PlanEntry, 'qtyAfter' | 'valueAfter'>;

// --- lookups (settled: "Lookups") ---------------------------------------------------------------

/** An own property only, so a key such as `constructor` never reads the prototype. */
function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/**
 * A balance absent from `balances` is `emptyState()`; a given one is copied (results are fresh).
 * A given balance that is not `{ qty: BigInt, value: BigInt, rate: BigInt | null }` throws
 * `RangeError` (T16VS06); only the balances a plan reads are looked at.
 */
function balanceOf(fn: string, balances: PlanInput['balances'], key: string): StockState {
  const s = own(balances, key) as unknown;
  if (s === undefined) return emptyState();
  if (
    !isObject(s) ||
    typeof s.qty !== 'bigint' ||
    typeof s.value !== 'bigint' ||
    (s.rate !== null && typeof s.rate !== 'bigint')
  )
    fail(fn, `the balance of ${key} must be { qty: BigInt, value: BigInt, rate: BigInt | null }`);
  return { qty: s.qty, value: s.value, rate: s.rate as bigint | null };
}

/** `allowNegative[w]` absent (or `null`) is `false`; anything but a boolean throws `RangeError`. */
function allowsNegative(
  fn: string,
  allowNegative: PlanInput['allowNegative'],
  warehouse: string,
): boolean {
  const v = own(allowNegative, warehouse) as unknown;
  if (v === undefined || v === null) return false;
  if (typeof v !== 'boolean') fail(fn, `allowNegative of ${warehouse} must be a boolean`);
  return v;
}

/** `fallbackRate[product]` absent is `null`; anything but a `BigInt` or `null` throws `RangeError`. */
function fallbackOf(fallbackRate: PlanInput['fallbackRate'], product: string): bigint | null {
  const v = own(fallbackRate, product) as unknown;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'bigint')
    fail('planMove', `fallbackRate of ${product} must be a BigInt or null`);
  return v;
}

/** Sets an own enumerable member, so a key such as `__proto__` is stored as data. */
function put<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function abs(n: bigint): bigint {
  return n < 0n ? -n : n;
}

/** `null` counts as absent (settled: "Line input issues"). */
function given(v: bigint | null | undefined): v is bigint {
  return v !== null && v !== undefined;
}

function emptyPlan(issues: PlanIssue[]): PlanResult {
  return { entries: [], balances: {}, lines: {}, total: 0n, issues };
}

// --- shape checks (T16VS06) ---------------------------------------------------------------------
// What a JavaScript caller can send that the types refuse (a `number` where a `BigInt` belongs, an
// unknown kind, an id that is not a string, is empty or contains `|`) is a programming error, not
// a plan issue: it throws `RangeError` before any rule runs, so it never becomes a crash deep
// inside or a wrong figure. Plan issues stay for what a user can get wrong.

function fail(fn: string, what: string): never {
  throw new RangeError(`${fn}: ${what}`);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** A warehouse or product id: a non-empty string without `|` (it would make `stockKey` ambiguous). */
function checkId(fn: string, name: string, v: unknown): void {
  if (typeof v !== 'string' || v === '') fail(fn, `${name} must be a non-empty string`);
  if (v.includes('|')) fail(fn, `${name} may not contain "|"`);
}

/** A field typed `bigint`: a `BigInt`, or absent (`undefined`, or `null`, which counts as absent). */
function checkAmount(fn: string, name: string, v: unknown): void {
  if (v !== undefined && v !== null && typeof v !== 'bigint')
    fail(fn, `${name} must be a BigInt or absent, got ${typeof v}`);
}

function checkRecords(fn: string, input: Record<string, unknown>, names: readonly string[]): void {
  for (const name of names) if (!isObject(input[name])) fail(fn, `${name} must be an object`);
}

function isKind(v: unknown): v is MoveKind {
  return (
    v === 'receipt' || v === 'issue' || v === 'transfer' || v === 'adjustment' || v === 'count'
  );
}

/**
 * The shape of a move: a known `kind`, ids as above, `lines` an array of lines whose `key` is a
 * non-empty string (`''` is the line of a move issue) and whose used fields are `BigInt`s or
 * absent, and the three lookup records objects. Fields a kind does not use are not looked at.
 */
function checkMoveInput(input: PlanInput): void {
  const fn = 'planMove';
  if (!isObject(input)) fail(fn, 'the input must be an object');
  if (!isKind(input.kind)) fail(fn, `unknown kind ${String(input.kind)}`);
  checkId(fn, 'warehouse', input.warehouse);
  if (input.kind === 'transfer') {
    const to: unknown = input.toWarehouse;
    // Absent, `null` or `''` is the move issue to_warehouse_required (settled: "Move issues").
    if (to !== undefined && to !== null && to !== '') checkId(fn, 'toWarehouse', to);
  }
  if (!Array.isArray(input.lines)) fail(fn, 'lines must be an array');
  checkRecords(fn, input as unknown as Record<string, unknown>, [
    'balances',
    'allowNegative',
    'fallbackRate',
  ]);
  for (const line of input.lines as unknown[]) {
    if (!isObject(line)) fail(fn, 'each line must be an object');
    if (typeof line.key !== 'string' || line.key === '')
      fail(fn, 'each line key must be a non-empty string');
    checkId(fn, `the product of line ${line.key}`, line.product);
    const fields =
      input.kind === 'receipt'
        ? ['qty', 'value']
        : input.kind === 'count'
          ? ['counted', 'unitCost']
          : input.kind === 'adjustment'
            ? ['qty', 'unitCost']
            : ['qty'];
    for (const f of fields) checkAmount(fn, `${f} of line ${line.key}`, line[f]);
  }
}

/**
 * The shape of a reversal's input: `entries` an array of entries with a `line` that is `null` or a
 * non-empty string, ids as above, `qty` and `value` `BigInt`s and a `type` of `'move'` or
 * `'revaluation'`, and the two lookup records objects.
 */
function checkReversalInput(input: Parameters<typeof planReversal>[0]): void {
  const fn = 'planReversal';
  if (!isObject(input)) fail(fn, 'the input must be an object');
  if (!Array.isArray(input.entries)) fail(fn, 'entries must be an array');
  checkRecords(fn, input as unknown as Record<string, unknown>, ['balances', 'allowNegative']);
  for (const e of input.entries as unknown[]) {
    if (!isObject(e)) fail(fn, 'each entry must be an object');
    if (e.line !== null && (typeof e.line !== 'string' || e.line === ''))
      fail(fn, 'an entry line must be null or a non-empty string');
    checkId(fn, 'an entry warehouse', e.warehouse);
    checkId(fn, 'an entry product', e.product);
    if (typeof e.qty !== 'bigint' || typeof e.value !== 'bigint')
      fail(fn, 'an entry qty and value must be BigInts');
    if (e.type !== 'move' && e.type !== 'revaluation')
      fail(fn, `unknown entry type ${String(e.type)}`);
  }
}

// --- input checks (settled: "Line input issues") -----------------------------------------------

/** `qty` of a receipt, issue or transfer: absent, then `<= 0`, then `>= QTY_LIMIT`. */
function positiveQtyIssue(qty: bigint | null | undefined): IssueCode | null {
  if (!given(qty)) return 'quantity_required';
  if (qty <= 0n) return 'quantity_positive';
  if (qty >= QTY_LIMIT) return 'out_of_range';
  return null;
}

/** A given `unitCost` (adjustment, count) below 0 or above `MAX_VALUE` is `out_of_range`. */
function unitCostIssue(unitCost: bigint | null | undefined): IssueCode | null {
  if (given(unitCost) && (unitCost < 0n || unitCost > MAX_VALUE)) return 'out_of_range';
  return null;
}

/**
 * The input issue of one line, at most one, the first failing check winning. Fields a kind does
 * not use are ignored.
 */
function inputIssue(kind: MoveKind, line: PlanLine): IssueCode | null {
  switch (kind) {
    case 'receipt': {
      const q = positiveQtyIssue(line.qty);
      if (q !== null) return q;
      if (!given(line.value)) return 'cost_required';
      if (line.value < 0n || line.value > MAX_VALUE) return 'out_of_range';
      return null;
    }
    case 'issue':
    case 'transfer':
      return positiveQtyIssue(line.qty);
    case 'adjustment': {
      if (!given(line.qty)) return 'quantity_required';
      if (line.qty === 0n) return 'quantity_nonzero';
      if (abs(line.qty) >= QTY_LIMIT) return 'out_of_range';
      return unitCostIssue(line.unitCost);
    }
    case 'count': {
      if (!given(line.counted)) return 'counted_required';
      if (line.counted < 0n || line.counted >= QTY_LIMIT) return 'out_of_range';
      return unitCostIssue(line.unitCost);
    }
  }
}

// --- planMove -----------------------------------------------------------------------------------

/** One line's tentative work: kept only when the line ends without an issue. */
interface LineWork {
  entries: PlanEntry[];
  states: Map<string, StockState>; // key → state after the line (insertion order: first touched)
  delta: bigint;
  value: bigint; // the signed value of the move entry at `warehouse`
  expected?: bigint;
}

type Step = { ok: true } | { ok: false; code: IssueCode; available?: bigint };

/**
 * Turns a stock move into its posting plan (design 4.1, rules 1 to 5). Lines are planned in order,
 * each on the state the earlier lines left (settled: "Line state rules"); a line with any issue
 * changes nothing and the others are still planned.
 */
export function planMove(input: PlanInput): PlanResult {
  checkMoveInput(input);
  const { kind, warehouse, lines } = input;

  // Lookups: two lines with one `key` throw, whatever the kind and the issues.
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.key)) throw new RangeError(`planMove: two lines with the key ${line.key}`);
    seen.add(line.key);
  }

  // Move issues (`line: ''`), listed first.
  const issues: PlanIssue[] = [];
  const toWarehouse = input.toWarehouse;
  if (kind === 'transfer') {
    if (!toWarehouse) issues.push({ line: '', code: 'to_warehouse_required' });
    else if (toWarehouse === warehouse) issues.push({ line: '', code: 'same_warehouse' });
  }
  const moveIssue = issues.length > 0;

  // Line input issues, one per line at most.
  const inputIssues = lines.map((line) => inputIssue(kind, line));

  // With a move issue the lines are still checked for their input issues, but no state rule runs:
  // entries, balances and lines stay empty and total is 0n.
  if (moveIssue) {
    lines.forEach((line, i) => {
      const code = inputIssues[i];
      if (code !== null && code !== undefined) issues.push({ line: line.key, code });
    });
    return emptyPlan(issues);
  }

  const state = new Map<string, StockState>(); // every key a planned line read or wrote, after it
  const entries: PlanEntry[] = [];
  const result: PlanResult['lines'] = {};
  let total = 0n;

  lines.forEach((line, i) => {
    const code = inputIssues[i];
    if (code !== null && code !== undefined) {
      issues.push({ line: line.key, code });
      return;
    }
    const work: LineWork = { entries: [], states: new Map(), delta: 0n, value: 0n };
    const step = planLine(input, line, state, work);
    if (!step.ok) {
      issues.push(
        step.available === undefined
          ? { line: line.key, code: step.code }
          : { line: line.key, code: step.code, available: step.available },
      );
      return;
    }
    // Rule 5: every entry |qty| < QTY_LIMIT and |value| <= MAX_VALUE, every touched state within
    // bounds, and the running |total| <= MAX_VALUE (after each entry), else out_of_range; the line
    // then changes nothing.
    let running = total;
    let inBounds = true;
    for (const e of work.entries) {
      running += e.value;
      if (abs(e.qty) >= QTY_LIMIT || abs(e.value) > MAX_VALUE || abs(running) > MAX_VALUE)
        inBounds = false;
    }
    for (const s of work.states.values()) if (!withinBounds(s)) inBounds = false;
    if (!inBounds) {
      issues.push({ line: line.key, code: 'out_of_range' });
      return;
    }
    // The line applies: keep its entries, states and effect.
    total = running;
    entries.push(...work.entries);
    for (const [key, s] of work.states) state.set(key, s);
    put(
      result,
      line.key,
      work.expected === undefined
        ? { delta: work.delta, value: work.value }
        : { delta: work.delta, value: work.value, expected: work.expected },
    );
  });

  const balances: PlanResult['balances'] = {};
  for (const [key, s] of state) put(balances, key, { qty: s.qty, value: s.value, rate: s.rate });
  return { entries, balances, lines: result, total, issues };
}

/** The state of `key` as this line sees it: what the line wrote, else earlier lines, else given. */
function current(
  input: PlanInput,
  state: Map<string, StockState>,
  work: LineWork,
  key: string,
): StockState {
  return work.states.get(key) ?? state.get(key) ?? balanceOf('planMove', input.balances, key);
}

/**
 * Writes the entry `(q, v)` at `warehouse|product` into `work` (rule 3), then its revaluation
 * when the zero rule gives one (`line: null`, `type: 'revaluation'`, quantity 0), settled:
 * "Entries". `qtyAfter`/`valueAfter` are the key's state after that entry.
 */
function writeEntry(
  input: PlanInput,
  state: Map<string, StockState>,
  work: LineWork,
  line: string,
  warehouse: string,
  product: string,
  q: bigint,
  v: bigint,
): void {
  const key = stockKey(warehouse, product);
  const after = applyEntry(current(input, state, work, key), q, v);
  work.entries.push({
    line,
    warehouse,
    product,
    qty: q,
    value: v,
    type: 'move',
    qtyAfter: after.qty,
    valueAfter: after.value,
  });
  const zero = zeroRule(after);
  if (zero.revaluation !== null) {
    work.entries.push({
      line: null,
      warehouse,
      product,
      qty: 0n,
      value: zero.revaluation,
      type: 'revaluation',
      qtyAfter: zero.state.qty,
      valueAfter: zero.state.value,
    });
  }
  work.states.set(key, zero.state);
}

/**
 * Rule 1, an out of `q` at `warehouse` through `outValue` with the warehouse's `allowNegative`
 * and the product's fallback; `insufficient_stock` (with `available`) and `no_cost` come from it.
 * Returns the magnitude of the value that left, or the issue.
 */
function goOut(
  input: PlanInput,
  state: Map<string, StockState>,
  work: LineWork,
  line: PlanLine,
  warehouse: string,
  q: bigint,
): { ok: true; value: bigint } | { ok: false; code: IssueCode; available?: bigint } {
  const key = stockKey(warehouse, line.product);
  const out = outValue(
    current(input, state, work, key),
    q,
    allowsNegative('planMove', input.allowNegative, warehouse),
    fallbackOf(input.fallbackRate, line.product),
  );
  if (!out.ok)
    return out.code === 'insufficient_stock'
      ? { ok: false, code: out.code, available: out.available }
      : { ok: false, code: out.code };
  writeEntry(input, state, work, line.key, warehouse, line.product, -q, -out.value);
  return { ok: true, value: out.value };
}

/**
 * Rule 2, an in of `q` without a value of its own (adjustment, count) through `inValue`: the
 * line's `unitCost`, else the state's rate, else the fallback, else `no_cost`.
 */
function goInAtCost(
  input: PlanInput,
  state: Map<string, StockState>,
  work: LineWork,
  line: PlanLine,
  q: bigint,
): { ok: true; value: bigint } | { ok: false; code: IssueCode } {
  const key = stockKey(input.warehouse, line.product);
  const res = inValue(
    current(input, state, work, key),
    q,
    line.unitCost,
    fallbackOf(input.fallbackRate, line.product),
  );
  if (!res.ok) return { ok: false, code: res.code };
  writeEntry(input, state, work, line.key, input.warehouse, line.product, q, res.value);
  return { ok: true, value: res.value };
}

/** The state rules of one line that passed its input checks (rules 1 to 4), into `work`. */
function planLine(
  input: PlanInput,
  line: PlanLine,
  state: Map<string, StockState>,
  work: LineWork,
): Step {
  const { warehouse } = input;
  const product = line.product;
  switch (input.kind) {
    case 'receipt': {
      // Rule 2: in of q at the line's value; delta +q.
      const q = line.qty as bigint;
      const v = line.value as bigint;
      writeEntry(input, state, work, line.key, warehouse, product, q, v);
      work.delta = q;
      work.value = v;
      return { ok: true };
    }
    case 'issue': {
      // Rule 1: out of q; delta −q.
      const q = line.qty as bigint;
      const out = goOut(input, state, work, line, warehouse, q);
      if (!out.ok) return out;
      work.delta = -q;
      work.value = -out.value;
      return { ok: true };
    }
    case 'transfer': {
      // Rule 1 at the source, then rule 2 at the destination with the value that left the
      // source (same value, positive); the destination needs no allowNegative. A destination
      // out of range changes nothing at the source either (the whole line is dropped).
      const q = line.qty as bigint;
      const out = goOut(input, state, work, line, warehouse, q);
      if (!out.ok) return out;
      writeEntry(input, state, work, line.key, input.toWarehouse as string, product, q, out.value);
      work.delta = -q;
      work.value = -out.value;
      return { ok: true };
    }
    case 'adjustment': {
      // Rule 4: delta = qty; negative through rule 1 (unitCost ignored for the value), positive
      // through rule 2.
      const q = line.qty as bigint;
      const res =
        q < 0n
          ? goOut(input, state, work, line, warehouse, -q)
          : goInAtCost(input, state, work, line, q);
      if (!res.ok) return res;
      work.delta = q;
      work.value = q < 0n ? -res.value : res.value;
      return { ok: true };
    }
    case 'count': {
      // Rule 4: delta = counted − Q at the moment the line applies, expected = Q; a zero delta
      // writes no entry but its key is listed, unchanged.
      const key = stockKey(warehouse, product);
      const before = current(input, state, work, key);
      const delta = (line.counted as bigint) - before.qty;
      work.expected = before.qty;
      work.delta = delta;
      if (delta === 0n) {
        work.states.set(key, before);
        work.value = 0n;
        return { ok: true };
      }
      const res =
        delta < 0n
          ? goOut(input, state, work, line, warehouse, -delta)
          : goInAtCost(input, state, work, line, delta);
      if (!res.ok) return res;
      work.value = delta < 0n ? -res.value : res.value;
      return { ok: true };
    }
  }
}

// --- planReversal -------------------------------------------------------------------------------

/**
 * The plan that reverses a posted move's entries (rule 6, settled: "planReversal"). Each given
 * entry is turned (`qty` and `value` negated, `line` and `type` kept) and applied last first with
 * `applyEntry`; then, once per key in the order its first turned entry was applied, the
 * negative-stock and bounds checks; then the zero rule per key in the same order, its entries
 * appended after all turned entries. Any issue: an empty plan with the issues.
 */
export function planReversal(input: {
  entries: readonly GivenEntry[];
  balances: PlanInput['balances'];
  allowNegative: PlanInput['allowNegative'];
}): PlanResult {
  checkReversalInput(input);
  interface KeyWork {
    warehouse: string;
    product: string;
    before: StockState;
    state: StockState;
    net: bigint; // net quantity change of the turned entries
    line: string; // the first non-null `line` among the key's given entries, else ''
    entryOut: boolean; // a given entry of this key is outside rule 5's entry bounds (T16VS06)
  }
  const keys = new Map<string, KeyWork>(); // in the order the first turned entry was applied

  // The issue line of each key and the warehouse of each line, both from the given order.
  const firstLine = new Map<string, string>();
  const lineWarehouse = new Map<string, string>();
  for (const e of input.entries) {
    const key = stockKey(e.warehouse, e.product);
    if (e.line !== null && !firstLine.has(key)) firstLine.set(key, e.line);
    if (e.line !== null && !lineWarehouse.has(e.line)) lineWarehouse.set(e.line, e.warehouse);
  }

  const entries: PlanEntry[] = [];
  let total = 0n;
  for (let i = input.entries.length - 1; i >= 0; i--) {
    const e = input.entries[i] as GivenEntry;
    const key = stockKey(e.warehouse, e.product);
    let k = keys.get(key);
    if (k === undefined) {
      const before = balanceOf('planReversal', input.balances, key);
      k = {
        warehouse: e.warehouse,
        product: e.product,
        before,
        state: before,
        net: 0n,
        line: firstLine.get(key) ?? '',
        entryOut: false,
      };
      keys.set(key, k);
    }
    const q = -e.qty;
    const v = -e.value;
    // Rule 3's rate rule after each turned entry; no zero rule midway (rule 6).
    k.state = applyEntry(k.state, q, v);
    k.net += q;
    if (abs(q) >= QTY_LIMIT || abs(v) > MAX_VALUE) k.entryOut = true;
    total += v;
    entries.push({
      line: e.line,
      warehouse: e.warehouse,
      product: e.product,
      qty: q,
      value: v,
      type: e.type,
      qtyAfter: k.state.qty,
      valueAfter: k.state.value,
    });
  }

  // Once per key: a net out ending below 0 where the warehouse refuses negative stock →
  // insufficient_stock with available = Q before the reversal; else outside the bounds →
  // out_of_range (also when one of its given entries is outside rule 5's entry bounds, which
  // planMove never writes; T16VS06). One issue per key at most.
  const issues: PlanIssue[] = [];
  for (const k of keys.values()) {
    if (
      k.net < 0n &&
      k.state.qty < 0n &&
      !allowsNegative('planReversal', input.allowNegative, k.warehouse)
    )
      issues.push({ line: k.line, code: 'insufficient_stock', available: k.before.qty });
    else if (k.entryOut || !withinBounds(k.state))
      issues.push({ line: k.line, code: 'out_of_range' });
  }
  if (issues.length > 0) return emptyPlan(issues);

  // The zero rule per key, in the same order, after all turned entries.
  for (const k of keys.values()) {
    const zero = zeroRule(k.state);
    if (zero.revaluation === null) continue;
    entries.push({
      line: null,
      warehouse: k.warehouse,
      product: k.product,
      qty: 0n,
      value: zero.revaluation,
      type: 'revaluation',
      qtyAfter: zero.state.qty,
      valueAfter: zero.state.value,
    });
    total += zero.revaluation;
    k.state = zero.state;
  }
  // The reversal's own |total| <= MAX_VALUE (T16VS06): else one out_of_range issue on line ''
  // (the total belongs to no key). Only the final total: a turned plan's running sums may pass
  // through larger values on the way although the plan it undoes kept every prefix in bounds.
  if (abs(total) > MAX_VALUE) return emptyPlan([{ line: '', code: 'out_of_range' }]);

  // lines[line] sums the turned entries of that line at the warehouse of its first given entry;
  // a reversal's rows carry no expected, and a null line has no row.
  const lines: PlanResult['lines'] = {};
  const sums = new Map<string, { delta: bigint; value: bigint }>();
  for (const e of entries) {
    if (e.line === null || e.warehouse !== lineWarehouse.get(e.line)) continue;
    const s = sums.get(e.line) ?? { delta: 0n, value: 0n };
    s.delta += e.qty;
    s.value += e.value;
    sums.set(e.line, s);
  }
  for (const line of lineWarehouse.keys()) {
    const s = sums.get(line);
    if (s !== undefined) put(lines, line, s);
  }

  const balances: PlanResult['balances'] = {};
  for (const [key, k] of keys)
    put(balances, key, { qty: k.state.qty, value: k.state.value, rate: k.state.rate });
  return { entries, balances, lines, total, issues };
}
