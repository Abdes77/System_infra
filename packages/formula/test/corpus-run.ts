// Runs one corpus example end to end (docs/FORMULAS.md "The corpus", "Value encoding", "Default
// context"): parse, check with the example's options, evaluate in the default context plus the
// example's `ctx`, and compare with `expected`. The plan is also evaluated after a JSON round
// trip and must give the same result (plans are data). Shared by the runners of later steps.
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { functionList } from '../src/functions/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import { childNodes } from '../src/tree.ts';
import type {
  Decimal,
  EvalContext,
  EvalResult,
  FormulaIssue,
  FType,
  FValue,
  Node,
  Plan,
  TypeEnv,
} from '../src/types.ts';
import { cmp, dec } from '../src/values/decimal.ts';
import {
  currencyDigits,
  DEFAULT_CONTEXT,
  type EncodedValue,
  type Example,
  type ExpectedIssue,
  FUNCTION_NAMES,
} from './corpus-format.ts';
import { envFromJson } from './env-from-json.ts';

type Value = FValue | null;

/** The value an encoding writes (docs/FORMULAS.md "Value encoding"). */
export function decodeValue(enc: EncodedValue): Value {
  if (enc === null || typeof enc === 'string' || typeof enc === 'boolean') return enc;
  if (Array.isArray(enc)) return enc.map((e) => decodeValue(e) as FValue);
  if ('num' in enc) return dec(enc.num);
  if ('money' in enc) return { amount: dec(enc.money), currency: enc.currency };
  if ('date' in enc) return enc.date;
  if ('dateTime' in enc) return enc.dateTime;
  if ('ms' in enc) return { ms: dec(enc.ms) };
  throw new Error(`not a value encoding: ${JSON.stringify(enc)}`);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Two values are the same: numbers, amounts and durations by value, the rest exactly. */
export function sameValue(a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameValue(x, b[i] as FValue));
  }
  if (!isObj(a) || !isObj(b)) return a === b;
  if (Object.hasOwn(a, 'currency') || Object.hasOwn(b, 'currency')) {
    return a.currency === b.currency && cmp(a.amount as Decimal, b.amount as Decimal) === 0;
  }
  if (Object.hasOwn(a, 'ms') || Object.hasOwn(b, 'ms')) {
    return (
      Object.hasOwn(a, 'ms') &&
      Object.hasOwn(b, 'ms') &&
      cmp(a.ms as Decimal, b.ms as Decimal) === 0
    );
  }
  return cmp(a as unknown as Decimal, b as unknown as Decimal) === 0;
}

/** A readable form of a value for failure details. */
export function showValue(v: Value): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    isObj(x) && 'c' in x && 'e' in x && 's' in x ? `#${String(x)}` : x,
  );
}

/** The names in the tree, rollups included, that are in `FUNCTION_NAMES` but not yet in
 * `functionList()`. A formula that does not parse needs no function. */
export function missingFunctions(example: Pick<Example, 'formula'>): string[] {
  const parsed = parseFormula(example.formula);
  if (!parsed.ok) return [];
  const known = new Set(functionList().map((f) => f.name));
  const names: readonly string[] = FUNCTION_NAMES;
  const missing = new Set<string>();
  const stack: Node[] = [parsed.ast];
  while (stack.length > 0) {
    const n = stack.pop() as Node;
    if (n.k === 'call' && names.includes(n.fn) && !known.has(n.fn)) missing.add(n.fn);
    stack.push(...childNodes(n));
  }
  return [...missing].sort();
}

/** The reference field ids and the field id a dotted name (`customer.region.name`) reads. */
function resolveVia(env: TypeEnv, dotted: string): { path: string[]; fieldId: string } {
  const [first, ...rest] = dotted.split('.');
  let info = env.field(first as string);
  if (info === undefined) throw new Error(`ctx.via names no field: ${dotted}`);
  const path: string[] = [];
  for (const seg of rest) {
    path.push(info.id);
    const next: ReturnType<TypeEnv['field']> = info.target?.field(seg);
    if (next === undefined) throw new Error(`ctx.via names no field: ${dotted}`);
    info = next;
  }
  return { path, fieldId: info.id };
}

const viaKey = (path: string[], fieldId: string) => JSON.stringify([path, fieldId]);

/** The evaluation context of an example: the default context, then the example's `ctx`. */
export function contextOf(example: Example, plan: Plan): EvalContext {
  const env = envFromJson(example.env);
  const c = example.ctx ?? {};
  const record = example.record ?? {};
  const field = (id: string): Value =>
    Object.hasOwn(record, id) ? decodeValue(record[id] as EncodedValue) : null;

  const via = new Map<string, Value>();
  for (const [dotted, enc] of Object.entries(c.via ?? {})) {
    const r = resolveVia(env, dotted);
    via.set(viaKey(r.path, r.fieldId), decodeValue(enc));
  }

  const rollups = new Map<string, Value>();
  const given = c.rollups ?? [];
  let i = 0;
  for (const need of plan.needs) {
    if (need.k !== 'rollup') continue;
    rollups.set(need.key, decodeValue(given[i] ?? null));
    i++;
  }

  const vars: NonNullable<EvalContext['vars']> = {};
  for (const [name, enc] of Object.entries(c.vars ?? {})) {
    const t = env.variable(name);
    let value: Value | ((fieldId: string) => Value);
    if (t !== undefined && typeof t === 'object' && 'record' in t && typeof t.record !== 'string') {
      const recEnv = t.record;
      const byId = new Map<string, Value>();
      for (const [key, v] of Object.entries(enc as Record<string, EncodedValue>)) {
        const info = recEnv.field(key);
        if (info === undefined) throw new Error(`ctx.vars.${name} names no field: ${key}`);
        byId.set(info.id, decodeValue(v));
      }
      value = (fieldId: string) => byId.get(fieldId) ?? null;
    } else {
      value = decodeValue(enc as EncodedValue);
    }
    Object.defineProperty(vars, name, { value, enumerable: true, writable: true });
  }

  const ctx: EvalContext = {
    field,
    via: (path, fieldId) => via.get(viaKey(path, fieldId)) ?? null,
    rollup: (key) => rollups.get(key) ?? null,
    vars,
    now: new Date(c.now ?? DEFAULT_CONTEXT.now),
    today: c.today ?? DEFAULT_CONTEXT.today,
    timeZone: c.timeZone ?? DEFAULT_CONTEXT.timeZone,
    userId: c.userId === undefined ? DEFAULT_CONTEXT.userId : c.userId,
    currencyDigits,
    deadlineMs: c.deadlineMs ?? DEFAULT_CONTEXT.deadlineMs,
  };
  return ctx;
}

function sameIssues(got: FormulaIssue[], want: ExpectedIssue[]): boolean {
  if (got.length !== want.length) return false;
  return got.every((g, i) => {
    const w = want[i] as ExpectedIssue;
    return g.code === w.code && g.from === w.from && g.to === w.to && g.name === w.name;
  });
}

function showResult(r: EvalResult): string {
  return r.error === undefined ? `value ${showValue(r.value)}` : `error ${r.error}`;
}

function sameResult(a: EvalResult, b: EvalResult): boolean {
  return a.error === b.error && sameValue(a.value, b.value);
}

/**
 * The clock of the corpus runs: time never passes, so a result never depends on how busy the
 * machine is. The deadline is still proven: with `deadlineMs: 0` the check at step 256 finds
 * 0 >= 0 and stops with `limit_time`; every other deadline is never reached, as the corpus
 * expects. Only `runExample` uses it; `contextOf` keeps the real clock for its other callers.
 */
const frozenClock = (): number => 0;

/** Runs one example. `detail` says what differs; it is empty when the example passes. */
export function runExample(example: Example): { pass: boolean; detail: string } {
  const failed = (detail: string) => ({ pass: false, detail: `${example.name}: ${detail}` });
  const expected = example.expected;
  const parsed = parseFormula(example.formula);
  if (!parsed.ok) {
    if ('issues' in expected && sameIssues(parsed.issues, expected.issues)) {
      return { pass: true, detail: '' };
    }
    return failed(`parse gave ${JSON.stringify(parsed.issues)}`);
  }
  const opts = { ...example.options, textLength: example.formula.length };
  const checked = checkFormula(parsed.ast, envFromJson(example.env), opts);
  if (!checked.ok) {
    if ('issues' in expected && sameIssues(checked.issues, expected.issues)) {
      return { pass: true, detail: '' };
    }
    return failed(`check gave ${JSON.stringify(checked.issues)}`);
  }
  if ('issues' in expected) {
    return failed(`expected ${JSON.stringify(expected.issues)}, check gave a plan`);
  }
  const plan = checked.plan;
  const result = evaluatePlan(plan, { ...contextOf(example, plan), clock: frozenClock });
  const copy = JSON.parse(JSON.stringify(plan)) as Plan;
  const again = evaluatePlan(copy, { ...contextOf(example, copy), clock: frozenClock });
  if (!sameResult(result, again)) {
    return failed(`the JSON copy of the plan gave ${showResult(again)}, not ${showResult(result)}`);
  }
  if ('error' in expected) {
    if (result.error === expected.error) return { pass: true, detail: '' };
    return failed(`expected error ${expected.error}, got ${showResult(result)}`);
  }
  if (JSON.stringify(plan.type) !== JSON.stringify(expected.type as FType)) {
    return failed(
      `expected type ${JSON.stringify(expected.type)}, got ${JSON.stringify(plan.type)}`,
    );
  }
  const want = decodeValue(expected.value);
  if (result.error !== undefined || !sameValue(result.value, want)) {
    return failed(`expected value ${showValue(want)}, got ${showResult(result)}`);
  }
  return { pass: true, detail: '' };
}
