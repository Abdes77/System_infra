// TS9MS08: the generated comparison of the exact reduction with `evaluate` (KPI KM1, spec Q32.11,
// design part 32, 2.4 and 5.2). On seeded cases of `gen.ts`, wherever `toConstraints` is not
// null, `holds` equals `evaluate` on every record of the case; the pairs cover every reducible
// node of 2.4 on every field class it accepts, with both outcomes and boundary values; and every
// kind outside 2.4 the generator drew gives null.
import { describe, expect, it } from 'vitest';
import {
  type Expr,
  type ExprNode,
  FIELD_TYPES,
  type FieldClass,
  type Operand,
  type RecordRow,
  type RecordTypeDef,
  type Scope,
} from '../../src/contract.ts';
import { varValue } from '../../src/expr/check.ts';
import { evaluate, fieldValue, order } from '../../src/expr/evaluate.ts';
import { type Constraints, fieldTypeIn, holds, toConstraints } from '../../src/rollup/index.ts';
import { genCase, OUTSIDE, type Outside } from './gen.ts';

const SEEDS = 8000;
const CHUNKS = 10;
const PER_CHUNK = SEEDS / CHUNKS;
const FLOOR_PAIRS = 20000;
const FLOOR_PER_OUTCOME = 20;
const FLOOR_BOUNDARY = 500;

// ---------- the fixed list of cells: (node kind, field class) that design 2.4 and FIELD_TYPES accept ----------

const RANGE_OPS = ['lt', 'lte', 'gt', 'gte'] as const;
/** The classes of the field types whose operators include `op`, money excluded (design 2.4). */
const classesWith = (op: string): FieldClass[] =>
  [
    ...new Set(
      Object.values(FIELD_TYPES)
        .filter((t) => (t.ops as readonly string[]).includes(op) && t.class !== 'money')
        .map((t) => t.class),
    ),
  ].sort();

const CELLS: string[] = [
  ...classesWith('eq').flatMap((c) => [
    `eq field-left|${c}`,
    `eq field-right|${c}`,
    `or union|${c}`,
    `and nested|${c}`,
    `and empty|${c}`,
  ]),
  ...classesWith('in').map((c) => `in|${c}`),
  ...RANGE_OPS.flatMap((op) =>
    classesWith(op).flatMap((c) => [`${op}|${c}`, `${op} flipped|${c}`]),
  ),
].sort();

// ---------- reading a reducible expression ----------

const isField = (o: Operand): o is { field: string } => 'field' in o;

/** The field refs named anywhere under a node. */
function fieldRefs(n: ExprNode, out: Set<string> = new Set()): Set<string> {
  if ('args' in n) {
    for (const a of n.args) fieldRefs(a, out);
  } else if (n.op === 'not') {
    fieldRefs(n.arg, out);
  } else if (n.op === 'empty') {
    if (isField(n.arg)) out.add(n.arg.field);
  } else {
    const operands = Array.isArray(n.right) ? [n.left, ...n.right] : [n.left, n.right];
    for (const o of operands) if (isField(o)) out.add(o.field);
  }
  return out;
}

interface RangeBoundAt {
  ref: string;
  cls: FieldClass;
  value: unknown;
}

/**
 * The cells of a reducible expression (every node in it is a node of 2.4) and the bounds of its
 * range nodes, for counting the records equal to a bound.
 */
function readCase(
  expr: Expr,
  scope: Scope,
  type: RecordTypeDef,
): { cells: Set<string>; bounds: RangeBoundAt[] } {
  const typeOf = fieldTypeIn(type);
  const clsOf = (ref: string): FieldClass => {
    const t = typeOf(ref);
    if (t === undefined) throw new Error(`no field ${ref}`);
    return FIELD_TYPES[t].class;
  };
  const cells = new Set<string>();
  const bounds: RangeBoundAt[] = [];
  const walk = (n: ExprNode, depth: number): void => {
    switch (n.op) {
      case 'and': {
        if (depth > 1) for (const ref of fieldRefs(n)) cells.add(`and nested|${clsOf(ref)}`);
        const c = toConstraints({ v: 1, root: n }, scope, typeOf);
        if (c === null) throw new Error('a part of a reducible expression is not reducible');
        for (const [ref, fc] of Object.entries(c)) {
          if (fc.kind === 'set' && fc.values.length === 0) cells.add(`and empty|${clsOf(ref)}`);
        }
        for (const a of n.args) walk(a, depth + 1);
        return;
      }
      case 'or': {
        for (const ref of fieldRefs(n)) cells.add(`or union|${clsOf(ref)}`);
        for (const a of n.args) walk(a, depth + 1);
        return;
      }
      case 'eq': {
        const ref = isField(n.left) ? n.left.field : isField(n.right) ? n.right.field : null;
        if (ref === null) throw new Error('an eq without a field in a reducible expression');
        cells.add(`eq ${isField(n.left) ? 'field-left' : 'field-right'}|${clsOf(ref)}`);
        return;
      }
      case 'in': {
        if (!isField(n.left)) throw new Error('an in without a field on the left');
        cells.add(`in|${clsOf(n.left.field)}`);
        return;
      }
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte': {
        const flipped = !isField(n.left);
        const [f, c] = (flipped ? [n.right, n.left] : [n.left, n.right]) as [
          { field: string },
          Operand,
        ];
        const cls = clsOf(f.field);
        cells.add(`${n.op}${flipped ? ' flipped' : ''}|${cls}`);
        const value = 'value' in c ? c.value : 'var' in c ? varValue(c.var, scope) : null;
        bounds.push({ ref: f.field, cls, value });
        return;
      }
      default:
        throw new Error(`node ${n.op} in a reducible expression`);
    }
  };
  walk(expr.root, 1);
  return { cells, bounds };
}

// ---------- the run ----------

interface Difference {
  seed: number;
  expr: Expr;
  scope: Scope;
  record: RecordRow;
  constraints: Constraints;
  holds: boolean | string;
  evaluate: boolean | string;
}

const totals = {
  cases: 0,
  reduced: 0,
  pairs: 0,
  differences: [] as Difference[],
  boundary: 0,
  cells: new Map<string, { t: number; f: number }>(CELLS.map((c) => [c, { t: 0, f: 0 }])),
  extraCells: new Set<string>(),
  outsideDrawn: new Map<Outside, number>(OUTSIDE.map((k) => [k, 0])),
  outsideNotNull: [] as { seed: number; outside: Outside[]; expr: Expr }[],
};

const attempt = (fn: () => boolean): boolean | string => {
  try {
    return fn();
  } catch (e) {
    return `throws ${(e as Error).message}`;
  }
};

function runSeeds(from: number, to: number): Difference[] {
  const found: Difference[] = [];
  for (let seed = from; seed < to; seed++) {
    const c = genCase(seed);
    totals.cases += 1;
    const constraints = toConstraints(c.expr, c.scope, fieldTypeIn(c.type));
    for (const k of c.outside) totals.outsideDrawn.set(k, (totals.outsideDrawn.get(k) ?? 0) + 1);
    if (c.outside.length > 0 && constraints !== null) {
      totals.outsideNotNull.push({ seed, outside: c.outside, expr: c.expr });
    }
    if (constraints === null) continue;
    totals.reduced += 1;
    const { cells, bounds } = readCase(c.expr, c.scope, c.type);
    for (const row of c.records) {
      const record = { type: c.type, row };
      const live = attempt(() => evaluate(c.expr, record, c.scope));
      const stored = attempt(() => holds(constraints, row, c.type));
      totals.pairs += 1;
      // A throw on either side is a difference, even when both sides throw the same message.
      if (live !== stored || typeof live === 'string') {
        found.push({
          seed,
          expr: c.expr,
          scope: c.scope,
          record: row,
          constraints,
          holds: stored,
          evaluate: live,
        });
      }
      for (const cell of cells) {
        const counts = totals.cells.get(cell);
        if (!counts) {
          totals.extraCells.add(cell);
          continue;
        }
        if (live === true) counts.t += 1;
        else counts.f += 1;
      }
      for (const b of bounds) {
        const t = fieldTypeIn(c.type)(b.ref);
        if (t === undefined || b.value === null) continue;
        const v = fieldValue(record, b.ref, t);
        if (v === null || Array.isArray(v)) continue;
        if (order(b.cls, v, b.value as string | number) === 0) totals.boundary += 1;
      }
    }
  }
  totals.differences.push(...found);
  return found;
}

/** The smallest failing pair (by the length of its text), for the report. */
const smallest = (list: Difference[]) =>
  [...list].sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)[0];

describe('KM1: toConstraints and holds against evaluate on generated pairs', () => {
  for (let i = 0; i < CHUNKS; i++) {
    const from = i * PER_CHUNK;
    const to = from + PER_CHUNK;
    it(`seeds ${from} to ${to - 1}: holds equals evaluate wherever the reduction is not null`, () => {
      const found = runSeeds(from, to);
      expect(found.length, JSON.stringify(smallest(found), null, 1)).toBe(0);
    });
  }

  it('totals: pairs, differences, coverage of every cell, boundaries, kinds outside 2.4', () => {
    const counts = [...totals.cells.values()];
    const minT = Math.min(...counts.map((c) => c.t));
    const minF = Math.min(...counts.map((c) => c.f));
    console.log(
      `KM1: ${totals.pairs} pairs, ${totals.differences.length} differences\n` +
        `KM1 coverage: ${CELLS.length} cells, min ${minT} true and ${minF} false per cell, ${totals.boundary} boundary hits`,
    );
    expect(totals.cases).toBe(SEEDS);
    expect(totals.pairs).toBeGreaterThanOrEqual(FLOOR_PAIRS);
    expect(totals.differences.length, JSON.stringify(smallest(totals.differences))).toBe(0);
    expect(CELLS.length).toBe(65);
    const thin = [...totals.cells].filter(
      ([, c]) => c.t < FLOOR_PER_OUTCOME || c.f < FLOOR_PER_OUTCOME,
    );
    expect(thin).toEqual([]);
    expect([...totals.extraCells]).toEqual([]);
    expect(totals.boundary).toBeGreaterThanOrEqual(FLOOR_BOUNDARY);
    // Every kind outside 2.4 was drawn, and every expression with one gave null.
    expect([...totals.outsideDrawn].filter(([, n]) => n === 0)).toEqual([]);
    expect(totals.outsideNotNull).toEqual([]);
    // The reduction is neither always nor never refused.
    expect(totals.reduced).toBeGreaterThan(SEEDS / 5);
    expect(totals.reduced).toBeLessThan(SEEDS);
  });
});
