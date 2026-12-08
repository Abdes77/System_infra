// Entry `@erp/formula/check`: `checkFormula` turns a parse tree into a plan (docs/FORMULAS.md,
// "Names", "Types", "Operators", "Checking"; design 4.3). It reports the first issue of a
// depth-first walk from the start of the text, then `result_type`, then `money_needs_round`.
import '../functions/all.ts';
import { lookupFunction } from '../functions/registry.ts';
import type { CheckOptions, FormulaIssue, FType, Node, Plan, TypeEnv } from '../types.ts';
import { PlanBuilder, rollupWhere } from './plan.ts';
import {
  type CheckCtx,
  optionsOf,
  resolveMeasure,
  resolveName,
  resolveOption,
  reverseOf,
  type Scope,
} from './resolve.ts';
import {
  allowOf,
  CheckFail,
  checkExpect,
  checkMoneyRound,
  checkRollup,
  checkVolatile,
  fail,
  spanOf,
  unroundedOf,
} from './rules.ts';
import {
  BLANK_CANDIDATES,
  binaryType,
  isChoice,
  isList,
  isRollupFn,
  rollupType,
  typeEq,
  unaryType,
} from './types.ts';

export type CheckResult = { ok: true; plan: Plan } | { ok: false; issues: FormulaIssue[] };

type CallNode = Extract<Node, { k: 'call' }>;
type NameNode = Extract<Node, { k: 'name' }>;

/** A checked node: the resolved node, its type (`null` for a `BLANK` that has not taken one
 * yet) and, for money, the first part that is not rounded by construction (design 2.26). */
type Checked = { node: Node; type: FType | null; unrounded?: Node | undefined };

const at = (node: Node) => (node.at === undefined ? {} : { at: node.at });

/** The money part of a checked node: only money nodes carry an unrounded part. */
function money(type: FType | null, node: Node, unrounded: Node | undefined): Checked {
  return type === 'money' ? { node, type, unrounded } : { node, type };
}

/**
 * Checks a parse tree against an environment. Returns the plan, or exactly one issue. Never
 * throws for a tree `parseFormula` returned.
 */
export function checkFormula(ast: Node, env: TypeEnv, opts?: CheckOptions): CheckResult {
  const ctx: CheckCtx = { allow: allowOf(opts), plan: new PlanBuilder(), options: new Map() };
  try {
    const root = walk(ast, { env }, ctx, opts?.expect);
    const type: FType = root.type ?? opts?.expect ?? 'text';
    const whole: [number, number] =
      opts?.textLength === undefined ? spanOf(ast) : [0, opts.textLength];
    checkExpect(opts?.expect, type, whole);
    checkMoneyRound(opts?.moneyRound === true, type, root.unrounded);
    return { ok: true, plan: ctx.plan.build(root.node, type) };
  } catch (e) {
    if (e instanceof CheckFail) return { ok: false, issues: [e.issue] };
    throw e;
  }
}

/** `want`: the expected result type, given to the root only (a `BLANK` argument prefers it). */
function walk(node: Node, scope: Scope, ctx: CheckCtx, want?: FType): Checked {
  switch (node.k) {
    case 'num':
      return { node: { k: 'num', v: node.v, ...at(node) }, type: 'number' };
    case 'text':
      return { node: { k: 'text', v: node.v, ...at(node) }, type: 'text' };
    case 'bool':
      return { node: { k: 'bool', v: node.v, ...at(node) }, type: 'boolean' };
    case 'blank':
      return { node: { k: 'blank', ...at(node) }, type: null };
    case 'name': {
      const r = resolveName(node, scope, ctx);
      return money(r.type, r.node, r.field ? undefined : r.node);
    }
    case 'un': {
      const a = walk(node.a, scope, ctx);
      const type = unaryType(node.op, a.type);
      if (type === undefined) fail('type_mismatch', spanOf(a.node));
      const out: Node = { k: 'un', op: node.op, a: a.node, ...at(node) };
      return money(type, out, unroundedOf(out, { k: 'join', parts: [a.unrounded] }));
    }
    case 'bin': {
      let l = walk(node.l, scope, ctx);
      let r = walk(node.r, scope, ctx);
      if (node.op === '=' || node.op === '<>') {
        if (l.node.k === 'text' && r.type !== null && isChoice(r.type)) {
          l = { node: resolveOption(l.node, r.type.choice, ctx), type: r.type };
        } else if (r.node.k === 'text' && l.type !== null && isChoice(l.type)) {
          r = { node: resolveOption(r.node, l.type.choice, ctx), type: l.type };
        }
      }
      const typed = binaryType(node.op, l.type, r.type);
      if (!typed.ok) fail('type_mismatch', spanOf(typed.at === 'l' ? l.node : r.node));
      const out: Node = { k: 'bin', op: node.op, l: l.node, r: r.node, ...at(node) };
      const join = node.op === '+' || node.op === '-';
      const shape = join
        ? { k: 'join' as const, parts: [l.unrounded, r.unrounded] }
        : { k: 'other' as const };
      return money(typed.type, out, unroundedOf(out, shape));
    }
    case 'call': {
      const first = node.args[0];
      if (isRollupFn(node.fn) && first !== undefined) {
        const rev = reverseOf(first, scope);
        if (rev !== undefined) return rollup(node, first as NameNode, rev, scope, ctx);
      }
      return call(node, scope, ctx, want);
    }
    default:
      throw new Error(`checkFormula takes a parse tree, not a "${node.k}" node`);
  }
}

/** A rollup (docs/FORMULAS.md, "Rollups"), typed from its fixed table, not the registry. */
function rollup(
  node: CallNode,
  arg: NameNode,
  rev: { typeId: string; fieldId: string; env: TypeEnv },
  scope: Scope,
  ctx: CheckCtx,
): Checked {
  checkRollup(ctx.allow, node);
  const measure = resolveMeasure(arg, rev.env, ctx);
  let where: Node | undefined;
  const ops = new Map<string, readonly string[]>();
  if (node.where !== undefined) {
    const w = walk(node.where, { env: rev.env, where: ops }, ctx);
    if (w.type !== null && w.type !== 'boolean') fail('type_mismatch', spanOf(w.node));
    where = w.node;
  }
  // A rollup has exactly one argument; the others are not read (`COUNT(task, task)`).
  if (node.args.length !== 1) fail('wrong_arguments', spanOf(node));
  const fn = node.fn as 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
  const measured: FType = measure === undefined ? { record: rev.typeId } : measure.type;
  const type = rollupType(fn, measured);
  if (type === undefined) fail('type_mismatch', spanOf(arg));
  const out: Extract<Node, { k: 'rollup' }> = {
    k: 'rollup',
    fn,
    typeId: rev.typeId,
    fieldId: rev.fieldId,
    ...(measure === undefined ? {} : { measure: measure.id }),
    ...(where === undefined ? {} : { where }),
    ...at(node),
  };
  let need: unknown;
  if (where !== undefined) {
    const translated = rollupWhere(where, Object.fromEntries(ops));
    if (!translated.ok) fail('where_not_filterable', [translated.from, translated.to]);
    need = translated.where;
  }
  if (scope.where === undefined) ctx.plan.rollup(out, need);
  const shape = fn === 'AVG' ? { k: 'other' as const } : { k: 'rounded' as const };
  return money(type, out, unroundedOf(out, shape));
}

const isIssue = (
  r: FType | { code: 'wrong_arguments' | 'type_mismatch'; arg?: number },
): r is { code: 'wrong_arguments' | 'type_mismatch'; arg?: number } =>
  typeof r === 'object' && 'code' in r;

/** A call of a registered function: name, `allow`, arguments, their number, options, types. */
function call(node: CallNode, scope: Scope, ctx: CheckCtx, want: FType | undefined): Checked {
  const def = lookupFunction(node.fn);
  const from = node.at === undefined ? 0 : node.at[0];
  if (def === undefined) fail('unknown_function', [from, from + node.fn.length]);
  if (def.volatile === true) checkVolatile(ctx.allow, node);
  const args: Checked[] = [];
  node.args.forEach((arg, i) => {
    args.push(walk(arg, scope, ctx));
    if (i === 0 && node.where !== undefined) fail('not_allowed_here', spanOf(node.where));
  });
  if (args.length < def.minArgs || args.length > def.maxArgs) {
    fail('wrong_arguments', spanOf(node));
  }
  if (def.options !== undefined) namedOptions(def.options, args, ctx);

  const given = args.map((a) => a.type);
  let argTypes: FType[];
  let result: ReturnType<typeof def.typeOf>;
  if (!given.includes(null)) {
    argTypes = given as FType[];
    result = def.typeOf(argTypes);
  } else {
    // A BLANK argument takes the type its place demands: the first candidate the function's rule
    // accepts, preferring one whose result is the expected type. The expected type is tried
    // first, then text ("alone: text"), the other plain types, and last the other arguments'
    // types (records, choices, lists): a branch that must match its sibling branches still gets
    // their type, while a lone branch beside a boolean condition stays text (`IF(c, BLANK)`).
    const candidates: FType[] = [];
    const add = (t: FType) => {
      if (!candidates.some((c) => typeEq(c, t))) candidates.push(t);
    };
    if (want !== undefined) add(want);
    for (const t of BLANK_CANDIDATES) add(t);
    for (const t of given) if (t !== null) add(t);
    let firstFail: { types: FType[]; res: ReturnType<typeof def.typeOf> } | undefined;
    let fallback: { types: FType[]; res: FType } | undefined;
    let chosen: { types: FType[]; res: FType } | undefined;
    for (const c of candidates) {
      const types = given.map((t) => t ?? c);
      const res = def.typeOf(types);
      if (isIssue(res)) {
        firstFail ??= { types, res };
      } else if (want === undefined || typeEq(res, want)) {
        chosen = { types, res };
        break;
      } else {
        fallback ??= { types, res };
      }
    }
    const pick = chosen ?? fallback ?? (firstFail as { types: FType[]; res: FType });
    argTypes = pick.types;
    result = pick.res;
  }
  if (isIssue(result)) {
    if (result.code === 'wrong_arguments') fail('wrong_arguments', spanOf(node));
    const bad = result.arg === undefined ? undefined : args[result.arg];
    fail('type_mismatch', spanOf(bad === undefined ? node : bad.node));
  }

  const outArgs = args.map((a) => a.node);
  const outTypes = [...argTypes];
  if (def.label === true) {
    const i = argTypes.findIndex(isChoice);
    const choice = argTypes[i];
    if (choice !== undefined && isChoice(choice)) {
      for (const o of optionsOf(choice.choice, ctx)) {
        const label = o.labels[0];
        outArgs.push({ k: 'text', v: o.id }, { k: 'text', v: label ? label : o.id });
        outTypes.push('text', 'text');
      }
    }
  }
  if (def.volatile === true) ctx.plan.volatile = true;
  const out: Node = {
    k: 'call',
    fn: node.fn,
    args: outArgs,
    argTypes: outTypes,
    type: result,
    ...at(node),
  };
  let unrounded: Node | undefined;
  if (def.money === 'keeps') {
    const parts = args.map((a, i) => (argTypes[i] === 'money' ? a.unrounded : undefined));
    unrounded = unroundedOf(out, { k: 'join', parts });
  } else if (def.money !== 'rounds') {
    unrounded = out;
  }
  return money(result, out, unrounded);
}

/**
 * Text literals a definition marks with `options` name options of the first argument's choice
 * field (`in`: every later argument, also for a list of choices; `switch`: the case arguments).
 */
function namedOptions(kind: 'in' | 'switch', args: Checked[], ctx: CheckCtx): void {
  const first = args[0]?.type ?? null;
  if (first === null) return;
  const base = kind === 'in' && isList(first) ? first.list : first;
  if (!isChoice(base)) return;
  const n = args.length;
  for (let i = 1; i < n; i++) {
    const isCase = kind === 'in' || (i % 2 === 1 && i + 1 < n);
    const a = args[i] as Checked;
    if (isCase && a.node.k === 'text') {
      args[i] = { node: resolveOption(a.node, base.choice, ctx), type: base };
    }
  }
}
